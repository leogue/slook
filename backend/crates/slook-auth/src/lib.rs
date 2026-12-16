//! Server-side WebAuthn verification, independent of HTTP and storage.
//! Keep one exclusive `BrowserFlow` per server-side pre-session. Only challenge
//! responses (options) go to the client; pending state must never leave the server.

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use slook_domain::ids::AccountId;
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use uuid::Uuid;
pub use webauthn_rs::prelude::{
    CreationChallengeResponse, PublicKeyCredential, RegisterPublicKeyCredential,
    RequestChallengeResponse,
};
use webauthn_rs::prelude::{
    DiscoverableAuthentication, Passkey, PasskeyRegistration, Url, Webauthn, WebauthnBuilder,
};
use webauthn_rs_proto::{CollectedClientData, ResidentKeyRequirement};

const LIFETIME: Duration = Duration::from_secs(120);

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    InvalidOrigin,
    StartFailed,
    Rejected,
}

/// Stable account binding assigned by the identity service, not by the browser.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct EnrollmentIdentity {
    account: AccountId,
    handle: Uuid,
}

impl EnrollmentIdentity {
    /// Trusted identity storage only; never deserialize this pair from a request.
    pub fn from_storage(account: AccountId, handle: Uuid) -> Result<Self, Error> {
        if handle.get_version() != Some(uuid::Version::Random)
            || handle.get_variant() != uuid::Variant::RFC4122
        {
            return Err(Error::Rejected);
        }
        Ok(Self { account, handle })
    }

    /// Call once per account, not once per device.
    pub fn new(account: AccountId) -> Self {
        Self {
            account,
            handle: Uuid::new_v4(),
        }
    }
}

/// Public key material only. Enrollment does not activate a key or a session.
pub struct RegisteredKey {
    identity: EnrollmentIdentity,
    passkey: Passkey,
}

impl RegisteredKey {
    pub fn from_storage(
        identity: EnrollmentIdentity,
        id: &[u8],
        data: serde_json::Value,
    ) -> Result<Self, Error> {
        let passkey: Passkey = serde_json::from_value(data).map_err(|_| Error::Rejected)?;
        if passkey.cred_id() != id {
            return Err(Error::Rejected);
        }
        Ok(Self { identity, passkey })
    }

    pub fn storage_data(&self) -> Result<serde_json::Value, Error> {
        serde_json::to_value(&self.passkey).map_err(|_| Error::Rejected)
    }

    pub fn identity(&self) -> EnrollmentIdentity {
        self.identity
    }

    pub fn account(&self) -> AccountId {
        self.identity.account
    }
    pub fn credential_id(&self) -> &[u8] {
        self.passkey.cred_id()
    }
}

#[derive(Clone)]
pub struct PasskeyVerifier {
    verifier: Arc<Webauthn>,
    rp_id: String,
}

impl PasskeyVerifier {
    /// Require one canonical HTTPS origin. Never derive it from request headers.
    pub fn new(origin: &str) -> Result<Self, Error> {
        let url = Url::parse(origin).map_err(|_| Error::InvalidOrigin)?;
        let rp_id = url.domain().ok_or(Error::InvalidOrigin)?;
        if url.scheme() != "https"
            || url.origin().ascii_serialization() != origin
            || rp_id.contains('*')
            || rp_id.ends_with('.')
        {
            return Err(Error::InvalidOrigin);
        }
        let verifier = WebauthnBuilder::new(rp_id, &url)
            .map_err(|_| Error::InvalidOrigin)?
            .rp_name("Slook")
            .allow_subdomains(false)
            .allow_any_port(false)
            .timeout(LIFETIME)
            .build()
            .map_err(|_| Error::InvalidOrigin)?;
        Ok(Self {
            verifier: Arc::new(verifier),
            rp_id: rp_id.to_owned(),
        })
    }

    pub fn rp_id(&self) -> &str {
        &self.rp_id
    }

    pub fn new_flow(&self) -> BrowserFlow {
        BrowserFlow {
            verifier: self.verifier.clone(),
            pending: None,
        }
    }
}

enum Ceremony {
    Register {
        identity: EnrollmentIdentity,
        state: PasskeyRegistration,
    },
    Authenticate(DiscoverableAuthentication),
}

/// Non-clonable and non-serializable. A new challenge invalidates the previous one.
pub struct BrowserFlow {
    verifier: Arc<Webauthn>,
    pending: Option<(Instant, Ceremony)>,
}

impl BrowserFlow {
    fn consume(&mut self) -> Result<Ceremony, Error> {
        let (issued, ceremony) = self.pending.take().ok_or(Error::Rejected)?;
        if issued.elapsed() >= LIFETIME {
            return Err(Error::Rejected);
        }
        Ok(ceremony)
    }

    // No embedded cross-origin ceremonies. Apply the same restriction on both
    // paths, independently of the library's per-ceremony defaults. Verification
    // below still uses the original signed bytes, never reserialized JSON.
    fn require_same_origin(&self, bytes: &[u8]) -> Result<(), Error> {
        let client: CollectedClientData =
            serde_json::from_slice(bytes).map_err(|_| Error::Rejected)?;
        if client.cross_origin.unwrap_or(false)
            || client.unknown_keys.contains_key("topOrigin")
            || !self.verifier.get_allowed_origins().contains(&client.origin)
        {
            return Err(Error::Rejected);
        }
        Ok(())
    }

    /// The caller must authorize enrollment first. The label is visible to the
    /// authenticator but is never used as a login identifier.
    pub fn start_registration(
        &mut self,
        identity: EnrollmentIdentity,
        label: &str,
        existing: &[RegisteredKey],
    ) -> Result<CreationChallengeResponse, Error> {
        self.pending = None;
        if label.trim().is_empty() || existing.iter().any(|key| key.identity != identity) {
            return Err(Error::StartFailed);
        }
        let exclude = existing
            .iter()
            .map(|k| k.passkey.cred_id().clone())
            .collect();
        let (mut options, state) = self
            .verifier
            .start_passkey_registration(identity.handle, label, label, Some(exclude))
            .map_err(|_| Error::StartFailed)?;
        // The library requires UV but by default also supports non-resident keys.
        let selection = options
            .public_key
            .authenticator_selection
            .as_mut()
            .ok_or(Error::StartFailed)?;
        selection.resident_key = Some(ResidentKeyRequirement::Required);
        selection.require_resident_key = true;
        self.pending = Some((Instant::now(), Ceremony::Register { identity, state }));
        Ok(options)
    }

    pub fn finish_registration(
        &mut self,
        response: &RegisterPublicKeyCredential,
    ) -> Result<RegisteredKey, Error> {
        let Ceremony::Register { identity, state } = self.consume()? else {
            return Err(Error::Rejected);
        };
        if !valid_id(&response.type_, &response.id, &response.raw_id)
            || response
                .extensions
                .cred_props
                .as_ref()
                .and_then(|props| props.rk)
                == Some(false)
        {
            return Err(Error::Rejected);
        }
        self.require_same_origin(&response.response.client_data_json)?;
        let passkey = self
            .verifier
            .finish_passkey_registration(response, &state)
            .map_err(|_| Error::Rejected)?;
        if passkey.cred_id() != &response.raw_id {
            return Err(Error::Rejected);
        }
        Ok(RegisteredKey { identity, passkey })
    }

    pub fn start_login(&mut self) -> Result<RequestChallengeResponse, Error> {
        self.pending = None;
        let (options, state) = self
            .verifier
            .start_discoverable_authentication()
            .map_err(|_| Error::StartFailed)?;
        self.pending = Some((Instant::now(), Ceremony::Authenticate(state)));
        Ok(options)
    }

    /// Supply the current active key looked up by RP and raw credential ID, or
    /// None for unknown/disabled accounts and revoked keys. Commit its updated
    /// metadata only after rechecking activation in the session transaction.
    pub fn finish_login(
        &mut self,
        response: &PublicKeyCredential,
        active: Option<&mut RegisteredKey>,
    ) -> Result<AccountId, Error> {
        let Ceremony::Authenticate(state) = self.consume()? else {
            return Err(Error::Rejected);
        };
        if !valid_id(&response.type_, &response.id, &response.raw_id) {
            return Err(Error::Rejected);
        }
        self.require_same_origin(&response.response.client_data_json)?;
        let (handle, credential) = self
            .verifier
            .identify_discoverable_authentication(response)
            .map_err(|_| Error::Rejected)?;
        let key = active.ok_or(Error::Rejected)?;
        if handle != key.identity.handle || credential != key.credential_id() {
            return Err(Error::Rejected);
        }
        let result = self
            .verifier
            .finish_discoverable_authentication_v2(response, state, &key.passkey)
            .map_err(|_| Error::Rejected)?;
        if !result.user_verified() || result.cred_id() != key.passkey.cred_id() {
            return Err(Error::Rejected);
        }
        key.passkey
            .update_credential(&result)
            .ok_or(Error::Rejected)?;
        Ok(key.account())
    }
}

fn valid_id(kind: &str, id: &str, raw: &[u8]) -> bool {
    kind == "public-key" && (1..=1023).contains(&raw.len()) && URL_SAFE_NO_PAD.encode(raw) == id
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expired_challenge_is_consumed_without_sleeping() {
        let mut flow = PasskeyVerifier::new("https://login.example.com")
            .unwrap()
            .new_flow();
        flow.start_login().unwrap();
        flow.pending.as_mut().unwrap().0 -= LIFETIME;
        assert!(matches!(flow.consume(), Err(Error::Rejected)));
        assert!(flow.pending.is_none());
    }

    #[test]
    fn embedded_cross_origin_client_data_is_rejected() {
        let flow = PasskeyVerifier::new("https://login.example.com")
            .unwrap()
            .new_flow();
        let mut data = serde_json::json!({"type":"webauthn.get", "challenge":"AQID", "origin":"https://login.example.com", "crossOrigin":false});
        assert!(
            flow.require_same_origin(&serde_json::to_vec(&data).unwrap())
                .is_ok()
        );
        data["crossOrigin"] = true.into();
        assert_eq!(
            flow.require_same_origin(&serde_json::to_vec(&data).unwrap()),
            Err(Error::Rejected)
        );
        data["crossOrigin"] = false.into();
        data["topOrigin"] = "https://other.example.com".into();
        assert_eq!(
            flow.require_same_origin(&serde_json::to_vec(&data).unwrap()),
            Err(Error::Rejected)
        );
    }
}

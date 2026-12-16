//! Exercise the real verifier against an independent software authenticator.
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use passkey::{
    authenticator::{Authenticator, UiHint, UserCheck, UserValidationMethod},
    client::{Client, DefaultClientData},
    crypto::rust_crypto::RustCryptoBackend,
    types::{
        Passkey,
        ctap2::{Aaguid, Ctap2Error},
    },
};
use serde_json::json;
use slook_auth::{
    BrowserFlow, EnrollmentIdentity, Error, PasskeyVerifier, PublicKeyCredential,
    RegisterPublicKeyCredential, RegisteredKey,
};
use slook_domain::ids::AccountId;
use uuid::Uuid;
use webauthn_rs::prelude::Url;

const ORIGIN: &str = "https://login.example.com";
fn account() -> AccountId {
    Uuid::from_u128(0x018f1234_5678_7000_8000_000000000001)
        .try_into()
        .unwrap()
}

struct TestUser;

#[async_trait::async_trait]
impl UserValidationMethod for TestUser {
    type PasskeyItem = Passkey;
    async fn check_user<'a>(
        &self,
        _: UiHint<'a, Passkey>,
        presence: bool,
        verification: bool,
    ) -> Result<UserCheck, Ctap2Error> {
        Ok(UserCheck {
            presence,
            verification,
        })
    }
    fn is_verification_enabled(&self) -> Option<bool> {
        Some(true)
    }
    fn is_presence_enabled(&self) -> bool {
        true
    }
}

async fn ceremony(login_origin: &str) -> (BrowserFlow, RegisteredKey, PublicKeyCredential) {
    signed_response(login_origin, true).await
}

async fn signed_response(
    login_origin: &str,
    request_uv: bool,
) -> (BrowserFlow, RegisteredKey, PublicKeyCredential) {
    let mut client = Client::new(Authenticator::new(
        Aaguid::new_empty(),
        None::<Passkey>,
        TestUser,
        RustCryptoBackend,
    ));
    let verifier = PasskeyVerifier::new(ORIGIN).unwrap();
    let mut flow = verifier.new_flow();
    let identity = EnrollmentIdentity::new(account());
    let creation = flow.start_registration(identity, "Synthetic", &[]).unwrap();
    let options = serde_json::to_value(creation).unwrap();
    let requirements = &options["publicKey"]["authenticatorSelection"];
    assert_eq!(requirements["userVerification"], "required");
    assert_eq!(requirements["residentKey"], "required");
    assert_eq!(requirements["requireResidentKey"], true);
    let registration = client
        .register(
            &Url::parse(ORIGIN).unwrap(),
            serde_json::from_value(options).unwrap(),
            DefaultClientData,
        )
        .await
        .unwrap();
    // Model the browser's PublicKeyCredential.toJSON() binary encoding.
    let registration: RegisterPublicKeyCredential = serde_json::from_value(json!({
        "id":registration.id, "rawId":B64.encode(&registration.raw_id[..]), "type":"public-key",
        "response":{
            "attestationObject":B64.encode(&registration.response.attestation_object[..]),
            "clientDataJSON":B64.encode(&registration.response.client_data_json[..])
        }
    }))
    .unwrap();
    let key = flow.finish_registration(&registration).unwrap();
    assert!(matches!(
        flow.finish_registration(&registration),
        Err(Error::Rejected)
    ));
    let request = flow.start_login().unwrap();
    assert!(request.public_key.allow_credentials.is_empty());
    let mut options = serde_json::to_value(request).unwrap();
    assert_eq!(options["publicKey"]["userVerification"], "required");
    if !request_uv {
        // A modified client cannot lower the server-side verification policy.
        options["publicKey"]["userVerification"] = "discouraged".into();
    }
    let assertion = client
        .authenticate(
            &Url::parse(login_origin).unwrap(),
            serde_json::from_value(options).unwrap(),
            DefaultClientData,
        )
        .await
        .unwrap();
    let assertion = serde_json::from_value(json!({
        "id":assertion.id, "rawId":B64.encode(&assertion.raw_id[..]), "type":"public-key",
        "response":{
            "authenticatorData":B64.encode(&assertion.response.authenticator_data[..]),
            "clientDataJSON":B64.encode(&assertion.response.client_data_json[..]),
            "signature":B64.encode(&assertion.response.signature[..]),
            "userHandle":B64.encode(&assertion.response.user_handle.as_ref().unwrap()[..])
        }
    }))
    .unwrap();
    (flow, key, assertion)
}

#[tokio::test]
async fn discoverable_login_and_one_time_use() {
    let (mut flow, mut key, assertion) = ceremony(ORIGIN).await;
    assert_eq!(flow.finish_login(&assertion, Some(&mut key)), Ok(account()));
    assert_eq!(
        flow.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
}

#[tokio::test]
async fn valid_signature_without_user_verification_is_rejected() {
    let (mut flow, mut key, assertion) = signed_response(ORIGIN, false).await;
    assert_eq!(assertion.response.authenticator_data[32] & 0x04, 0);
    assert_eq!(
        flow.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
}

#[tokio::test]
async fn mixing_registration_and_login_fails_closed() {
    let (mut flow, mut key, assertion) = ceremony(ORIGIN).await;
    let other_identity = EnrollmentIdentity::new(account());
    assert!(matches!(
        flow.start_registration(other_identity, "Other", std::slice::from_ref(&key)),
        Err(Error::StartFailed)
    ));
    flow.start_registration(other_identity, "Other", &[])
        .unwrap();
    assert_eq!(
        flow.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
}

#[tokio::test]
async fn wrong_origin_is_rejected_even_with_a_valid_signature() {
    for origin in [
        "https://login.example.com:8443",
        "https://sub.login.example.com",
    ] {
        let (mut flow, mut key, assertion) = ceremony(origin).await;
        assert_eq!(
            flow.finish_login(&assertion, Some(&mut key)),
            Err(Error::Rejected)
        );
    }
}

#[tokio::test]
async fn corrupted_signature_consumes_the_challenge() {
    let (mut flow, mut key, mut assertion) = ceremony(ORIGIN).await;
    assertion.response.signature[0] ^= 1;
    assert_eq!(
        flow.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
    assertion.response.signature[0] ^= 1;
    assert_eq!(
        flow.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
}

#[tokio::test]
async fn different_browser_or_superseded_challenge_cannot_complete() {
    let (mut flow, mut key, assertion) = ceremony(ORIGIN).await;
    let mut other = PasskeyVerifier::new(ORIGIN).unwrap().new_flow();
    other.start_login().unwrap();
    assert_eq!(
        other.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
    flow.start_login().unwrap();
    assert_eq!(
        flow.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
}

#[tokio::test]
async fn missing_or_mismatched_active_key_and_wrong_handle_are_refused() {
    let (mut first, mut key, assertion) = ceremony(ORIGIN).await;
    assert_eq!(first.finish_login(&assertion, None), Err(Error::Rejected));
    assert_eq!(
        first.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
    let (mut second, _, assertion) = ceremony(ORIGIN).await;
    assert_eq!(
        second.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
    let (mut third, mut key, mut assertion) = ceremony(ORIGIN).await;
    assertion.response.user_handle = Some(Uuid::new_v4().as_bytes().to_vec());
    assert_eq!(
        third.finish_login(&assertion, Some(&mut key)),
        Err(Error::Rejected)
    );
}

#[test]
fn reject_ambiguous_or_insecure_configuration() {
    for origin in [
        "http://login.example.com",
        "https://name@login.example.com",
        "https://login.example.com/path",
        "https://login.example.com?key=value",
        "https://*.example.com",
        "https://login.example.com#hash",
    ] {
        assert!(matches!(
            PasskeyVerifier::new(origin),
            Err(Error::InvalidOrigin)
        ));
    }
}

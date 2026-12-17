//! Global identity plane. Use a separate slook_identity pool, never slook_app.
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};
use slook_auth::{
    BrowserFlow, CreationChallengeResponse, EnrollmentIdentity, PasskeyVerifier,
    PublicKeyCredential, RegisterPublicKeyCredential, RegisteredKey, RequestChallengeResponse,
};
use slook_domain::ids::AccountId;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

type Tx<'a> = Transaction<'a, Postgres>;
type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    Denied,
    /// The session is valid but its passkey ceremony is older than five minutes.
    Reauthenticate,
    LastKey,
    Unavailable,
}
impl From<sqlx::Error> for Error {
    fn from(error: sqlx::Error) -> Self {
        if error
            .as_database_error()
            .is_some_and(|e| e.is_unique_violation())
        {
            Self::Denied
        } else {
            Self::Unavailable
        }
    }
}
impl From<slook_auth::Error> for Error {
    fn from(_: slook_auth::Error) -> Self {
        Self::Denied
    }
}

/// Never implement Debug or Serialize for raw authorization secrets.
pub struct Token(String);
impl Token {
    pub fn generate() -> Result<Self> {
        let mut bytes = [0; 32];
        getrandom::fill(&mut bytes).map_err(|_| Error::Unavailable)?;
        Ok(Self(URL_SAFE_NO_PAD.encode(bytes)))
    }
    pub fn parse(raw: &str) -> Result<Self> {
        if raw.len() != 43 || URL_SAFE_NO_PAD.decode(raw).is_err() {
            return Err(Error::Denied);
        }
        Ok(Self(raw.to_owned()))
    }
    pub fn expose(&self) -> &str {
        &self.0
    }
    pub fn digest(&self) -> Vec<u8> {
        Sha256::digest(self.0.as_bytes()).to_vec()
    }
}

pub enum Authorization<'a> {
    FirstKey(&'a Token),
    RecentSession(&'a Token),
}
enum Proof {
    FirstKey(Vec<u8>),
    RecentSession(Vec<u8>),
}
pub struct Enrollment {
    flow: BrowserFlow,
    proof: Proof,
}
pub struct Login(BrowserFlow);
#[derive(Clone)]
pub struct IdentityStore {
    pool: PgPool,
    verifier: PasskeyVerifier,
}

fn identity(id: Uuid, handle: Uuid) -> Result<EnrollmentIdentity> {
    EnrollmentIdentity::from_storage(id.try_into().map_err(|_| Error::Unavailable)?, handle)
        .map_err(|_| Error::Unavailable)
}

async fn event(tx: &mut Tx<'_>, account: Uuid, kind: &str) -> Result<()> {
    sqlx::query("INSERT INTO identity.security_event(account_id,kind) VALUES ($1,$2)")
        .bind(account)
        .bind(kind)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

impl IdentityStore {
    pub fn new(pool: PgPool, verifier: PasskeyVerifier) -> Self {
        Self { pool, verifier }
    }

    // All key changes take the account row lock first, including concurrent
    // last-key removals. Check time and revocation again after waiting for it.
    async fn fresh_account(&self, tx: &mut Tx<'_>, digest: &[u8]) -> Result<(Uuid, Uuid)> {
        let row=sqlx::query_as::<_,(Uuid,Uuid)>("SELECT a.id,a.user_handle FROM identity.account a
            JOIN identity.session s ON s.account_id=a.id WHERE s.digest=$1 AND a.state='active' FOR UPDATE OF a")
            .bind(digest).fetch_optional(&mut **tx).await?.ok_or(Error::Denied)?;
        let valid=sqlx::query_scalar::<_,bool>("SELECT true FROM identity.session s
            JOIN identity.passkey k ON k.id=s.passkey_id AND k.account_id=s.account_id
            WHERE s.digest=$1 AND s.account_id=$2 AND k.rp_id=$3 AND k.revoked_at IS NULL AND s.revoked_at IS NULL
            AND s.issued_at > clock_timestamp()-interval '5 minutes' AND s.expires_at > clock_timestamp() FOR UPDATE OF s")
            .bind(digest).bind(row.0).bind(self.verifier.rp_id()).fetch_optional(&mut **tx).await?;
        if valid.is_none() {
            let usable = sqlx::query_scalar::<_,bool>("SELECT EXISTS(SELECT FROM identity.session s
                JOIN identity.passkey k ON k.id=s.passkey_id AND k.account_id=s.account_id
                WHERE s.digest=$1 AND s.account_id=$2 AND k.rp_id=$3 AND k.revoked_at IS NULL AND s.revoked_at IS NULL
                AND s.expires_at > clock_timestamp() AND s.last_used_at > clock_timestamp()-interval '30 minutes')")
                .bind(digest).bind(row.0).bind(self.verifier.rp_id()).fetch_one(&mut **tx).await?;
            return Err(if usable {
                Error::Reauthenticate
            } else {
                Error::Denied
            });
        }
        Ok(row)
    }

    pub async fn start_enrollment(
        &self,
        authorization: Authorization<'_>,
        label: &str,
    ) -> Result<(CreationChallengeResponse, Enrollment)> {
        let mut tx = self.pool.begin().await?;
        let (proof, (account, handle)) = match authorization {
            Authorization::FirstKey(code) => {
                let hash = code.digest();
                let row=sqlx::query_as::<_,(Uuid,Uuid)>("SELECT a.id,a.user_handle FROM identity.enrollment e
                    JOIN identity.account a ON e.account_id=a.id WHERE e.digest=$1 AND e.expires_at>now() AND a.state='active'
                    AND NOT EXISTS (SELECT FROM identity.passkey WHERE account_id=a.id)")
                    .bind(&hash).fetch_optional(&mut *tx).await?.ok_or(Error::Denied)?;
                (Proof::FirstKey(hash), row)
            }
            Authorization::RecentSession(token) => {
                let hash = token.digest();
                let row = self.fresh_account(&mut tx, &hash).await?;
                (Proof::RecentSession(hash), row)
            }
        };
        let who = identity(account, handle)?;
        let keys=sqlx::query_as::<_,(Vec<u8>,serde_json::Value)>("SELECT credential_id,public_data FROM identity.passkey WHERE account_id=$1 AND rp_id=$2 AND revoked_at IS NULL")
            .bind(account).bind(self.verifier.rp_id()).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        let existing = keys
            .into_iter()
            .map(|(id, data)| RegisteredKey::from_storage(who, &id, data))
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let mut flow = self.verifier.new_flow();
        let options = flow.start_registration(who, label, &existing)?;
        Ok((options, Enrollment { flow, proof }))
    }

    pub async fn finish_enrollment(
        &self,
        mut enrollment: Enrollment,
        response: &RegisterPublicKeyCredential,
    ) -> Result<Uuid> {
        let key = enrollment.flow.finish_registration(response)?;
        let account = Uuid::from(key.account());
        let mut tx = self.pool.begin().await?;
        let (id, handle) = match enrollment.proof {
            Proof::FirstKey(hash) => {
                let pair=sqlx::query_as::<_,(Uuid,Uuid)>("SELECT id,user_handle FROM identity.account WHERE id=$1 AND state='active' FOR UPDATE")
                    .bind(account).fetch_optional(&mut *tx).await?.ok_or(Error::Denied)?;
                let consumed=sqlx::query("DELETE FROM identity.enrollment WHERE digest=$1 AND account_id=$2 AND expires_at>clock_timestamp()
                    AND NOT EXISTS(SELECT FROM identity.passkey WHERE account_id=$2)")
                    .bind(hash).bind(account).execute(&mut *tx).await?;
                if consumed.rows_affected() != 1 {
                    return Err(Error::Denied);
                }
                pair
            }
            Proof::RecentSession(hash) => self.fresh_account(&mut tx, &hash).await?,
        };
        if identity(id, handle)? != key.identity() {
            return Err(Error::Denied);
        }
        let key_id = Uuid::now_v7();
        sqlx::query("INSERT INTO identity.passkey(id,account_id,credential_id,rp_id,public_data) VALUES ($1,$2,$3,$4,$5)")
            .bind(key_id).bind(account).bind(key.credential_id()).bind(self.verifier.rp_id()).bind(key.storage_data()?).execute(&mut *tx).await?;
        event(&mut tx, account, "key_added").await?;
        tx.commit().await?;
        Ok(key_id)
    }

    pub fn start_login(&self) -> Result<(RequestChallengeResponse, Login)> {
        let mut flow = self.verifier.new_flow();
        Ok((flow.start_login()?, Login(flow)))
    }

    pub async fn finish_login(
        &self,
        mut login: Login,
        response: &PublicKeyCredential,
        previous: Option<&Token>,
    ) -> Result<Token> {
        let mut tx = self.pool.begin().await?;
        let (account, handle) = sqlx::query_as::<_, (Uuid, Uuid)>(
            "SELECT a.id,a.user_handle FROM identity.account a
            JOIN identity.passkey k ON k.account_id=a.id WHERE k.rp_id=$1 AND k.credential_id=$2
            AND k.revoked_at IS NULL AND a.state='active' FOR UPDATE OF a",
        )
        .bind(self.verifier.rp_id())
        .bind(&response.raw_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(Error::Denied)?;
        let (key_id,data)=sqlx::query_as::<_,(Uuid,serde_json::Value)>("SELECT id,public_data FROM identity.passkey
            WHERE account_id=$1 AND rp_id=$2 AND credential_id=$3 AND revoked_at IS NULL FOR UPDATE")
            .bind(account).bind(self.verifier.rp_id()).bind(&response.raw_id).fetch_optional(&mut *tx).await?.ok_or(Error::Denied)?;
        let mut key =
            RegisteredKey::from_storage(identity(account, handle)?, &response.raw_id, data)?;
        login.0.finish_login(response, Some(&mut key))?;
        sqlx::query("UPDATE identity.passkey SET public_data=$1 WHERE id=$2")
            .bind(key.storage_data()?)
            .bind(key_id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE identity.account SET last_authenticated_at=now() WHERE id=$1")
            .bind(account)
            .execute(&mut *tx)
            .await?;
        if let Some(old) = previous {
            sqlx::query("UPDATE identity.session SET revoked_at=now() WHERE digest=$1 AND revoked_at IS NULL").bind(old.digest()).execute(&mut *tx).await?;
        }
        let token = Token::generate()?;
        sqlx::query("INSERT INTO identity.session(digest,account_id,passkey_id) VALUES ($1,$2,$3)")
            .bind(token.digest())
            .bind(account)
            .bind(key_id)
            .execute(&mut *tx)
            .await?;
        event(&mut tx, account, "login").await?;
        tx.commit().await?;
        Ok(token)
    }

    pub async fn require_recent(&self, token: &Token) -> Result<AccountId> {
        let mut tx = self.pool.begin().await?;
        let (account, _) = self.fresh_account(&mut tx, &token.digest()).await?;
        tx.commit().await?;
        account.try_into().map_err(|_| Error::Unavailable)
    }

    /// Background delivery must not extend an otherwise idle session.
    pub async fn check_session(&self, token: &Token) -> Result<AccountId> {
        let account=sqlx::query_scalar::<_,Uuid>("SELECT s.account_id FROM identity.session s
            JOIN identity.account a ON a.id=s.account_id JOIN identity.passkey k ON k.id=s.passkey_id
            WHERE s.digest=$1 AND a.state='active' AND k.rp_id=$2 AND k.revoked_at IS NULL AND s.revoked_at IS NULL
            AND s.expires_at>clock_timestamp() AND s.last_used_at>clock_timestamp()-interval '30 minutes'")
            .bind(token.digest()).bind(self.verifier.rp_id()).fetch_optional(&self.pool).await?.ok_or(Error::Denied)?;
        account.try_into().map_err(|_| Error::Unavailable)
    }

    pub async fn authenticate(&self, token: &Token) -> Result<AccountId> {
        let account=sqlx::query_scalar::<_,Uuid>("UPDATE identity.session s SET last_used_at=clock_timestamp()
            FROM identity.account a, identity.passkey k WHERE s.digest=$1 AND a.id=s.account_id AND a.state='active'
            AND k.id=s.passkey_id AND k.rp_id=$2 AND k.revoked_at IS NULL AND s.revoked_at IS NULL
            AND s.expires_at>clock_timestamp() AND s.last_used_at>clock_timestamp()-interval '30 minutes' RETURNING s.account_id")
            .bind(token.digest()).bind(self.verifier.rp_id()).fetch_optional(&self.pool).await?.ok_or(Error::Denied)?;
        account.try_into().map_err(|_| Error::Unavailable)
    }

    pub async fn active_sessions(&self, token: &Token) -> Result<Vec<serde_json::Value>> {
        let mut tx = self.pool.begin().await?;
        let proof = token.digest();
        let (account, _) = self.fresh_account(&mut tx, &proof).await?;
        let rows=sqlx::query_scalar("SELECT jsonb_build_object('id',s.management_id,'current',s.digest=$2,'passkey_id',s.passkey_id,
            'issued_at',s.issued_at,'last_used_at',s.last_used_at,'expires_at',s.expires_at)
            FROM identity.session s JOIN identity.passkey k ON k.id=s.passkey_id AND k.account_id=s.account_id
            WHERE s.account_id=$1 AND k.rp_id=$3 AND k.revoked_at IS NULL AND s.revoked_at IS NULL
            AND s.expires_at>clock_timestamp() AND s.last_used_at>clock_timestamp()-interval '30 minutes'
            ORDER BY (s.digest=$2) DESC,s.last_used_at DESC,s.management_id LIMIT 100")
            .bind(account).bind(proof).bind(self.verifier.rp_id()).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(rows)
    }
    pub async fn revoke_session(&self, token: &Token, target: Uuid) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        let proof = token.digest();
        let (account, _) = self.fresh_account(&mut tx, &proof).await?;
        let updated=sqlx::query("UPDATE identity.session s SET revoked_at=clock_timestamp() FROM identity.passkey k
            WHERE s.management_id=$1 AND s.account_id=$2 AND s.digest<>$3 AND k.rp_id=$4 AND k.id=s.passkey_id
            AND k.revoked_at IS NULL AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
            AND s.last_used_at>clock_timestamp()-interval '30 minutes'")
            .bind(target).bind(account).bind(proof).bind(self.verifier.rp_id()).execute(&mut *tx).await?;
        if updated.rows_affected() != 1 {
            return Err(Error::Denied);
        }
        event(&mut tx, account, "session_revoked").await?;
        tx.commit().await?;
        Ok(())
    }
    pub async fn recent_events(&self, token: &Token) -> Result<Vec<serde_json::Value>> {
        let mut tx = self.pool.begin().await?;
        let proof = token.digest();
        self.fresh_account(&mut tx, &proof).await?;
        let events = sqlx::query_scalar("SELECT * FROM identity.recent_events($1,$2)")
            .bind(proof)
            .bind(self.verifier.rp_id())
            .fetch_all(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(events)
    }

    pub async fn list_keys(&self, token: &Token) -> Result<Vec<Uuid>> {
        let account = self.authenticate(token).await?;
        Ok(sqlx::query_scalar("SELECT id FROM identity.passkey WHERE account_id=$1 AND rp_id=$2 AND revoked_at IS NULL ORDER BY id")
            .bind(Uuid::from(account)).bind(self.verifier.rp_id()).fetch_all(&self.pool).await?)
    }

    pub async fn revoke_key(&self, token: &Token, id: Uuid) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        let (account, _) = self.fresh_account(&mut tx, &token.digest()).await?;
        let ids = self.active_keys_for_update(&mut tx, account).await?;
        if !ids.contains(&id) {
            return Err(Error::Denied);
        }
        if ids.len() == 1 {
            return Err(Error::LastKey);
        }
        sqlx::query("UPDATE identity.passkey SET revoked_at=now() WHERE id=$1 AND account_id=$2")
            .bind(id)
            .bind(account)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE identity.session SET revoked_at=now() WHERE account_id=$1 AND passkey_id=$2 AND revoked_at IS NULL").bind(account).bind(id).execute(&mut *tx).await?;
        event(&mut tx, account, "key_revoked").await?;
        tx.commit().await?;
        Ok(())
    }

    async fn active_keys_for_update(&self, tx: &mut Tx<'_>, account: Uuid) -> Result<Vec<Uuid>> {
        Ok(sqlx::query_scalar("SELECT id FROM identity.passkey WHERE account_id=$1 AND rp_id=$2 AND revoked_at IS NULL FOR UPDATE")
            .bind(account).bind(self.verifier.rp_id()).fetch_all(&mut **tx).await?)
    }

    pub async fn logout(&self, token: &Token, all: bool) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        let hash = token.digest();
        let account = if all {
            let (id, _) = self.fresh_account(&mut tx, &hash).await?;
            sqlx::query("UPDATE identity.session SET revoked_at=now() WHERE account_id=$1 AND revoked_at IS NULL").bind(id).execute(&mut *tx).await?;
            id
        } else {
            sqlx::query_scalar("UPDATE identity.session SET revoked_at=now() WHERE digest=$1 AND revoked_at IS NULL RETURNING account_id").bind(hash).fetch_optional(&mut *tx).await?.ok_or(Error::Denied)?
        };
        event(&mut tx, account, if all { "logout_all" } else { "logout" }).await?;
        tx.commit().await?;
        Ok(())
    }
}

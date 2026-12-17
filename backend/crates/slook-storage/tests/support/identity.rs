use super::{migrations, pool};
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
use slook_auth::{CreationChallengeResponse, PasskeyVerifier, RegisterPublicKeyCredential};
use slook_storage::{
    bootstrap,
    identity::{Authorization, Error, IdentityStore, Token},
};
use sqlx::postgres::{PgConnectOptions, PgPoolOptions, PgSslMode};
use url::Url;

const ORIGIN: &str = "https://login.example.com";

async fn invited_passkey(
    store: &IdentityStore,
    admin: &slook_storage::messaging::Workspace<'_>,
    app: &sqlx::PgPool,
    key: slook_domain::ids::WorkspaceKey,
) {
    let (principal, code) = admin.invite("New guest", true).await.unwrap();
    assert!(store.authenticate(&code).await.is_err());
    let (options, pending) = store
        .start_enrollment(Authorization::FirstKey(&code), "Nora Petit")
        .await
        .unwrap();
    let mut guest = device();
    // The authenticator lists the passkey under this name, never used to sign in.
    assert_eq!(options.public_key.user.name, "Nora Petit");
    store
        .finish_enrollment(pending, &register(&mut guest, options).await)
        .await
        .unwrap();
    assert!(
        store
            .start_enrollment(Authorization::FirstKey(&code), "Synthetic")
            .await
            .is_err()
    );
    let token = login(store, &mut guest, None).await.unwrap();
    let account = store.authenticate(&token).await.unwrap();
    let invited = slook_storage::messaging::Workspace::new(app, account, key);
    assert!(invited.members().await.is_err());
    admin.approve(principal, account.into()).await.unwrap();
    assert_eq!(invited.members().await.unwrap().len(), 1);
    admin.revoke(principal).await.unwrap();
    assert!(invited.members().await.is_err());
}
struct User;
#[async_trait::async_trait]
impl UserValidationMethod for User {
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
type Device = Client<Option<Passkey>, User, RustCryptoBackend, public_suffix::PublicSuffixList, ()>;
fn device() -> Device {
    Client::new(Authenticator::new(
        Aaguid::new_empty(),
        None::<Passkey>,
        User,
        RustCryptoBackend,
    ))
}
async fn register(
    client: &mut Device,
    options: CreationChallengeResponse,
) -> RegisterPublicKeyCredential {
    let r = client
        .register(
            &Url::parse(ORIGIN).unwrap(),
            serde_json::from_value(serde_json::to_value(options).unwrap()).unwrap(),
            DefaultClientData,
        )
        .await
        .unwrap();
    serde_json::from_value(json!({"id":r.id,"rawId":B64.encode(&r.raw_id[..]),"type":"public-key","response":{
        "attestationObject":B64.encode(&r.response.attestation_object[..]),"clientDataJSON":B64.encode(&r.response.client_data_json[..])}})).unwrap()
}
async fn login(
    store: &IdentityStore,
    client: &mut Device,
    previous: Option<&Token>,
) -> Result<Token, Error> {
    let (options, pending) = store.start_login().unwrap();
    let r = client
        .authenticate(
            &Url::parse(ORIGIN).unwrap(),
            serde_json::from_value(serde_json::to_value(options).unwrap()).unwrap(),
            DefaultClientData,
        )
        .await
        .unwrap();
    let assertion=serde_json::from_value(json!({"id":r.id,"rawId":B64.encode(&r.raw_id[..]),"type":"public-key","response":{
        "authenticatorData":B64.encode(&r.response.authenticator_data[..]),"clientDataJSON":B64.encode(&r.response.client_data_json[..]),"signature":B64.encode(&r.response.signature[..]),"userHandle":B64.encode(&r.response.user_handle.as_ref().unwrap()[..])}})).unwrap();
    store.finish_login(pending, &assertion, previous).await
}

#[tokio::test]
#[ignore = "sh backend/test-postgres.sh"]
async fn registration_login_rotation_and_revocation() {
    let db = "slook_auth_test";
    let owner = pool(db, true).await;
    migrations().await.run(&owner).await.unwrap();
    let app = pool(db, false).await;
    let options = PgConnectOptions::new_without_pgpass()
        .host("db-test")
        .port(5432)
        .database(db)
        .username("slook_identity")
        .password("test-identity")
        .ssl_mode(PgSslMode::Disable);
    let identity = PgPoolOptions::new()
        .max_connections(3)
        .connect_with(options)
        .await
        .unwrap();
    assert!(
        sqlx::query("SELECT digest FROM identity.session")
            .execute(&app)
            .await
            .is_err()
    );
    assert!(
        sqlx::query("SELECT * FROM slook.organization")
            .execute(&identity)
            .await
            .is_err()
    );
    let store = IdentityStore::new(identity, PasskeyVerifier::new(ORIGIN).unwrap());
    let setup = bootstrap::initialize(&owner, "Demo", "Owner")
        .await
        .unwrap();
    assert!(matches!(
        bootstrap::initialize(&owner, "Second", "Owner").await,
        Err(Error::Denied)
    ));
    assert_eq!(
        store.authenticate(&setup.enrollment).await,
        Err(Error::Denied)
    );
    let mut device_a = device();
    let mut device_b = device();
    let (options, first) = store
        .start_enrollment(Authorization::FirstKey(&setup.enrollment), "Synthetic")
        .await
        .unwrap();
    let (other_options, other) = store
        .start_enrollment(Authorization::FirstKey(&setup.enrollment), "Synthetic")
        .await
        .unwrap();
    let first_id = store
        .finish_enrollment(first, &register(&mut device_a, options).await)
        .await
        .unwrap();
    assert_eq!(
        store
            .finish_enrollment(other, &register(&mut device(), other_options).await)
            .await,
        Err(Error::Denied)
    );
    let session = login(&store, &mut device_a, None).await.unwrap();
    let account = store.authenticate(&session).await.unwrap();
    let key = slook_domain::ids::WorkspaceKey {
        org: setup.organization.try_into().unwrap(),
        id: setup.workspace.try_into().unwrap(),
    };
    assert_eq!(
        slook_storage::workspace_name(&app, account, key)
            .await
            .unwrap()
            .as_deref(),
        Some("Demo")
    );
    let (principal, code) = bootstrap::provision(&owner, key, "New member")
        .await
        .unwrap();
    let (options, pending) = store
        .start_enrollment(Authorization::FirstKey(&code), "Synthetic")
        .await
        .unwrap();
    let mut guest = device();
    store
        .finish_enrollment(pending, &register(&mut guest, options).await)
        .await
        .unwrap();
    let guest_token = login(&store, &mut guest, None).await.unwrap();
    let guest_id = store.authenticate(&guest_token).await.unwrap();
    let member = slook_storage::messaging::Workspace::new(&app, guest_id, key);
    let admin = slook_storage::messaging::Workspace::new(&app, account, key);
    assert!(member.members().await.is_err());
    assert_eq!(admin.members().await.unwrap().len(), 1);
    assert!(admin.approve(principal, account.into()).await.is_err());
    admin.approve(principal, guest_id.into()).await.unwrap();
    assert_eq!(member.members().await.unwrap().len(), 2);
    assert!(member.create_workspace("Denied").await.is_err());
    let destination = admin.create_workspace("Research").await.unwrap();
    let second = slook_domain::ids::WorkspaceKey {
        org: key.org,
        id: destination.try_into().unwrap(),
    };
    let owner_view = slook_storage::messaging::Workspace::new(&app, account, second);
    let guest_view = slook_storage::messaging::Workspace::new(&app, guest_id, second);
    let private = owner_view.create("Private", true).await.unwrap();
    owner_view.create("Public", false).await.unwrap();
    assert_eq!(
        slook_storage::workspaces(&app, guest_id, key.org)
            .await
            .unwrap()
            .len(),
        1
    );
    assert!(guest_view.channels().await.is_err());
    admin.share_workspace(destination, principal).await.unwrap();
    assert_eq!(
        slook_storage::workspaces(&app, guest_id, key.org)
            .await
            .unwrap()
            .len(),
        2
    );
    assert_eq!(guest_view.channels().await.unwrap().len(), 1);
    owner_view
        .channel_member(private, principal, true)
        .await
        .unwrap();
    assert_eq!(guest_view.channels().await.unwrap().len(), 2);
    owner_view.revoke(principal).await.unwrap();
    assert!(guest_view.channels().await.is_err());
    admin.share_workspace(destination, principal).await.unwrap();
    assert_eq!(guest_view.channels().await.unwrap().len(), 1);
    assert!(member.revoke(principal).await.is_err());
    admin.revoke(principal).await.unwrap();
    assert_eq!(guest_view.channels().await.unwrap().len(), 1);
    assert!(admin.share_workspace(destination, principal).await.is_err());
    assert!(member.members().await.is_err());
    assert_eq!(store.authenticate(&guest_token).await, Ok(guest_id));
    Box::pin(invited_passkey(&store, &admin, &app, key)).await;
    let rotated = login(&store, &mut device_a, Some(&session)).await.unwrap();
    assert_eq!(store.authenticate(&session).await, Err(Error::Denied));
    assert_eq!(
        store.revoke_key(&rotated, first_id).await,
        Err(Error::LastKey)
    );
    let (options, extra) = store
        .start_enrollment(Authorization::RecentSession(&rotated), "Synthetic")
        .await
        .unwrap();
    let second_id = store
        .finish_enrollment(extra, &register(&mut device_b, options).await)
        .await
        .unwrap();
    let session_b = login(&store, &mut device_b, None).await.unwrap();
    let temporary = login(&store, &mut device_b, None).await.unwrap();
    let sessions = store.active_sessions(&temporary).await.unwrap();
    assert_eq!(sessions.len(), 3);
    assert_eq!(sessions[0]["current"], true);
    assert!(sessions[0].get("digest").is_none());
    let handle = serde_json::from_value(sessions[0]["id"].clone()).unwrap();
    assert_eq!(
        store.revoke_session(&temporary, handle).await,
        Err(Error::Denied)
    );
    assert_eq!(
        store.revoke_session(&guest_token, handle).await,
        Err(Error::Denied)
    );
    store.revoke_session(&session_b, handle).await.unwrap();
    assert_eq!(store.check_session(&temporary).await, Err(Error::Denied));
    assert_eq!(store.recent_events(&temporary).await, Err(Error::Denied));
    assert_eq!(store.active_sessions(&session_b).await.unwrap().len(), 2);
    assert_eq!(
        store.recent_events(&session_b).await.unwrap()[0]["kind"],
        "session_revoked"
    );
    assert!(
        store
            .recent_events(&guest_token)
            .await
            .unwrap()
            .iter()
            .all(|e| e["kind"] != "session_revoked")
    );
    store.revoke_key(&session_b, first_id).await.unwrap();
    assert_eq!(store.list_keys(&session_b).await.unwrap(), vec![second_id]);
    assert_eq!(store.authenticate(&rotated).await, Err(Error::Denied));
    assert!(matches!(
        login(&store, &mut device_a, None).await,
        Err(Error::Denied)
    ));
    let another = login(&store, &mut device_b, None).await.unwrap();
    store.logout(&another, true).await.unwrap();
    assert_eq!(store.authenticate(&session_b).await, Err(Error::Denied));
    assert_eq!(store.authenticate(&another).await, Err(Error::Denied));
    let stale = login(&store, &mut device_b, None).await.unwrap();
    sqlx::query("UPDATE identity.session SET issued_at=now()-interval '6 minutes' WHERE digest=$1")
        .bind(stale.digest())
        .execute(&owner)
        .await
        .unwrap();
    assert_eq!(
        store.active_sessions(&stale).await,
        Err(Error::Reauthenticate)
    );
    assert_eq!(
        store.recent_events(&stale).await,
        Err(Error::Reauthenticate)
    );
    assert!(matches!(
        store
            .start_enrollment(Authorization::RecentSession(&stale), "Synthetic")
            .await,
        Err(Error::Reauthenticate)
    ));
    sqlx::query(
        "UPDATE identity.session SET last_used_at=now()-interval '31 minutes' WHERE digest=$1",
    )
    .bind(stale.digest())
    .execute(&owner)
    .await
    .unwrap();
    assert_eq!(store.authenticate(&stale).await, Err(Error::Denied));
    assert_eq!(store.active_sessions(&stale).await, Err(Error::Denied));
    let active = login(&store, &mut device_b, None).await.unwrap();
    sqlx::query("UPDATE identity.account SET state='disabled'")
        .execute(&owner)
        .await
        .unwrap();
    sqlx::query("UPDATE identity.account SET state='active'")
        .execute(&owner)
        .await
        .unwrap();
    assert_eq!(store.authenticate(&active).await, Err(Error::Denied));
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM identity.security_event WHERE kind='key_added' AND account_id=(SELECT account_id FROM identity.passkey WHERE id=$1)"
        )
        .bind(first_id)
        .fetch_one(&owner)
        .await
        .unwrap(),
        2
    );
}

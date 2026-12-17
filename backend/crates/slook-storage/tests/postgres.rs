//! These tests only run in a new compose.test.yaml project. Do not accept a
//! DATABASE_URL from the host: this suite provisions and modifies test policies.
use slook_domain::ids::{AccountId, WorkspaceKey};
use slook_storage::workspace_name;
use sqlx::{
    PgPool,
    migrate::Migrator,
    postgres::{PgConnectOptions, PgPoolOptions, PgSslMode},
};
use std::path::Path;
use uuid::Uuid;

#[path = "support/identity.rs"]
mod identity;
#[path = "support/messaging.rs"]
mod messaging;

const A: Uuid = key(1);
const B: Uuid = key(2);
const HUMAN: Uuid = key(3);
const WORKSPACE: Uuid = key(4);
const ACTOR: Uuid = key(5);
const OTHER: Uuid = key(6);

const fn key(n: u128) -> Uuid {
    Uuid::from_u128(0x018f1234_5678_7000_8000_000000000000 | n)
}

async fn pool(database: &str, owner: bool) -> PgPool {
    let (user, password) = if owner {
        ("slook_migrator", "test-owner")
    } else {
        ("slook_app", "test-reader")
    };
    let options = PgConnectOptions::new_without_pgpass()
        .host("db-test")
        .port(5432)
        .database(database)
        .username(user)
        .password(password)
        .ssl_mode(PgSslMode::Disable);
    PgPoolOptions::new()
        .max_connections(1)
        .connect_with(options)
        .await
        .unwrap()
}

async fn migrations() -> Migrator {
    Migrator::new(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../migrations"))
        .await
        .unwrap()
}

async fn scope(pool: &PgPool, org: Uuid, account: Uuid) -> sqlx::Transaction<'_, sqlx::Postgres> {
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("SELECT set_config('slook.org_id',$1,true),set_config('slook.account_id',$2,true)")
        .bind(org.to_string())
        .bind(account.to_string())
        .execute(&mut *tx)
        .await
        .unwrap();
    tx
}

async fn seed(owner: &PgPool) {
    sqlx::query("INSERT INTO identity.account(id,state) VALUES ($1,'active'),($2,'active')")
        .bind(HUMAN)
        .bind(OTHER)
        .execute(owner)
        .await
        .unwrap();
    // Same user, actor ID and workspace ID in both organizations. Only org_id differs.
    for (org, name) in [(A, "One"), (B, "Two")] {
        let mut tx = scope(owner, org, HUMAN).await;
        sqlx::query("INSERT INTO slook.organization(org_id,name,state,default_workspace_id) VALUES ($1,$2,'active',$3)")
            .bind(org).bind(name).bind(WORKSPACE).execute(&mut *tx).await.unwrap();
        sqlx::query(
            "INSERT INTO slook.workspace(org_id,id,name) VALUES ($1,$2,$3),($1,$4,'unjoined')",
        )
        .bind(org)
        .bind(WORKSPACE)
        .bind(name)
        .bind(key(7))
        .execute(&mut *tx)
        .await
        .unwrap();
        sqlx::query("INSERT INTO slook.principal(org_id,id,kind,state,account_id,org_role) VALUES ($1,$2,'human','active',$3,'owner')")
            .bind(org).bind(ACTOR).bind(HUMAN).execute(&mut *tx).await.unwrap();
        sqlx::query("INSERT INTO slook.workspace_membership VALUES ($1,$2,$3,'active')")
            .bind(org)
            .bind(WORKSPACE)
            .bind(ACTOR)
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
    }
}

fn assert_sqlstate(err: sqlx::Error, expected: &str) {
    assert_eq!(
        err.as_database_error().and_then(|e| e.code()).as_deref(),
        Some(expected),
        "{err}"
    );
}

async fn check_read(
    pool: &PgPool,
    account: Uuid,
    org: Uuid,
    workspace: Uuid,
    expected: Option<&str>,
) {
    let account = AccountId::try_from(account).unwrap();
    let key = WorkspaceKey {
        org: org.try_into().unwrap(),
        id: workspace.try_into().unwrap(),
    };
    assert_eq!(
        workspace_name(pool, account, key).await.unwrap().as_deref(),
        expected
    );
}

async fn schema_violations(db: &PgPool) -> Vec<String> {
    sqlx::query_scalar(include_str!("support/schema.sql"))
        .fetch_all(db)
        .await
        .unwrap()
}

async fn assert_cleared(app: &PgPool, pid: i32) {
    let cleared: (i32, i64, i64) = sqlx::query_as(
        "SELECT pg_backend_pid(), (SELECT count(*) FROM slook.workspace),
                (SELECT count(id) FROM identity.account)",
    )
    .fetch_one(app)
    .await
    .unwrap();
    assert_eq!(cleared, (pid, 0, 0));
}

#[tokio::test]
#[ignore = "sh backend/test-postgres.sh"]
async fn fresh_install_and_human_access() {
    let owner = pool("slook_fresh", true).await;
    let migrator = migrations().await;
    migrator.run(&owner).await.unwrap();
    migrator.run(&owner).await.unwrap();
    seed(&owner).await;
    let app = pool("slook_fresh", false).await;
    assert_eq!(schema_violations(&app).await, Vec::<String>::new());
    let safe: bool = sqlx::query_scalar(
        "SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
         AND NOT pg_has_role(current_user,'slook_migrator','MEMBER')
         FROM pg_roles WHERE rolname=current_user",
    )
    .fetch_one(&app)
    .await
    .unwrap();
    assert!(safe);
    let forced: bool = sqlx::query_scalar(
        "SELECT bool_and(relrowsecurity AND relforcerowsecurity AND relowner <> current_user::regrole)
         FROM pg_class WHERE relnamespace='slook'::regnamespace AND relkind='r'",
    ).fetch_one(&app).await.unwrap();
    assert!(forced);
    // FORCE applies to the actual table owner too.
    for db in [&owner, &app] {
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM slook.workspace")
            .fetch_one(db)
            .await
            .unwrap();
        assert_eq!(count, 0);
    }
    let pid: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
        .fetch_one(&app)
        .await
        .unwrap();
    check_read(&app, HUMAN, A, WORKSPACE, Some("One")).await;
    assert_cleared(&app, pid).await;
    check_read(&app, HUMAN, B, WORKSPACE, Some("Two")).await;
    check_read(&app, OTHER, A, WORKSPACE, None).await;
    check_read(&app, HUMAN, A, key(7), None).await;
    check_read(&app, HUMAN, A, key(8), None).await;
    let mut tx = scope(&app, A, HUMAN).await;
    // No application WHERE clause: isolation must be enforced by PostgreSQL.
    let visible: Vec<String> = sqlx::query_scalar("SELECT name FROM slook.workspace")
        .fetch_all(&mut *tx)
        .await
        .unwrap();
    assert_eq!(visible, ["One"]);
    let forbidden = sqlx::query("UPDATE slook.workspace SET name='no'")
        .execute(&mut *tx)
        .await
        .unwrap_err();
    assert_sqlstate(forbidden, "42501");
    tx.rollback().await.unwrap();
    assert_cleared(&app, pid).await;

    // Exercise RLS alone as well as the adapter: no account, wrong account,
    // suspended organization and suspended human all make the workspace invisible.
    let mut tx = app.begin().await.unwrap();
    sqlx::query("SELECT set_config('slook.org_id',$1,true)")
        .bind(A.to_string())
        .execute(&mut *tx)
        .await
        .unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM slook.workspace")
            .fetch_one(&mut *tx)
            .await
            .unwrap(),
        0
    );
    tx.rollback().await.unwrap();
    let mut tx = scope(&app, A, OTHER).await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM slook.workspace")
            .fetch_one(&mut *tx)
            .await
            .unwrap(),
        0
    );
    tx.rollback().await.unwrap();
    for (org_state, principal_state, expected) in [
        ("suspended", "active", None),
        ("active", "suspended", None),
        ("active", "active", Some("One")),
    ] {
        let mut tx = scope(&owner, A, HUMAN).await;
        sqlx::query("UPDATE slook.organization SET state=$1")
            .bind(org_state)
            .execute(&mut *tx)
            .await
            .unwrap();
        sqlx::query("UPDATE slook.principal SET state=$1")
            .bind(principal_state)
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
        check_read(&app, HUMAN, A, WORKSPACE, expected).await;
        let mut tx = scope(&app, A, HUMAN).await;
        let visible: Option<String> = sqlx::query_scalar("SELECT name FROM slook.workspace")
            .fetch_optional(&mut *tx)
            .await
            .unwrap();
        assert_eq!(visible.as_deref(), expected);
        tx.rollback().await.unwrap();
    }

    let mut tx = scope(&owner, A, HUMAN).await;
    sqlx::query("UPDATE slook.workspace_membership SET state='revoked'")
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    check_read(&app, HUMAN, A, WORKSPACE, None).await;
    check_read(&app, HUMAN, B, WORKSPACE, Some("Two")).await;
    // Revoked in A: the remaining link reveals nothing about A.
    let mine = slook_storage::account_workspaces(&app, HUMAN.try_into().unwrap())
        .await
        .unwrap();
    assert_eq!(mine.len(), 1);
    assert_eq!(mine[0]["org_id"], B.to_string());
    // Without a context, the routing table is empty for the application role.
    let links: i64 = sqlx::query_scalar("SELECT count(*) FROM identity.account_organization")
        .fetch_one(&app)
        .await
        .unwrap();
    assert_eq!(links, 0);
    sqlx::query("UPDATE identity.account SET state='disabled' WHERE id=$1")
        .bind(HUMAN)
        .execute(&owner)
        .await
        .unwrap();
    check_read(&app, HUMAN, B, WORKSPACE, None).await;
}

#[tokio::test]
#[ignore = "sh backend/test-postgres.sh"]
async fn upgrade_preserves_accounts_and_restrictive_policies_survive_extra_grants() {
    let owner = pool("slook_upgrade", true).await;
    let migrator = migrations().await;
    migrator.run_to(25, &owner).await.unwrap();
    sqlx::query("INSERT INTO identity.account(id,state) VALUES ($1,'active')")
        .bind(key(9))
        .execute(&owner)
        .await
        .unwrap();
    // A member from before the upgrade: their organizations must be found again.
    let mut tx = scope(&owner, key(90), key(9)).await;
    sqlx::query("INSERT INTO slook.organization(org_id,name,state,default_workspace_id) VALUES($1,'Before','active',$2)")
        .bind(key(90)).bind(key(91)).execute(&mut *tx).await.unwrap();
    sqlx::query("INSERT INTO slook.workspace(org_id,id,name) VALUES($1,$2,'Before')")
        .bind(key(90))
        .bind(key(91))
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("INSERT INTO slook.principal(org_id,id,kind,state,account_id,org_role) VALUES($1,$2,'human','active',$3,'owner')")
        .bind(key(90)).bind(key(92)).bind(key(9)).execute(&mut *tx).await.unwrap();
    sqlx::query("INSERT INTO slook.workspace_membership VALUES($1,$2,$3,'active')")
        .bind(key(90))
        .bind(key(91))
        .bind(key(92))
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    migrator.run(&owner).await.unwrap();
    let reader = pool("slook_upgrade", false).await;
    let mine =
        |account: Uuid| slook_storage::account_workspaces(&reader, account.try_into().unwrap());
    let found = mine(key(9)).await.unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0]["org_id"], key(90).to_string());
    assert!(mine(HUMAN).await.unwrap().is_empty());
    let retained: Uuid = sqlx::query_scalar("SELECT id FROM identity.account")
        .fetch_one(&owner)
        .await
        .unwrap();
    assert_eq!(retained, key(9));
    seed(&owner).await;
    let app = pool("slook_upgrade", false).await;
    assert_eq!(schema_violations(&app).await, Vec::<String>::new());
    // Only on this disposable database: grant writes and an overly permissive
    // policy so a denial cannot be a false positive caused by absent privileges.
    sqlx::raw_sql(
        "GRANT INSERT, UPDATE ON slook.workspace TO slook_app;
        CREATE POLICY test_allow ON slook.workspace TO slook_app USING (true) WITH CHECK (true);",
    )
    .execute(&owner)
    .await
    .unwrap();
    assert_eq!(schema_violations(&app).await, ["table: workspace"]);
    let no_context = sqlx::query("INSERT INTO slook.workspace VALUES ($1,$2,'no')")
        .bind(A)
        .bind(key(10))
        .execute(&app)
        .await
        .unwrap_err();
    assert_sqlstate(no_context, "42501");
    let mut tx = scope(&app, A, HUMAN).await;
    sqlx::query("INSERT INTO slook.workspace VALUES ($1,$2,'yes')")
        .bind(A)
        .bind(key(10))
        .execute(&mut *tx)
        .await
        .unwrap();
    let updated = sqlx::query("UPDATE slook.workspace SET name='no' WHERE org_id=$1")
        .bind(B)
        .execute(&mut *tx)
        .await
        .unwrap();
    assert_eq!(updated.rows_affected(), 0);
    let moved = sqlx::query("UPDATE slook.workspace SET org_id=$1 WHERE id=$2")
        .bind(B)
        .bind(key(10))
        .execute(&mut *tx)
        .await
        .unwrap_err();
    assert_sqlstate(moved, "42501");
    tx.rollback().await.unwrap();
    let mut tx = scope(&app, A, HUMAN).await;
    let cross = sqlx::query("INSERT INTO slook.workspace VALUES ($1,$2,'no')")
        .bind(B)
        .bind(key(10))
        .execute(&mut *tx)
        .await
        .unwrap_err();
    assert_sqlstate(cross, "42501");
    tx.rollback().await.unwrap();

    // A real principal in B cannot satisfy a foreign key in A.
    let mut tx = scope(&owner, B, HUMAN).await;
    sqlx::query("INSERT INTO slook.principal(org_id,id,kind,state,org_role) VALUES ($1,$2,'human','historical','member')")
        .bind(B).bind(key(11)).execute(&mut *tx).await.unwrap();
    tx.commit().await.unwrap();
    let mut tx = scope(&owner, A, HUMAN).await;
    let invalid = sqlx::query("INSERT INTO slook.workspace_membership VALUES ($1,$2,$3,'active')")
        .bind(A)
        .bind(WORKSPACE)
        .bind(key(11))
        .execute(&mut *tx)
        .await
        .unwrap_err();
    assert_sqlstate(invalid, "23503");
}

//! PostgreSQL adapter. Session verification is an application prerequisite.
//! Only pass an account ID obtained from an authenticated session.

pub mod bootstrap;
pub mod identity;
pub mod messaging;

use slook_domain::ids::{AccountId, OrganizationId, WorkspaceKey};
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

// Keep the transaction private. The requested organization narrows RLS; it is
// NOT an authorization decision. Bind the account separately and require both
// current relationships in the query that reads the data.
async fn begin_scope(
    pool: &PgPool,
    account: AccountId,
    workspace: WorkspaceKey,
) -> Result<Transaction<'_, Postgres>, sqlx::Error> {
    begin_organization(pool, account, workspace.org).await
}

async fn begin_organization(
    pool: &PgPool,
    account: AccountId,
    org: OrganizationId,
) -> Result<Transaction<'_, Postgres>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query(
        "SELECT set_config('slook.org_id', $1::uuid::text, true),
                set_config('slook.account_id', $2::uuid::text, true)",
    )
    .bind(Uuid::from(org))
    .bind(Uuid::from(account))
    .execute(&mut *tx)
    .await?;
    Ok(tx)
}

/// Every workspace this account can open, whatever the organization. The link table
/// only says where to look: each organization answers under its own context.
pub async fn account_workspaces(
    pool: &PgPool,
    account: AccountId,
) -> Result<Vec<serde_json::Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT set_config('slook.account_id',$1::uuid::text,true)")
        .bind(Uuid::from(account))
        .execute(&mut *tx)
        .await?;
    let orgs: Vec<Uuid> = sqlx::query_scalar(
        "SELECT org_id FROM identity.account_organization WHERE account_id=$1 ORDER BY org_id LIMIT 50",
    )
    .bind(Uuid::from(account))
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    let mut found = Vec::new();
    for id in orgs {
        let Ok(org) = OrganizationId::try_from(id) else {
            continue;
        };
        let mut tx = begin_organization(pool, account, org).await?;
        let name: Option<String> =
            sqlx::query_scalar("SELECT name FROM slook.organization WHERE org_id=$1")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await?;
        tx.commit().await?;
        for mut workspace in workspaces(pool, account, org).await? {
            workspace["org_id"] = id.to_string().into();
            workspace["org_name"] = name.clone().unwrap_or_default().into();
            found.push(workspace);
        }
    }
    Ok(found)
}

pub async fn workspaces(
    pool: &PgPool,
    account: AccountId,
    org: OrganizationId,
) -> Result<Vec<serde_json::Value>, sqlx::Error> {
    let mut tx = begin_organization(pool, account, org).await?;
    let rows=sqlx::query_scalar("SELECT jsonb_build_object('id',id,'name',name) FROM slook.workspace WHERE org_id=$1 ORDER BY id")
        .bind(Uuid::from(org)).fetch_all(&mut *tx).await?;
    tx.commit().await?;
    Ok(rows)
}

/// Absent, suspended, and inaccessible workspaces have the same outcome.
/// No administrator shortcut. This result is not a reusable permission.
pub async fn workspace_name(
    pool: &PgPool,
    account: AccountId,
    workspace: WorkspaceKey,
) -> Result<Option<String>, sqlx::Error> {
    let mut tx = begin_scope(pool, account, workspace).await?;
    let name = sqlx::query_scalar::<_, String>(
        "SELECT w.name
           FROM slook.workspace w
           JOIN slook.organization o USING (org_id)
           JOIN slook.workspace_membership m
             ON (m.org_id, m.workspace_id) = (w.org_id, w.id)
           JOIN slook.principal p
             ON (p.org_id, p.id) = (m.org_id, m.principal_id)
           JOIN identity.account a ON a.id = p.account_id
          WHERE w.org_id = $1 AND w.id = $2 AND a.id = $3
            AND a.state = 'active' AND o.state = 'active'
            AND p.kind = 'human' AND p.state = 'active' AND m.state = 'active'",
    )
    .bind(Uuid::from(workspace.org))
    .bind(Uuid::from(workspace.id))
    .bind(Uuid::from(account))
    .fetch_optional(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(name)
}

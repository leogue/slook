//! Local operator-only bootstrap. Do not mount this command on an HTTP route.
use crate::identity::{Error, Token};
use sqlx::PgPool;
use uuid::Uuid;

pub struct FirstOwner {
    pub organization: Uuid,
    pub workspace: Uuid,
    pub enrollment: Token,
}

/// Stage a new human. The enrollment token alone never makes them an active member.
pub async fn provision(
    owner: &PgPool,
    workspace: slook_domain::ids::WorkspaceKey,
    name: &str,
) -> Result<(Uuid, Token), Error> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 100 || name.chars().any(char::is_control) {
        return Err(Error::Denied);
    }
    let mut tx = owner.begin().await?;
    let org = Uuid::from(workspace.org);
    let ws = Uuid::from(workspace.id);
    let principal = Uuid::now_v7();
    let account = Uuid::now_v7();
    let token = Token::generate()?;
    sqlx::query("SELECT set_config('slook.org_id',$1,true)")
        .bind(org.to_string())
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO identity.account(id,state) VALUES($1,'active')")
        .bind(account)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO identity.enrollment(digest,account_id) VALUES($1,$2)")
        .bind(token.digest())
        .bind(account)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO slook.principal(org_id,id,kind,state,account_id,org_role,display_name) VALUES($1,$2,'human','pending',$3,'member',$4)")
        .bind(org).bind(principal).bind(account).bind(name).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO slook.workspace_membership(org_id,workspace_id,principal_id,state) VALUES($1,$2,$3,'active')")
        .bind(org).bind(ws).bind(principal).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok((principal, token))
}

/// Initialize an empty installation once, using a migration connection. The
/// enrollment secret authorizes only the first public key, not a session.
pub async fn initialize(owner: &PgPool, name: &str, owner_name: &str) -> Result<FirstOwner, Error> {
    let owner_name = owner_name.trim();
    if name.trim().is_empty()
        || name.len() > 128
        || owner_name.is_empty()
        || owner_name.chars().count() > 100
        || owner_name.chars().any(char::is_control)
    {
        return Err(Error::Denied);
    }
    let mut tx = owner.begin().await?;
    sqlx::query("LOCK TABLE identity.account IN SHARE ROW EXCLUSIVE MODE")
        .execute(&mut *tx)
        .await?;
    if sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT FROM identity.account)")
        .fetch_one(&mut *tx)
        .await?
    {
        return Err(Error::Denied);
    }
    let (account, org, workspace, principal) = (
        Uuid::now_v7(),
        Uuid::now_v7(),
        Uuid::now_v7(),
        Uuid::now_v7(),
    );
    let enrollment = Token::generate()?;
    sqlx::query("INSERT INTO identity.account(id,state) VALUES($1,'active')")
        .bind(account)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO identity.enrollment(digest,account_id) VALUES($1,$2)")
        .bind(enrollment.digest())
        .bind(account)
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT set_config('slook.org_id',$1,true)")
        .bind(org.to_string())
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO slook.organization(org_id,name,state,default_workspace_id) VALUES($1,$2,'active',$3)")
        .bind(org).bind(name).bind(workspace).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO slook.workspace(org_id,id,name) VALUES($1,$2,$3)")
        .bind(org)
        .bind(workspace)
        .bind(name)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO slook.principal(org_id,id,kind,state,account_id,org_role,display_name) VALUES($1,$2,'human','active',$3,'owner',$4)")
        .bind(org).bind(principal).bind(account).bind(owner_name).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO slook.workspace_membership(org_id,workspace_id,principal_id,state) VALUES($1,$2,$3,'active')")
        .bind(org).bind(workspace).bind(principal).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(FirstOwner {
        organization: org,
        workspace,
        enrollment,
    })
}

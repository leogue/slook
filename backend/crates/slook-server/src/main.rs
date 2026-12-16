use sqlx::{PgPool, migrate::Migrator, postgres::PgPoolOptions};
use std::{env, path::PathBuf, process::ExitCode};

type Result<T> = std::result::Result<T, &'static str>;
fn setting(name: &str) -> Result<String> {
    env::var(name).map_err(|_| "missing configuration; see docs/api.md")
}

async fn pool(setting_name: &str, role: &str) -> Result<PgPool> {
    let connections = PgPoolOptions::new()
        .max_connections(8)
        .connect(&setting(setting_name)?)
        .await
        .map_err(|_| "database unavailable")?;
    let safe=sqlx::query_scalar::<_,bool>("SELECT current_user::text=$1 AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb FROM pg_roles WHERE rolname=current_user")
        .bind(role).fetch_one(&connections).await.map_err(|_|"role check failed")?;
    if !safe {
        return Err("unexpected database role");
    }
    Ok(connections)
}
async fn run() -> Result<()> {
    match env::args().nth(1).as_deref() {
        Some("migrate") => {
            let owner = pool("SLOOK_MIGRATOR_URL", "slook_migrator").await?;
            let migrations = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../migrations");
            Migrator::new(migrations)
                .await
                .map_err(|_| "migration files not found")?
                .run(&owner)
                .await
                .map_err(|_| "migration failed")?;
        }
        Some("init") => {
            let owner = pool("SLOOK_MIGRATOR_URL", "slook_migrator").await?;
            let setup = slook_storage::bootstrap::initialize(&owner, &setting("SLOOK_ORG_NAME")?)
                .await
                .map_err(|_| "bootstrap refused or unavailable")?;
            println!(
                "Organization: {}\nWorkspace: {}\nFirst key authorization (10 min, keep private): {}",
                setup.organization,
                setup.workspace,
                setup.enrollment.expose()
            );
        }
        Some("provision") => {
            let owner = pool("SLOOK_MIGRATOR_URL", "slook_migrator").await?;
            let org = uuid::Uuid::parse_str(&setting("SLOOK_ORG_ID")?)
                .map_err(|_| "invalid organization")?;
            let id = uuid::Uuid::parse_str(&setting("SLOOK_WORKSPACE_ID")?)
                .map_err(|_| "invalid workspace")?;
            let workspace = slook_domain::ids::WorkspaceKey {
                org: org.try_into().map_err(|_| "invalid organization")?,
                id: id.try_into().map_err(|_| "invalid workspace")?,
            };
            let (principal, token) = slook_storage::bootstrap::provision(
                &owner,
                workspace,
                &setting("SLOOK_MEMBER_NAME")?,
            )
            .await
            .map_err(|_| "provisioning refused or unavailable")?;
            println!(
                "Pending principal: {principal}\nFirst key authorization (10 min, keep private): {}",
                token.expose()
            );
        }
        Some("serve") => {
            let data = pool("SLOOK_APP_URL", "slook_app").await?;
            let identity = pool("SLOOK_IDENTITY_URL", "slook_identity").await?;
            let router = slook_server::router(&setting("SLOOK_ORIGIN")?, identity, data)
                .map_err(|_| "invalid HTTPS origin")?;
            let address = env::var("SLOOK_BIND").unwrap_or_else(|_| "127.0.0.1:8080".into());
            let socket = tokio::net::TcpListener::bind(address)
                .await
                .map_err(|_| "listen failed")?;
            axum::serve(socket, router)
                .with_graceful_shutdown(async {
                    let _ = tokio::signal::ctrl_c().await;
                })
                .await
                .map_err(|_| "server stopped unexpectedly")?;
        }
        _ => return Err("usage: slook-server migrate | init | provision | serve"),
    }
    Ok(())
}

#[tokio::main]
async fn main() -> ExitCode {
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(reason) => {
            eprintln!("{reason}");
            ExitCode::FAILURE
        }
    }
}

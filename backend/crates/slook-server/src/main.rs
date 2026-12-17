use sqlx::{PgPool, migrate::Migrator, postgres::PgPoolOptions};
use std::{env, io::IsTerminal, path::PathBuf, process::ExitCode, time::Duration};

type Result<T> = std::result::Result<T, &'static str>;
fn setting(name: &str) -> Result<String> {
    env::var(name).map_err(|_| "missing configuration; see docs/api.md")
}

async fn pool(setting_name: &str, role: &'static str) -> Result<PgPool> {
    PgPoolOptions::new()
        .max_connections(8)
        .acquire_timeout(Duration::from_secs(8))
        .after_connect(move |conn,_|Box::pin(async move {
            // Validate every physical connection, including replacements after startup.
            let safe=sqlx::query_scalar::<_,bool>("SELECT current_user::text=$1 AND session_user=current_user
                AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication
                AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
                AND ($1='slook_migrator' OR NOT EXISTS (SELECT FROM pg_catalog.pg_database d WHERE d.datname=current_database() AND d.datdba=r.oid))
                FROM pg_catalog.pg_roles r WHERE r.rolname=current_user")
                .bind(role).fetch_one(conn).await?;
            if !safe {return Err(sqlx::Error::Protocol("unexpected database role".into()))}
            Ok(())
        }))
        .connect(&setting(setting_name)?)
        .await
        .map_err(|_| "database unavailable or unsafe role")
}

fn command(args: &[String], terminal: bool) -> Result<&str> {
    match args {
        [cmd] if matches!(cmd.as_str(), "serve" | "migrate") => Ok(cmd),
        [cmd] if matches!(cmd.as_str(), "init" | "provision") && terminal => Ok(cmd),
        [cmd, flag]
            if matches!(cmd.as_str(), "init" | "provision") && flag == "--allow-secret-stdout" =>
        {
            Ok(cmd)
        }
        [cmd] if matches!(cmd.as_str(), "init" | "provision") => {
            Err("enrollment secret requires a private terminal or explicit --allow-secret-stdout")
        }
        _ => Err("usage: slook-server migrate | init | provision | serve"),
    }
}
async fn run() -> Result<()> {
    let args: Vec<_> = env::args().skip(1).collect();
    match command(&args, std::io::stdout().is_terminal())? {
        "migrate" => {
            let owner = pool("SLOOK_MIGRATOR_URL", "slook_migrator").await?;
            let migrations = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../migrations");
            Migrator::new(migrations)
                .await
                .map_err(|_| "migration files not found")?
                .run(&owner)
                .await
                .map_err(|_| "migration failed")?;
        }
        "init" => {
            let owner = pool("SLOOK_MIGRATOR_URL", "slook_migrator").await?;
            // Optional: the owner can still change it in the profile.
            let owner_name = env::var("SLOOK_OWNER_NAME").unwrap_or_else(|_| "Propriétaire".into());
            let setup = slook_storage::bootstrap::initialize(
                &owner,
                &setting("SLOOK_ORG_NAME")?,
                &owner_name,
            )
            .await
            .map_err(|_| "bootstrap refused or unavailable")?;
            println!(
                "Organization: {}\nWorkspace: {}\nFirst key authorization (10 min, keep private): {}",
                setup.organization,
                setup.workspace,
                setup.enrollment.expose()
            );
        }
        "provision" => {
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
        "serve" => {
            let data = pool("SLOOK_APP_URL", "slook_app").await?;
            let identity = pool("SLOOK_IDENTITY_URL", "slook_identity").await?;
            let objects = slook_server::objects::Objects::configured().await?;
            let router = slook_server::router_with_objects(
                &setting("SLOOK_ORIGIN")?,
                identity,
                data,
                objects,
                slook_server::clipstral::Encoder::configured()?,
            )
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

#[test]
fn secret_output_requires_explicit_consent_before_bootstrap() {
    for cmd in ["init", "provision"] {
        assert!(command(&[cmd.into()], false).is_err());
        assert_eq!(command(&[cmd.into()], true), Ok(cmd));
        assert_eq!(
            command(&[cmd.into(), "--allow-secret-stdout".into()], false),
            Ok(cmd)
        );
        assert!(command(&[cmd.into(), "--unknown".into()], true).is_err());
    }
    assert!(command(&["serve".into(), "--allow-secret-stdout".into()], false).is_err());
    assert_eq!(command(&["migrate".into()], false), Ok("migrate"));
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

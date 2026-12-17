//! Same-origin HTTP adapter. TLS must terminate at the trusted ingress.
pub mod clipstral;
mod flows;
mod live;
mod messaging;
pub mod objects;
mod reply;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
};
use flows::{Flows, Pending};
use reply::{every, problem};
use serde::Deserialize;
use serde_json::{Value, json};
use slook_auth::{PasskeyVerifier, PublicKeyCredential, RegisterPublicKeyCredential};
use slook_domain::ids::{AccountId, WorkspaceKey};
use slook_storage::{
    identity::{Authorization, Error, IdentityStore, Token},
    workspace_name,
};
use sqlx::PgPool;
use std::sync::Arc;
use uuid::Uuid;

const SESSION: &str = "__Host-slook";
const FLOW: &str = "__Host-slook-flow";
#[derive(Clone)]
struct App {
    origin: Arc<str>,
    identity: IdentityStore,
    data: PgPool,
    flows: Flows,
    live: live::Hub,
    objects: Option<Arc<objects::Objects>>,
    encoder: Option<Arc<clipstral::Encoder>>,
}

pub fn router(origin: &str, identity: PgPool, data: PgPool) -> Result<Router, slook_auth::Error> {
    router_with_objects(origin, identity, data, None, None)
}

pub fn router_with_objects(
    origin: &str,
    identity: PgPool,
    data: PgPool,
    objects: Option<objects::Objects>,
    encoder: Option<clipstral::Encoder>,
) -> Result<Router, slook_auth::Error> {
    let verifier = PasskeyVerifier::new(origin)?;
    let app = App {
        origin: origin.into(),
        identity: IdentityStore::new(identity, verifier),
        data,
        flows: Flows::default(),
        live: live::Hub::new(),
        objects: objects.map(Arc::new),
        encoder: encoder.map(Arc::new),
    };
    Ok(Router::new()
        .route(
            "/",
            get(|| async { Json(json!({"service":"slook","api":"/v1"})) }),
        )
        .route("/healthz", get(|| async { StatusCode::NO_CONTENT }))
        .route("/v1/auth/register/start", post(register_start))
        .route("/v1/auth/register/finish", post(register_finish))
        .route("/v1/auth/login/start", post(login_start))
        .route("/v1/auth/login/finish", post(login_finish))
        .route("/v1/auth/logout", post(logout))
        .route("/v1/auth/logout-all", post(logout_all))
        .route("/v1/me", get(me))
        .route("/v1/me/workspaces", get(my_workspaces))
        .route(
            "/v1/organizations/{org}/workspaces",
            messaging::workspaces(),
        )
        .route("/v1/me/sessions", get(active_sessions))
        .route("/v1/me/sessions/{id}", delete(revoke_session))
        .route("/v1/me/security-events", get(security_events))
        .route("/v1/me/passkeys", get(keys))
        .route("/v1/me/passkeys/{id}", delete(revoke))
        .route(
            "/v1/organizations/{org}/workspaces/{workspace}",
            get(workspace),
        )
        .nest(
            "/v1/organizations/{org}/workspaces/{workspace}",
            messaging::routes(&app),
        )
        .layer(DefaultBodyLimit::max(64 * 1024))
        .layer(middleware::from_fn_with_state(app.clone(), guard))
        .with_state(app))
}

async fn guard(State(app): State<App>, req: Request, next: Next) -> Response {
    let mut origin = req.headers().get_all(header::ORIGIN).iter();
    let allowed = match origin.next() {
        // A browser always sends Origin when it opens a WebSocket.
        None => req.method().is_safe() && !req.headers().contains_key(header::UPGRADE),
        Some(value) => value.as_bytes() == app.origin.as_bytes() && origin.next().is_none(),
    };
    let mut res = if allowed {
        next.run(req).await
    } else {
        problem(StatusCode::FORBIDDEN, "origin_denied")
    };
    // Never reflect malformed credential fields or internal database diagnostics.
    if allowed && (res.status().is_client_error() || res.status().is_server_error()) {
        res = reply::uniform(res);
    }
    let headers = res.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("default-src 'none'; connect-src 'self'; frame-ancestors 'none'"),
    );
    res
}

fn status(error: Error) -> StatusCode {
    match error {
        Error::Denied => StatusCode::UNAUTHORIZED,
        Error::Reauthenticate => StatusCode::FORBIDDEN,
        Error::LastKey => StatusCode::CONFLICT,
        Error::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
    }
}
type Api<T> = Result<T, StatusCode>;
fn cookie(headers: &HeaderMap, name: &str) -> Api<Option<Token>> {
    let mut result = None;
    for value in headers.get_all(header::COOKIE) {
        for part in value
            .to_str()
            .map_err(|_| StatusCode::BAD_REQUEST)?
            .split(';')
        {
            if let Some((key, value)) = part.trim().split_once('=')
                && key == name
            {
                if result.is_some() {
                    return Err(StatusCode::BAD_REQUEST);
                }
                result = Some(Token::parse(value).map_err(status)?);
            }
        }
    }
    Ok(result)
}
fn session(headers: &HeaderMap) -> Api<Token> {
    cookie(headers, SESSION)?.ok_or(StatusCode::UNAUTHORIZED)
}
fn set_cookie(res: &mut Response, name: &str, value: &str, seconds: u32) -> Api<()> {
    let mut header = HeaderValue::from_str(&format!(
        "{name}={value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={seconds}"
    ))
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    header.set_sensitive(true);
    res.headers_mut().append(header::SET_COOKIE, header);
    Ok(())
}
fn challenge(
    app: &App,
    headers: &HeaderMap,
    pending: Pending,
    options: impl serde::Serialize,
) -> Api<Response> {
    let previous = cookie(headers, FLOW)?;
    let token = app.flows.put(pending, previous.as_ref())?;
    let mut res = Json(options).into_response();
    set_cookie(&mut res, FLOW, token.expose(), 120)?;
    Ok(res)
}
fn consume(app: &App, headers: &HeaderMap) -> Api<Pending> {
    let token = cookie(headers, FLOW)?.ok_or(StatusCode::UNAUTHORIZED)?;
    app.flows.take(&token)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Start {
    enrollment: Option<String>,
    /// Shown by the authenticator to tell passkeys apart; never an identifier.
    label: Option<String>,
}
async fn register_start(
    State(app): State<App>,
    headers: HeaderMap,
    Json(body): Json<Start>,
) -> Api<Response> {
    let label = match body.label.as_deref().map(str::trim) {
        None | Some("") => "Slook",
        Some(label) if label.chars().count() <= 64 && !label.chars().any(char::is_control) => label,
        Some(_) => return Err(StatusCode::UNPROCESSABLE_ENTITY),
    };
    let (token, first) = match body.enrollment {
        Some(code) => (Token::parse(&code).map_err(status)?, true),
        None => (session(&headers)?, false),
    };
    let auth = if first {
        Authorization::FirstKey(&token)
    } else {
        Authorization::RecentSession(&token)
    };
    let (options, pending) = app
        .identity
        .start_enrollment(auth, label)
        .await
        .map_err(status)?;
    challenge(
        &app,
        &headers,
        Pending::Registration(pending, (!first).then(|| token.digest())),
        options,
    )
}
async fn register_finish(
    State(app): State<App>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Api<Response> {
    let Pending::Registration(pending, binding) = consume(&app, &headers)? else {
        return Err(StatusCode::UNAUTHORIZED);
    };
    if let Some(binding) = binding
        && session(&headers)?.digest() != binding
    {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let credential: RegisterPublicKeyCredential =
        serde_json::from_slice(&body).map_err(|_| StatusCode::BAD_REQUEST)?;
    let id = app
        .identity
        .finish_enrollment(pending, &credential)
        .await
        .map_err(status)?;
    let mut res = (StatusCode::CREATED, Json(json!({"id":id}))).into_response();
    set_cookie(&mut res, FLOW, "", 0)?;
    Ok(res)
}
async fn login_start(State(app): State<App>, headers: HeaderMap) -> Api<Response> {
    let (options, pending) = app.identity.start_login().map_err(status)?;
    challenge(&app, &headers, Pending::Login(pending), options)
}
async fn login_finish(
    State(app): State<App>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Api<Response> {
    let Pending::Login(pending) = consume(&app, &headers)? else {
        return Err(StatusCode::UNAUTHORIZED);
    };
    let credential: PublicKeyCredential =
        serde_json::from_slice(&body).map_err(|_| StatusCode::BAD_REQUEST)?;
    let token = app
        .identity
        .finish_login(pending, &credential, cookie(&headers, SESSION)?.as_ref())
        .await
        .map_err(status)?;
    let mut res = StatusCode::NO_CONTENT.into_response();
    set_cookie(&mut res, FLOW, "", 0)?;
    set_cookie(&mut res, SESSION, token.expose(), 43200)?;
    Ok(res)
}
async fn end_session(app: App, headers: HeaderMap, all: bool) -> Api<Response> {
    let token = cookie(&headers, SESSION)?;
    if let Some(token) = token {
        match app.identity.logout(&token, all).await {
            Err(Error::Denied) if !all => (),
            other => other.map_err(status)?,
        }
    } else if all {
        return Err(StatusCode::UNAUTHORIZED);
    }
    if let Some(flow) = cookie(&headers, FLOW)? {
        let _ = app.flows.take(&flow);
    }
    let mut res = StatusCode::NO_CONTENT.into_response();
    set_cookie(&mut res, SESSION, "", 0)?;
    set_cookie(&mut res, FLOW, "", 0)?;
    Ok(res)
}
async fn logout(State(app): State<App>, headers: HeaderMap) -> Api<Response> {
    end_session(app, headers, false).await
}
async fn logout_all(State(app): State<App>, headers: HeaderMap) -> Api<Response> {
    end_session(app, headers, true).await
}
async fn account(app: &App, headers: &HeaderMap) -> Api<AccountId> {
    app.identity
        .authenticate(&session(headers)?)
        .await
        .map_err(status)
}
async fn me(State(app): State<App>, headers: HeaderMap) -> Api<Json<Value>> {
    let id = Uuid::from(account(&app, &headers).await?);
    Ok(Json(json!({"account_id":id})))
}
async fn my_workspaces(State(app): State<App>, headers: HeaderMap) -> Api<Json<Value>> {
    let account = account(&app, &headers).await?;
    Ok(every(
        slook_storage::account_workspaces(&app.data, account)
            .await
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?,
    ))
}
async fn active_sessions(State(app): State<App>, headers: HeaderMap) -> Api<Json<Value>> {
    Ok(every(
        app.identity
            .active_sessions(&session(&headers)?)
            .await
            .map_err(status)?,
    ))
}
async fn revoke_session(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Api<StatusCode> {
    app.identity
        .revoke_session(&session(&headers)?, id)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn security_events(State(app): State<App>, headers: HeaderMap) -> Api<Json<Value>> {
    Ok(every(
        app.identity
            .recent_events(&session(&headers)?)
            .await
            .map_err(status)?,
    ))
}
async fn keys(State(app): State<App>, headers: HeaderMap) -> Api<Json<Value>> {
    let ids = app
        .identity
        .list_keys(&session(&headers)?)
        .await
        .map_err(status)?;
    Ok(every(ids.iter().map(|id| json!({"id":id})).collect()))
}
async fn revoke(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Api<StatusCode> {
    app.identity
        .revoke_key(&session(&headers)?, id)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn workspace(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, id)): Path<(Uuid, Uuid)>,
) -> Api<Json<Value>> {
    let actor = account(&app, &headers).await?;
    let key = WorkspaceKey {
        org: org.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
        id: id.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
    };
    let name = workspace_name(&app.data, actor, key)
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(Json(json!({"id":id,"org_id":org,"name":name})))
}

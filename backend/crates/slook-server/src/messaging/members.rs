use super::{
    Api, App, HeaderMap, Json, Path, Router, State, StatusCode, Uuid, Value, Workspace,
    WorkspaceKey, get, json, post, scope, status,
};
use crate::session;
use axum::routing::{delete, put};
use serde::Deserialize;

pub(crate) fn workspaces() -> axum::routing::MethodRouter<App> {
    get(list_workspaces).post(create_workspace)
}
async fn list_workspaces(
    State(app): State<App>,
    headers: HeaderMap,
    Path(org): Path<Uuid>,
) -> Api<Json<Vec<Value>>> {
    let actor = crate::account(&app, &headers).await?;
    let rows = slook_storage::workspaces(
        &app.data,
        actor,
        org.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
    )
    .await
    .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
    Ok(Json(rows))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewWorkspace {
    source_id: Uuid,
    name: String,
}
async fn create_workspace(
    State(app): State<App>,
    headers: HeaderMap,
    Path(org): Path<Uuid>,
    Json(body): Json<NewWorkspace>,
) -> Api<(StatusCode, Json<Value>)> {
    let id = recent(&app, &headers, org, body.source_id)
        .await?
        .create_workspace(&body.name)
        .await
        .map_err(status)?;
    Ok((StatusCode::CREATED, Json(json!({"id":id}))))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Share {
    source_id: Uuid,
}
async fn share(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, principal)): Path<(Uuid, Uuid, Uuid)>,
    Json(body): Json<Share>,
) -> Api<StatusCode> {
    recent(&app, &headers, org, body.source_id)
        .await?
        .share_workspace(ws, principal)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/members", get(directory))
        .route("/members/{principal}/approve", post(approve))
        .route("/members/{principal}", delete(revoke).put(share))
        .route("/directs", post(direct))
        .route("/channels/{channel}/members", get(participants))
        .route("/channels/{channel}/leave", post(leave))
        .route(
            "/channels/{channel}/members/{principal}",
            put(add).delete(remove),
        )
}
pub(super) async fn recent<'a>(
    app: &'a App,
    headers: &HeaderMap,
    org: Uuid,
    id: Uuid,
) -> Api<Workspace<'a>> {
    let actor = app
        .identity
        .require_recent(&session(headers)?)
        .await
        .map_err(crate::status)?;
    let key = WorkspaceKey {
        org: org.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
        id: id.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
    };
    Ok(Workspace::new(&app.data, actor, key))
}
async fn participants(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, c)): Path<(Uuid, Uuid, Uuid)>,
) -> Api<Json<Vec<Value>>> {
    Ok(Json(
        scope(&app, &headers, org, ws)
            .await?
            .participants(c)
            .await
            .map_err(status)?,
    ))
}
async fn leave(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, c)): Path<(Uuid, Uuid, Uuid)>,
) -> Api<StatusCode> {
    scope(&app, &headers, org, ws)
        .await?
        .leave(c)
        .await
        .map_err(status)?;
    app.live.signal(org, ws, c);
    Ok(StatusCode::NO_CONTENT)
}
async fn directory(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws)): Path<(Uuid, Uuid)>,
) -> Api<Json<Vec<Value>>> {
    Ok(Json(
        scope(&app, &headers, org, ws)
            .await?
            .members()
            .await
            .map_err(status)?,
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Approval {
    account_id: Uuid,
}
async fn approve(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, principal)): Path<(Uuid, Uuid, Uuid)>,
    Json(body): Json<Approval>,
) -> Api<StatusCode> {
    recent(&app, &headers, org, ws)
        .await?
        .approve(principal, body.account_id)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn revoke(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, principal)): Path<(Uuid, Uuid, Uuid)>,
) -> Api<StatusCode> {
    recent(&app, &headers, org, ws)
        .await?
        .revoke(principal)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Direct {
    principals: Vec<Uuid>,
}
async fn direct(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws)): Path<(Uuid, Uuid)>,
    Json(body): Json<Direct>,
) -> Api<Json<Value>> {
    let id = scope(&app, &headers, org, ws)
        .await?
        .direct(&body.principals)
        .await
        .map_err(status)?;
    Ok(Json(json!({"id":id})))
}
async fn add(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, c, p)): Path<(Uuid, Uuid, Uuid, Uuid)>,
) -> Api<StatusCode> {
    recent(&app, &headers, org, ws)
        .await?
        .channel_member(c, p, true)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn remove(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, c, p)): Path<(Uuid, Uuid, Uuid, Uuid)>,
) -> Api<StatusCode> {
    recent(&app, &headers, org, ws)
        .await?
        .channel_member(c, p, false)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}

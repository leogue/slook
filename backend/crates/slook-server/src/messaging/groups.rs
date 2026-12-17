use super::{
    Api, App, HeaderMap, Json, Path, Router, State, StatusCode, Uuid, Value, get, json,
    members::recent, patch, scope, status,
};
use axum::{http::Method, routing::put};
use serde::Deserialize;
use slook_storage::messaging::groups::Change;

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/groups", get(list).post(create))
        .route("/groups/{group}", patch(rename).delete(remove))
        .route(
            "/groups/{group}/members/{principal}",
            put(member).delete(member),
        )
        .route("/channels/{channel}/group-permissions", get(permissions))
        .route(
            "/channels/{channel}/group-permissions/{group}",
            put(grant).delete(revoke),
        )
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Group {
    handle: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Rights {
    publish: bool,
    moderate: bool,
}
async fn list(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
) -> Api<Json<Vec<Value>>> {
    Ok(Json(
        scope(&app, &headers, o, w)
            .await?
            .groups()
            .await
            .map_err(status)?,
    ))
}
async fn create(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
    Json(body): Json<Group>,
) -> Api<(StatusCode, Json<Value>)> {
    let id = Uuid::now_v7();
    recent(&app, &headers, o, w)
        .await?
        .change_group(id, Change::Create(&body.handle))
        .await
        .map_err(status)?;
    Ok((StatusCode::CREATED, Json(json!({"id":id}))))
}
async fn rename(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w, g)): Path<(Uuid, Uuid, Uuid)>,
    Json(body): Json<Group>,
) -> Api<StatusCode> {
    recent(&app, &headers, o, w)
        .await?
        .change_group(g, Change::Rename(&body.handle))
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn remove(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w, g)): Path<(Uuid, Uuid, Uuid)>,
) -> Api<StatusCode> {
    recent(&app, &headers, o, w)
        .await?
        .change_group(g, Change::Delete)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn member(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w, g, p)): Path<(Uuid, Uuid, Uuid, Uuid)>,
    method: Method,
) -> Api<StatusCode> {
    let change = if method == Method::PUT {
        Change::Add(p)
    } else {
        Change::Remove(p)
    };
    recent(&app, &headers, o, w)
        .await?
        .change_group(g, change)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn permissions(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w, c)): Path<(Uuid, Uuid, Uuid)>,
) -> Api<Json<Vec<Value>>> {
    Ok(Json(
        scope(&app, &headers, o, w)
            .await?
            .group_permissions(c)
            .await
            .map_err(status)?,
    ))
}
async fn grant(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w, c, g)): Path<(Uuid, Uuid, Uuid, Uuid)>,
    Json(rights): Json<Rights>,
) -> Api<StatusCode> {
    recent(&app, &headers, o, w)
        .await?
        .grant_group(c, g, rights.publish, rights.moderate)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn revoke(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w, c, g)): Path<(Uuid, Uuid, Uuid, Uuid)>,
) -> Api<StatusCode> {
    recent(&app, &headers, o, w)
        .await?
        .grant_group(c, g, false, false)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}

use super::{
    Api, App, Deserialize, HeaderMap, Json, MessageTarget, Path, Query, Reaction, Router, State,
    StatusCode, Target, Uuid, Value, get, json, page, scope, status,
};
use axum::{http::Method, routing::put};
use slook_storage::messaging::tools::Mark;

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/saved", get(saved))
        .route("/following", get(following))
        .route("/channels/{channel}/threads/{thread}", get(thread))
        .route("/channels/{channel}/pins", get(pins))
        .route("/channels/{channel}/messages/{message}/edits", get(edits))
        .route(
            "/channels/{channel}/messages/{message}/save",
            put(save).delete(save),
        )
        .route(
            "/channels/{channel}/messages/{message}/pin",
            put(pin).delete(pin),
        )
        .route(
            "/channels/{channel}/threads/{thread}/follow",
            put(watch).delete(watch),
        )
        .route(
            "/channels/{channel}/draft",
            get(draft).put(write_draft).delete(delete_draft),
        )
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct After {
    after: Option<Uuid>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Before {
    before: Option<Uuid>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Version {
    before: Option<i64>,
}

pub(super) async fn message(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    Ok(Json(
        ws.message(t.channel, t.message).await.map_err(status)?,
    ))
}
pub(super) async fn reactors(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Reaction>,
    Query(q): Query<After>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    Ok(page(
        ws.reactors(t.channel, t.message, &t.emoji, q.after)
            .await
            .map_err(status)?,
        100,
        "principal_id",
    ))
}
async fn edits(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
    Query(q): Query<Version>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    Ok(page(
        ws.edits(t.channel, t.message, q.before)
            .await
            .map_err(status)?,
        25,
        "version",
    ))
}
async fn save(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
    method: Method,
) -> Api<StatusCode> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    ws.mark(t.channel, t.message, Mark::Save, method == Method::PUT)
        .await
        .map_err(status)?;
    app.live.own(t.org, t.workspace, &ws);
    Ok(StatusCode::NO_CONTENT)
}
async fn pin(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
    method: Method,
) -> Api<StatusCode> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    ws.mark(t.channel, t.message, Mark::Pin, method == Method::PUT)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn pins(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Query(q): Query<Before>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    Ok(page(
        ws.marks(Some(t.channel), q.before).await.map_err(status)?,
        50,
        "id",
    ))
}
async fn saved(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, w)): Path<(Uuid, Uuid)>,
    Query(q): Query<Before>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, org, w).await?;
    Ok(page(
        ws.marks(None, q.before).await.map_err(status)?,
        50,
        "id",
    ))
}
async fn thread(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, w, c, t)): Path<(Uuid, Uuid, Uuid, Uuid)>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, org, w).await?;
    Ok(Json(ws.thread(c, t).await.map_err(status)?))
}
async fn watch(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, w, c, t)): Path<(Uuid, Uuid, Uuid, Uuid)>,
    method: Method,
) -> Api<StatusCode> {
    let ws = scope(&app, &headers, org, w).await?;
    ws.watch(c, t, method == Method::PUT)
        .await
        .map_err(status)?;
    app.live.own(org, w, &ws);
    Ok(StatusCode::NO_CONTENT)
}
async fn following(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, w)): Path<(Uuid, Uuid)>,
    Query(q): Query<Before>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, org, w).await?;
    Ok(page(
        ws.following(q.before).await.map_err(status)?,
        50,
        "message_id",
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DraftKey {
    thread_id: Option<Uuid>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Draft {
    text: String,
    revision: Option<Uuid>,
}
async fn draft(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Query(q): Query<DraftKey>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    Ok(Json(
        ws.draft(t.channel, q.thread_id).await.map_err(status)?,
    ))
}
async fn write_draft(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Query(q): Query<DraftKey>,
    Json(body): Json<Draft>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    let revision = ws
        .write_draft(t.channel, q.thread_id, body.revision, Some(&body.text))
        .await
        .map_err(status)?;
    app.live.own(t.org, t.workspace, &ws);
    Ok(Json(json!({"revision":revision})))
}
async fn delete_draft(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Query(q): Query<DraftKey>,
) -> Api<StatusCode> {
    let revision = super::single(&headers, "if-match")?
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .and_then(|v| v.parse().ok())
        .ok_or(StatusCode::BAD_REQUEST)?;
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    ws.write_draft(t.channel, q.thread_id, Some(revision), None)
        .await
        .map_err(status)?;
    app.live.own(t.org, t.workspace, &ws);
    Ok(StatusCode::NO_CONTENT)
}

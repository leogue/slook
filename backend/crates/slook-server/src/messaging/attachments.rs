use super::{
    Api, App, HeaderMap, Json, MessageTarget, Path, Router, State, StatusCode, Uuid, Value, get,
    json, scope, single, status,
};
use axum::{
    body::Bytes,
    http::header,
    response::{IntoResponse, Response},
    routing::put,
};
use serde::Deserialize;

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route(
            "/channels/{channel}/messages/{message}/attachment",
            put(upload),
        )
        .route(
            "/channels/{channel}/messages/{message}/attachment/{document}",
            get(download).delete(remove),
        )
}
#[derive(Deserialize)]
struct Target {
    org: Uuid,
    workspace: Uuid,
    channel: Uuid,
    message: Uuid,
    document: Uuid,
}
async fn upload(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
    data: Bytes,
) -> Api<Json<Value>> {
    let content_type = single(&headers, "content-type")?.to_ascii_lowercase();
    if !matches!(
        content_type.as_str(),
        "text/plain" | "text/plain; charset=utf-8" | "text/plain;charset=utf-8"
    ) {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let id = scope(&app, &headers, t.org, t.workspace)
        .await?
        .attach(t.channel, t.message, &data)
        .await
        .map_err(status)?;
    app.live.signal(t.org, t.workspace, t.channel);
    Ok(Json(json!({"id":id})))
}
async fn download(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
) -> Api<Response> {
    let data = scope(&app, &headers, t.org, t.workspace)
        .await?
        .download(t.channel, t.message, t.document)
        .await
        .map_err(status)?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"document.txt\"",
            ),
        ],
        data,
    )
        .into_response())
}
async fn remove(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
) -> Api<StatusCode> {
    scope(&app, &headers, t.org, t.workspace)
        .await?
        .detach(t.channel, t.message, t.document)
        .await
        .map_err(status)?;
    app.live.signal(t.org, t.workspace, t.channel);
    Ok(StatusCode::NO_CONTENT)
}

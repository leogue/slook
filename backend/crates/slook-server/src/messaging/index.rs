use super::{
    Api, App, HeaderMap, Json, MessageTarget, Path, Router, State, StatusCode, Uuid,
    members::recent, status,
};
use serde::Deserialize;
use tokio::sync::Semaphore;

pub(super) mod pdf;
static INDEX: Semaphore = Semaphore::const_new(1);
pub(super) fn routes() -> Router<App> {
    Router::new().route(
        "/channels/{channel}/messages/{message}/index",
        axum::routing::put(index).delete(clear),
    )
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    version: i64,
    file_id: Option<Uuid>,
}
async fn index(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
    Json(src): Json<Source>,
) -> Api<StatusCode> {
    let ws = recent(&app, &headers, t.org, t.workspace).await?;
    let encoder = app
        .encoder
        .as_ref()
        .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
    let _slot = INDEX
        .try_acquire()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    let (version, text, epoch) = ws
        .projection_source(t.channel, t.message)
        .await
        .map_err(status)?;
    if version != src.version {
        return Err(StatusCode::PRECONDITION_FAILED);
    }
    let data = if let Some(file) = src.file_id {
        let store = app
            .objects
            .as_ref()
            .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
        let (size, digest) = ws
            .file_metadata(t.channel, t.message, file)
            .await
            .map_err(status)?;
        if size > crate::objects::BUFFERED {
            // Encoders read the whole file in memory.
            return Err(StatusCode::UNPROCESSABLE_ENTITY);
        }
        let data = store
            .get(t.org, file, size, &digest)
            .await
            .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
        if data.starts_with(b"%PDF-") {
            return tokio::time::timeout(
                std::time::Duration::from_secs(120),
                pdf::index(&app, &headers, &t, (version, epoch), file, data),
            )
            .await
            .map_err(|_| StatusCode::GATEWAY_TIMEOUT)?;
        }
        if !data.starts_with(b"\x89PNG\r\n\x1a\n") && !data.starts_with(b"\xff\xd8\xff") {
            return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
        }
        let current = recent(&app, &headers, t.org, t.workspace).await?;
        current
            .file_metadata(t.channel, t.message, file)
            .await
            .map_err(status)?;
        if current
            .projection_source(t.channel, t.message)
            .await
            .map_err(status)?
            .0
            != version
        {
            return Err(StatusCode::PRECONDITION_FAILED);
        }
        data
    } else {
        text.into_bytes()
    };
    let vector = encoder
        .encode(data, src.file_id.is_some())
        .await
        .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
    recent(&app, &headers, t.org, t.workspace)
        .await?
        .project(
            t.channel,
            t.message,
            (version, epoch),
            src.file_id,
            Some((&encoder.model, &vector)),
        )
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn clear(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
) -> Api<StatusCode> {
    let ws = recent(&app, &headers, t.org, t.workspace).await?;
    let (version, _, epoch) = ws
        .projection_source(t.channel, t.message)
        .await
        .map_err(status)?;
    ws.project(t.channel, t.message, (version, epoch), None, None)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}

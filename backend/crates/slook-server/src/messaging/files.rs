use super::{
    Api, App, HeaderMap, Json, MessageTarget, Path, Router, State, StatusCode, Uuid, Value,
    Workspace, get, json, scope, single, status,
};
use axum::{
    body::{Body, to_bytes},
    http::header,
    response::{IntoResponse, Response},
    routing::put,
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use slook_storage::messaging::files::Reservation;
use std::time::Duration;
use tokio::{sync::Semaphore, time::timeout};

static TRANSFERS: Semaphore = Semaphore::const_new(4);
static CLEANERS: Semaphore = Semaphore::const_new(2);
const UNAVAILABLE: StatusCode = StatusCode::SERVICE_UNAVAILABLE;

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/channels/{channel}/messages/{message}/file", put(upload))
        .route(
            "/channels/{channel}/messages/{message}/file/{file}",
            get(download).delete(remove),
        )
        .route(
            "/channels/{channel}/messages/{message}/file/{file}/similar",
            get(similar),
        )
}
#[derive(Deserialize)]
struct Target {
    org: Uuid,
    workspace: Uuid,
    channel: Uuid,
    message: Uuid,
    file: Uuid,
}

async fn similar(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
) -> Api<Json<Vec<Value>>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    Ok(Json(
        ws.similar(t.channel, t.message, t.file)
            .await
            .map_err(status)?,
    ))
}

/// The durable marker survives cancellation, failed DELETE or process exit.
pub(super) async fn cleanup(app: &App, ws: &Workspace<'_>, org: Uuid) {
    let Some(store) = &app.objects else { return };
    let Ok(_permit) = CLEANERS.try_acquire() else {
        return;
    };
    let _ = timeout(Duration::from_secs(2), async {
        if let Ok(ids) = ws.collect_files(None).await {
            for id in ids {
                if store.delete(org, id).await.is_some() {
                    let _ = ws.collect_files(Some(id)).await;
                }
            }
        }
    })
    .await;
}
async fn upload(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
    body: Body,
) -> Api<Json<Value>> {
    let store = app.objects.as_ref().ok_or(UNAVAILABLE)?;
    if single(&headers, "content-type")? != "application/octet-stream" {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    ws.head(t.channel).await.map_err(status)?;
    let _permit = TRANSFERS
        .try_acquire()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    let bytes = timeout(Duration::from_secs(30), to_bytes(body, 8388608))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
    if bytes.is_empty() {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    cleanup(&app, &ws, t.org).await;
    let digest = Sha256::digest(&bytes);
    let id = match ws
        .reserve_file(t.channel, t.message, bytes.len() as i32, &digest)
        .await
        .map_err(status)?
    {
        Reservation::Existing(id) => id,
        Reservation::Pending(id) => {
            // Do not publish a file until S3 can return its exact, verified contents.
            let size = bytes.len() as i32;
            if store.put(t.org, id, bytes).await.is_none()
                || store.get(t.org, id, size, &digest).await.is_none()
            {
                // A late PUT may still land. Release the slot, not the cleanup marker.
                let _ = ws.abandon_file(t.channel, t.message, id).await;
                return Err(UNAVAILABLE);
            }
            scope(&app, &headers, t.org, t.workspace)
                .await?
                .finish_file(t.channel, t.message, id, false)
                .await
                .map_err(status)?;
            app.live.signal(t.org, t.workspace, t.channel);
            id
        }
    };
    Ok(Json(json!({"id":id})))
}
async fn download(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
) -> Api<Response> {
    let store = app.objects.as_ref().ok_or(UNAVAILABLE)?;
    let _permit = TRANSFERS
        .try_acquire()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    let metadata = async || {
        scope(&app, &headers, t.org, t.workspace)
            .await?
            .file_metadata(t.channel, t.message, t.file)
            .await
            .map_err(status)
    };
    let (size, digest) = metadata().await?;
    let data = store
        .get(t.org, t.file, size, &digest)
        .await
        .ok_or(UNAVAILABLE)?;
    if metadata().await? != (size, digest) {
        return Err(StatusCode::NOT_FOUND);
    }
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"download.bin\"",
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
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    ws.finish_file(t.channel, t.message, t.file, true)
        .await
        .map_err(status)?;
    app.live.signal(t.org, t.workspace, t.channel);
    cleanup(&app, &ws, t.org).await;
    Ok(StatusCode::NO_CONTENT)
}

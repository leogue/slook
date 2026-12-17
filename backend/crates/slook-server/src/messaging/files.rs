use super::{
    Api, App, HeaderMap, Json, MessageTarget, Path, Router, State, StatusCode, Uuid, Value,
    Workspace, every, get, json, scope, single, status,
};
use axum::extract::Query;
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
        .route(
            "/channels/{channel}/messages/{message}/file/{file}/preview",
            get(preview),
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
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    Ok(every(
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
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Upload {
    /// Shown with the file. Its type never depends on it.
    name: Option<String>,
}
async fn upload(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
    Query(query): Query<Upload>,
    body: Body,
) -> Api<Json<Value>> {
    let name = match query.name.as_deref() {
        None => "",
        Some(name) => {
            slook_domain::file::display_name(name).ok_or(StatusCode::UNPROCESSABLE_ENTITY)?
        }
    };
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
    let media_type = slook_domain::file::media_type(&bytes);
    let id = match ws
        .reserve_file(
            t.channel,
            t.message,
            bytes.len() as i32,
            &digest,
            name,
            media_type,
        )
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
/// First page of a PDF, rendered once by the isolated service and then kept. `404` for any
/// other file, and when nothing can be rendered: the client shows the file without it.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Page {
    /// Any page, counted from 0, at full size for the viewer; without it, the kept first page.
    page: Option<u16>,
}
async fn preview(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Query(query): Query<Page>,
) -> Api<Response> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    let found = ws
        .file_preview(t.channel, t.message, t.file)
        .await
        .map_err(status)?
        .ok_or(StatusCode::NOT_FOUND)?;
    let (png, count) = match (query.page, found.stored) {
        (None, Some(png)) => (png, None),
        (page, _) => {
            let store = app.objects.as_ref().ok_or(StatusCode::NOT_FOUND)?;
            let data = {
                let _permit = TRANSFERS
                    .try_acquire()
                    .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
                store
                    .get(t.org, t.file, found.size, &found.digest)
                    .await
                    .ok_or(UNAVAILABLE)?
            };
            let rendered = match page {
                None => super::index::pdf::first_page(data.to_vec())
                    .await
                    .map(|png| (png, None)),
                Some(n) => super::index::pdf::page(data.to_vec(), n)
                    .await
                    .map(|(count, png)| (png, Some(count))),
            };
            let (png, count) = match rendered {
                Ok(done) => done,
                Err(StatusCode::SERVICE_UNAVAILABLE) => return Err(UNAVAILABLE),
                // Renderer off, a page past the end or a PDF it refuses: nothing to show.
                Err(_) => return Err(StatusCode::NOT_FOUND),
            };
            // Access is checked again before keeping and returning it.
            let ws = scope(&app, &headers, t.org, t.workspace).await?;
            if page.is_none() {
                ws.keep_preview(t.channel, t.message, t.file, &png)
                    .await
                    .map_err(status)?;
            } else {
                ws.file_preview(t.channel, t.message, t.file)
                    .await
                    .map_err(status)?
                    .ok_or(StatusCode::NOT_FOUND)?;
            }
            (png, count)
        }
    };
    let mut response = (
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "private, max-age=3600"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        png,
    )
        .into_response();
    if let Some(count) = count {
        response
            .headers_mut()
            .insert("x-page-count", header::HeaderValue::from(count));
    }
    Ok(response)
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
    app.live.signal(t.org, t.workspace, Some(t.channel));
    cleanup(&app, &ws, t.org).await;
    Ok(StatusCode::NO_CONTENT)
}

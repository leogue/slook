use super::{
    Api, App, HeaderMap, Json, MessageTarget, Path, Router, State, StatusCode, Uuid, Value,
    Workspace, every, get, json, scope, single, status,
};
use crate::objects::{BUFFERED, PART};
use axum::extract::Query;
use axum::{
    body::{Body, Bytes, to_bytes},
    http::header,
    response::{IntoResponse, Response},
    routing::{post, put},
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use slook_storage::messaging::files::Reservation;
use std::time::Duration;
use tokio::{sync::Semaphore, time::timeout};

static TRANSFERS: Semaphore = Semaphore::const_new(4);
/// Parts in memory at once, 8 MiB each.
static PARTS: Semaphore = Semaphore::const_new(8);
/// Files read back whole from S3 to be checked, at once.
static CHECKS: Semaphore = Semaphore::const_new(2);
/// Largest file, sent in parts above `BUFFERED`.
const MAX_FILE: i32 = 1073741824;
static CLEANERS: Semaphore = Semaphore::const_new(2);
const UNAVAILABLE: StatusCode = StatusCode::SERVICE_UNAVAILABLE;

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route(
            "/channels/{channel}/messages/{message}/file",
            put(upload).post(begin),
        )
        .route(
            "/channels/{channel}/messages/{message}/file/{file}/parts/{part}",
            put(upload_part),
        )
        .route(
            "/channels/{channel}/messages/{message}/file/{file}/complete",
            post(complete),
        )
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
#[derive(Deserialize, Clone, Copy)]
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
        if let Ok(found) = ws.collect_objects(None).await {
            for (id, upload) in found {
                // An unfinished upload keeps its parts until it is aborted.
                let aborted = match &upload {
                    Some(upload) => store.abort_upload(org, id, upload).await.is_some(),
                    None => true,
                };
                if aborted && store.delete(org, id).await.is_some() {
                    let _ = ws.collect_objects(Some(id)).await;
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
    let disposition = disposition(
        &scope(&app, &headers, t.org, t.workspace)
            .await?
            .file_name(t.channel, t.message, t.file)
            .await
            .map_err(status)?,
    );
    if size > BUFFERED {
        drop(_permit);
        return stream(app.clone(), headers, t, size, digest, disposition).await;
    }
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
            (header::CONTENT_DISPOSITION, disposition.as_str()),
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
    if found.size > BUFFERED {
        // Rendering reads the whole file in memory.
        return Err(StatusCode::NOT_FOUND);
    }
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
    match ws.finish_file(t.channel, t.message, t.file, true).await {
        Ok(()) => {}
        // Not published yet: an upload in progress is cancelled.
        Err(slook_storage::messaging::Error::Invisible) => ws
            .abandon_file(t.channel, t.message, t.file)
            .await
            .map_err(status)?,
        Err(error) => return Err(status(error)),
    }
    app.live.signal(t.org, t.workspace, Some(t.channel));
    cleanup(&app, &ws, t.org).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Served while read from S3, for files too large to hold in memory. The digest is checked
/// as the bytes go, and access once more at the end: on a mismatch or a revoked access, the
/// transfer stops before its last byte and the browser discards it.
async fn stream(
    app: App,
    headers: HeaderMap,
    t: Target,
    size: i32,
    digest: Vec<u8>,
    disposition: String,
) -> Api<Response> {
    let store = app.objects.as_ref().ok_or(UNAVAILABLE)?;
    let response = store.open(t.org, t.file, size).await.ok_or(UNAVAILABLE)?;
    struct Reading {
        response: Option<reqwest::Response>,
        hasher: Sha256,
        seen: usize,
    }
    let start = Reading {
        response: Some(response),
        hasher: Sha256::new(),
        seen: 0,
    };
    let failed = || std::io::Error::other("file changed or no longer visible");
    let body = futures_util::stream::unfold(start, move |mut reading| {
        let (app, headers, digest) = (app.clone(), headers.clone(), digest.clone());
        async move {
            let response = reading.response.as_mut()?;
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    reading.seen += chunk.len();
                    if reading.seen > size as usize {
                        reading.response = None;
                        return Some((Err(failed()), reading));
                    }
                    reading.hasher.update(&chunk);
                    Some((Ok::<Bytes, std::io::Error>(chunk), reading))
                }
                Ok(None) => {
                    reading.response = None;
                    let hasher = std::mem::take(&mut reading.hasher);
                    let visible = match scope(&app, &headers, t.org, t.workspace).await {
                        Ok(ws) => ws
                            .file_metadata(t.channel, t.message, t.file)
                            .await
                            .is_ok_and(|now| now == (size, digest.clone())),
                        Err(_) => false,
                    };
                    let intact = reading.seen == size as usize
                        && hasher.finalize().as_slice() == digest.as_slice();
                    (!(visible && intact)).then(|| (Err(failed()), reading))
                }
                Err(_) => {
                    reading.response = None;
                    Some((Err(failed()), reading))
                }
            }
        }
    });
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream".to_owned()),
            (header::CONTENT_DISPOSITION, disposition),
            (header::CONTENT_LENGTH, size.to_string()),
        ],
        Body::from_stream(body),
    )
        .into_response())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Begin {
    /// Shown with the file. Its type never depends on it.
    name: Option<String>,
    /// Exact size of the file, announced before its parts.
    bytes: i32,
}
/// Opens an upload in parts for a file above 8 MiB, up to 1 GiB.
async fn begin(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
    Json(body): Json<Begin>,
) -> Api<Json<Value>> {
    let name = match body.name.as_deref() {
        None => "",
        Some(name) => {
            slook_domain::file::display_name(name).ok_or(StatusCode::UNPROCESSABLE_ENTITY)?
        }
    };
    if !(1..=MAX_FILE).contains(&body.bytes) {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let store = app.objects.as_ref().ok_or(UNAVAILABLE)?;
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    cleanup(&app, &ws, t.org).await;
    let id = ws
        .reserve_upload(t.channel, t.message, body.bytes, name)
        .await
        .map_err(status)?;
    let Some(upload) = store.create_upload(t.org, id).await else {
        let _ = ws.abandon_file(t.channel, t.message, id).await;
        return Err(UNAVAILABLE);
    };
    if let Err(error) = ws
        .file_upload(t.channel, t.message, id, Some(&upload))
        .await
    {
        let _ = store.abort_upload(t.org, id, &upload).await;
        return Err(status(error));
    }
    Ok(Json(json!({"id": id, "part_bytes": PART})))
}

/// Number of parts of a file, and the exact size of part `n` (from 1).
fn part_size(size: i32, n: u16) -> Option<usize> {
    let count = (size + PART - 1) / PART;
    let n = i32::from(n);
    if !(1..=count).contains(&n) {
        return None;
    }
    Some(if n < count {
        PART
    } else {
        size - PART * (count - 1)
    } as usize)
}

#[derive(Deserialize)]
struct PartTarget {
    org: Uuid,
    workspace: Uuid,
    channel: Uuid,
    message: Uuid,
    file: Uuid,
    part: u16,
}
/// One part, sent again as many times as needed: the last copy counts.
async fn upload_part(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<PartTarget>,
    body: Body,
) -> Api<StatusCode> {
    let store = app.objects.as_ref().ok_or(UNAVAILABLE)?;
    if single(&headers, "content-type")? != "application/octet-stream" {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    let (upload, size) = ws
        .file_upload(t.channel, t.message, t.file, None)
        .await
        .map_err(status)?;
    let expected = part_size(size, t.part).ok_or(StatusCode::UNPROCESSABLE_ENTITY)?;
    let _permit = PARTS
        .try_acquire()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    let bytes = timeout(Duration::from_secs(120), to_bytes(body, expected))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
    if bytes.len() != expected {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    store
        .upload_part(t.org, t.file, &upload, t.part, bytes)
        .await
        .ok_or(UNAVAILABLE)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Assembles the parts, then reads the whole file back to learn its digest and type before
/// publishing it. Can be sent again after a failure.
async fn complete(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
) -> Api<Json<Value>> {
    let store = app.objects.as_ref().ok_or(UNAVAILABLE)?;
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    let (upload, size) = ws
        .file_upload(t.channel, t.message, t.file, None)
        .await
        .map_err(status)?;
    let _permit = CHECKS
        .try_acquire()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    // After a completion whose answer was lost, the parts are gone but the object is there.
    let (digest, start) = match store.fingerprint(t.org, t.file, size).await {
        Some(found) => found,
        None => {
            let parts = store
                .parts(t.org, t.file, &upload)
                .await
                .ok_or(UNAVAILABLE)?;
            let mut etags = Vec::with_capacity(parts.len());
            for (index, (number, etag, bytes)) in parts.into_iter().enumerate() {
                let expected = u16::try_from(index + 1)
                    .ok()
                    .filter(|n| *n == number)
                    .and_then(|n| part_size(size, n));
                if expected != Some(bytes as usize) {
                    return Err(StatusCode::UNPROCESSABLE_ENTITY);
                }
                etags.push(etag);
            }
            if part_size(size, u16::try_from(etags.len()).unwrap_or(0)).is_none()
                || part_size(size, u16::try_from(etags.len() + 1).unwrap_or(u16::MAX)).is_some()
            {
                // Missing parts: the client sends them, then completes again.
                return Err(StatusCode::UNPROCESSABLE_ENTITY);
            }
            store
                .complete_upload(t.org, t.file, &upload, &etags)
                .await
                .ok_or(UNAVAILABLE)?;
            store
                .fingerprint(t.org, t.file, size)
                .await
                .ok_or(UNAVAILABLE)?
        }
    };
    let media_type = slook_domain::file::media_type_of_start(&start);
    // Access is checked again after the long read.
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    let id = ws
        .complete_upload(t.channel, t.message, t.file, &digest, media_type)
        .await
        .map_err(status)?;
    app.live.signal(t.org, t.workspace, Some(t.channel));
    if id != t.file {
        // The same content was already there: this copy goes.
        cleanup(&app, &ws, t.org).await;
    }
    Ok(Json(json!({"id": id})))
}

/// Always a download. The name checked at upload is offered, percent-encoded (RFC 8187), so
/// nothing in it can end the header; `download.bin` for older clients and unnamed files.
fn disposition(name: &str) -> String {
    let mut header = String::from("attachment; filename=\"download.bin\"");
    if !name.is_empty() {
        header.push_str("; filename*=UTF-8''");
        for byte in name.bytes() {
            if byte.is_ascii_alphanumeric() || b"!#$&+-.^_`|~".contains(&byte) {
                header.push(char::from(byte));
            } else {
                header.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    header
}

#[cfg(test)]
mod tests {
    use super::{PART, disposition, part_size};

    #[test]
    fn names_cannot_break_the_header() {
        assert_eq!(disposition(""), "attachment; filename=\"download.bin\"");
        assert_eq!(
            disposition("Plan T4 \"final\";.pdf"),
            "attachment; filename=\"download.bin\"; filename*=UTF-8''Plan%20T4%20%22final%22%3B.pdf"
        );
        assert!(disposition("réunion.txt").ends_with("r%C3%A9union.txt"));
    }

    #[test]
    fn parts_cover_the_file_exactly() {
        let size = 2 * PART + 5;
        assert_eq!(part_size(size, 0), None);
        assert_eq!(part_size(size, 1), Some(PART as usize));
        assert_eq!(part_size(size, 3), Some(5));
        assert_eq!(part_size(size, 4), None);
        assert_eq!(part_size(PART, 1), Some(PART as usize));
        assert_eq!(part_size(PART, 2), None);
        assert_eq!(part_size(1 << 30, 128), Some(PART as usize));
    }
}

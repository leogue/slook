use super::{
    Api, App, HeaderMap, Json, Path, Router, State, StatusCode, Uuid, Value, WorkspaceKey, account,
    get, json, post,
};
use crate::reply::{every, page};
use axum::{extract::Query, routing::patch};
use serde::Deserialize;
use slook_storage::messaging::{Error, Position, Workspace};
mod attachments;
mod channels;
mod files;
mod groups;
mod imports;
mod index;
mod members;
mod missions;
mod sync;
mod team;
mod tools;
pub(super) use members::workspaces;

pub(super) fn routes(app: &App) -> Router<App> {
    Router::new()
        .merge(attachments::routes())
        .merge(channels::routes())
        .merge(files::routes())
        .merge(groups::routes())
        .merge(imports::routes())
        .merge(index::routes())
        .merge(members::routes())
        .merge(missions::routes())
        .merge(sync::routes())
        .merge(tools::routes())
        .merge(team::routes())
        .route("/search", post(search))
        .route("/inbox", get(inbox))
        .route("/channels/{channel}/export", post(export))
        .route("/channels", get(list).post(create))
        .route("/channels/{channel}/join", post(join))
        .route("/channels/{channel}/read-state", patch(read_state))
        .route("/channels/{channel}/messages", get(history).post(send))
        .route(
            "/channels/{channel}/messages/{message}",
            get(tools::message).patch(edit).delete(remove),
        )
        .route("/channels/{channel}/changes", get(changes))
        .route("/channels/{channel}/live", get(crate::live::subscribe))
        .route(
            "/channels/{channel}/messages/{message}/reactions/{emoji}",
            get(tools::reactors).put(reaction).delete(reaction),
        )
        .route_layer(axum::middleware::from_fn_with_state(
            app.clone(),
            crate::live::notify,
        ))
}

pub(super) fn status(err: Error) -> StatusCode {
    match err {
        Error::Invisible => StatusCode::NOT_FOUND,
        Error::Invalid => StatusCode::UNPROCESSABLE_ENTITY,
        Error::Conflict => StatusCode::CONFLICT,
        Error::Stale => StatusCode::PRECONDITION_FAILED,
        Error::Expired => StatusCode::GONE,
        Error::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
    }
}

#[derive(Deserialize)]
struct Target {
    org: Uuid,
    workspace: Uuid,
    channel: Uuid,
}
#[derive(Deserialize)]
struct MessageTarget {
    org: Uuid,
    workspace: Uuid,
    channel: Uuid,
    message: Uuid,
}
async fn scope<'a>(app: &'a App, headers: &HeaderMap, org: Uuid, id: Uuid) -> Api<Workspace<'a>> {
    let actor = account(app, headers).await?;
    let key = WorkspaceKey {
        org: org.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
        id: id.try_into().map_err(|_| StatusCode::NOT_FOUND)?,
    };
    Ok(Workspace::new(&app.data, actor, key))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ExportPage {
    #[serde(default)]
    after: i64,
    snapshot: Option<i64>,
}
async fn export(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Json(body): Json<ExportPage>,
) -> Api<axum::response::Response> {
    use axum::{http::header, response::IntoResponse};
    let rows = members::recent(&app, &headers, t.org, t.workspace)
        .await?
        .export_page(t.channel, body.after, body.snapshot)
        .await
        .map_err(status)?;
    let mut output = Vec::new();
    for record in rows {
        serde_json::to_writer(&mut output, &record)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        output.push(b'\n');
    }
    Ok((
        [
            (header::CONTENT_TYPE, "application/x-ndjson"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"channel.jsonl\"",
            ),
        ],
        output,
    )
        .into_response())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InboxPage {
    before: Option<Uuid>,
}
async fn inbox(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws)): Path<(Uuid, Uuid)>,
    Query(q): Query<InboxPage>,
) -> Api<Json<Value>> {
    Ok(page(
        scope(&app, &headers, org, ws)
            .await?
            .inbox(q.before)
            .await
            .map_err(status)?,
        50,
        "message_id",
    ))
}
async fn list(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, id)): Path<(Uuid, Uuid)>,
) -> Api<Json<Value>> {
    Ok(every(
        scope(&app, &headers, org, id)
            .await?
            .channels()
            .await
            .map_err(status)?,
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewChannel {
    title: String,
    private: bool,
}
async fn create(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, id)): Path<(Uuid, Uuid)>,
    Json(body): Json<NewChannel>,
) -> Api<(StatusCode, Json<Value>)> {
    let id = scope(&app, &headers, org, id)
        .await?
        .create(&body.title, body.private)
        .await
        .map_err(status)?;
    Ok((StatusCode::CREATED, Json(json!({"id":id}))))
}
async fn join(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
) -> Api<StatusCode> {
    scope(&app, &headers, t.org, t.workspace)
        .await?
        .join(t.channel)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReadState {
    read_seq: Option<i64>,
    muted: Option<bool>,
}
async fn read_state(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Json(body): Json<ReadState>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    let read = ws
        .read_state(t.channel, body.read_seq, body.muted)
        .await
        .map_err(status)?;
    app.live.own(t.org, t.workspace, &ws);
    Ok(Json(json!({"read_seq":read})))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewMessage {
    text: String,
    thread_id: Option<Uuid>,
    reference: Option<Reference>,
    #[serde(default)]
    mentions: Vec<Uuid>,
    #[serde(default)]
    mention_channel: bool,
    mention_group_id: Option<Uuid>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Reference {
    kind: ReferenceKind,
    message_id: Uuid,
    version: i64,
}
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum ReferenceKind {
    Quote,
    Forward,
}
fn single<'a>(headers: &'a HeaderMap, name: &str) -> Api<&'a str> {
    let mut values = headers.get_all(name).iter();
    let first = values.next().ok_or(StatusCode::PRECONDITION_REQUIRED)?;
    if values.next().is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    first.to_str().map_err(|_| StatusCode::BAD_REQUEST)
}
async fn send(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Json(body): Json<NewMessage>,
) -> Api<(StatusCode, Json<Value>)> {
    let target = scope(&app, &headers, t.org, t.workspace).await?;
    let key = Uuid::parse_str(single(&headers, "idempotency-key")?)
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    let id = target
        .publish(
            t.channel,
            key,
            body.thread_id,
            body.text,
            slook_storage::messaging::tools::Extras {
                reference: body
                    .reference
                    .map(|r| slook_storage::messaging::tools::Reference {
                        message: r.message_id,
                        version: r.version,
                        forward: matches!(r.kind, ReferenceKind::Forward),
                    }),
                mentions: body.mentions,
                mention_channel: body.mention_channel,
                mention_group_id: body.mention_group_id,
            },
        )
        .await
        .map_err(status)?;
    Ok((StatusCode::CREATED, Json(json!({"id":id}))))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Semantic {
    model: String,
    vector: Vec<f32>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Search {
    q: String,
    channel_id: Option<Uuid>,
    author_id: Option<Uuid>,
    thread_id: Option<Uuid>,
    semantic: Option<Semantic>,
    #[serde(default)]
    clipstral: bool,
}
async fn search(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws)): Path<(Uuid, Uuid)>,
    Json(body): Json<Search>,
) -> Api<Json<Value>> {
    let mut target = scope(&app, &headers, org, ws).await?;
    let mut embedding = body.semantic;
    if body.clipstral {
        if embedding.is_some()
            || body.q.trim().is_empty()
            || body.q.len() > 256
            || body.q.contains('\0')
        {
            return Err(StatusCode::UNPROCESSABLE_ENTITY);
        }
        if let Some(encoder) = &app.encoder {
            target.check_access().await.map_err(status)?;
            if let Ok(Some(vector)) = tokio::time::timeout(
                std::time::Duration::from_secs(3),
                encoder.encode(body.q.as_bytes().to_vec(), false),
            )
            .await
            {
                embedding = Some(Semantic {
                    model: encoder.model.clone(),
                    vector,
                });
            }
            target = scope(&app, &headers, org, ws).await?;
        }
    }
    let semantic = embedding
        .as_ref()
        .map(|s| (s.model.as_str(), s.vector.as_slice()));
    Ok(every(
        target
            .search(
                &body.q,
                body.channel_id,
                body.author_id,
                body.thread_id,
                semantic,
            )
            .await
            .map_err(status)?,
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Filter {
    after: Option<i64>,
    before: Option<i64>,
    thread_id: Option<Uuid>,
    q: Option<String>,
    #[serde(default)]
    roots: bool,
}
async fn history(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Query(f): Query<Filter>,
) -> Api<Json<Value>> {
    let position = match (f.after, f.before) {
        (Some(_), Some(_)) => return Err(StatusCode::UNPROCESSABLE_ENTITY),
        (None, Some(seq)) => Position::Before(seq),
        (after, None) => Position::After(after.unwrap_or(0)),
    };
    let items = scope(&app, &headers, t.org, t.workspace)
        .await?
        .history(t.channel, position, f.thread_id, f.roots, f.q.as_deref())
        .await
        .map_err(status)?;
    Ok(page(items, 100, "seq"))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Cursor {
    #[serde(default)]
    after: i64,
}
async fn changes(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Query(c): Query<Cursor>,
) -> Api<Json<Value>> {
    let items = scope(&app, &headers, t.org, t.workspace)
        .await?
        .changes(t.channel, c.after)
        .await
        .map_err(status)?;
    Ok(page(items, 100, "seq"))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Edit {
    text: String,
}
async fn edit(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
    Json(body): Json<Edit>,
) -> Api<Json<Value>> {
    revise(&app, &headers, t, Some(&body.text)).await
}
async fn remove(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
) -> Api<Json<Value>> {
    revise(&app, &headers, t, None).await
}
fn expected_version(headers: &HeaderMap) -> Api<i64> {
    single(headers, "if-match")?
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|v| *v > 0)
        .ok_or(StatusCode::BAD_REQUEST)
}
async fn revise(
    app: &App,
    headers: &HeaderMap,
    t: MessageTarget,
    text: Option<&str>,
) -> Api<Json<Value>> {
    let target = scope(app, headers, t.org, t.workspace).await?;
    let expected = expected_version(headers)?;
    let version = target
        .revise(t.channel, t.message, expected, text)
        .await
        .map_err(status)?;
    app.live.signal(t.org, t.workspace, Some(t.channel));
    if text.is_none() {
        files::cleanup(app, &target, t.org).await;
    }
    Ok(Json(json!({"version":version})))
}

#[derive(Deserialize)]
struct Reaction {
    org: Uuid,
    workspace: Uuid,
    channel: Uuid,
    message: Uuid,
    emoji: String,
}
async fn reaction(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Reaction>,
    method: axum::http::Method,
) -> Api<StatusCode> {
    let target = scope(&app, &headers, t.org, t.workspace).await?;
    target
        .react(
            t.channel,
            t.message,
            &t.emoji,
            method == axum::http::Method::PUT,
        )
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}

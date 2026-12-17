use super::{
    Api, App, HeaderMap, Json, MessageTarget, Path, Query, Router, State, StatusCode, Target, Uuid,
    Value, expected_version, files, get, json, members::recent, patch, scope, status,
};
use serde::Deserialize;
use slook_domain::{
    channel::{Change, Posting},
    ids::PrincipalId,
};
use slook_storage::messaging::sync::Alerts;

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route(
            "/channels/{channel}",
            get(details).patch(update).delete(remove),
        )
        .route("/channels/{channel}/preferences", patch(organize))
        .route(
            "/channels/{channel}/messages/{message}/moderation",
            axum::routing::delete(moderate),
        )
}
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Publication {
    Participants,
    Managers,
}
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
enum Settings {
    Edit {
        title: Option<String>,
        topic: Option<String>,
        description: Option<String>,
    },
    Posting {
        posting: Publication,
    },
    Archive {},
    Restore {},
    MakePrivate {},
    PublishHistory {
        confirm_seq: i64,
    },
    Promote {
        principal_id: Uuid,
    },
    Demote {
        principal_id: Uuid,
    },
    Transfer {
        principal_id: Uuid,
    },
}
fn principal(id: Uuid) -> Api<PrincipalId> {
    id.try_into().map_err(|_| StatusCode::UNPROCESSABLE_ENTITY)
}
impl Settings {
    fn change(&self) -> Api<Change<'_>> {
        Ok(match self {
            Self::Edit {
                title,
                topic,
                description,
            } => Change::Edit {
                title: title.as_deref(),
                topic: topic.as_deref(),
                description: description.as_deref(),
            },
            Self::Posting { posting } => Change::Posting(match posting {
                Publication::Participants => Posting::Participants,
                Publication::Managers => Posting::Managers,
            }),
            Self::Archive {} => Change::Archive,
            Self::Restore {} => Change::Restore,
            Self::MakePrivate {} => Change::MakePrivate,
            Self::PublishHistory { confirm_seq } => Change::PublishHistory(*confirm_seq),
            Self::Promote { principal_id } => Change::Promote(principal(*principal_id)?),
            Self::Demote { principal_id } => Change::Demote(principal(*principal_id)?),
            Self::Transfer { principal_id } => Change::Transfer(principal(*principal_id)?),
        })
    }
}
async fn details(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    Ok(Json(ws.channel(t.channel).await.map_err(status)?))
}
async fn update(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Json(body): Json<Settings>,
) -> Api<Json<Value>> {
    let ws = recent(&app, &headers, t.org, t.workspace).await?;
    let version = ws
        .configure(t.channel, expected_version(&headers)?, body.change()?)
        .await
        .map_err(status)?;
    Ok(Json(json!({"settings_version":version})))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Confirm {
    confirm_seq: i64,
}
async fn remove(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Query(q): Query<Confirm>,
) -> Api<StatusCode> {
    let ws = recent(&app, &headers, t.org, t.workspace).await?;
    ws.configure(
        t.channel,
        expected_version(&headers)?,
        Change::Delete(q.confirm_seq),
    )
    .await
    .map_err(status)?;
    app.live.signal(t.org, t.workspace, Some(t.channel));
    files::cleanup(&app, &ws, t.org).await;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Preferences {
    favorite: Option<bool>,
    section: Option<String>,
    alerts: Option<Notify>,
}
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Notify {
    Relevant,
    All,
}
async fn organize(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Json(body): Json<Preferences>,
) -> Api<StatusCode> {
    let ws = scope(&app, &headers, t.org, t.workspace).await?;
    let alerts = body.alerts.map(|mode| match mode {
        Notify::Relevant => Alerts::Relevant,
        Notify::All => Alerts::All,
    });
    ws.organize(t.channel, body.favorite, body.section.as_deref(), alerts)
        .await
        .map_err(status)?;
    app.live.own(t.org, t.workspace, &ws);
    Ok(StatusCode::NO_CONTENT)
}
async fn moderate(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<MessageTarget>,
) -> Api<Json<Value>> {
    let ws = recent(&app, &headers, t.org, t.workspace).await?;
    let version = ws
        .moderate(t.channel, t.message, expected_version(&headers)?)
        .await
        .map_err(status)?;
    app.live.signal(t.org, t.workspace, Some(t.channel));
    files::cleanup(&app, &ws, t.org).await;
    Ok(Json(json!({"version":version})))
}

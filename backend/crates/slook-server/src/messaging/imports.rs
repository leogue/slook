use super::{
    Api, App, HeaderMap, Json, Path, Router, State, StatusCode, Uuid, Value, get, members::recent,
    post, single, status,
};
use axum::{
    body::{Body, to_bytes},
    http::Method,
};
use std::time::Duration;
use tokio::{sync::Semaphore, time::timeout};

static UPLOAD: Semaphore = Semaphore::const_new(1);

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/imports/slack", post(stage))
        .route("/imports/slack/{batch}", get(batch).delete(batch))
        .route("/imports/slack/{batch}/publish", post(publish))
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Approval {
    team_id: String,
    sha256: String,
    accept_text_only: bool,
}
async fn publish(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, id)): Path<(Uuid, Uuid, Uuid)>,
    Json(body): Json<Approval>,
) -> Api<Json<Value>> {
    if !body.accept_text_only {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    Ok(Json(
        recent(&app, &headers, org, ws)
            .await?
            .publish_slack(id, &body.team_id, &body.sha256)
            .await
            .map_err(status)?,
    ))
}
async fn stage(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws)): Path<(Uuid, Uuid)>,
    body: Body,
) -> Api<Json<Value>> {
    recent(&app, &headers, org, ws)
        .await?
        .check_import_owner()
        .await
        .map_err(status)?;
    if single(&headers, "content-type")? != "application/zip" {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let team = single(&headers, "slook-slack-team")?;
    if !(2..=64).contains(&team.len())
        || !team.starts_with('T')
        || !team
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let permit = UPLOAD
        .try_acquire()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    // Raw Body bypasses the JSON extractor limit. Bound it here, after authorization.
    let bytes = timeout(Duration::from_secs(30), to_bytes(body, 8 * 1024 * 1024))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
    let (plan, _permit) =
        tokio::task::spawn_blocking(move || (slook_import::prepare(bytes.to_vec()), permit))
            .await
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
    let plan = plan.map_err(|_| StatusCode::UNPROCESSABLE_ENTITY)?;
    Ok(Json(
        recent(&app, &headers, org, ws)
            .await?
            .stage_slack(team, &plan)
            .await
            .map_err(status)?,
    ))
}
async fn batch(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, id)): Path<(Uuid, Uuid, Uuid)>,
    method: Method,
) -> Api<Json<Value>> {
    Ok(Json(
        recent(&app, &headers, org, ws)
            .await?
            .slack_batch(id, method == Method::DELETE)
            .await
            .map_err(status)?,
    ))
}

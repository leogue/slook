use super::{
    Api, App, HeaderMap, Json, Path, Router, State, StatusCode, Target, Uuid, Value, get, json,
    members, post, scope, status,
};
use serde::Deserialize;
use slook_domain::mission::EvidenceAction;

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/channels/{channel}/evidence-agent", post(enable))
        .route("/channels/{channel}/missions", post(queue))
        .route(
            "/channels/{channel}/missions/{mission}",
            get(step).post(step).delete(step),
        )
}
async fn enable(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
) -> Api<(StatusCode, Json<Value>)> {
    let id = members::recent(&app, &headers, t.org, t.workspace)
        .await?
        .enable_evidence(t.channel)
        .await
        .map_err(status)?;
    Ok((StatusCode::CREATED, Json(json!({"agent_id":id}))))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Mission {
    agent_id: Uuid,
    objective: String,
}
async fn queue(
    State(app): State<App>,
    headers: HeaderMap,
    Path(t): Path<Target>,
    Json(body): Json<Mission>,
) -> Api<(StatusCode, Json<Value>)> {
    let id = scope(&app, &headers, t.org, t.workspace)
        .await?
        .queue_evidence(t.channel, body.agent_id, &body.objective)
        .await
        .map_err(status)?;
    Ok((StatusCode::CREATED, Json(json!({"id":id}))))
}
async fn step(
    State(app): State<App>,
    headers: HeaderMap,
    Path((org, ws, c, id)): Path<(Uuid, Uuid, Uuid, Uuid)>,
    method: axum::http::Method,
) -> Api<Json<Value>> {
    let action = match method {
        axum::http::Method::POST => EvidenceAction::Run,
        axum::http::Method::DELETE => EvidenceAction::Cancel,
        _ => EvidenceAction::Inspect,
    };
    Ok(Json(
        scope(&app, &headers, org, ws)
            .await?
            .evidence(c, id, action)
            .await
            .map_err(status)?,
    ))
}

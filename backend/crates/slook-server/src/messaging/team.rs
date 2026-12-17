use super::{
    Api, App, HeaderMap, Json, Path, Query, Router, State, StatusCode, Uuid, Value, every, get,
    json, members::recent, page, patch, scope, single, status,
};
use axum::{
    body::Bytes,
    routing::{delete, put},
};
use serde::Deserialize;
use slook_storage::messaging::team::{Action, Profile, Report};

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/invitations", get(invitations).post(invite))
        .route("/invitations/{principal}", delete(cancel))
        .route("/team-events", get(events))
        .route("/suspended", get(suspended))
        .route("/members/{principal}/access", patch(access))
        .route("/profile", patch(profile))
        .route("/profile/avatar", put(upload).delete(clear))
        .route("/members/{principal}/avatar", get(avatar))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Invitation {
    display_name: String,
    guest: bool,
}
async fn invite(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
    Json(body): Json<Invitation>,
) -> Api<(StatusCode, Json<Value>)> {
    let ws = recent(&app, &headers, o, w).await?;
    let (principal, token) = ws
        .invite(&body.display_name, body.guest)
        .await
        .map_err(status)?;
    Ok((
        StatusCode::CREATED,
        Json(json!({"principal_id":principal,"enrollment":token.expose()})),
    ))
}
async fn cancel(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w, p)): Path<(Uuid, Uuid, Uuid)>,
) -> Api<StatusCode> {
    recent(&app, &headers, o, w)
        .await?
        .cancel_invitation(p)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn invitations(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
) -> Api<Json<Value>> {
    Ok(every(
        recent(&app, &headers, o, w)
            .await?
            .team_list(Report::Invitations)
            .await
            .map_err(status)?,
    ))
}
async fn suspended(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
) -> Api<Json<Value>> {
    Ok(every(
        recent(&app, &headers, o, w)
            .await?
            .team_list(Report::Suspended)
            .await
            .map_err(status)?,
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Cursor {
    before: Option<i64>,
}
async fn events(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
    Query(q): Query<Cursor>,
) -> Api<Json<Value>> {
    Ok(page(
        recent(&app, &headers, o, w)
            .await?
            .team_list(Report::Events(q.before))
            .await
            .map_err(status)?,
        50,
        "id",
    ))
}
#[derive(Deserialize)]
#[serde(rename_all = "snake_case", tag = "action", deny_unknown_fields)]
enum Access {
    Admin {},
    Member {},
    Suspend {},
    Reactivate {},
}
async fn access(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w, p)): Path<(Uuid, Uuid, Uuid)>,
    Json(body): Json<Access>,
) -> Api<StatusCode> {
    let op = match body {
        Access::Admin {} => Action::Admin,
        Access::Member {} => Action::Member,
        Access::Suspend {} => Action::Suspend,
        Access::Reactivate {} => Action::Reactivate,
    };
    recent(&app, &headers, o, w)
        .await?
        .team_action(p, op)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Fields {
    display_name: Option<String>,
    status: Option<String>,
    given_name: Option<String>,
    family_name: Option<String>,
    email: Option<String>,
    title: Option<String>,
}
async fn profile(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
    Json(body): Json<Fields>,
) -> Api<StatusCode> {
    scope(&app, &headers, o, w)
        .await?
        .profile(Profile::Fields(slook_storage::messaging::team::Fields {
            display_name: body.display_name.as_deref(),
            status: body.status.as_deref(),
            given_name: body.given_name.as_deref(),
            family_name: body.family_name.as_deref(),
            email: body.email.as_deref(),
            title: body.title.as_deref(),
        }))
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn upload(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
    body: Bytes,
) -> Api<StatusCode> {
    if single(&headers, "content-type")? != "application/octet-stream" {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    scope(&app, &headers, o, w)
        .await?
        .profile(Profile::Avatar(Some(&body)))
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn clear(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
) -> Api<StatusCode> {
    scope(&app, &headers, o, w)
        .await?
        .profile(Profile::Avatar(None))
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn avatar(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w, p)): Path<(Uuid, Uuid, Uuid)>,
) -> Api<Vec<u8>> {
    scope(&app, &headers, o, w)
        .await?
        .avatar(p)
        .await
        .map_err(status)
}

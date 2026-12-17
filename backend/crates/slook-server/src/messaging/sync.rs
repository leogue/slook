use super::{
    Api, App, HeaderMap, Json, Path, Query, Router, State, StatusCode, Uuid, Value, every, get,
    scope, status,
};
use serde::{Deserialize, Deserializer};
use slook_storage::messaging::sync::{Preferences, QuietHours};

pub(super) fn routes() -> Router<App> {
    Router::new()
        .route("/live", get(crate::live::connect))
        .route("/sync", get(sync))
        .route("/presence", get(presence))
        .route("/preferences", get(preferences).patch(update))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Cursor {
    after: Option<i64>,
}
async fn sync(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
    Query(q): Query<Cursor>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, o, w).await?;
    Ok(Json(ws.sync(q.after, None).await.map_err(status)?))
}
async fn presence(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, o, w).await?;
    Ok(every(crate::live::presence(&app, &ws, (o, w)).await?))
}
async fn preferences(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, o, w).await?;
    Ok(Json(ws.preferences().await.map_err(status)?))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Range {
    from: String,
    to: String,
    timezone: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Update {
    replies: Option<bool>,
    threads: Option<bool>,
    channel_mentions: Option<bool>,
    show_presence: Option<bool>,
    snooze_minutes: Option<i32>,
    // Absent keeps the range, an explicit null removes it.
    #[serde(default, deserialize_with = "present")]
    quiet_hours: Option<Option<Range>>,
}
fn present<'de, D: Deserializer<'de>>(value: D) -> Result<Option<Option<Range>>, D::Error> {
    Option::deserialize(value).map(Some)
}
/// `HH:MM`, 24-hour clock, in minutes since midnight.
fn minute(text: &str) -> Api<i16> {
    let parse = |part: &str, limit: i16| {
        (part.len() == 2 && part.bytes().all(|b| b.is_ascii_digit()))
            .then(|| part.parse::<i16>().ok())
            .flatten()
            .filter(|n| *n < limit)
    };
    text.split_once(':')
        .and_then(|(h, m)| Some(parse(h, 24)? * 60 + parse(m, 60)?))
        .ok_or(StatusCode::UNPROCESSABLE_ENTITY)
}
async fn update(
    State(app): State<App>,
    headers: HeaderMap,
    Path((o, w)): Path<(Uuid, Uuid)>,
    Json(body): Json<Update>,
) -> Api<Json<Value>> {
    let ws = scope(&app, &headers, o, w).await?;
    let quiet_hours = match &body.quiet_hours {
        None => None,
        Some(None) => Some(None),
        Some(Some(q)) => Some(Some(QuietHours {
            from: minute(&q.from)?,
            to: minute(&q.to)?,
            timezone: &q.timezone,
        })),
    };
    ws.set_preferences(Preferences {
        replies: body.replies,
        threads: body.threads,
        channel_mentions: body.channel_mentions,
        show_presence: body.show_presence,
        snooze_minutes: body.snooze_minutes,
        quiet_hours,
    })
    .await
    .map_err(status)?;
    if body.show_presence.is_some() {
        // Everyone must reconsider what they display, not only this account.
        app.live.signal(o, w, None);
    } else {
        app.live.own(o, w, &ws);
    }
    Ok(Json(ws.preferences().await.map_err(status)?))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clock_and_nullable_range_are_strict() {
        assert_eq!(minute("00:00"), Ok(0));
        assert_eq!(minute("23:59"), Ok(1439));
        for bad in [
            "24:00", "7:00", "07:60", "+7:00", "0700", "07:00:00", "é:00",
        ] {
            assert!(minute(bad).is_err(), "{bad}");
        }
        let parse = |text| serde_json::from_str::<Update>(text).unwrap().quiet_hours;
        assert!(parse("{}").is_none());
        assert!(parse(r#"{"quiet_hours":null}"#).is_some_and(|v| v.is_none()));
    }
}

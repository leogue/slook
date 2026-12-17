//! One error format and one collection format for the whole API.
use axum::{
    Json,
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};

/// Stable machine-readable reason. It only depends on the status: handlers can
/// never leak a detail that the status code did not already reveal.
fn code(status: StatusCode) -> &'static str {
    match status.as_u16() {
        400 => "invalid_request",
        401 => "unauthenticated",
        403 => "recent_authentication_required",
        404 => "not_found",
        405 => "method_not_allowed",
        408 => "request_timeout",
        409 => "conflict",
        410 => "cursor_expired",
        412 => "version_mismatch",
        413 => "payload_too_large",
        415 => "unsupported_media_type",
        422 => "invalid_content",
        426 => "upgrade_required",
        428 => "precondition_required",
        429 => "too_many_requests",
        503 => "unavailable",
        504 => "processing_timeout",
        _ => "internal_error",
    }
}
pub(crate) fn problem(status: StatusCode, code: &str) -> Response {
    let body = json!({"title":status.canonical_reason().unwrap_or("Error"),"status":status.as_u16(),"code":code});
    let mut res = (status, body.to_string()).into_response();
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/problem+json"),
    );
    res
}
/// Replace any body, including framework diagnostics. Keep headers such as Allow.
pub(crate) fn uniform(mut res: Response) -> Response {
    let template = problem(res.status(), code(res.status()));
    res.headers_mut().remove(header::CONTENT_LENGTH);
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        template.headers()[header::CONTENT_TYPE].clone(),
    );
    *res.body_mut() = template.into_body();
    res
}

/// Complete collection: there is no following page.
pub(crate) fn every(items: Vec<Value>) -> Json<Value> {
    Json(json!({"items":items,"next":null}))
}
/// `next` goes back unchanged in the cursor parameter of the same route. A full
/// page may be followed by an empty one.
pub(crate) fn page(items: Vec<Value>, size: usize, key: &str) -> Json<Value> {
    let next = (items.len() >= size)
        .then(|| items.last().map(|item| item[key].clone()))
        .flatten();
    Json(json!({"items":items,"next":next}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;

    #[test]
    fn only_a_full_page_has_a_following_cursor() {
        let rows = |n: u64| (1..=n).map(|seq| json!({"seq":seq})).collect::<Vec<_>>();
        assert_eq!(page(rows(0), 2, "seq").0, json!({"items":[],"next":null}));
        assert_eq!(page(rows(1), 2, "seq").0["next"], Value::Null);
        assert_eq!(page(rows(2), 2, "seq").0["next"], 2);
    }
    #[test]
    fn every_error_replaces_its_body_and_keeps_protocol_headers() {
        let mut res = (StatusCode::METHOD_NOT_ALLOWED, Body::from("secret")).into_response();
        res.headers_mut()
            .insert(header::ALLOW, HeaderValue::from_static("GET"));
        let res = uniform(res);
        assert_eq!(res.headers()[header::ALLOW], "GET");
        assert_eq!(
            res.headers()[header::CONTENT_TYPE],
            "application/problem+json"
        );
        assert_eq!(code(StatusCode::BAD_GATEWAY), "internal_error");
    }
}

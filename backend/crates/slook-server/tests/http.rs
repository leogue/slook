use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode, header},
    response::Response,
};
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use tower::ServiceExt;

const ORIGIN: &str = "https://login.example.com";
fn app() -> Router {
    // These boundary checks must run before any data access.
    let db = PgPoolOptions::new().connect_lazy_with(
        PgConnectOptions::new_without_pgpass()
            .host("127.0.0.1")
            .port(1),
    );
    slook_server::router(ORIGIN, db.clone(), db).unwrap()
}
async fn request(
    app: &Router,
    method: &str,
    path: &str,
    origin: Option<&str>,
    cookie: Option<&str>,
    body: &str,
) -> Response {
    let mut builder = Request::builder()
        .method(method)
        .uri(path)
        .header(header::CONTENT_TYPE, "application/json");
    if let Some(value) = origin {
        builder = builder.header(header::ORIGIN, value)
    }
    if let Some(value) = cookie {
        builder = builder.header(header::COOKIE, value)
    }
    let res = app
        .clone()
        .oneshot(builder.body(Body::from(body.to_owned())).unwrap())
        .await
        .unwrap();
    assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store");
    res
}
#[tokio::test]
async fn deny_missing_and_wrong_origin_before_mutation() {
    let app = app();
    for origin in [
        None,
        Some("null"),
        Some("https://other.example.com"),
        Some("https://login.example.com:8443"),
    ] {
        let response = request(&app, "POST", "/v1/auth/login/start", origin, None, "{}").await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        assert!(!response.headers().contains_key(header::SET_COOKIE));
    }
}
#[tokio::test]
async fn flow_cookie_is_secure_and_consumed_even_on_invalid_json() {
    let app = app();
    let res = request(
        &app,
        "POST",
        "/v1/auth/login/start",
        Some(ORIGIN),
        None,
        "{}",
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let set = res.headers()[header::SET_COOKIE].to_str().unwrap();
    for field in [
        "__Host-slook-flow=",
        "Path=/",
        "Secure",
        "HttpOnly",
        "SameSite=Strict",
        "Max-Age=120",
    ] {
        assert!(set.contains(field));
    }
    let cookie = set.split(';').next().unwrap();
    for expected in [StatusCode::BAD_REQUEST, StatusCode::UNAUTHORIZED] {
        let bad = request(
            &app,
            "POST",
            "/v1/auth/login/finish",
            Some(ORIGIN),
            Some(cookie),
            "malformed-secret",
        )
        .await;
        assert_eq!(bad.status(), expected);
        assert!(to_bytes(bad.into_body(), 1024).await.unwrap().is_empty());
    }
}
#[tokio::test]
async fn reject_ambiguous_session_cookie_and_unauthenticated_access() {
    let app = app();
    let value = slook_storage::identity::Token::generate().unwrap();
    let cookie = format!("__Host-slook={0}; __Host-slook={0}", value.expose());
    assert_eq!(
        request(&app, "GET", "/v1/me", None, Some(&cookie), "")
            .await
            .status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        request(&app, "GET", "/v1/me", None, None, "")
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        request(
            &app,
            "POST",
            "/v1/auth/register/start",
            Some(ORIGIN),
            None,
            "{}"
        )
        .await
        .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        request(&app, "GET", "/healthz", None, None, "")
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
}

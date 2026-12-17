//! The published contract and the router must describe exactly the same routes.
use axum::{
    body::Body,
    http::{Request, StatusCode, header},
};
use serde_json::Value;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
};
use tower::ServiceExt;

const ORIGIN: &str = "https://login.example.com";
const WORKSPACE: &str = "/v1/organizations/{org}/workspaces/{workspace}";
const METHODS: [&str; 5] = ["get", "post", "put", "patch", "delete"];

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).to_owned()
}
fn contract() -> Value {
    serde_json::from_str(&fs::read_to_string(root().join("../../openapi.json")).unwrap()).unwrap()
}
fn sources(dir: &Path, found: &mut Vec<(bool, String)>) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            sources(&path, found);
        } else {
            let nested = !path.ends_with("src/lib.rs");
            found.push((nested, fs::read_to_string(path).unwrap()));
        }
    }
}
/// Axum cannot list its routes: read their templates, then ask the router itself
/// which methods it accepts.
fn templates() -> BTreeSet<String> {
    let mut files = Vec::new();
    sources(&root().join("src"), &mut files);
    let mut paths = BTreeSet::new();
    for (nested, text) in files {
        for call in text.split(".route(").skip(1) {
            let literal = call.trim_start().strip_prefix('"').expect("literal path");
            let path = &literal[..literal.find('"').unwrap()];
            paths.insert(if nested {
                format!("{WORKSPACE}{path}")
            } else {
                path.to_owned()
            });
        }
    }
    paths
}

#[tokio::test]
async fn contract_lists_every_route_and_no_other() {
    let db = PgPoolOptions::new().connect_lazy_with(
        PgConnectOptions::new_without_pgpass()
            .host("127.0.0.1")
            .port(1),
    );
    let app = slook_server::router(ORIGIN, db.clone(), db).unwrap();
    let mut served = BTreeSet::new();
    for template in templates() {
        let path: String = template
            .split('/')
            .map(|part| {
                if part.starts_with('{') {
                    "018f1234-5678-7000-8000-000000000001"
                } else {
                    part
                }
            })
            .collect::<Vec<_>>()
            .join("/");
        for method in METHODS {
            let req = Request::builder()
                .method(method.to_uppercase().as_str())
                .uri(&path)
                .header(header::ORIGIN, ORIGIN)
                .body(Body::empty())
                .unwrap();
            let status = app.clone().oneshot(req).await.unwrap().status();
            assert_ne!(status, StatusCode::NOT_FOUND, "{method} {template}");
            if status != StatusCode::METHOD_NOT_ALLOWED {
                served.insert(format!("{method} {template}"));
            }
        }
    }
    let contract = contract();
    let documented: BTreeSet<_> = contract["paths"]
        .as_object()
        .unwrap()
        .iter()
        .flat_map(|(path, operations)| {
            operations
                .as_object()
                .unwrap()
                .keys()
                .map(move |method| format!("{method} {path}"))
        })
        .collect();
    assert!(served.len() > 90);
    assert_eq!(
        served.difference(&documented).collect::<Vec<_>>(),
        Vec::<&String>::new(),
        "missing from openapi.json"
    );
    assert_eq!(
        documented.difference(&served).collect::<Vec<_>>(),
        Vec::<&String>::new(),
        "not served"
    );
}

fn references<'a>(value: &'a Value, found: &mut Vec<&'a str>) {
    match value {
        Value::Object(fields) => {
            if let Some(Value::String(target)) = fields.get("$ref") {
                found.push(target);
            }
            fields.values().for_each(|v| references(v, found));
        }
        Value::Array(items) => items.iter().for_each(|v| references(v, found)),
        _ => (),
    }
}
#[test]
fn references_resolve_and_operation_names_are_unique() {
    let contract = contract();
    let mut found = Vec::new();
    references(&contract, &mut found);
    for target in found {
        let pointer = target.strip_prefix('#').expect("no external reference");
        assert!(contract.pointer(pointer).is_some(), "{target}");
    }
    let mut names = BTreeSet::new();
    for (path, operations) in contract["paths"].as_object().unwrap() {
        for (method, operation) in operations.as_object().unwrap() {
            let name = operation["operationId"].as_str().unwrap();
            assert!(names.insert(name), "{method} {path}: {name}");
        }
    }
}

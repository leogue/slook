use std::process::Command;

#[test]
fn reports_package_version() {
    let output = Command::new(env!("CARGO_BIN_EXE_slook-import"))
        .arg("--version")
        .output()
        .expect("run slook-import");
    assert!(output.status.success());
    assert_eq!(
        output.stdout,
        format!("slook-import {}\n", env!("CARGO_PKG_VERSION")).as_bytes()
    );
}

#[test]
fn rejects_unexpected_arguments_without_echoing_them() {
    let output = Command::new(env!("CARGO_BIN_EXE_slook-import"))
        .args(["--help", "sensitive-path"])
        .output()
        .expect("run slook-import");
    assert_eq!(output.status.code(), Some(2));
    assert!(output.stdout.is_empty());
    assert!(!String::from_utf8_lossy(&output.stderr).contains("sensitive-path"));
}

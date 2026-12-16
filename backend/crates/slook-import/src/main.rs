use std::{env, process::ExitCode};

fn main() -> ExitCode {
    let mut args = env::args_os().skip(1);
    match (args.next().as_deref().and_then(|s| s.to_str()), args.next()) {
        (Some("--version" | "-V"), None) => println!("slook-import {}", env!("CARGO_PKG_VERSION")),
        (Some("--help" | "-h"), None) => println!("Usage: slook-import [--help | --version]"),
        _ => {
            eprintln!("Invalid arguments. Try slook-import --help");
            return ExitCode::from(2);
        }
    }
    ExitCode::SUCCESS
}

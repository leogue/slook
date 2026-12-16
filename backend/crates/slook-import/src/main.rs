mod inspect;
mod source;

use std::{
    env,
    ffi::OsString,
    io::{self, Write},
    path::PathBuf,
    process::ExitCode,
};

const USAGE: &str = "Usage: slook-import inspect --source <directory-or-zip> [--format json]\n       slook-import --help | --version";

fn source_path(mut args: impl Iterator<Item = OsString>) -> Option<PathBuf> {
    let mut path = None;
    let mut format_seen = false;
    while let Some(flag) = args.next() {
        let value = args.next()?;
        match flag.to_str()? {
            "--source" if path.is_none() && !value.is_empty() => path = Some(value.into()),
            "--format" if !format_seen && value == "json" => format_seen = true,
            _ => return None,
        }
    }
    path
}

fn main() -> ExitCode {
    let mut args = env::args_os().skip(1);
    match args.next().as_deref().and_then(|s| s.to_str()) {
        Some("--version" | "-V") if args.len() == 0 => {
            println!("slook-import {}", env!("CARGO_PKG_VERSION"))
        }
        Some("--help" | "-h") if args.len() == 0 => println!("{USAGE}"),
        Some("inspect") => {
            let Some(path) = source_path(args) else {
                eprintln!("{USAGE}");
                return ExitCode::from(2);
            };
            let report = match inspect::inspect(&path) {
                Ok(report) => report,
                Err(source::Error::Invalid(code)) => inspect::Report::incomplete(code),
                Err(source::Error::Io) => {
                    eprintln!("SOURCE_IO_ERROR");
                    return ExitCode::FAILURE;
                }
            };
            let mut out = io::stdout().lock();
            if serde_json::to_writer(&mut out, &report).is_err()
                || writeln!(out).is_err()
                || out.flush().is_err()
            {
                return ExitCode::FAILURE;
            }
            if report.is_blocked() {
                return ExitCode::from(2);
            }
        }
        _ => {
            eprintln!("{USAGE}");
            return ExitCode::from(2);
        }
    }
    ExitCode::SUCCESS
}

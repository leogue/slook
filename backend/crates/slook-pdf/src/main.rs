//! No credentials, storage or outbound connections. One disposable PDFium process per document.
use axum::{
    Router,
    body::{Body, to_bytes},
    http::StatusCode as Code,
    routing::post,
};
use pdfium_render::prelude::*;
use std::{
    io::{Read, Write},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
    sync::Semaphore,
    time::timeout,
};

static SLOT: Semaphore = Semaphore::const_new(1);
const MAX_INPUT: usize = 8 << 20;
const MAX_OUTPUT: usize = 36 << 20;

// Wire format: page count (u8), then pairs of u32-be length-prefixed UTF-8 and PNG.
fn frame(out: &mut impl Write, data: &[u8]) -> Option<()> {
    out.write_all(&u32::try_from(data.len()).ok()?.to_be_bytes())
        .ok()?;
    out.write_all(data).ok()
}
fn render() -> Option<()> {
    let mut bytes = Vec::new();
    std::io::stdin()
        .take(MAX_INPUT as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() > MAX_INPUT || !bytes.starts_with(b"%PDF-") {
        return None;
    }
    let pdfium = Pdfium::new(Pdfium::bind_to_library("/opt/libpdfium.so").ok()?);
    let document = pdfium.load_pdf_from_byte_slice(&bytes, None).ok()?;
    if !matches!(
        document.permissions().security_handler_revision(),
        Ok(PdfSecurityHandlerRevision::Unprotected)
    ) {
        return None;
    }
    let pages = document.pages();
    let count = pages.len();
    if !(1..=8).contains(&count) {
        return None;
    }
    let mut out = std::io::stdout().lock();
    out.write_all(&[count as u8]).ok()?;
    for i in 0..count {
        let page = pages.get(i).ok()?;
        let (w, h) = (page.width().value, page.height().value);
        if ![w, h].into_iter().all(|n| (1.0..=14400.0).contains(&n)) || w.max(h) > 16.0 * w.min(h) {
            return None;
        }
        let text = page.text().ok()?;
        if !(0..=16384).contains(&text.len()) {
            return None;
        }
        let native = text.all().split_whitespace().collect::<Vec<_>>().join(" ");
        if native.len() > 16384 || native.contains('\0') {
            return None;
        }
        frame(&mut out, native.as_bytes())?;
        let scale = 1024.0 / w.max(h);
        let config = PdfRenderConfig::new()
            .set_target_size((w * scale).round() as i32, (h * scale).round() as i32)
            .render_form_data(false)
            .render_annotations(false);
        let bitmap = page.render_with_config(&config).ok()?;
        let mut png = Vec::new();
        let mut encoder =
            png::Encoder::new(&mut png, bitmap.width() as u32, bitmap.height() as u32);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(&bitmap.as_rgba_bytes()).ok()?;
        writer.finish().ok()?;
        frame(&mut out, &png)?;
    }
    out.flush().ok()
}
async fn process(body: Body) -> Result<Vec<u8>, Code> {
    let bytes = to_bytes(body, MAX_INPUT)
        .await
        .map_err(|_| Code::PAYLOAD_TOO_LARGE)?;
    let mut child = Command::new("/opt/slook-pdf")
        .arg("render")
        .env_clear()
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| Code::SERVICE_UNAVAILABLE)?;
    let mut input = child.stdin.take().unwrap();
    input
        .write_all(&bytes)
        .await
        .map_err(|_| Code::UNPROCESSABLE_ENTITY)?;
    drop(input);
    let mut output = Vec::new();
    child
        .stdout
        .take()
        .unwrap()
        .take(MAX_OUTPUT as u64 + 1)
        .read_to_end(&mut output)
        .await
        .map_err(|_| Code::UNPROCESSABLE_ENTITY)?;
    if output.len() > MAX_OUTPUT || !child.wait().await.is_ok_and(|s| s.success()) {
        return Err(Code::UNPROCESSABLE_ENTITY);
    }
    Ok(output)
}
async fn handle(body: Body) -> Result<Vec<u8>, Code> {
    let _slot = SLOT.try_acquire().map_err(|_| Code::TOO_MANY_REQUESTS)?;
    timeout(Duration::from_secs(20), process(body))
        .await
        .map_err(|_| Code::REQUEST_TIMEOUT)?
}
#[tokio::main(flavor = "current_thread")]
async fn main() {
    if std::env::args().nth(1).as_deref() == Some("render") {
        if render().is_none() {
            std::process::exit(1);
        }
        return;
    }
    let listener = tokio::net::TcpListener::bind("0.0.0.0:8080").await.unwrap();
    axum::serve(listener, Router::new().route("/render", post(handle)))
        .await
        .unwrap();
}

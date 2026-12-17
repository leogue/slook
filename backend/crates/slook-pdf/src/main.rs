//! No credentials, storage or outbound connections. One disposable PDFium process per document.
use axum::{
    Router,
    body::{Body, to_bytes},
    extract::Path,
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
fn input() -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    std::io::stdin()
        .take(MAX_INPUT as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (bytes.len() <= MAX_INPUT && bytes.starts_with(b"%PDF-")).then_some(bytes)
}
fn open<'a>(pdfium: &'a Pdfium, bytes: &'a [u8]) -> Option<PdfDocument<'a>> {
    let document = pdfium.load_pdf_from_byte_slice(bytes, None).ok()?;
    matches!(
        document.permissions().security_handler_revision(),
        Ok(PdfSecurityHandlerRevision::Unprotected)
    )
    .then_some(document)
}
fn library() -> Option<Pdfium> {
    Some(Pdfium::new(
        Pdfium::bind_to_library("/opt/libpdfium.so").ok()?,
    ))
}
fn sane(page: &PdfPage) -> Option<(f32, f32)> {
    let (w, h) = (page.width().value, page.height().value);
    ([w, h].into_iter().all(|n| (1.0..=14400.0).contains(&n)) && w.max(h) <= 16.0 * w.min(h))
        .then_some((w, h))
}
fn png_of(page: &PdfPage, longest: f32) -> Option<Vec<u8>> {
    let (w, h) = sane(page)?;
    let scale = longest / w.max(h);
    let config = PdfRenderConfig::new()
        .set_target_size((w * scale).round() as i32, (h * scale).round() as i32)
        .render_form_data(false)
        .render_annotations(false);
    let bitmap = page.render_with_config(&config).ok()?;
    let mut png = Vec::new();
    let mut encoder = png::Encoder::new(&mut png, bitmap.width() as u32, bitmap.height() as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_compression(png::Compression::Fast);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(&bitmap.as_rgba_bytes()).ok()?;
    writer.finish().ok()?;
    Some(png)
}
/// First page only, whatever the page count, for the preview shown in conversations.
fn preview() -> Option<()> {
    let bytes = input()?;
    let pdfium = library()?;
    let document = open(&pdfium, &bytes)?;
    let page = document.pages().get(0).ok()?;
    let png = png_of(&page, 800.0)?;
    if png.len() > 1 << 20 {
        return None;
    }
    let mut out = std::io::stdout().lock();
    out.write_all(&png).ok()?;
    out.flush().ok()
}
/// One page for the viewer: the page count (u16-be), then the page as a PNG.
fn page(index: Option<String>) -> Option<()> {
    let index: u16 = index?.parse().ok()?;
    let bytes = input()?;
    let pdfium = library()?;
    let document = open(&pdfium, &bytes)?;
    let pages = document.pages();
    let count = u16::try_from(pages.len()).ok()?;
    if index >= count {
        return None;
    }
    let png = png_of(&pages.get(i32::from(index)).ok()?, 1600.0)?;
    if png.len() > 4 << 20 {
        return None;
    }
    let mut out = std::io::stdout().lock();
    out.write_all(&count.to_be_bytes()).ok()?;
    out.write_all(&png).ok()?;
    out.flush().ok()
}
fn render() -> Option<()> {
    let bytes = input()?;
    let pdfium = library()?;
    let document = open(&pdfium, &bytes)?;
    let pages = document.pages();
    let count = pages.len();
    if !(1..=8).contains(&count) {
        return None;
    }
    let mut out = std::io::stdout().lock();
    out.write_all(&[count as u8]).ok()?;
    for i in 0..count {
        let page = pages.get(i).ok()?;
        sane(&page)?;
        let text = page.text().ok()?;
        if !(0..=16384).contains(&text.len()) {
            return None;
        }
        let native = text.all().split_whitespace().collect::<Vec<_>>().join(" ");
        if native.len() > 16384 || native.contains('\0') {
            return None;
        }
        frame(&mut out, native.as_bytes())?;
        frame(&mut out, &png_of(&page, 1024.0)?)?;
    }
    out.flush().ok()
}
async fn process(mode: &'static str, page: u16, body: Body) -> Result<Vec<u8>, Code> {
    let bytes = to_bytes(body, MAX_INPUT)
        .await
        .map_err(|_| Code::PAYLOAD_TOO_LARGE)?;
    let mut child = Command::new("/opt/slook-pdf")
        .arg(mode)
        .arg(page.to_string())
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
async fn handle(mode: &'static str, page: u16, body: Body) -> Result<Vec<u8>, Code> {
    let _slot = SLOT.try_acquire().map_err(|_| Code::TOO_MANY_REQUESTS)?;
    timeout(Duration::from_secs(20), process(mode, page, body))
        .await
        .map_err(|_| Code::REQUEST_TIMEOUT)?
}
#[tokio::main(flavor = "current_thread")]
async fn main() {
    let done = match std::env::args().nth(1).as_deref() {
        Some("render") => Some(render().is_some()),
        Some("preview") => Some(preview().is_some()),
        Some("page") => Some(page(std::env::args().nth(2)).is_some()),
        _ => None,
    };
    if let Some(done) = done {
        std::process::exit(if done { 0 } else { 1 });
    }
    let listener = tokio::net::TcpListener::bind("0.0.0.0:8080").await.unwrap();
    axum::serve(
        listener,
        Router::new()
            .route("/render", post(|body| handle("render", 0, body)))
            .route("/preview", post(|body| handle("preview", 0, body)))
            .route(
                "/page/{n}",
                post(|Path(n): Path<u16>, body| handle("page", n, body)),
            ),
    )
    .await
    .unwrap();
}

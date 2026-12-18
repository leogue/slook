use super::{Api, App, HeaderMap, MessageTarget, StatusCode, Uuid, recent, status};
use slook_storage::messaging::{PdfPage, Workspace};
use std::time::Duration;

const UNAVAILABLE: StatusCode = StatusCode::SERVICE_UNAVAILABLE;
const INVALID: StatusCode = StatusCode::UNPROCESSABLE_ENTITY;

fn frame<'a>(input: &mut &'a [u8], limit: usize) -> Option<&'a [u8]> {
    let size = u32::from_be_bytes(input.get(..4)?.try_into().ok()?) as usize;
    if size > limit {
        return None;
    }
    let (data, tail) = input[4..].split_at_checked(size)?;
    *input = tail;
    Some(data)
}
fn decode(bytes: &[u8]) -> Option<Vec<(&str, &[u8])>> {
    let (&count, mut input) = bytes.split_first()?;
    if !(1..=8).contains(&count) {
        return None;
    }
    let mut pages = Vec::new();
    for _ in 0..count {
        let text = std::str::from_utf8(frame(&mut input, 16384)?).ok()?;
        let png = frame(&mut input, 5 << 20)?;
        if text.contains('\0') || !png.starts_with(b"\x89PNG\r\n\x1a\n") {
            return None;
        }
        pages.push((text, png));
    }
    input.is_empty().then_some(pages)
}
async fn render(bytes: Vec<u8>) -> Api<Vec<u8>> {
    call("render", bytes, 36 << 20).await
}
/// First page as a PNG of at most 1 MiB, by the same isolated renderer.
pub(in crate::messaging) async fn first_page(bytes: Vec<u8>) -> Api<Vec<u8>> {
    let png = call("preview", bytes, 1 << 20).await?;
    if !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(INVALID);
    }
    Ok(png)
}
/// One page for the viewer, and the document's page count.
pub(in crate::messaging) async fn page(bytes: Vec<u8>, index: u16) -> Api<(u16, Vec<u8>)> {
    let out = call(&format!("page/{index}"), bytes, (4 << 20) + 2).await?;
    match out.split_first_chunk::<2>() {
        Some((count, png)) if png.starts_with(b"\x89PNG\r\n\x1a\n") => {
            Ok((u16::from_be_bytes(*count), png.to_vec()))
        }
        _ => Err(INVALID),
    }
}
async fn call(route: &str, bytes: Vec<u8>, limit: usize) -> Api<Vec<u8>> {
    if std::env::var("SLOOK_PDF").as_deref() != Ok("true") {
        return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    }
    let mut response = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| UNAVAILABLE)?
        .post(format!("http://pdf:8080/{route}"))
        .body(bytes)
        .send()
        .await
        .map_err(|_| UNAVAILABLE)?;
    match response.status().as_u16() {
        200 => (),
        422 => return Err(INVALID),
        _ => return Err(UNAVAILABLE),
    }
    let mut output = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| UNAVAILABLE)? {
        if output.len() + chunk.len() > limit {
            return Err(INVALID);
        }
        output.extend_from_slice(&chunk);
    }
    Ok(output)
}
async fn current<'a>(
    app: &'a App,
    headers: &HeaderMap,
    t: &MessageTarget,
    revision: (i64, i64),
    file: Uuid,
) -> Api<Workspace<'a>> {
    let ws = recent(app, headers, t.org, t.workspace).await?;
    let (version, _, epoch) = ws
        .projection_source(t.channel, t.message)
        .await
        .map_err(status)?;
    if (version, epoch) != revision {
        return Err(StatusCode::PRECONDITION_FAILED);
    }
    ws.file_metadata(t.channel, t.message, file)
        .await
        .map_err(status)?;
    Ok(ws)
}
pub(super) async fn index(
    app: &App,
    headers: &HeaderMap,
    t: &MessageTarget,
    revision: (i64, i64),
    file: Uuid,
    data: Vec<u8>,
) -> Api<StatusCode> {
    let encoder = app.encoder.as_ref().ok_or(UNAVAILABLE)?;
    current(app, headers, t, revision, file).await?;
    let output = render(data).await?;
    let mut pages = Vec::new();
    for (text, png) in decode(&output).ok_or(INVALID)? {
        current(app, headers, t, revision, file).await?;
        let visual = encoder
            .encode(png.to_vec(), true)
            .await
            .ok_or(UNAVAILABLE)?;
        let textual = if text.is_empty() {
            None
        } else {
            current(app, headers, t, revision, file).await?;
            // Bound tokenizer input independently of the full lexical index.
            let prefix = &text[..text.floor_char_boundary(1536)];
            Some(
                encoder
                    .encode(prefix.as_bytes().to_vec(), false)
                    .await
                    .ok_or(UNAVAILABLE)?,
            )
        };
        pages.push(PdfPage {
            text: text.to_owned(),
            visual,
            textual,
        });
    }
    current(app, headers, t, revision, file)
        .await?
        .project_pdf(t.channel, t.message, revision, file, &encoder.model, &pages)
        .await
        .map_err(status)?;
    Ok(StatusCode::NO_CONTENT)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_partial_or_oversized_pdf_frames() {
        let page = b"\x01\0\0\0\0\0\0\0\x08\x89PNG\r\n\x1a\n";
        assert_eq!(decode(page).unwrap().len(), 1);
        for n in 0..page.len() {
            assert!(decode(&page[..n]).is_none());
        }
        assert!(decode(&[page.as_slice(), b"extra"].concat()).is_none());
        for bytes in [&b"\x09"[..], b"\0", b"\x01\xff\xff\xff\xff"] {
            assert!(decode(bytes).is_none());
        }
    }
}

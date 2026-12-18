//! What a stored file is, decided from its bytes: never from the name or the type the
//! client declares. The name is only shown, and only after these checks.

/// Media types the server can assert. Anything else is `application/octet-stream`.
pub const MEDIA_TYPES: [&str; 8] = [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "application/zip",
    "text/plain",
    "application/octet-stream",
];

/// Type from the first bytes. Text means valid UTF-8 without control characters other
/// than tabs and line breaks.
pub fn media_type(bytes: &[u8]) -> &'static str {
    let starts = |prefix: &[u8]| bytes.starts_with(prefix);
    if starts(b"%PDF-") {
        "application/pdf"
    } else if starts(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if starts(b"\xff\xd8\xff") {
        "image/jpeg"
    } else if starts(b"GIF87a") || starts(b"GIF89a") {
        "image/gif"
    } else if bytes.len() >= 12 && starts(b"RIFF") && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else if starts(b"PK\x03\x04") || starts(b"PK\x05\x06") {
        "application/zip"
    } else if std::str::from_utf8(bytes).is_ok_and(|text| {
        !text
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\t' | '\n' | '\r'))
    }) {
        "text/plain"
    } else {
        "application/octet-stream"
    }
}

/// The type of a file known only by its first bytes, for one sent in parts. Text is only
/// recognized when every byte was read: a beginning that looks like text says nothing of
/// the rest.
pub fn media_type_of_start(start: &[u8]) -> &'static str {
    match media_type(start) {
        "text/plain" => "application/octet-stream",
        kind => kind,
    }
}

/// A file name to display: 1 to 200 characters, no path, no control characters and no
/// direction override, which could disguise `exe` as `pdf`.
/// Returns the trimmed name, or `None` when it cannot be shown as is.
pub fn display_name(name: &str) -> Option<&str> {
    let name = name.trim();
    let fine = (1..=200).contains(&name.chars().count())
        && !name.chars().any(|c| {
            c.is_control()
                || matches!(c, '/' | '\\' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
        && name != "."
        && name != "..";
    fine.then_some(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn type_comes_from_the_bytes() {
        assert_eq!(media_type(b"%PDF-1.7\n"), "application/pdf");
        assert_eq!(media_type(b"\x89PNG\r\n\x1a\n...."), "image/png");
        assert_eq!(media_type(b"RIFF\0\0\0\0WEBPVP8 "), "image/webp");
        assert_eq!(media_type(b"PK\x03\x04rest"), "application/zip");
        assert_eq!(media_type("Compte rendu\n\tété".as_bytes()), "text/plain");
        assert_eq!(media_type(b"<svg onload=x>\0"), "application/octet-stream");
        assert_eq!(media_type(&[0xff, 0xfe, 0x00]), "application/octet-stream");
        assert_eq!(media_type_of_start(b"%PDF-1.7\n"), "application/pdf");
        assert_eq!(
            media_type_of_start(b"Compte rendu"),
            "application/octet-stream"
        );
        assert!(MEDIA_TYPES.contains(&media_type(b"anything")));
    }

    #[test]
    fn names_are_shown_only_when_safe() {
        assert_eq!(display_name("  Plan T4.pdf "), Some("Plan T4.pdf"));
        assert_eq!(display_name("../etc/passwd"), None);
        assert_eq!(display_name("a\\b.txt"), None);
        assert_eq!(display_name("nom\u{202e}fdp.exe"), None);
        assert_eq!(display_name(""), None);
        assert_eq!(display_name(&"x".repeat(201)), None);
    }
}

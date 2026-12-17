use super::{
    File, Instant, Invalid, Io, MAX_ENTRIES, MAX_FILE, MAX_TOTAL, Read, Result, check_time,
};
use std::{
    collections::{BTreeMap, HashSet},
    io::Cursor,
};
use unicode_normalization::UnicodeNormalization;
use zip::{CompressionMethod, ZipArchive};

const MAX_ARCHIVE: u64 = 32 * 1024 * 1024;
pub(crate) struct Archive {
    zip: ZipArchive<Cursor<Vec<u8>>>,
    root: Vec<String>,
    channels: BTreeMap<String, Vec<String>>,
}
impl Archive {
    pub fn open(file: &File, started: Instant) -> Result<Self> {
        let meta = file.metadata().map_err(|_| Io)?;
        if !meta.is_file() || meta.len() > MAX_ARCHIVE {
            return Err(Invalid("ARCHIVE_LIMIT"));
        }
        // Snapshot once: central directory and payload cannot change between checks.
        let mut bytes = Vec::new();
        file.take(MAX_ARCHIVE + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| Io)?;
        Self::from_bytes(bytes, started, MAX_TOTAL)
    }
    pub(crate) fn from_bytes(bytes: Vec<u8>, started: Instant, limit: u64) -> Result<Self> {
        if bytes.len() as u64 > MAX_ARCHIVE {
            return Err(Invalid("ARCHIVE_LIMIT"));
        }
        let mut zip = ZipArchive::new(Cursor::new(bytes)).map_err(|_| Invalid("INVALID_ZIP"))?;
        if zip.len() > MAX_ENTRIES {
            return Err(Invalid("ENTRY_LIMIT"));
        }
        zip.validate_header_consistency()
            .map_err(|_| Invalid("INVALID_ZIP"))?;
        if zip
            .has_overlapping_entries()
            .map_err(|_| Invalid("INVALID_ZIP"))?
        {
            return Err(Invalid("UNSAFE_ENTRY"));
        }
        let mut root = Vec::new();
        let mut channels = BTreeMap::<String, Vec<String>>::new();
        let mut seen = HashSet::new();
        let mut remaining = limit;
        for index in 0..zip.len() {
            check_time(started)?;
            let item = zip
                .by_index_raw(index)
                .map_err(|_| Invalid("INVALID_ZIP"))?;
            let decoded = item.name().map_err(|_| Invalid("INVALID_NAME"))?;
            let name = decoded.as_ref();
            let kind = item.unix_mode().unwrap_or_default() & 0o170000;
            if item.encrypted()
                || item.is_symlink()
                || !matches!(
                    item.compression(),
                    CompressionMethod::Stored | CompressionMethod::Deflated
                )
                || (kind != 0 && kind != if item.is_dir() { 0o040000 } else { 0o100000 })
                || name.as_bytes() != item.name_raw()
                || name.contains(['\\', ':'])
                || name.chars().any(char::is_control)
            {
                return Err(Invalid("UNSAFE_ENTRY"));
            }
            if item.size() > MAX_FILE || item.size() > remaining {
                return Err(Invalid("ARCHIVE_LIMIT"));
            }
            remaining -= item.size();
            let path = name.strip_suffix('/').unwrap_or(name);
            let parts: Vec<_> = path.split('/').collect();
            if parts
                .iter()
                .any(|p| matches!(*p, "" | "." | "..") || p.len() > 255)
            {
                return Err(Invalid("UNSAFE_ENTRY"));
            }
            if !seen.insert(path.nfc().collect::<String>().to_lowercase()) {
                return Err(Invalid("AMBIGUOUS_NAME"));
            }
            match parts.as_slice() {
                [dir] if item.is_dir() && item.size() == 0 => {
                    channels.entry(dir.to_string()).or_default();
                }
                [file] if !item.is_dir() => root.push(file.to_string()),
                [dir, file] if !item.is_dir() => channels
                    .entry(dir.to_string())
                    .or_default()
                    .push(file.to_string()),
                _ => return Err(Invalid("UNSAFE_ENTRY")),
            }
        }
        // Include implicit directories in root collision checks.
        seen.clear();
        for name in root.iter().chain(channels.keys()) {
            if !seen.insert(name.nfc().collect::<String>().to_lowercase()) {
                return Err(Invalid("AMBIGUOUS_NAME"));
            }
        }
        root.sort_unstable();
        for files in channels.values_mut() {
            files.sort_unstable()
        }
        Ok(Self {
            zip,
            root,
            channels,
        })
    }
    pub fn list(&self, channel: Option<&str>) -> Result<(Vec<String>, Vec<String>)> {
        match channel {
            None => Ok((self.root.clone(), self.channels.keys().cloned().collect())),
            Some(dir) => Ok((self.channels.get(dir).ok_or(Io)?.clone(), Vec::new())),
        }
    }
    pub fn read(
        &mut self,
        channel: Option<&str>,
        name: &str,
        remaining: &mut u64,
    ) -> Result<Vec<u8>> {
        let path = channel.map_or_else(|| name.to_owned(), |dir| format!("{dir}/{name}"));
        let file = self
            .zip
            .by_name(&path)
            .map_err(|_| Invalid("INVALID_ZIP"))?;
        let expected = file.size();
        let mut data = Vec::new();
        file.take(expected.min(MAX_FILE).min(*remaining) + 1)
            .read_to_end(&mut data)
            .map_err(|_| Invalid("INVALID_ZIP"))?;
        if data.len() as u64 != expected || expected > *remaining {
            return Err(Invalid("INVALID_ZIP"));
        }
        *remaining -= expected;
        Ok(data)
    }
}

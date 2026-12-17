//! Bounded, read-only traversal for a Slack directory or ZIP on Unix.
pub(crate) mod archive;
use rustix::fs::{self, AtFlags, Dir, FileType, Mode, OFlags};
use std::{
    collections::HashSet,
    fs::File,
    io::Read,
    path::Path,
    time::{Duration, Instant},
};
use unicode_normalization::UnicodeNormalization;

#[derive(Debug)]
pub enum Error {
    Io,
    Invalid(&'static str),
}
pub type Result<T> = std::result::Result<T, Error>;
use Error::{Invalid, Io};

const MAX_ENTRIES: usize = 20_000;
const MAX_FILE: u64 = 16 * 1024 * 1024;
const MAX_TOTAL: u64 = 512 * 1024 * 1024;
const OPEN: OFlags = OFlags::RDONLY
    .union(OFlags::CLOEXEC)
    .union(OFlags::NOFOLLOW)
    .union(OFlags::NONBLOCK);

pub struct Source {
    root: File,
    archive: Option<archive::Archive>,
    pub started: Instant,
    entries: usize,
    remaining: u64,
}

pub fn check_time(started: Instant) -> Result<()> {
    if started.elapsed() > Duration::from_secs(120) {
        return Err(Invalid("TIME_LIMIT"));
    }
    Ok(())
}

impl Source {
    pub fn open(path: &Path) -> Result<Self> {
        let meta = path.symlink_metadata().map_err(|_| Io)?;
        let started = Instant::now();
        let flags = if meta.is_dir() {
            OPEN | OFlags::DIRECTORY
        } else if meta.is_file() {
            OPEN
        } else {
            return Err(Invalid("UNSAFE_ENTRY"));
        };
        let root = File::from(fs::open(path, flags, Mode::empty()).map_err(|_| Io)?);
        let archive = if meta.is_file() {
            Some(archive::Archive::open(&root, started)?)
        } else {
            None
        };
        Ok(Self {
            root,
            archive,
            started,
            entries: 0,
            remaining: MAX_TOTAL,
        })
    }

    // Reopen relative to the pinned root. Never follow a replaced channel symlink.
    fn directory(&self, channel: Option<&str>) -> Result<File> {
        match channel {
            None => self.root.try_clone().map_err(|_| Io),
            Some(name) => fs::openat(&self.root, name, OPEN | OFlags::DIRECTORY, Mode::empty())
                .map(File::from)
                .map_err(|_| Io),
        }
    }

    pub fn list(&mut self, channel: Option<&str>) -> Result<(Vec<String>, Vec<String>)> {
        if let Some(archive) = &self.archive {
            return archive.list(channel);
        }
        let dir = self.directory(channel)?;
        let mut names = Vec::new();
        for entry in Dir::read_from(&dir).map_err(|_| Io)? {
            check_time(self.started)?;
            let entry = entry.map_err(|_| Io)?;
            let name = entry
                .file_name()
                .to_str()
                .map_err(|_| Invalid("INVALID_NAME"))?;
            if matches!(name, "." | "..") {
                continue;
            }
            self.entries += 1;
            if self.entries > MAX_ENTRIES {
                return Err(Invalid("ENTRY_LIMIT"));
            }
            names.push(name.to_owned());
        }
        names.sort_unstable();
        let mut seen = HashSet::new();
        let (mut files, mut dirs) = (Vec::new(), Vec::new());
        for name in names {
            if name.contains(['\\', ':'])
                || !seen.insert(name.nfc().collect::<String>().to_lowercase())
            {
                return Err(Invalid("AMBIGUOUS_NAME"));
            }
            let stat =
                fs::statat(&dir, name.as_str(), AtFlags::SYMLINK_NOFOLLOW).map_err(|_| Io)?;
            match FileType::from_raw_mode(stat.st_mode) {
                FileType::RegularFile if stat.st_nlink == 1 => files.push(name),
                FileType::Directory if channel.is_none() => dirs.push(name),
                _ => return Err(Invalid("UNSAFE_ENTRY")),
            }
        }
        Ok((files, dirs))
    }

    pub fn read(&mut self, channel: Option<&str>, name: &str) -> Result<Vec<u8>> {
        check_time(self.started)?;
        if let Some(archive) = &mut self.archive {
            return archive.read(channel, name, &mut self.remaining);
        }
        let dir = self.directory(channel)?;
        let file = File::from(fs::openat(&dir, name, OPEN, Mode::empty()).map_err(|_| Io)?);
        let meta = file.metadata().map_err(|_| Io)?;
        if !meta.is_file() {
            return Err(Invalid("UNSAFE_ENTRY"));
        }
        let limit = self.remaining.min(MAX_FILE);
        if meta.len() > limit {
            return Err(Invalid("BYTE_LIMIT"));
        }
        let mut bytes = Vec::new();
        file.take(limit + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| Io)?;
        if bytes.len() as u64 > limit {
            return Err(Invalid("BYTE_LIMIT"));
        }
        self.remaining -= bytes.len() as u64;
        Ok(bytes)
    }
}

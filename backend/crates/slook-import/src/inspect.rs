use crate::source::{Error::Invalid, Result, Source, check_time};
use serde::{
    Deserializer, Serialize,
    de::{Error as _, SeqAccess, Visitor},
};
use serde_json::{Value, value::RawValue};
use std::{
    collections::{BTreeMap, HashSet},
    fmt,
    path::Path,
    time::Instant,
};
use unicode_normalization::UnicodeNormalization;

#[derive(Default, Serialize)]
struct Counts {
    users: usize,
    bots: usize,
    channels: usize,
    history_files: usize,
    messages: usize,
    system_events: usize,
    bot_messages: usize,
    replies: usize,
    reactions: u64,
    blocks: usize,
    file_references: usize,
}
#[derive(Serialize)]
struct Issue {
    code: &'static str,
    count: usize,
}
#[derive(Serialize)]
pub struct Report {
    report_version: u8,
    mode: &'static str,
    complete: bool,
    manifest: &'static str,
    counts: Counts,
    warnings: Vec<Issue>,
    blockers: Vec<Issue>,
    coverage: BTreeMap<&'static str, &'static str>,
}
impl Report {
    pub fn is_blocked(&self) -> bool {
        !self.blockers.is_empty()
    }

    pub fn incomplete(code: &'static str) -> Self {
        Self {
            report_version: 1,
            mode: "inspect",
            complete: false,
            manifest: "unknown",
            counts: Counts::default(),
            warnings: vec![],
            blockers: vec![Issue { code, count: 1 }],
            coverage: BTreeMap::new(),
        }
    }
}

// Borrow one raw element from a bounded file. Never build a DOM for a whole day.
struct Rows<'a, F> {
    started: Instant,
    remaining: &'a mut usize,
    consume: F,
}
impl<'de, F: FnMut(Value)> Visitor<'de> for Rows<'_, F> {
    type Value = Result<()>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("array")
    }
    fn visit_seq<A: SeqAccess<'de>>(
        mut self,
        mut seq: A,
    ) -> std::result::Result<Self::Value, A::Error> {
        while let Some(raw) = seq.next_element::<&RawValue>()? {
            if let Err(e) = check_time(self.started) {
                return Ok(Err(e));
            }
            if *self.remaining == 0 || raw.get().len() > 1024 * 1024 {
                return Ok(Err(Invalid("RECORD_LIMIT")));
            }
            *self.remaining -= 1;
            let row = serde_json::from_str(raw.get()).map_err(A::Error::custom)?;
            (self.consume)(row);
        }
        Ok(Ok(()))
    }
}
pub(crate) fn rows(
    data: &[u8],
    started: Instant,
    remaining: &mut usize,
    consume: impl FnMut(Value),
) -> Result<()> {
    let mut de = serde_json::Deserializer::from_slice(data);
    de.deserialize_seq(Rows {
        started,
        remaining,
        consume,
    })
    .map_err(|_| Invalid("INVALID_JSON_ARRAY"))??;
    de.end().map_err(|_| Invalid("INVALID_JSON_ARRAY"))
}

#[derive(Default)]
struct Scan {
    counts: Counts,
    users: HashSet<String>,
    channels: HashSet<String>,
    channel_ids: HashSet<String>,
    warnings: BTreeMap<&'static str, usize>,
    blockers: BTreeMap<&'static str, usize>,
}
fn issues(map: BTreeMap<&'static str, usize>) -> Vec<Issue> {
    map.into_iter()
        .map(|(code, count)| Issue { code, count })
        .collect()
}
fn field<'a>(row: &'a Value, key: &str) -> Option<&'a str> {
    row.get(key)?
        .as_str()
        .filter(|v| !v.is_empty() && v.len() <= 255)
}
pub(crate) fn timestamp(value: &str) -> bool {
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    value.len() <= 32
        && value
            .split_once('.')
            .is_some_and(|(a, b)| digits(a) && digits(b))
}

#[derive(Default)]
struct History {
    seen: HashSet<String>,
    parents: HashSet<String>,
    roots: HashSet<String>,
}
impl Scan {
    fn warn(&mut self, code: &'static str) {
        *self.warnings.entry(code).or_default() += 1;
    }
    fn block(&mut self, code: &'static str) {
        *self.blockers.entry(code).or_default() += 1;
    }
    fn user(&mut self, row: Value) {
        let Some(id) = field(&row, "id") else {
            return self.block("MISSING_USER_ID");
        };
        if !self.users.insert(id.to_owned()) {
            return self.block("DUPLICATE_USER");
        }
        self.counts.users += 1;
        if row["is_bot"] == true {
            self.counts.bots += 1;
        }
    }
    fn channel(&mut self, row: Value) {
        let (Some(id), Some(name)) = (field(&row, "id"), field(&row, "name")) else {
            return self.block("INVALID_CHANNEL");
        };
        if !self.channel_ids.insert(id.to_owned()) || !self.channels.insert(name.nfc().collect()) {
            return self.block("AMBIGUOUS_CHANNEL");
        }
        self.counts.channels += 1;
        if let Some(members) = row["members"].as_array() {
            for member in members {
                if !member.as_str().is_some_and(|id| self.users.contains(id)) {
                    self.warn("UNKNOWN_MEMBER");
                }
            }
        } else {
            self.warn("MISSING_MEMBERS");
        }
    }
    fn message(&mut self, row: Value, history: &mut History) {
        if row["type"] != "message" {
            return self.block("UNKNOWN_RECORD");
        }
        let Some(ts) = field(&row, "ts").filter(|v| timestamp(v)) else {
            return self.block("INVALID_TIMESTAMP");
        };
        if !history.seen.insert(ts.into()) {
            return self.block("DUPLICATE_TIMESTAMP");
        }
        if let Some(user) = field(&row, "user")
            && !self.users.contains(user)
        {
            self.warn("UNKNOWN_USER");
        }
        match row.get("subtype").and_then(Value::as_str) {
            Some(
                "channel_join" | "channel_leave" | "channel_topic" | "channel_purpose"
                | "channel_name" | "channel_archive" | "channel_unarchive" | "bot_add"
                | "bot_remove" | "message_deleted" | "message_changed" | "pinned_item"
                | "unpinned_item",
            ) => {
                self.counts.system_events += 1;
                return;
            }
            Some("bot_message") => self.counts.bot_messages += 1,
            Some("file_share" | "me_message" | "thread_broadcast") | None => (),
            Some(_) => self.warn("UNKNOWN_SUBTYPE"),
        }
        self.counts.messages += 1;
        if field(&row, "user").is_none() && field(&row, "bot_id").is_none() {
            self.warn("MISSING_AUTHOR");
        }
        if row.get("thread_ts").is_some() {
            match field(&row, "thread_ts").filter(|v| timestamp(v)) {
                Some(root) if root != ts => {
                    history.parents.insert(root.into());
                    self.counts.replies += 1;
                }
                None => self.block("INVALID_THREAD_TIMESTAMP"),
                Some(_) => {
                    history.roots.insert(ts.into());
                }
            }
        } else {
            history.roots.insert(ts.into());
        }
        for key in ["blocks", "reactions", "files"] {
            if row.get(key).is_some_and(|v| !v.is_array()) {
                self.block("INVALID_COLLECTION");
            }
        }
        if let Some(blocks) = row["blocks"].as_array() {
            self.counts.blocks += blocks.len();
            for block in blocks {
                if !matches!(
                    field(block, "type"),
                    Some(
                        "section"
                            | "context"
                            | "rich_text"
                            | "image"
                            | "divider"
                            | "header"
                            | "actions"
                    )
                ) {
                    self.warn("UNKNOWN_BLOCK");
                }
            }
        }
        if let Some(reactions) = row["reactions"].as_array() {
            for r in reactions {
                if let Some(n) = r["count"].as_u64().and_then(|v| u32::try_from(v).ok()) {
                    self.counts.reactions += u64::from(n);
                } else {
                    self.warn("INVALID_REACTION");
                }
            }
        }
        if let Some(files) = row["files"].as_array() {
            self.counts.file_references += files.len();
        }
    }
}

pub fn inspect(path: &Path) -> Result<Report> {
    let mut source = Source::open(path)?;
    let (files, dirs) = source.list(None)?;
    let has = |file: &str| files.iter().any(|name| name == file);
    let mut scan = Scan::default();
    let mut remaining = 500_000;
    let mut coverage = BTreeMap::new();
    for (name, key) in [
        ("dms.json", "direct_messages"),
        ("groups.json", "private_channels"),
        ("mpims.json", "group_direct_messages"),
    ] {
        coverage.insert(
            key,
            if has(name) {
                scan.warn("UNSUPPORTED_PRIVATE_HISTORY");
                "present_unsupported"
            } else {
                "not_present"
            },
        );
    }
    let manifest = if has(".slack-manifest.json") {
        "present_unverified"
    } else {
        "absent"
    };
    let users = match (has("users.json"), has("org_users.json")) {
        (true, false) => "users.json",
        (false, true) => "org_users.json",
        (false, false) => return Err(Invalid("MISSING_USERS")),
        (true, true) => return Err(Invalid("AMBIGUOUS_USERS")),
    };
    if !has("channels.json") {
        return Err(Invalid("MISSING_CHANNELS"));
    }
    rows(
        &source.read(None, users)?,
        source.started,
        &mut remaining,
        |row| scan.user(row),
    )?;
    rows(
        &source.read(None, "channels.json")?,
        source.started,
        &mut remaining,
        |row| scan.channel(row),
    )?;
    for dir in dirs {
        let (daily, _) = source.list(Some(&dir))?;
        if !scan.channels.contains(&dir.nfc().collect::<String>()) {
            scan.warn("UNMAPPED_DIRECTORY");
            continue;
        }
        let mut history = History::default();
        for name in daily {
            if !name.ends_with(".json") {
                scan.warn("SKIPPED_FILE");
                continue;
            }
            let data = source.read(Some(&dir), &name)?;
            rows(&data, source.started, &mut remaining, |row| {
                scan.message(row, &mut history)
            })?;
            scan.counts.history_files += 1;
        }
        for _ in history.parents.difference(&history.roots) {
            scan.warn("MISSING_THREAD_ROOT");
        }
    }
    Ok(Report {
        report_version: 1,
        mode: "inspect",
        complete: true,
        manifest,
        counts: scan.counts,
        warnings: issues(scan.warnings),
        blockers: issues(scan.blockers),
        coverage,
    })
}

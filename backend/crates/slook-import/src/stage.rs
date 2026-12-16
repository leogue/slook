use crate::{
    inspect::{rows, timestamp},
    source::{Error::Invalid, Result, archive::Archive, check_time},
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    time::Instant,
};
use unicode_normalization::UnicodeNormalization;

const MAX_EXPANDED: u64 = 16 * 1024 * 1024;
fn key(row: &Value, name: &str) -> Result<String> {
    row[name]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 80 && s.bytes().all(|b| b.is_ascii_alphanumeric()))
        .map(str::to_owned)
        .ok_or(Invalid("INVALID_ID"))
}
fn ts(row: &Value, name: &str) -> Result<String> {
    row[name]
        .as_str()
        .filter(|s| {
            timestamp(s)
                && s.split_once('.')
                    .is_some_and(|(seconds, frac)| seconds.len() == 10 && frac.len() == 6)
        })
        .map(str::to_owned)
        .ok_or(Invalid("INVALID_TIMESTAMP"))
}
struct Reader {
    zip: Archive,
    started: Instant,
    bytes: u64,
    records: usize,
}
impl Reader {
    fn parse(
        &mut self,
        dir: Option<&str>,
        name: &str,
        mut collect: impl FnMut(Value) -> Result<()>,
    ) -> Result<()> {
        let data = self.zip.read(dir, name, &mut self.bytes)?;
        let mut result = Ok(());
        rows(&data, self.started, &mut self.records, |row| {
            if result.is_ok() {
                result = collect(row)
            }
        })?;
        result
    }
}

/// Strict text-only conversion. Only allow-listed fields survive staging.
/// The result contains confidential content and must never be logged.
pub fn prepare(bytes: Vec<u8>) -> Result<Value> {
    let started = Instant::now();
    let zip = Archive::from_bytes(bytes, started, MAX_EXPANDED)?;
    let (files, dirs) = zip.list(None)?;
    if !files.iter().any(|f| f == "channels.json")
        || !files.iter().any(|f| f == "users.json")
        || files.iter().any(|f| {
            matches!(
                f.as_str(),
                "org_users.json"
                    | "dms.json"
                    | "groups.json"
                    | "mpims.json"
                    | ".slack-manifest.json"
            )
        })
    {
        return Err(Invalid("UNSUPPORTED_SCOPE"));
    }
    let mut reader = Reader {
        zip,
        started,
        bytes: MAX_EXPANDED,
        records: 20_000,
    };
    let mut users = BTreeMap::new();
    reader.parse(None, "users.json", |row| {
        let id = key(&row, "id")?;
        if users.insert(id, row["is_bot"] == true).is_some() {
            return Err(Invalid("DUPLICATE_USER"));
        }
        Ok(())
    })?;
    let mut names = BTreeMap::new();
    let mut channels = BTreeMap::new();
    reader.parse(None, "channels.json", |row| {
        let id = key(&row, "id")?;
        let name = row["name"]
            .as_str()
            .filter(|s| {
                !s.trim().is_empty()
                    && s.chars().count() <= 100
                    && !s.chars().any(char::is_control)
                    && !s.contains(['/', '\\'])
            })
            .ok_or(Invalid("INVALID_CHANNEL"))?;
        if [
            "is_private",
            "is_group",
            "is_im",
            "is_mpim",
            "is_ext_shared",
            "is_shared",
        ]
        .iter()
        .any(|k| row.get(k).is_some_and(|v| v != false))
        {
            return Err(Invalid("UNSUPPORTED_SCOPE"));
        }
        if names
            .insert(name.nfc().collect::<String>(), id.clone())
            .is_some()
            || channels.insert(id, name.to_owned()).is_some()
        {
            return Err(Invalid("AMBIGUOUS_CHANNEL"));
        }
        Ok(())
    })?;
    if channels.is_empty() {
        return Err(Invalid("MISSING_CHANNELS"));
    }
    let mut messages = BTreeMap::new();
    let mut skipped = 0usize;
    let mut seen = BTreeSet::new();
    for dir in dirs {
        let channel = names
            .get(&dir.nfc().collect::<String>())
            .ok_or(Invalid("UNMAPPED_DIRECTORY"))?;
        let mut roots = BTreeSet::new();
        let mut parents = BTreeSet::new();
        for file in reader.zip.list(Some(&dir))?.0 {
            check_time(started)?;
            if !file.ends_with(".json") {
                return Err(Invalid("UNSUPPORTED_FILE"));
            }
            reader.parse(Some(&dir), &file, |row| {
                if row["type"] != "message" {
                    return Err(Invalid("UNKNOWN_RECORD"));
                }
                let stamp = ts(&row, "ts")?;
                if !seen.insert((channel.clone(), stamp.clone())) {
                    return Err(Invalid("DUPLICATE_TIMESTAMP"));
                }
                match row.get("subtype").map(Value::as_str) {
                    Some(Some(
                        "channel_join" | "channel_leave" | "channel_topic" | "channel_purpose"
                        | "channel_name" | "channel_archive" | "channel_unarchive",
                    )) => {
                        skipped += 1;
                        return Ok(());
                    }
                    None | Some(Some("me_message" | "thread_broadcast" | "bot_message")) => (),
                    _ => return Err(Invalid("UNSUPPORTED_SUBTYPE")),
                }
                let user = key(&row, "user")?;
                if !users.contains_key(&user) {
                    return Err(Invalid("UNKNOWN_USER"));
                }
                let root = if row.get("thread_ts").is_some() {
                    ts(&row, "thread_ts")?
                } else {
                    stamp.clone()
                };
                if root == stamp {
                    roots.insert(root.clone());
                } else {
                    parents.insert(root.clone());
                }
                let text = row["text"]
                    .as_str()
                    .filter(|s| !s.trim().is_empty() && s.len() <= 16384 && !s.contains('\0'))
                    .ok_or(Invalid("INVALID_TEXT"))?;
                let mut item =
                    json!({"channel":channel,"ts":stamp,"root":root,"user":user,"text":text});
                for field in ["bot_id", "app_id"] {
                    if row.get(field).is_some() {
                        item[field] = Value::String(key(&row, field)?);
                    }
                }
                messages.insert((channel.clone(), stamp), item);
                Ok(())
            })?;
        }
        if !parents.is_subset(&roots) {
            return Err(Invalid("MISSING_THREAD_ROOT"));
        }
    }
    let plan = json!({"version":1,"users":users,"channels":channels,"messages":messages.into_values().collect::<Vec<_>>(),"skipped_events":skipped});
    if serde_json::to_vec(&plan)
        .map_err(|_| Invalid("INVALID_PLAN"))?
        .len()
        > 8 * 1024 * 1024
    {
        return Err(Invalid("PLAN_LIMIT"));
    }
    Ok(plan)
}

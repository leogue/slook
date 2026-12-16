use serde_json::{Value, json};
use std::{fs, os::unix::fs::symlink, path::Path, process::Command};
use tempfile::{TempDir, tempdir};

fn save(dir: &Path, name: &str, value: Value) {
    fs::write(dir.join(name), value.to_string()).unwrap();
}
fn fixture() -> TempDir {
    let tmp = tempdir().unwrap();
    save(
        tmp.path(),
        "users.json",
        json!([{"id":"U-sensitive"},{"id":"B-sensitive","is_bot":true}]),
    );
    save(
        tmp.path(),
        "channels.json",
        json!([{"id":"C-sensitive","name":"sensitive","members":[]}]),
    );
    fs::create_dir(tmp.path().join("sensitive")).unwrap();
    tmp
}
fn inspect(dir: &Path, exit: i32) -> Value {
    let output = Command::new(env!("CARGO_BIN_EXE_slook-import"))
        .args(["inspect", "--format", "json", "--source"])
        .arg(dir)
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(exit));
    for stream in [&output.stdout, &output.stderr] {
        let text = String::from_utf8_lossy(stream);
        assert!(!text.contains("sensitive") && !text.contains(dir.to_str().unwrap()));
    }
    if exit == 1 {
        assert!(output.stdout.is_empty());
        assert_eq!(output.stderr, b"SOURCE_IO_ERROR\n");
        return Value::Null;
    }
    assert!(output.stderr.is_empty());
    serde_json::from_slice(&output.stdout).unwrap()
}

fn archive(path: &Path, entries: &[(&str, Vec<u8>)]) {
    use std::io::Write;
    let mut writer = zip::ZipWriter::new(fs::File::create(path).unwrap());
    for (name, bytes) in entries {
        writer
            .start_file(
                *name,
                zip::write::SimpleFileOptions::default()
                    .compression_method(zip::CompressionMethod::Deflated),
            )
            .unwrap();
        writer.write_all(bytes).unwrap();
    }
    writer.finish().unwrap();
}
#[test]
fn stage_resolves_threads_and_drops_unrelated_profile_fields() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("fixture.zip");
    let mut entries=vec![
        ("users.json",json!([{"id":"U1","profile":{"email":"sensitive"}}]).to_string().into_bytes()),
        ("channels.json",json!([{"id":"C1","name":"demo"}]).to_string().into_bytes()),
        ("demo/a.json",json!([{"type":"message","user":"U1","text":"reply","ts":"1234567890.000002","thread_ts":"1234567890.000001"}]).to_string().into_bytes()),
        ("demo/b.json",json!([{"type":"message","user":"U1","text":"root","ts":"1234567890.000001"}]).to_string().into_bytes()),
    ];
    archive(&path, &entries);
    let plan = slook_import::prepare(fs::read(&path).unwrap()).unwrap();
    assert_eq!(plan["messages"][0]["text"], "root");
    assert_eq!(plan["messages"][1]["root"], "1234567890.000001");
    assert!(!plan.to_string().contains("sensitive"));
    entries.push(("dms.json", b"[]".to_vec()));
    archive(&path, &entries);
    assert!(slook_import::prepare(fs::read(&path).unwrap()).is_err());
    entries.truncate(3);
    archive(&path, &entries);
    assert!(slook_import::prepare(fs::read(&path).unwrap()).is_err());
}

#[test]
fn zip_has_identical_report_without_extraction() {
    let dir = fixture();
    let daily = "sensitive/2026-01-01.json";
    save(
        dir.path(),
        daily,
        json!([{"user":"U-sensitive","type":"message","ts":"1234567890.123456","text":"sensitive"}]),
    );
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("sensitive.zip");
    archive(
        &path,
        &[daily, "channels.json", "users.json"]
            .map(|name| (name, fs::read(dir.path().join(name)).unwrap())),
    );
    assert_eq!(inspect(&path, 0), inspect(dir.path(), 0));
    assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 1);
}
#[test]
fn zip_rejects_traversal_and_ambiguous_names() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("sensitive.zip");
    archive(&path, &[("../sensitive", vec![])]);
    assert_eq!(inspect(&path, 2)["blockers"][0]["code"], "UNSAFE_ENTRY");
    archive(&path, &[("sensitive/a", vec![]), ("Sensitive/b", vec![])]);
    assert_eq!(inspect(&path, 2)["blockers"][0]["code"], "AMBIGUOUS_NAME");
    fs::write(&path, b"not an archive").unwrap();
    assert_eq!(inspect(&path, 2)["blockers"][0]["code"], "INVALID_ZIP");
}

#[test]
fn synthetic_public_export_matches_reference_counts() {
    let tmp = fixture();
    let dir = tmp.path();
    let channels: Vec<_> = (0..5)
        .map(|i| json!({"id":format!("C{i}"),"name":format!("channel{i}"),"members":[]}))
        .collect();
    save(dir, "channels.json", json!(channels));
    fs::remove_dir(dir.join("sensitive")).unwrap();
    save(
        dir,
        ".slack-manifest.json",
        json!({"signature":"sensitive"}),
    );
    for name in ["lists.json", "huddle_transcripts.json"] {
        save(dir, name, json!([""]));
    }
    for i in 0..5 {
        let channel = dir.join(format!("channel{i}"));
        fs::create_dir(&channel).unwrap();
        let mut events = vec![
            json!({"type":"message","ts":"1.0","user":"U-sensitive","subtype":"channel_join"}),
        ];
        if i == 0 {
            events.push(json!({"type":"message","ts":"2.0","subtype":"bot_add","bot_id":"sensitive","user":"U-sensitive"}));
        }
        save(&channel, "2000-01-01.json", json!(events));
    }
    for i in 0..11 {
        let mut msg = json!({"type":"message","ts":format!("{}.0",i+3),"user":"U-sensitive","app_id":"sensitive","text":"sensitive","blocks":[{"type":"context"},{"type":"rich_text"}]});
        if i == 0 {
            msg["reactions"] = json!([{"count":1}]);
        }
        save(
            dir,
            &format!("channel1/2000-01-{:02}.json", i + 2),
            json!([msg]),
        );
    }
    for day in [2, 3] {
        let messages:Vec<_>=(0..2).map(|i|json!({"type":"message","subtype":"bot_message","bot_id":"sensitive","ts":format!("{day}.{i}1"),"blocks":vec![json!({"type":"section"});4]})).collect();
        save(
            dir,
            &format!("channel0/2000-01-0{day}.json"),
            json!(messages),
        );
    }
    let report = inspect(dir, 0);
    assert_eq!(
        report,
        json!({"report_version":1,"mode":"inspect","complete":true,"manifest":"present_unverified",
        "counts":{"users":2,"bots":1,"channels":5,"history_files":18,"messages":15,"system_events":6,"bot_messages":4,"blocks":38,"file_references":0,"replies":0,"reactions":1},
        "warnings":[],"blockers":[],"coverage":{"direct_messages":"not_present","private_channels":"not_present","group_direct_messages":"not_present"}})
    );
}

#[test]
fn threads_are_resolved_across_days_independent_of_creation_order() {
    let mut reports = vec![];
    for reverse in [false, true] {
        let tmp = fixture();
        let dir = tmp.path();
        let mut days = [
            (
                "sensitive/2000-01-01.json",
                json!([
                    {"type":"message","user":"U-sensitive","ts":"2.1","thread_ts":"1.000001","blocks":[{"type":"sensitive"}]},
                    {"type":"message","user":"U-sensitive","ts":"2.2","thread_ts":"1.000002","files":[{"url_private":"https://sensitive.invalid"}]}
                ]),
            ),
            (
                "sensitive/2000-01-02.json",
                json!([{"type":"message","ts":"1.000001","user":"U-sensitive"}]),
            ),
        ];
        if reverse {
            days.reverse();
        }
        for (file, data) in days {
            save(dir, file, data);
        }
        let report = inspect(dir, 0);
        assert_eq!(report["counts"]["replies"], 2);
        assert_eq!(report["counts"]["file_references"], 1);
        assert_eq!(
            report["warnings"],
            json!([{"code":"MISSING_THREAD_ROOT","count":1},{"code":"UNKNOWN_BLOCK","count":1}])
        );
        reports.push(report);
    }
    assert_eq!(reports[0], reports[1]);
}

#[test]
fn ambiguous_or_missing_ids_are_blockers() {
    let tmp = fixture();
    let dir = tmp.path();
    save(dir, "users.json", json!([{}]));
    let msg = json!({"type":"message","ts":"1.0","user":"U-sensitive"});
    save(
        dir,
        "sensitive/2000-01-01.json",
        json!([msg,msg,{"type":"message","ts":1.0}]),
    );
    assert_eq!(
        inspect(dir, 2)["blockers"],
        json!([{"code":"DUPLICATE_TIMESTAMP","count":1},{"code":"INVALID_TIMESTAMP","count":1},{"code":"MISSING_USER_ID","count":1}])
    );
}

#[test]
fn private_and_unmapped_history_is_not_parsed() {
    let tmp = fixture();
    let dir = tmp.path();
    save(dir, "dms.json", json!([{"id":"sensitive-private"}]));
    fs::create_dir(dir.join("sensitive-private")).unwrap();
    fs::write(dir.join("sensitive-private/2000-01-01.json"), "not JSON").unwrap();
    let report = inspect(dir, 0);
    assert_eq!(report["coverage"]["direct_messages"], "present_unsupported");
    assert_eq!(report["counts"]["history_files"], 0);
}

#[test]
fn refuses_invalid_json_depth_trailing_data_and_large_files() {
    let tmp = fixture();
    let dir = tmp.path();
    let path = dir.join("sensitive/history.json");
    for content in [
        "[\"sensitive\"".to_owned(),
        "[] []".into(),
        format!("{}0{}", "[".repeat(150), "]".repeat(150)),
    ] {
        fs::write(&path, content).unwrap();
        let report = inspect(dir, 2);
        assert_eq!(report["complete"], false);
        assert_eq!(report["blockers"][0]["code"], "INVALID_JSON_ARRAY");
    }
    fs::File::create(path)
        .unwrap()
        .set_len(16 * 1024 * 1024 + 1)
        .unwrap();
    assert_eq!(inspect(dir, 2)["blockers"][0]["code"], "BYTE_LIMIT");
}

#[test]
fn rejects_links_and_redacts_missing_source() {
    let tmp = fixture();
    let dir = tmp.path();
    symlink("../users.json", dir.join("sensitive/link.json")).unwrap();
    assert_eq!(inspect(dir, 2)["blockers"][0]["code"], "UNSAFE_ENTRY");
    inspect(&dir.join("missing-sensitive"), 1);
}

#[test]
fn unicode_equivalent_channel_names_are_ambiguous() {
    let tmp = fixture();
    let dir = tmp.path();
    save(
        dir,
        "channels.json",
        json!([{"name":"café","id":"A"},{"name":"cafe\u{301}","id":"B"}]),
    );
    assert_eq!(inspect(dir, 2)["blockers"][0]["code"], "AMBIGUOUS_CHANNEL");
}

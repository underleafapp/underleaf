//! Replays the TypeScript bounded reader's answers (`gen-read.ts`).
use serde_json::{json, Value};
use underleaf_service::read::read_document;
use underleaf_service::repository::LocalRepository;

fn strip(value: &Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.iter().map(strip).collect()),
        Value::Object(map) => Value::Object(map.iter().filter(|(k, _)| k.as_str() != "fileDigest").map(|(k, v)| (k.clone(), strip(v))).collect()),
        other => other.clone(),
    }
}

#[test]
fn reads_match_typescript() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("read.json")).unwrap();
    let mut failures = vec![];
    for case in &cases {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("t.underleaf"), format!("{}\n", serde_json::to_string_pretty(&case["doc"]).unwrap())).unwrap();
        let repository = LocalRepository::new(dir.path());
        let got = match read_document(&repository, &case["request"]) {
            Ok(result) => json!({"ok": true, "result": strip(&result)}),
            Err(e) => json!({"ok": false, "code": e.code, "message": e.message}),
        };
        if got != case["answer"] {
            failures.push(format!("{}\n want: {}\n  got: {}", case["name"], case["answer"], got));
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

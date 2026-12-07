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

/// A compact read of a long document comes back in one call, not 100 blocks at a time.
#[test]
fn compact_read_returns_a_long_document_in_one_call() {
    let content: Vec<Value> = (0..250).map(|i| json!({"id": format!("n{i}"), "type": "p", "children": [{"text": format!("Paragraph {i}")}]})).collect();
    let doc = json!({"version": 2, "schemaRevision": 2, "id": "doc-1", "title": "Long", "variables": [], "publishing": {}, "createdAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z", "content": content});
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("t.underleaf"), format!("{}\n", serde_json::to_string_pretty(&doc).unwrap())).unwrap();
    let repository = LocalRepository::new(dir.path());
    let target = json!({"kind": "local", "path": "t.underleaf"});
    let result = read_document(&repository, &json!({"target": target, "format": "compact", "limit": 1000})).unwrap();
    assert!(result.get("nextOffset").is_none(), "a 250-block read fits one page: {result}");
    let paged = read_document(&repository, &json!({"target": target, "limit": 1000, "maxBytes": 4096})).unwrap();
    assert!(paged.get("nextOffset").is_some(), "the byte budget still bounds a page");
}

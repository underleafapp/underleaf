//! Replays what the TypeScript operation service answered (`gen-service.ts`) against the Rust one.
use serde_json::{json, Value};
use underleaf_service::apply::OperationService;
use underleaf_service::contracts::{Actor, Source};
use underleaf_service::repository::LocalRepository;
use underleaf_store::io::file_digest;

fn normalize(value: &Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.iter().map(normalize).collect()),
        Value::Object(map) => Value::Object(
            map.iter()
                .filter(|(key, _)| !matches!(key.as_str(), "fileDigest" | "expectedRevision" | "traceId"))
                .map(|(key, entry)| (key.clone(), normalize(entry)))
                .collect(),
        ),
        other => other.clone(),
    }
}

#[test]
fn service_matches_typescript() {
    let scenarios: Vec<Value> = serde_json::from_str(include_str!("service.json")).unwrap();
    let mut failures = Vec::new();
    for scenario in &scenarios {
        let name = scenario["name"].as_str().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let initial = format!("{}\n", serde_json::to_string_pretty(&scenario["initial"]).unwrap());
        std::fs::write(dir.path().join("t.underleaf"), initial.as_bytes()).unwrap();
        let base = file_digest(initial.as_bytes());
        let repository = LocalRepository::new(dir.path());
        let service = OperationService::new(&repository);
        let mut outputs: Vec<(Option<String>, Option<String>)> = Vec::new();
        for (index, step) in scenario["steps"].as_array().unwrap().iter().enumerate() {
            let expected = &step["expected"];
            let expectation = if expected == "base" {
                json!({"fileDigest": base})
            } else if expected == "bogus" {
                json!({"fileDigest": "0".repeat(64)})
            } else if let Some(n) = expected.get("step") {
                json!({"fileDigest": outputs[n.as_u64().unwrap() as usize].0})
            } else if let Some(n) = expected.get("revisionOfStep") {
                json!({"revision": outputs[n.as_u64().unwrap() as usize].1})
            } else {
                json!({"fileDigest": base})
            };
            let envelope = if let Some(raw) = step.get("raw") {
                raw.clone()
            } else {
                let mut value = json!({
                    "apiVersion": 1,
                    "operationId": step["operationId"],
                    "target": {"kind": "local", "path": step.get("target").cloned().unwrap_or(json!("t.underleaf"))},
                    "expectedRevision": expectation,
                    "operations": step["operations"],
                });
                if let Some(reason) = step.get("reason") {
                    value["reason"] = reason.clone();
                }
                value
            };
            let source = match step["actor"].as_str().unwrap() {
                "cli" => Source::Cli,
                "website" => Source::Website,
                _ => Source::Mcp,
            };
            let result = service.apply(&envelope, &Actor::new(source));
            let ok = result["ok"] == true;
            outputs.push(if ok {
                (result["fileDigest"].as_str().map(String::from), result["revision"].as_str().map(String::from))
            } else {
                (None, None)
            });
            let want = &scenario["results"][index];
            if normalize(&result) != *want {
                failures.push(format!("{name} / step {index}\n want: {}\n  got: {}", serde_json::to_string(want).unwrap(), serde_json::to_string(&normalize(&result)).unwrap()));
            }
        }
    }
    assert!(failures.is_empty(), "{} differences:\n{}", failures.len(), failures.join("\n"));
}

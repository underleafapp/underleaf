//! The Markdown operation expander against what the TypeScript engine produced (tests/expand.json).
use serde_json::{Value, json};
use underleaf_document::DocumentState;
use underleaf_markdown::expand::{Expanded, OpRequest, expand_markdown_operations};

fn diagnostics(list: &[underleaf_markdown::shared::Diagnostic]) -> Value {
    Value::Array(
        list.iter()
            .map(|d| {
                let mut m = serde_json::Map::new();
                m.insert("code".into(), d.code.clone().into());
                m.insert("severity".into(), d.severity.clone().into());
                m.insert("message".into(), d.message.clone().into());
                if let Some(p) = &d.path {
                    m.insert("path".into(), json!(p));
                }
                Value::Object(m)
            })
            .collect(),
    )
}

#[test]
fn expander_matches_the_typescript_engine() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("expand.json")).unwrap();
    let mut failures = Vec::new();
    for case in &cases {
        let state: DocumentState = serde_json::from_value(case["state"].clone()).unwrap();
        let ops: Vec<OpRequest> = case["operations"].as_array().unwrap().iter().map(|o| OpRequest::new(o["name"].as_str().unwrap(), o["args"].clone())).collect();
        let id = case.get("operationId").and_then(Value::as_str).unwrap_or("op-one");
        let want = &case["result"];
        let got = match expand_markdown_operations(&state, &ops, id) {
            Expanded::Ok { operations, diagnostics: d, source_indexes } => json!({
                "ok": true,
                "operations": operations.iter().map(|o| json!({ "name": o.name, "args": o.args })).collect::<Vec<_>>(),
                "diagnostics": diagnostics(&d),
                "sourceIndexes": source_indexes,
            }),
            Expanded::Err { error, operation_index, failures } => {
                let mut v = json!({ "ok": false, "error": error, "operationIndex": operation_index });
                if !failures.is_empty() {
                    v["failures"] = json!(failures.iter().map(|f| json!({ "operationIndex": f.operation_index, "error": f.error })).collect::<Vec<_>>());
                }
                v
            }
        };
        if &got != want {
            failures.push(format!("{}\n  rust: {}\n  ts:   {}", case["name"], got, want));
        }
    }
    assert!(failures.is_empty(), "{} of {} differ\n{}", failures.len(), cases.len(), failures.join("\n"));
}

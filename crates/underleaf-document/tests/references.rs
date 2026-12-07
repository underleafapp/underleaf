use serde_json::{Value, json};
use underleaf_document::references::reference_issues;

#[test]
fn reference_issues_match_typescript() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("references.json")).unwrap();
    let mut failures = Vec::new();
    for case in &cases {
        let content = case["content"].as_array().unwrap();
        let got: Vec<Value> = reference_issues(content)
            .into_iter()
            .map(|i| {
                let mut v = json!({ "code": i.code, "severity": i.severity, "message": i.message });
                if let Some(b) = i.block_id {
                    v["blockId"] = b.into();
                }
                v
            })
            .collect();
        if Value::Array(got.clone()) != case["issues"] {
            failures.push(format!("{}\n  rust: {}\n  ts:   {}", case["content"], Value::Array(got), case["issues"]));
        }
    }
    assert!(failures.is_empty(), "{} of {} differ\n{}", failures.len(), cases.len(), failures.join("\n"));
}

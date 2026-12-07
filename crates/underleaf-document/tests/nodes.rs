use serde_json::Value;
use underleaf_document::validate::content_error;

#[test]
fn node_data_matches_typescript() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("nodes.json")).unwrap();
    let mut failures = Vec::new();
    for case in &cases {
        let got = content_error(std::slice::from_ref(&case["node"])).map(Value::String).unwrap_or(Value::Null);
        if got != case["issue"] {
            failures.push(format!("{}\n  rust: {got}\n  ts:   {}", case["node"], case["issue"]));
        }
    }
    assert!(failures.is_empty(), "{} of {} differ\n{}", failures.len(), cases.len(), failures.join("\n"));
}

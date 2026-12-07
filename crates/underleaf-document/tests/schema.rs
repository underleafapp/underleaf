//! Block-data validation against the first issue Zod reports (tests/schema.json from gen-schema.ts).
use serde_json::Value;
use underleaf_document::schema::{barchart_node, check, entry_node, plot_node};

#[test]
fn block_data_schemas_match_zod() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("schema.json")).unwrap();
    let mut failures = Vec::new();
    for case in &cases {
        let schema = match case["schema"].as_str().unwrap() {
            "chart" => barchart_node(),
            "plot" => plot_node(),
            _ => entry_node(),
        };
        let got = check(&schema, &case["value"]).map(|i| serde_json::json!({ "path": i.path, "message": i.message })).unwrap_or(Value::Null);
        if got != case["issue"] {
            failures.push(format!("{}\n  value: {}\n  rust: {got}\n  zod:  {}", case["schema"], case["value"], case["issue"]));
        }
    }
    assert!(failures.is_empty(), "{} of {} differ:\n{}", failures.len(), cases.len(), failures.join("\n"));
}

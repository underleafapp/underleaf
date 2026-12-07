use serde_json::Value;
use underleaf_mcp::format_spec::{evaluate, Measured, Options};

#[test]
fn reports_match_typescript() {
    let d: Value = serde_json::from_str(include_str!("format-spec.json")).unwrap();
    let mut bad = vec![];
    let cases = d["cases"].as_array().unwrap();
    for (i, case) in cases.iter().enumerate() {
        let doc = &case["document"];
        let content = doc["content"].as_array().unwrap();
        let publishing = doc["publishing"].as_object().unwrap();
        let measured = case["measured"].as_object().map(|m| Measured { page_count: m["pageCount"].as_u64().unwrap() as u32, diagnostics: m["diagnostics"].as_array().unwrap().clone() });
        let options = Options { measured, skip_reason: case["skipReason"].as_str().map(String::from) };
        let spec = underleaf_mcp::format_spec::resolve_spec(&case["spec"]).unwrap();
        let got = evaluate(content, publishing, &spec, &options);
        if got != case["report"] {
            bad.push(format!("case {i}:\n got:  {got}\n want: {}", case["report"]));
        }
    }
    assert!(bad.is_empty(), "{} of {} differ:\n{}", bad.len(), cases.len(), bad.iter().take(3).cloned().collect::<Vec<_>>().join("\n"));
}

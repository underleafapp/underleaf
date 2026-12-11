use serde_json::{Value, json};
use underleaf_document::DocumentState;
use underleaf_document::design_policy::{DesignDiagnostic, design_issues, enforce_agent_design_policy};

fn diag(d: &DesignDiagnostic) -> Value {
    let mut v = json!({ "code": d.code, "severity": d.severity, "message": d.message });
    if let Some(p) = &d.path {
        v["path"] = json!(p);
    }
    v
}

#[test]
fn design_rules_match_typescript() {
    let doc: Value = serde_json::from_str(include_str!("design.json")).unwrap();
    let mut failures = Vec::new();
    for case in doc["policy"].as_array().unwrap() {
        let before: DocumentState = serde_json::from_value(case["before"].clone()).unwrap();
        let after: DocumentState = serde_json::from_value(case["after"].clone()).unwrap();
        let r = enforce_agent_design_policy(&before, &after);
        let got = json!({ "state": r.state, "diagnostics": r.diagnostics.iter().map(diag).collect::<Vec<_>>() });
        if got != case["result"] {
            failures.push(format!("policy {}\n  rust: {got}\n  ts:   {}", case["name"], case["result"]));
        }
    }
    for case in doc["lint"].as_array().unwrap() {
        let content = case["content"].as_array().unwrap();
        let publishing = case["publishing"].as_object();
        let got = Value::Array(design_issues(content, publishing).iter().map(diag).collect());
        if got != case["issues"] {
            failures.push(format!("lint {}\n  rust: {got}\n  ts:   {}", case["name"], case["issues"]));
        }
    }
    assert!(failures.is_empty(), "{} differ\n{}", failures.len(), failures.join("\n"));
}

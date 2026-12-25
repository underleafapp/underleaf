use serde_json::{Value, json};
use underleaf_document::operations::{Operation, generate_with_diagnostics};
use underleaf_document::theme::{StyleChange, ThemeChange, apply_builtin_style, apply_style_patch, style_issues};
use underleaf_document::{DocumentState, validate_state};

#[test]
fn theme_rules_match_typescript() {
    let doc: Value = serde_json::from_str(include_str!("theme.json")).unwrap();
    let mut failures = Vec::new();
    for case in doc["issues"].as_array().unwrap() {
        let theme = case["has_theme"].as_bool().unwrap().then(|| &case["theme"]);
        let style = case["has_style"].as_bool().unwrap().then(|| &case["style"]);
        let got: Vec<Value> = style_issues(theme, style).iter().map(|i| json!({ "token": i.token, "message": i.message })).collect();
        if Value::Array(got.clone()) != case["result"] {
            failures.push(format!("issues {} {}\n  rust: {}\n  ts:   {}", case["theme"], case["style"], Value::Array(got), case["result"]));
        }
    }
    for case in doc["patches"].as_array().unwrap() {
        if case["result"].is_null() {
            continue;
        }
        let publishing = case["publishing"].as_object().unwrap();
        let patch = case["patch"].as_object().unwrap();
        let mut next = publishing.clone();
        if case["has_theme"].as_bool().unwrap() {
            let theme = patch["theme"].as_str();
            next = match theme.or(Some("classic")).and_then(|id| apply_builtin_style(&next, id)) {
                Some(applied) => applied,
                None => apply_style_patch(&next, ThemeChange::Switch(theme), StyleChange::Keep),
            };
        }
        if case["has_style"].as_bool().unwrap() {
            next = match &patch["style"] {
                Value::Null => apply_style_patch(&next, ThemeChange::Keep, StyleChange::Clear),
                Value::Object(m) => apply_style_patch(&next, ThemeChange::Keep, StyleChange::Merge(m)),
                _ => next,
            };
        }
        let got = Value::Object(next);
        if serde_json::to_string(&got).unwrap() != serde_json::to_string(&case["result"]).unwrap() {
            failures.push(format!("patch {} {}\n  rust: {got}\n  ts:   {}", case["publishing"], case["patch"], case["result"]));
        }
    }
    let base: DocumentState = serde_json::from_value(json!({ "title": "T", "content": [{ "id": "a", "type": "p", "children": [{ "text": "x" }] }], "publishing": { "fontSize": 11, "theme": "report" }, "variables": [] })).unwrap();
    for case in doc["set_publishing"].as_array().unwrap() {
        let args = case["args"].as_object().unwrap();
        let got = match generate_with_diagnostics("setPublishing", args, &base).map(|(operation, _)| operation) {
            Ok(Operation::SetPublishing(p)) => json!({ "success": true, "operation": { "type": "setPublishing", "publishing": p } }),
            Ok(_) => json!("other"),
            Err(e) => json!({ "success": false, "error": e }),
        };
        if got != case["result"] {
            failures.push(format!("setPublishing {}\n  rust: {got}\n  ts:   {}", case["args"], case["result"]));
        }
    }
    for case in doc["states"].as_array().unwrap() {
        let state: DocumentState = serde_json::from_value(case["state"].clone()).unwrap();
        let got = validate_state(&state);
        let want_ok = case["ok"].as_bool().unwrap();
        if got.is_ok() != want_ok || got.as_ref().err().map(String::as_str) != case["error"].as_str() {
            failures.push(format!("state {}\n  rust: {got:?}\n  ts:   {} {}", case["state"]["publishing"], want_ok, case["error"]));
        }
    }
    assert!(failures.is_empty(), "{} differ\n{}", failures.len(), failures.join("\n"));
}

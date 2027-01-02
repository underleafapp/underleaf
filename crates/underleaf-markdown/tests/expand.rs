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

#[test]
fn replace_text_renames_words_not_markdown_syntax() {
    let md = "A tip about the chart and equation, see @intro. {#p}\n\n::: {.callout variant=\"tip\"}\nHere.\n:::\n\n```chart\n{\"type\":\"bar\",\"title\":\"Sales chart\",\"data\":[{\"name\":\"a\",\"value\":1}]}\n```\n\nTable: Totals\n\n| a |\n|---|\n| 1 |\n";
    let state: DocumentState = serde_json::from_value(json!({
        "title": "T", "publishing": {}, "variables": [],
        "content": underleaf_markdown::parse::parse_underleaf_markdown(md, &Default::default()).content,
    }))
    .unwrap();
    let run = |find: &str, replace: &str| {
        let op = OpRequest::new("replaceText", json!({ "find": find, "replace": replace, "all": true }));
        match expand_markdown_operations(&state, &[op], "op") {
            Expanded::Ok { operations, .. } => Ok(operations.iter().map(|o| serde_json::to_string(&o.args).unwrap()).collect::<String>()),
            Expanded::Err { error, .. } => Err(error),
        }
    };
    let tip = run("tip", "hint").unwrap();
    assert!(tip.contains("hint") && !tip.contains(":::"), "{tip}");
    let chart = run("chart", "graph").unwrap();
    assert!(chart.contains("Sales graph") && !chart.contains("code_block"), "{chart}");
    // Only in syntax: what would print as raw source is refused.
    assert!(run("callout", "box").is_err());
    assert!(run("Table", "Tab.").is_err());
}

#[test]
fn update_publishing_refuses_unknown_settings_inside_a_publishing_wrapper() {
    let state: DocumentState = serde_json::from_value(json!({ "title": "T", "publishing": {}, "variables": [], "content": [] })).unwrap();
    let op = OpRequest::new("updatePublishing", json!({ "publishing": { "fontsize": 12 } }));
    assert!(matches!(expand_markdown_operations(&state, &[op], "op"), Expanded::Err { .. }));
}

#[test]
fn replace_text_can_add_formatting_inside_a_nested_paragraph() {
    let content = json!([{ "id": "quote", "type": "blockquote", "children": [
        { "id": "inner", "type": "p", "children": [{ "text": "café" }] },
        { "id": "neighbor", "type": "p", "children": [{ "text": "café" }] }
    ] }]);
    let state: DocumentState = serde_json::from_value(json!({ "title": "T", "publishing": {}, "variables": [], "content": content })).unwrap();
    let op = OpRequest::new("replaceText", json!({ "nodeId": "inner", "find": "café", "replace": "**café**" }));
    match expand_markdown_operations(&state, &[op], "op") {
        Expanded::Ok { operations, .. } => {
            let [replacement] = operations.as_slice() else { panic!("{operations:?}") };
            assert_eq!(replacement.name, "replaceElement");
            assert_eq!(replacement.args["nodeId"], "inner");
            assert_eq!(replacement.args["node"]["children"][0]["bold"], true);
        }
        Expanded::Err { error, .. } => panic!("{error}"),
    }
}

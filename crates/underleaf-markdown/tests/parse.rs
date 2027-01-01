//! Replays `parse.json`, recorded from the TypeScript parser.

use std::cell::Cell;
use std::rc::Rc;

use serde_json::{Value, json};
use underleaf_markdown::parse::{ParseContext, parse_underleaf_markdown};

fn strings(value: Option<&Value>) -> Vec<String> {
    value.and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default()
}

/// JSON parse errors are worded by the JavaScript engine, so only their frame is compared.
fn sorted(v: Value) -> Value {
    match v {
        Value::String(s) if s.starts_with("The underleaf fence is not valid JSON (") => Value::String("The underleaf fence is not valid JSON".into()),
        Value::String(s) if s.contains(" fence is not valid JSON (") => Value::String(s.split(" (").next().unwrap().to_string()),
        Value::Array(a) => Value::Array(a.into_iter().map(sorted).collect()),
        Value::Object(m) => {
            let mut e: Vec<_> = m.into_iter().collect();
            e.sort_by(|a, b| a.0.cmp(&b.0));
            Value::Object(e.into_iter().map(|(k, v)| (k, sorted(v))).collect())
        }
        o => o,
    }
}

#[test]
fn adjacent_pandoc_caption_names_the_table_without_adding_a_row() {
    for prefix in [": ", "Table: "] {
        let source = format!("| Workload | QPS |\n| --- | ---: |\n| Catalog | 18,400 |\n{prefix}Latency by workload {{#tbl-workloads}}");
        let parsed = parse_underleaf_markdown(&source, &ParseContext::default());
        assert_eq!(parsed.content.len(), 1);
        let table = &parsed.content[0];
        assert_eq!(table["id"], "tbl-workloads");
        assert_eq!(table["caption"], json!([{"text":"Latency by workload"}]));
        assert_eq!(table["children"].as_array().unwrap().len(), 2);
    }
}

#[test]
fn retired_node_types_and_entry_kinds_in_underleaf_fences_are_rejected() {
    for (source, expected_message) in [
        (
            "```underleaf\n{\"id\":\"old-proof\",\"type\":\"theorem\",\"kind\":\"proof\",\"children\":[{\"text\":\"x\"}]}\n```",
            "not an Underleaf block type",
        ),
        (
            "```underleaf\n{\"id\":\"old-stats\",\"type\":\"entry\",\"kind\":\"stats\",\"children\":[{\"text\":\"\"}]}\n```",
            "Invalid option: expected one of \"timeline\"|\"signature\"|\"cover\"",
        ),
    ] {
        let parsed = parse_underleaf_markdown(source, &ParseContext::default());
        assert_eq!(parsed.content.len(), 1);
        assert_eq!(parsed.content[0]["type"], "code_block");
        assert!(
            parsed.diagnostics.iter().any(|diagnostic| {
                diagnostic.code == "markdown-fence-invalid" && diagnostic.message.contains(expected_message)
            }),
            "{:?}",
            parsed.diagnostics
        );
    }
}

#[test]
fn parser_matches_the_typescript_codec() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("parse.json")).unwrap();
    let mut failures = vec![];
    for case in &cases {
        let name = case["name"].as_str().unwrap();
        let ctx = &case["context"];
        let counter = Rc::new(Cell::new(0));
        let c = counter.clone();
        let context = ParseContext {
            existing_ids: strings(ctx.get("existingIds")),
            citation_keys: strings(ctx.get("citationKeys")),
            has_bibliography: ctx["hasBibliography"].as_bool().unwrap_or(false),
            known_bare_citations_only: ctx["knownBareCitationsOnly"].as_bool().unwrap_or(false),
            regenerate_conflicts: ctx["onIdConflict"].as_str() == Some("regenerate"),
            known_ids: strings(ctx.get("knownIds")),
            id_factory: Some(Box::new(move || {
                c.set(c.get() + 1);
                format!("id-{}", c.get())
            })),
            ..ParseContext::default()
        };
        let r = parse_underleaf_markdown(case["source"].as_str().unwrap(), &context);
        let diagnostics: Vec<Value> = r
            .diagnostics
            .iter()
            .map(|d| {
                let mut v = json!({ "code": d.code, "severity": d.severity, "message": d.message });
                if let Some(p) = &d.path {
                    v["path"] = json!(p);
                }
                v
            })
            .collect();
        let got = json!({
            "content": r.content,
            "diagnostics": diagnostics,
            "bibtexImports": r.bibtex_imports,
            "idConflicts": r.id_conflicts,
            "frontMatter": r.front_matter,
            "numberSections": r.number_sections,
            "cover": r.cover,
            "maxPages": r.max_pages.map(|m| json!(m)).unwrap_or(Value::Null),
        });
        if sorted(got.clone()) != sorted(case["result"].clone()) {
            failures.push(format!("{name}\n  rust: {got}\n  ts:   {}", case["result"]));
        }
    }
    assert!(failures.is_empty(), "{} of {} differ\n{}", failures.len(), cases.len(), failures.join("\n"));
}

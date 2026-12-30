use serde_json::{Value, json};
use underleaf_document::operations::{Operation, apply, generate_with_diagnostics};
use underleaf_document::DocumentState;
use underleaf_document::bibtex::{BibtexDiagnostic, merge_bibliography_entries, parse_bibtex, serialize_bibtex, serialize_bibtex_exact};
use underleaf_document::bibtex_text::{clean_latex, month_number, normalize_doi, normalize_name, split_names};

fn diagnostic(d: &BibtexDiagnostic) -> Value {
    let mut v = json!({ "code": d.code, "severity": d.severity });
    if let Some(key) = &d.key {
        v["key"] = json!(key);
    }
    v["message"] = json!(d.message);
    v
}

#[test]
fn bibtex_matches_typescript() {
    let doc: Value = serde_json::from_str(include_str!("bibtex.json")).unwrap();
    let mut failures = Vec::new();
    for (name, source) in doc["sources"].as_object().unwrap() {
        let parsed = parse_bibtex(source.as_str().unwrap());
        let got = json!({ "entries": parsed.entries, "diagnostics": parsed.diagnostics.iter().map(diagnostic).collect::<Vec<_>>() });
        let want = &doc["parsed"][name];
        // Compare as text: key order inside entries matters to the file.
        if serde_json::to_string(&got).unwrap() != serde_json::to_string(want).unwrap() {
            failures.push(format!("parse {name}\n  rust: {got}\n  ts:   {want}"));
        }
        let entries = &want["entries"];
        let entries: Vec<Value> = entries.as_array().unwrap().clone();
        let w = &doc["writer"][name];
        let text = (!entries.is_empty()).then(|| serialize_bibtex(&entries));
        if text.as_deref() != w["text"].as_str() {
            failures.push(format!("write {name}\n  rust: {text:?}\n  ts:   {}", w["text"]));
        }
        let exact = serialize_bibtex_exact(&entries);
        if exact.as_deref() != w["exact"].as_str() {
            failures.push(format!("exact {name}\n  rust: {exact:?}\n  ts:   {}", w["exact"]));
        }
    }
    for case in doc["text"]["clean"].as_array().unwrap() {
        let r = clean_latex(case["t"].as_str().unwrap());
        let got = json!({ "text": r.text, "unknownCommands": r.unknown_commands });
        if got != case["r"] {
            failures.push(format!("clean {}\n  rust: {got}\n  ts:   {}", case["t"], case["r"]));
        }
    }
    for case in doc["text"]["names"].as_array().unwrap() {
        let r = normalize_name(case["n"].as_str().unwrap());
        let mut got = json!({ "unknownCommands": r.unknown_commands });
        if let Some(name) = r.name {
            got["name"] = json!(name);
        }
        if r.others {
            got["others"] = json!(true);
        }
        if got != case["r"] {
            failures.push(format!("name {}\n  rust: {got}\n  ts:   {}", case["n"], case["r"]));
        }
    }
    for case in doc["text"]["months"].as_array().unwrap() {
        let got = month_number(case["m"].as_str().unwrap()).map_or(Value::Null, |n| json!(n));
        if got != case["r"] {
            failures.push(format!("month {}: {got} vs {}", case["m"], case["r"]));
        }
    }
    for case in doc["text"]["dois"].as_array().unwrap() {
        let got = normalize_doi(case["d"].as_str().unwrap());
        if got != case["r"].as_str().unwrap() {
            failures.push(format!("doi {}: {got} vs {}", case["d"], case["r"]));
        }
    }
    for case in doc["text"]["lists"].as_array().unwrap() {
        let got = json!(split_names(case["l"].as_str().unwrap()));
        if got != case["r"] {
            failures.push(format!("split {}: {got} vs {}", case["l"], case["r"]));
        }
    }
    for case in doc["merge"].as_array().unwrap() {
        let r = merge_bibliography_entries(case["existing"].as_array().unwrap(), case["incoming"].as_array().unwrap(), case["onConflict"] == "replace");
        let got = json!({ "entries": r.entries, "added": r.added, "replaced": r.replaced, "skipped": r.skipped });
        if got != case["result"] {
            failures.push(format!("merge {}\n  rust: {got}\n  ts:   {}", case["onConflict"], case["result"]));
        }
    }
    for case in doc["imports"].as_array().unwrap() {
        let state: DocumentState = serde_json::from_value(case["state"].clone()).unwrap();
        let args = case["args"].as_object().unwrap();
        let want = &case["generated"];
        let got = match generate_with_diagnostics("importBibtex", args, &state) {
            Ok((Operation::ImportBibtex(op), diagnostics)) => {
                let diagnostics: Vec<Value> = diagnostics
                    .iter()
                    .map(|d| json!({ "code": d.code, "severity": d.severity, "message": d.message, "path": d.path }))
                    .collect();
                let applied = apply(&state, &Operation::ImportBibtex(op.clone())).map(|s| serde_json::to_value(&s).unwrap());
                let want_applied = &case["applied"];
                if applied.as_ref().ok() != want_applied.get("state") {
                    failures.push(format!("import {} applied\n  rust: {applied:?}\n  ts:   {want_applied}", case["name"]));
                }
                json!({ "success": true, "operation": { "type": "importBibtex", "bibliographyId": op.bibliography_id, "create": op.create, "entries": op.entries }, "diagnostics": diagnostics })
            }
            Ok(_) => json!("other operation"),
            Err(error) => json!({ "success": false, "error": error }),
        };
        if got != *want {
            failures.push(format!("import {}\n  rust: {got}\n  ts:   {want}", case["name"]));
        }
    }
    assert!(failures.is_empty(), "{} differ\n{}", failures.len(), failures.join("\n"));
}

/// Stray brackets in a field list (`@book{k,(y)}`) once looped forever, piling up warnings until memory ran out.
#[test]
fn stray_brackets_always_finish() {
    for source in ["@book{k,(y)}", "@book(k,{y})", "@book{k,)}", "@book(k,})", "@string{(}", "@book{k, a = {x}, ) }"] {
        let result = underleaf_document::bibtex::parse_bibtex(source);
        assert!(result.diagnostics.len() < 10, "{source}: {} diagnostics", result.diagnostics.len());
    }
    let pieces = ["@book", "{", "}", "(", ")", ",", "=", "k", "\"", "#", " ", "@string", "é"];
    let mut seed: u64 = 11;
    for _ in 0..5_000 {
        let mut source = String::new();
        for _ in 0..24 {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            source.push_str(pieces[(seed >> 33) as usize % pieces.len()]);
        }
        let result = underleaf_document::bibtex::parse_bibtex(&source);
        assert!(result.diagnostics.len() < 200, "{source}");
    }
}

#[test]
fn malformed_records_do_not_discard_later_entries() {
    let source = "@string{journalname = \"Example Journal\"}\n\
                  @article{first, title={First}}\n\
                  @article{broken, title={Never closed\n\
                  @article{bad, title=}\n\
                  @article(last, title={Last}, journal=journalname)";
    let parsed = parse_bibtex(source);
    assert_eq!(parsed.entries.iter().map(|entry| entry["key"].as_str().unwrap()).collect::<Vec<_>>(), ["first", "last"]);
    assert_eq!(parsed.entries[1]["venue"], "Example Journal");
    assert_eq!(parsed.diagnostics.iter().map(|diagnostic| diagnostic.key.as_deref()).collect::<Vec<_>>(), [Some("broken"), Some("bad")]);
}

#[test]
fn preserves_quotes_protected_by_braces_in_a_quoted_field() {
    let parsed = parse_bibtex(r#"@article{k, title="The {"Quoted"} text"}"#);
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    assert_eq!(parsed.entries[0]["title"], r#"The "Quoted" text"#);
}

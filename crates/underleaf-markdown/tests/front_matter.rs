//! Replays `front-matter.json`, recorded from the TypeScript parser.

use serde_json::{Value, json};
use underleaf_markdown::front_matter::{Split, split_front_matter};

fn to_json(split: Split) -> Value {
    match split {
        Split::None => json!({ "kind": "none" }),
        Split::Invalid { message, rest } => json!({ "kind": "invalid", "message": message, "rest": rest }),
        Split::Ok { front_matter, rest, ignored, number_sections, cover, max_pages, publishing } => {
            let mut v = json!({ "kind": "ok", "frontMatter": front_matter, "rest": rest, "ignored": ignored });
            if let Some(n) = number_sections {
                v["numberSections"] = json!(n);
            }
            if let Some(c) = cover {
                v["cover"] = json!(c);
            }
            if let Some(m) = max_pages {
                v["maxPages"] = json!(m);
            }
            if !publishing.is_empty() {
                v["publishing"] = Value::Object(publishing);
            }
            v
        }
    }
}

fn sorted(v: Value) -> Value {
    match v {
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
fn front_matter_matches_the_typescript_codec() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("front-matter.json")).unwrap();
    let mut failures = vec![];
    for case in &cases {
        let source = case["source"].as_str().unwrap();
        let got = sorted(to_json(split_front_matter(source)));
        if got != sorted(case["result"].clone()) {
            failures.push(format!("{source:?}\n  rust: {got}\n  ts:   {}", case["result"]));
        }
    }
    assert!(failures.is_empty(), "{} of {} differ\n{}", failures.len(), cases.len(), failures.join("\n"));
}

#[test]
fn reads_multiline_yaml_without_coercing_text_fields() {
    let split = to_json(split_front_matter("---\ntitle: 001\nabstract: |-\n  # Literal heading\n  Second line.\nkeywords: [\n  alpha,\n  \"beta, gamma\",\n]\nnumber-sections: yes\n---\nBody"));
    assert_eq!(split["frontMatter"]["title"], "001");
    assert_eq!(split["frontMatter"]["abstract"], "# Literal heading\nSecond line.");
    assert_eq!(split["frontMatter"]["keywords"], json!(["alpha", "beta, gamma"]));
    assert_eq!(split["numberSections"], true);
    assert_eq!(split["rest"], "Body");
}

#[test]
fn refuses_yaml_aliases_without_losing_the_document_body() {
    let split = to_json(split_front_matter("---\ntitle: &name Name\nsubtitle: *name\n---\nBody"));
    assert_eq!(split["kind"], "invalid");
    assert_eq!(split["rest"], "Body");
}

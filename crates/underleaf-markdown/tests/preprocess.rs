//! Replays `preprocess.json`, recorded from the TypeScript preprocessor by `gen-preprocess.ts`.

use serde_json::{Value, json};
use underleaf_markdown::preprocess::{CitationToken, preprocess_markdown};

fn token(t: &CitationToken) -> Value {
    match t {
        CitationToken::Group { keys, locator, prose } => {
            let mut v = json!({ "kind": "group", "keys": keys, "prose": prose });
            if let Some(l) = locator {
                v["locator"] = json!(l);
            }
            v
        }
        CitationToken::Bare { key, number, page } => {
            let mut v = json!({ "kind": "bare", "key": key, "number": number });
            if *page {
                v["page"] = json!(true);
            }
            v
        }
    }
}

#[test]
fn preprocessor_matches_the_typescript_codec() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("preprocess.json")).unwrap();
    let mut failures = vec![];
    for case in &cases {
        let source = case["source"].as_str().unwrap();
        let p = preprocess_markdown(source, case["chat"].as_bool().unwrap());
        let mut ids: Vec<_> = p.declared_ids.iter().cloned().collect();
        ids.sort();
        let got = json!({
            "source": p.source,
            "fences": p.fences.iter().map(|f| json!({ "kind": f.kind, "info": f.info, "body": f.body })).collect::<Vec<_>>(),
            "citations": p.citations.iter().map(token).collect::<Vec<_>>(),
            "declaredIds": ids,
        });
        if got != case["result"] {
            failures.push(format!("{source:?}\n  rust: {got}\n  ts:   {}", case["result"]));
        }
    }
    assert!(failures.is_empty(), "{} of {} differ\n{}", failures.len(), cases.len(), failures.join("\n"));
}

//! Replays `mdast.json`, recorded from the TypeScript deserializer by `gen-mdast.ts`.

use serde_json::Value;
use underleaf_markdown::mdast::deserialize;

/// Adjacent text leaves with the same marks are one leaf (the parser's `mergeLeaves` does this next).
fn merge(items: Vec<Value>) -> Vec<Value> {
    let mut out: Vec<Value> = vec![];
    for item in items {
        if let (Some(Value::Object(last)), Value::Object(new)) = (out.last_mut(), &item) {
            let plain = |m: &serde_json::Map<String, Value>| m.get("text").is_some_and(Value::is_string) && !m.contains_key("type");
            if plain(last) && plain(new) && last.len() == new.len() && last.iter().all(|(k, v)| k == "text" || new.get(k) == Some(v)) {
                let joined = format!("{}{}", last["text"].as_str().unwrap(), new["text"].as_str().unwrap());
                last.insert("text".into(), Value::String(joined));
                continue;
            }
        }
        out.push(item);
    }
    out
}

fn strip(value: Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(merge(items.into_iter().map(strip).collect())),
        Value::Object(map) => {
            let mut keys: Vec<_> = map.into_iter().filter(|(k, _)| k != "id").collect();
            keys.sort_by(|a, b| a.0.cmp(&b.0));
            Value::Object(keys.into_iter().map(|(k, v)| (k, strip(v))).collect())
        }
        other => other,
    }
}

#[test]
fn deserializer_matches_the_typescript_codec() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("mdast.json")).unwrap();
    let mut failures = vec![];
    for case in &cases {
        let source = case["source"].as_str().unwrap();
        let got = strip(Value::Array(deserialize(source)));
        if got != strip(case["nodes"].clone()) {
            failures.push(format!("{source:?}\n  rust: {got}\n  ts:   {}", case["nodes"]));
        }
    }
    assert!(failures.is_empty(), "{} of {} differ\n{}", failures.len(), cases.len(), failures.join("\n"));
}

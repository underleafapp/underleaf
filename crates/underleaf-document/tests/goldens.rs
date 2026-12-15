//! Replays `goldens.json`, recorded from the TypeScript engine by `gen-goldens.ts`.

use serde_json::{Map, Value};
use underleaf_document::{DocumentState, apply_all, canonical_json, digest};

#[test]
fn matches_the_typescript_engine() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("goldens.json")).unwrap();
    assert!(cases.len() > 20);
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let state: DocumentState = serde_json::from_value(case["state"].clone()).unwrap();
        let operations: Vec<(String, Map<String, Value>)> = case["operations"]
            .as_array()
            .unwrap()
            .iter()
            .map(|op| (op["name"].as_str().unwrap().to_string(), op["args"].as_object().unwrap().clone()))
            .collect();
        let expected = &case["expected"];
        match apply_all(&state, &operations) {
            Ok(next) => {
                assert!(expected["ok"].as_bool().unwrap(), "{name}: Rust succeeded, TypeScript failed with {}", expected["error"]);
                let value = serde_json::to_value(&next).unwrap();
                assert_eq!(digest(&value), expected["digest"], "{name}: state differs\nrust: {}\nts:   {}", canonical_json(&value), expected["canonical"]);
            }
            Err(e) => {
                assert!(!expected["ok"].as_bool().unwrap(), "{name}: Rust failed with {}, TypeScript succeeded", e.error);
                // The recorded message, which Rust may follow with the detail it names (an id, a field, a count).
                let recorded = expected["error"].as_str().unwrap();
                assert!(e.error == recorded || e.error.starts_with(&format!("{recorded}:")), "{name}: error message differs\nrust: {}\nts:   {recorded}", e.error);
                assert_eq!(e.failed_index.map(|i| i as i64), expected["failedIndex"].as_i64(), "{name}: failed index differs");
            }
        }
    }
}

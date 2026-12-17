//! Replays `goldens.json`, first recorded from the former TypeScript serializer by `gen-goldens.ts`.
//! The TypeScript codec is gone; Rust is the only one, and deliberate changes edit the JSON.

use serde_json::Value;
use underleaf_markdown::{join_blocks, serialize_blocks};

#[test]
fn serializer_matches_the_typescript_codec() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("goldens.json")).unwrap();
    let mut failures = vec![];
    for case in &cases {
        let name = case["name"].as_str().unwrap();
        let nodes = case["nodes"].as_array().unwrap();
        let blocks = serialize_blocks(nodes);
        let expected = case["blocks"].as_array().unwrap();
        if blocks.len() != expected.len() {
            failures.push(format!("{name}: block count"));
            continue;
        }
        for (block, want) in blocks.iter().zip(expected) {
            let ok = block.markdown == want["markdown"].as_str().unwrap() && block.join_previous == want["joinPrevious"].as_str().unwrap() && block.fenced == want["fenced"].as_bool().unwrap() && block.id.as_deref() == want["id"].as_str();
            if !ok {
                failures.push(format!("{name}:\n  rust: {:?} fenced={}\n  ts:   {:?} fenced={}", block.markdown, block.fenced, want["markdown"], want["fenced"]));
            }
        }
        assert_eq!(join_blocks(&blocks), case["joined"].as_str().unwrap(), "{name}: joined");
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

#[test]
fn verified_serializer_matches_the_typescript_codec() {
    use underleaf_markdown::codec::{SerializeOptions, serialize_blocks as verified};
    let cases: Vec<Value> = serde_json::from_str(include_str!("goldens.json")).unwrap();
    let mut failures = vec![];
    for case in &cases {
        let name = case["name"].as_str().unwrap();
        let blocks = verified(case["nodes"].as_array().unwrap(), &SerializeOptions::default());
        let expected = case["verified"].as_array().unwrap();
        for (block, want) in blocks.iter().zip(expected) {
            let ok = block.markdown == want["markdown"].as_str().unwrap() && block.join_previous == want["joinPrevious"].as_str().unwrap() && block.fenced == want["fenced"].as_bool().unwrap();
            if !ok {
                failures.push(format!("{name}:\n  rust: {:?} fenced={}\n  ts:   {:?} fenced={}", block.markdown, block.fenced, want["markdown"], want["fenced"]));
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

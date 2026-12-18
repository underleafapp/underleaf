//! Reading Markdown, writing it back and reading that again gives the same document: seeded random documents
//! built from every kind of block. Two ordered lists one after the other once came back as one list.

use serde_json::Value;
use underleaf_markdown::codec::{serialize, SerializeOptions};
use underleaf_markdown::parse::{parse_underleaf_markdown, ParseContext};

/// The document without what is allowed to differ: ids, the list-restart hint and empty text leaves.
fn comparable(value: &Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.iter().filter(|item| item.as_object().is_none_or(|m| !(m.len() == 1 && m.get("text") == Some(&Value::String(String::new()))))).map(comparable).collect()),
        Value::Object(map) => Value::Object(map.iter().filter(|(k, _)| !matches!(k.as_str(), "id" | "listRestartPolite")).map(|(k, v)| (k.clone(), comparable(v))).collect()),
        other => other.clone(),
    }
}

fn round_trips(markdown: &str) -> Result<(), String> {
    let first = Value::Array(parse_underleaf_markdown(markdown, &ParseContext::default()).content);
    let written = serialize(first.as_array().unwrap(), &SerializeOptions::default());
    let second = Value::Array(parse_underleaf_markdown(&written, &ParseContext::default()).content);
    if comparable(&first) == comparable(&second) { Ok(()) } else { Err(format!("{markdown}\n--- written as\n{written}")) }
}

#[test]
fn two_ordered_lists_stay_two_lists() {
    round_trips("1) one\n2) two\n\n1. again\n2. more").unwrap();
    let parsed = parse_underleaf_markdown("1) one\n\n1. again", &ParseContext::default()).content;
    let written = serialize(&parsed, &SerializeOptions::default());
    assert!(written.contains("1) again") || written.contains("1. again") && written.contains("1) one"), "{written}");
}

#[test]
fn seeded_documents_round_trip() {
    let pieces = ["# Head", "para text", "> quote", "> > deep", "- item", "1. one", "2. two", "    - nested", "| a | b |", "| - | - |", "| 1 | 2 |", "```\ncode\n```", "$$\nx^2\n$$", "", "", "**bold** and *it*", "[link](https://x.y)", "![cap](https://x.y/i.png)", "::: {.callout}", ":::", "- [ ] todo", "***", "text with `code`", "  indented", "\\# escaped", "1) paren", "+ plus", "Setext\n===", "a  \nbreak"];
    let mut seed: u64 = 42;
    let mut failures = vec![];
    for _ in 0..1000 {
        let mut lines = vec![];
        for _ in 0..6 {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            lines.push(pieces[(seed >> 33) as usize % pieces.len()]);
        }
        if let Err(failure) = round_trips(&lines.join("\n")) {
            failures.push(failure);
        }
    }
    assert!(failures.is_empty(), "{} unstable, first:\n{}", failures.len(), failures[0]);
}

#[test]
fn a_quote_then_a_table_stay_apart() {
    for markdown in ["> quote\n| a | b |\n| - | - |\n| 1 | 2 |", "> quote\n\n| a | b |\n| - | - |\n| 1 | 2 |", "> quote\n| a | b |", "> quote\n# not a heading\n- not a list"] {
        round_trips(markdown).unwrap();
        let first = parse_underleaf_markdown(markdown, &ParseContext::default()).content;
        let written = serialize(&first, &SerializeOptions::default());
        assert!(!written.contains("```underleaf"), "written as Markdown, not a JSON fence: {written}");
    }
}


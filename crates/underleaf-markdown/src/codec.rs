//! The codec's self-verifying serializer (`underleaf-markdown.ts`): a block whose
//! Markdown does not parse back to the same node is kept as an `underleaf` JSON
//! fence instead.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value};

use crate::blocks::{CompactBlock, fence_node, join_blocks, serialize_blocks as serialize_raw};
use crate::parse::{ParseContext, parse_underleaf_markdown};

const DROPPED_BLOCK_KEYS: [&str; 2] = ["listStart", "listRestartPolite"];

fn caption_text(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Array(items) => items.iter().map(caption_text).collect(),
        Value::Object(m) => m.get("text").and_then(Value::as_str).unwrap_or("").to_string(),
        _ => String::new(),
    }
}

fn marks_equal(a: &Map<String, Value>, b: &Map<String, Value>) -> bool {
    let strip = |m: &Map<String, Value>| {
        let mut e: Vec<(String, Value)> = m.iter().filter(|(k, _)| *k != "text").map(|(k, v)| (k.clone(), v.clone())).collect();
        e.sort_by(|x, y| x.0.cmp(&y.0));
        e
    };
    strip(a) == strip(b)
}

fn normalize_children(children: &[Value]) -> Vec<Value> {
    let mut result: Vec<Value> = vec![];
    for child in children {
        if let (Some(Value::Object(last)), Value::Object(new)) = (result.last_mut(), child) {
            if last.get("text").is_some_and(Value::is_string) && new.get("text").is_some_and(Value::is_string) && marks_equal(last, new) {
                let joined = format!("{}{}", last["text"].as_str().unwrap(), new["text"].as_str().unwrap());
                last.insert("text".into(), Value::String(joined));
                continue;
            }
        }
        result.push(child.clone());
    }
    let non_empty: Vec<Value> = result.into_iter().filter(|c| c.get("text") != Some(&Value::String(String::new()))).collect();
    if non_empty.is_empty() { vec![serde_json::json!({ "text": "" })] } else { non_empty }
}

fn normalize(node: &Value, top: bool) -> Value {
    let Value::Object(map) = node else { return node.clone() };
    if map.get("text").is_some_and(Value::is_string) {
        return node.clone();
    }
    let mut next = Map::new();
    for (key, value) in map {
        if value.is_null() {
            continue;
        }
        if key == "id" && !top {
            continue;
        }
        if DROPPED_BLOCK_KEYS.contains(&key.as_str()) {
            continue;
        }
        if key == "checked" && value == &Value::Bool(false) {
            continue;
        }
        if (key == "meta" || key == "lang") && value == &Value::String(String::new()) {
            continue;
        }
        if key == "preview" && map.get("url") == Some(value) {
            continue;
        }
        if key == "caption" {
            let text = caption_text(value);
            if !text.is_empty() {
                next.insert("caption".into(), serde_json::json!([{ "text": text }]));
            }
            continue;
        }
        if key == "form" && matches!(value.as_str(), Some("normal" | "full")) {
            continue;
        }
        let value = match (key.as_str(), value) {
            ("children", Value::Array(kids)) => Value::Array(normalize_children(&kids.iter().map(|c| normalize(c, false)).collect::<Vec<_>>())),
            _ => value.clone(),
        };
        next.insert(key.clone(), value);
    }
    Value::Object(next)
}

fn sort_keys(value: &Value) -> Value {
    match value {
        Value::Array(a) => Value::Array(a.iter().map(sort_keys).collect()),
        Value::Object(m) => {
            let mut entries: Vec<_> = m.iter().collect();
            entries.sort_by(|a, b| a.0.encode_utf16().cmp(b.0.encode_utf16()));
            Value::Object(entries.into_iter().map(|(k, v)| (k.clone(), sort_keys(v))).collect())
        }
        o => o.clone(),
    }
}

/// Canonical form used to decide whether a block survived Markdown unchanged.
pub fn canonical_block(node: &Value) -> String {
    sort_keys(&normalize(node, true)).to_string()
}

fn element_ids(nodes: &[Value]) -> HashSet<String> {
    let mut ids = HashSet::new();
    let mut pending: Vec<&Value> = nodes.iter().collect();
    while let Some(node) = pending.pop() {
        if let Some(id) = node.get("id").and_then(Value::as_str) {
            ids.insert(id.to_string());
        }
        if let Some(kids) = node.get("children").and_then(Value::as_array) {
            pending.extend(kids);
        }
    }
    ids
}

fn fix_joins(blocks: Vec<CompactBlock>) -> Vec<CompactBlock> {
    let fenced: Vec<bool> = blocks.iter().map(|b| b.fenced).collect();
    blocks.into_iter().enumerate().map(|(i, mut b)| {
        if b.fenced || (i > 0 && fenced[i - 1]) {
            b.join_previous = "\n\n";
        }
        b
    }).collect()
}

#[derive(Default)]
pub struct SerializeOptions {
    /// Every element ID in the whole document, so refs to other pages stay refs.
    pub document_ids: Vec<String>,
}

/// One block per node, each verified to read back as the same node.
pub fn serialize_blocks(nodes: &[Value], options: &SerializeOptions) -> Vec<CompactBlock> {
    let mut blocks = serialize_raw(nodes);
    let page_ids = element_ids(nodes);
    let existing: Vec<String> = options.document_ids.iter().filter(|id| !page_ids.contains(*id)).cloned().collect();
    for _ in 0..3 {
        blocks = fix_joins(blocks);
        let context = ParseContext { existing_ids: existing.clone(), ..ParseContext::default() };
        let parsed = parse_underleaf_markdown(&join_blocks(&blocks), &context).content;
        let mut by_id: HashMap<&str, &Value> = HashMap::new();
        for node in &parsed {
            if let Some(id) = node.get("id").and_then(Value::as_str) {
                by_id.entry(id).or_insert(node);
            }
        }
        let mut changed = false;
        blocks = blocks
            .into_iter()
            .enumerate()
            .map(|(index, block)| {
                if block.fenced {
                    return block;
                }
                let original = &nodes[index];
                let round_trip = block.id.as_deref().and_then(|id| by_id.get(id));
                if round_trip.is_some_and(|rt| canonical_block(original) == canonical_block(rt)) {
                    return block;
                }
                changed = true;
                CompactBlock { markdown: fence_node(original), fenced: true, ..block }
            })
            .collect();
        if !changed {
            break;
        }
    }
    fix_joins(blocks)
}

/// A whole document as Markdown: the self-verifying blocks, joined.
pub fn serialize(nodes: &[Value], options: &SerializeOptions) -> String {
    join_blocks(&serialize_blocks(nodes, options))
}

use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;
use serde_json::Value;
use similar::{ChangeTag, TextDiff};

use crate::state::node_id;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DiffTextToken {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InlineTextDiff {
    pub old_text: String,
    pub new_text: String,
    pub tokens: Vec<DiffTextToken>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionChanges {
    pub edited: usize,
    pub brought_back: usize,
    pub removed: usize,
}

fn tokenize_text(text: &str) -> Vec<&str> {
    let mut tokens = Vec::new();
    let mut chars = text.char_indices().peekable();
    while let Some((start, ch)) = chars.next() {
        let is_ws = ch.is_whitespace();
        let mut end = start + ch.len_utf8();
        while let Some(&(idx, next_ch)) = chars.peek() {
            if next_ch.is_whitespace() != is_ws {
                break;
            }
            end = idx + next_ch.len_utf8();
            chars.next();
        }
        tokens.push(&text[start..end]);
    }
    tokens
}

fn push_merged(tokens: &mut Vec<DiffTextToken>, kind: &'static str, text: &str) {
    if text.is_empty() {
        return;
    }
    if let Some(last) = tokens.last_mut() {
        if last.kind == kind {
            last.text.push_str(text);
            return;
        }
    }
    tokens.push(DiffTextToken { kind, text: text.to_string() });
}

/// Computes a deterministic word-level inline diff retaining exact whitespace slices.
pub fn diff_inline_text(old_text: &str, new_text: &str) -> InlineTextDiff {
    if old_text == new_text {
        let tokens = if old_text.is_empty() {
            vec![]
        } else {
            vec![DiffTextToken { kind: "equal", text: old_text.to_string() }]
        };
        return InlineTextDiff {
            old_text: old_text.to_string(),
            new_text: new_text.to_string(),
            tokens,
        };
    }

    let old_tokens = tokenize_text(old_text);
    let new_tokens = tokenize_text(new_text);
    let diff = TextDiff::from_slices(&old_tokens, &new_tokens);
    let mut tokens = Vec::new();
    for change in diff.iter_all_changes() {
        let kind = match change.tag() {
            ChangeTag::Equal => "equal",
            ChangeTag::Insert => "added",
            ChangeTag::Delete => "removed",
        };
        push_merged(&mut tokens, kind, change.value());
    }
    InlineTextDiff {
        old_text: old_text.to_string(),
        new_text: new_text.to_string(),
        tokens,
    }
}

fn hash_canonical_value(value: &Value, hasher: &mut blake3::Hasher) {
    match value {
        Value::Null => {
            hasher.update(&[0]);
        }
        Value::Bool(b) => {
            hasher.update(&[1, u8::from(*b)]);
        }
        Value::Number(n) => {
            hasher.update(&[2]);
            let f = n.as_f64().unwrap_or(0.0);
            let mut buf = ryu_js::Buffer::new();
            let s = buf.format(if f == 0.0 { 0.0 } else { f });
            hasher.update(&(s.len() as u64).to_le_bytes());
            hasher.update(s.as_bytes());
        }
        Value::String(s) => {
            hasher.update(&[3]);
            hasher.update(&(s.len() as u64).to_le_bytes());
            hasher.update(s.as_bytes());
        }
        Value::Array(items) => {
            hasher.update(&[4]);
            hasher.update(&(items.len() as u64).to_le_bytes());
            for item in items {
                hash_canonical_value(item, hasher);
            }
        }
        Value::Object(map) => {
            hasher.update(&[5]);
            let mut entries: Vec<(&str, &Value)> = map.iter().map(|(k, v)| (k.as_str(), v)).collect();
            entries.sort_unstable_by_key(|(k, _)| *k);
            hasher.update(&(entries.len() as u64).to_le_bytes());
            for (k, v) in entries {
                hasher.update(&(k.len() as u64).to_le_bytes());
                hasher.update(k.as_bytes());
                hash_canonical_value(v, hasher);
            }
        }
    }
}

/// Key-order-independent structural BLAKE3 digest for one JSON node.
pub fn hash_node_blake3(node: &Value) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hash_canonical_value(node, &mut hasher);
    *hasher.finalize().as_bytes()
}

/// Counts edited, brought-back, and removed blocks between a historical `version` snapshot and `current`.
pub fn compare_version_blocks(version: &[Value], current: &[Value]) -> VersionChanges {
    let mut current_by_id: FxHashMap<&str, [u8; 32]> =
        FxHashMap::with_capacity_and_hasher(current.len(), Default::default());
    for node in current {
        if let Some(id) = node_id(node) {
            current_by_id.insert(id, hash_node_blake3(node));
        }
    }

    let mut seen: FxHashSet<&str> =
        FxHashSet::with_capacity_and_hasher(version.len(), Default::default());
    let mut edited = 0usize;
    let mut brought_back = 0usize;

    for node in version {
        let Some(id) = node_id(node) else { continue };
        seen.insert(id);
        match current_by_id.get(id) {
            Some(cur_hash) => {
                if hash_node_blake3(node) != *cur_hash {
                    edited += 1;
                }
            }
            None => brought_back += 1,
        }
    }

    let removed = current_by_id.keys().filter(|id| !seen.contains(*id)).count();
    VersionChanges { edited, brought_back, removed }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn word_diff_preserves_whitespace_tokens() {
        let d = diff_inline_text("hello world", "hello brave world");
        assert_eq!(
            d.tokens,
            vec![
                DiffTextToken { kind: "equal", text: "hello ".into() },
                DiffTextToken { kind: "added", text: "brave ".into() },
                DiffTextToken { kind: "equal", text: "world".into() },
            ]
        );
    }

    #[test]
    fn compares_version_blocks_independent_of_key_order() {
        let version = vec![
            json!({ "type": "p", "id": "a", "children": [{ "text": "old" }] }),
            json!({ "id": "b", "type": "p", "children": [{ "text": "same" }] }),
            json!({ "id": "c", "type": "p", "children": [{ "text": "gone" }] }),
        ];
        let current = vec![
            json!({ "children": [{ "text": "new" }], "id": "a", "type": "p" }),
            json!({ "children": [{ "text": "same" }], "type": "p", "id": "b" }),
            json!({ "id": "d", "type": "p", "children": [{ "text": "added" }] }),
        ];
        assert_eq!(
            compare_version_blocks(&version, &current),
            VersionChanges { edited: 1, brought_back: 1, removed: 1 }
        );
    }
}

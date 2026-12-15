//! What a write changed, as block ids and metadata (`deriveDocumentChanges`),
//! and the one line version history shows for it (`summarizeChange`).

use std::collections::HashMap;

use serde_json::{Map, Value, json};
use underleaf_document::DocumentState;
use underleaf_document::canonical::canonical_json;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ChangeSet {
    pub inserted: Vec<String>,
    pub updated: Vec<String>,
    pub removed: Vec<String>,
    /// Top-level blocks that only changed place (the fewest that explain the new order).
    pub moved: Vec<String>,
    pub metadata: Vec<&'static str>,
}

impl ChangeSet {
    pub fn to_json(&self) -> Value {
        let mut map = Map::new();
        map.insert("inserted".into(), json!(self.inserted));
        map.insert("updated".into(), json!(self.updated));
        map.insert("removed".into(), json!(self.removed));
        if !self.moved.is_empty() {
            map.insert("moved".into(), json!(self.moved));
        }
        map.insert("metadata".into(), json!(self.metadata));
        Value::Object(map)
    }
}

/// Every element with an id, in document order, with its own state: its fields, and its children reduced to ids.
fn collect_elements(content: &[Value]) -> (Vec<String>, HashMap<String, String>) {
    let mut order: Vec<String> = Vec::new();
    let mut states: HashMap<String, String> = HashMap::new();
    let mut stack: Vec<&Value> = content.iter().rev().collect();
    while let Some(current) = stack.pop() {
        let Some(node) = current.as_object() else { continue };
        if let Some(id) = node.get("id").and_then(Value::as_str) {
            let mut own: Map<String, Value> = node.iter().filter(|(key, _)| key.as_str() != "children").map(|(k, v)| (k.clone(), v.clone())).collect();
            if let Some(children) = node.get("children").and_then(Value::as_array) {
                let reduced: Vec<Value> = children
                    .iter()
                    .map(|child| match child.as_object().and_then(|c| c.get("id").and_then(Value::as_str).map(|id| (c, id))) {
                        Some((c, id)) => {
                            let mut stub = Map::new();
                            stub.insert("id".into(), id.into());
                            if let Some(kind) = c.get("type").and_then(Value::as_str) {
                                stub.insert("type".into(), kind.into());
                            }
                            Value::Object(stub)
                        }
                        None => child.clone(),
                    })
                    .collect();
                own.insert("children".into(), Value::Array(reduced));
            }
            if states.insert(id.to_string(), canonical_json(&Value::Object(own))).is_none() {
                order.push(id.to_string());
            }
        }
        if let Some(children) = node.get("children").and_then(Value::as_array) {
            stack.extend(children.iter().rev());
        }
    }
    (order, states)
}

pub fn derive_document_changes(before: &DocumentState, after: &DocumentState) -> ChangeSet {
    let (_, old) = collect_elements(&before.content);
    let (next_order, next) = collect_elements(&after.content);
    let (old_order, _) = collect_elements(&before.content);
    let mut changes = ChangeSet::default();
    for id in &next_order {
        match old.get(id) {
            None => changes.inserted.push(id.clone()),
            Some(previous) if previous != &next[id] => changes.updated.push(id.clone()),
            Some(_) => {}
        }
    }
    for id in old_order {
        if !next.contains_key(&id) {
            changes.removed.push(id);
        }
    }
    changes.moved = moved_blocks(&before.content, &after.content);
    if before.title != after.title {
        changes.metadata.push("title");
    }
    if canonical_json(&Value::Object(before.publishing.clone())) != canonical_json(&Value::Object(after.publishing.clone())) {
        changes.metadata.push("publishing");
    }
    if canonical_json(&json!(before.variables)) != canonical_json(&json!(after.variables)) {
        changes.metadata.push("variables");
    }
    changes
}

/// The top-level blocks found in both whose order changed: all but the longest run that kept its order.
fn moved_blocks(before: &[Value], after: &[Value]) -> Vec<String> {
    let id = |v: &Value| v.get("id").and_then(Value::as_str).map(String::from);
    let old: HashMap<String, usize> = before.iter().filter_map(id).enumerate().map(|(i, id)| (id, i)).collect();
    let shared: Vec<(String, usize)> = after.iter().filter_map(id).filter_map(|id| old.get(&id).map(|&at| (id, at))).collect();
    // Longest increasing subsequence of old positions, in the new order (patience sorting).
    let mut tails: Vec<usize> = Vec::new();
    let mut previous: Vec<Option<usize>> = vec![None; shared.len()];
    for (index, (_, at)) in shared.iter().enumerate() {
        let slot = tails.partition_point(|&t| shared[t].1 < *at);
        previous[index] = slot.checked_sub(1).map(|s| tails[s]);
        if slot == tails.len() {
            tails.push(index);
        } else {
            tails[slot] = index;
        }
    }
    let mut kept = vec![false; shared.len()];
    let mut cursor = tails.last().copied();
    while let Some(index) = cursor {
        kept[index] = true;
        cursor = previous[index];
    }
    shared.into_iter().zip(kept).filter(|(_, kept)| !kept).map(|((id, _), _)| id).collect()
}

pub fn state_changed(before: &DocumentState, after: &DocumentState) -> bool {
    canonical_json(&json!(before)) != canonical_json(&json!(after))
}

fn plural(count: usize, word: &str) -> String {
    format!("{count} {word}{}", if count == 1 { "" } else { "s" })
}

/// One line describing a change for version history, such as "Added 2 blocks, edited 1 block; changed title". The caller's reason wins.
pub fn summarize_change(changes: &ChangeSet, reason: Option<&str>) -> String {
    if let Some(reason) = reason.map(str::trim).filter(|r| !r.is_empty()) {
        return reason.to_string();
    }
    let mut parts = Vec::new();
    if !changes.inserted.is_empty() {
        parts.push(format!("added {}", plural(changes.inserted.len(), "block")));
    }
    if !changes.updated.is_empty() {
        parts.push(format!("edited {}", plural(changes.updated.len(), "block")));
    }
    if !changes.removed.is_empty() {
        parts.push(format!("removed {}", plural(changes.removed.len(), "block")));
    }
    if !changes.moved.is_empty() {
        parts.push(format!("moved {}", plural(changes.moved.len(), "block")));
    }
    let metadata = if changes.metadata.is_empty() { String::new() } else { format!("changed {}", changes.metadata.join(" and ")) };
    let text = [parts.join(", "), metadata].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join("; ");
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => "No content changes".into(),
    }
}

#[cfg(test)]
mod moved_tests {
    use super::moved_blocks;
    use serde_json::json;

    #[test]
    fn a_moved_block_is_named_alone() {
        let block = |id: &str| json!({ "type": "p", "id": id, "children": [{ "text": "" }] });
        let before = vec![block("x"), block("a"), block("b"), block("c")];
        let after = vec![block("a"), block("b"), block("c"), block("x")];
        assert_eq!(moved_blocks(&before, &after), vec!["x".to_string()]);
        assert!(moved_blocks(&before, &before).is_empty());
    }
}

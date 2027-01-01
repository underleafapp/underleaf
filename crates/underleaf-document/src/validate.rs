//! Structural validation: what `CONTENT_SCHEMA` and `DOCUMENT_SNAPSHOT_DATA_SCHEMA`
//! check before any block-specific data.

use rustc_hash::FxHashSet;

use serde_json::Value;

use crate::state::DocumentState;

pub const MAX_NODES: usize = 100_000;
pub const MAX_DEPTH: usize = 100;
pub const MAX_TITLE_CHARACTERS: usize = 500;

pub fn element_types() -> &'static [&'static str] {
    crate::constants::element_types()
}

fn node_count(node: &Value) -> usize {
    1 + node.get("children").and_then(Value::as_array).map_or(0, |children| children.iter().map(node_count).sum())
}

/// Node count and depth limits (`findTreeBoundsIssue`).
pub fn tree_bounds_error(content: &[Value]) -> Option<String> {
    // Walks like the TypeScript pending stack.
    let mut stack: Vec<(&Value, usize)> = content.iter().rev().map(|n| (n, 0)).collect();
    let mut count = 0;
    while let Some((node, depth)) = stack.pop() {
        count += 1;
        if count > MAX_NODES {
            let total = count + stack.iter().map(|(node, _)| node_count(node)).sum::<usize>();
            return Some(format!("Content exceeds the maximum of {MAX_NODES} nodes: this has {total} (every paragraph, text run, table cell and list item counts). Split it into several documents, or write less at once"));
        }
        if depth > MAX_DEPTH {
            return Some(format!("Content exceeds the maximum nesting depth of {MAX_DEPTH}"));
        }
        if let Some(children) = node.get("children").and_then(Value::as_array) {
            for child in children.iter().rev() {
                stack.push((child, depth + 1));
            }
        }
    }
    None
}

/// The first problem in a list of top-level nodes, if any.
pub fn content_error(content: &[Value]) -> Option<String> {
    if let Some(message) = tree_bounds_error(content) {
        return Some(message);
    }
    for node in content {
        if let Some(message) = element_error(node, true) {
            return Some(message);
        }
    }
    let mut seen = FxHashSet::default();
    let mut pending: Vec<&Value> = content.iter().rev().collect();
    while let Some(node) = pending.pop() {
        if let Some(id) = node.get("id").and_then(Value::as_str)
            && !seen.insert(id)
        {
            return Some("Duplicate node id".into());
        }
        if let Some(children) = node.get("children").and_then(Value::as_array) {
            pending.extend(children.iter().rev());
        }
    }
    node_data_error(content)
}

fn element_error(node: &Value, top_level: bool) -> Option<String> {
    let Some(map) = node.as_object() else { return Some("Expected a node object".into()) };
    if map.get("text").is_some_and(Value::is_string) && !map.contains_key("type") {
        return None;
    }
    let kind = map.get("type").and_then(Value::as_str);
    if !kind.is_some_and(|k| element_types().contains(&k)) {
        // Zod's wording, so both engines tell agents the same thing.
        let options: Vec<String> = element_types().iter().map(|t| format!("\"{t}\"")).collect();
        return Some(format!("Invalid option: expected one of {}", options.join("|")));
    }
    match map.get("id") {
        Some(Value::String(id)) if !id.is_empty() => {}
        None if !top_level => {}
        _ => return Some("Every element needs a non-empty string id".into()),
    }
    let Some(children) = map.get("children").and_then(Value::as_array) else {
        return Some("Elements need a children array".into());
    };
    children.iter().find_map(|child| element_error(child, false))
}

/// Equation text and each node type's own data schema, in document order.
fn node_data_error(content: &[Value]) -> Option<String> {
    let mut pending: Vec<&Value> = content.iter().rev().collect();
    while let Some(node) = pending.pop() {
        if matches!(node.get("type").and_then(Value::as_str), Some("equation" | "inline_equation")) {
            if !node.get("texExpression").is_some_and(Value::is_string) {
                return Some("Equation nodes require a string texExpression".into());
            }
        } else if let Some(issue) = crate::node_schemas::node_data_issue(node) {
            return Some(issue.message);
        }
        if let Some(children) = node.get("children").and_then(Value::as_array) {
            pending.extend(children.iter().rev());
        }
    }
    None
}

/// Validates a whole document state; `Ok` carries it back unchanged.
pub fn validate_state(state: &DocumentState) -> Result<(), String> {
    if let Some(message) = content_error(&state.content) {
        return Err(message);
    }
    if state.title.chars().count() > MAX_TITLE_CHARACTERS {
        return Err(format!("Title must be at most {MAX_TITLE_CHARACTERS} characters"));
    }
    if let Some(issue) = crate::publishing::publishing_issue(&state.publishing) {
        return Err(issue.message);
    }
    let mut keys = FxHashSet::default();
    for variable in &state.variables {
        if !keys.insert(variable.key.as_str()) {
            return Err(format!("Duplicate variable key: {}", variable.key));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn rejects_duplicate_ids_and_unknown_types() {
        let dup = vec![json!({"id":"a","type":"p","children":[{"text":"x"}]}), json!({"id":"a","type":"p","children":[{"text":"y"}]})];
        assert_eq!(content_error(&dup).as_deref(), Some("Duplicate node id"));
        let bad = vec![json!({"id":"a","type":"nope","children":[]})];
        assert!(content_error(&bad).unwrap().starts_with("Invalid option: expected one of \"p\"|"));
        let ok = vec![json!({"id":"a","type":"p","children":[{"text":"x"}]})];
        assert_eq!(content_error(&ok), None);
    }

    #[test]
    fn refuses_retired_types_and_entry_kinds() {
        let state = |content| DocumentState {
            content,
            title: "Test".into(),
            publishing: Default::default(),
            variables: vec![],
        };
        let theorem = state(vec![json!({"id":"a","type":"theorem","kind":"lemma","children":[{"text":"x"}]})]);
        let error = validate_state(&theorem).unwrap_err();
        assert!(error.starts_with("Invalid option: expected one of \"p\"|"));
        assert!(!error.contains("\"theorem\""));

        let stats = state(vec![json!({"id":"a","type":"entry","kind":"stats","figures":[],"children":[{"text":""}]})]);
        assert_eq!(validate_state(&stats).unwrap_err(), "Invalid option: expected one of \"timeline\"|\"signature\"|\"cover\"");
    }
}

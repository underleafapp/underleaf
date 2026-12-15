//! The native content and metadata operations (`operations.ts`): `insertNodes`,
//! `replaceNode`, `replaceElement`, `removeNodes`, `removeElements`, `moveNodes`, `setTitle`, `setPublishing`,
//! `setVariables` and `replaceDocumentState`. The rest (nested elements, tables,
//! links, BibTeX, Markdown) arrive with the modules that need them and are
//! reported as unsupported until then.

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use crate::extended::{self, Extended};
use crate::import_bibtex::{ImportBibtex, OperationDiagnostic, apply_import_bibtex, generate_import_bibtex};
use crate::state::{DocumentState, Variable, index_elements, is_structural, node_id, remove_nested, replace_nested};
use crate::title::{Changed, with_synced_title};
use crate::validate::{MAX_TITLE_CHARACTERS, content_error, validate_state};

#[derive(Clone, Debug, PartialEq)]
pub enum Operation {
    ReplaceDocumentState(DocumentState),
    InsertNodes { nodes: Vec<Value>, before_id: Option<String>, after_id: Option<String> },
    ReplaceNode { node_id: String, node: Value },
    ReplaceElement { node_id: String, node: Value },
    RemoveNodes { node_ids: Vec<String> },
    RemoveElements { node_ids: Vec<String> },
    MoveNodes { node_ids: Vec<String>, before_id: Option<String>, after_id: Option<String> },
    SetTitle(String),
    SetPublishing(Map<String, Value>),
    SetVariables(Vec<Variable>),
    Extended(Extended),
    ImportBibtex(ImportBibtex),
}

#[derive(Debug, PartialEq, thiserror::Error)]
#[error("{error}")]
pub struct BatchError {
    pub error: String,
    pub failed_index: Option<usize>,
}

fn err<T>(message: impl Into<String>) -> Result<T, String> {
    Err(message.into())
}

fn string_ids(value: Option<&Value>) -> Option<Vec<String>> {
    let items = value?.as_array()?;
    items.iter().map(|v| v.as_str().filter(|s| !s.is_empty()).map(str::to_string)).collect()
}

fn optional_id(args: &Map<String, Value>, key: &str) -> Result<Option<String>, ()> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if !s.trim().is_empty() && s.len() <= 256 => Ok(Some(s.clone())),
        _ => Err(()),
    }
}

fn anchor(args: &Map<String, Value>) -> Result<(Option<String>, Option<String>), String> {
    let (Ok(before), Ok(after)) = (optional_id(args, "beforeId"), optional_id(args, "afterId")) else {
        return err("Choose one valid beforeId or afterId");
    };
    if before.is_some() && after.is_some() {
        return err("Choose one valid beforeId or afterId");
    }
    Ok((before, after))
}

/// Media captions are stored as text runs: a string becomes `[{text}]`, an empty one goes away.
fn normalize_node(mut node: Value) -> Value {
    // Drawings carry agent shapes as their source: rebuild the strokes they produce, at any depth.
    crate::drawing_shapes::compile_nested_drawings(&mut node);
    let media = matches!(node.get("type").and_then(Value::as_str), Some("img" | "video" | "audio" | "file" | "media_embed" | "image"));
    if let (true, Some(map)) = (media, node.as_object_mut()) {
        match map.get("caption").cloned() {
            Some(Value::String(caption)) => {
                let trimmed = caption.trim();
                if trimmed.is_empty() {
                    map.remove("caption");
                } else {
                    map.insert("caption".into(), json!([{ "text": trimmed }]));
                }
            }
            Some(Value::Array(items)) if items.is_empty() => {
                map.remove("caption");
            }
            _ => {}
        }
    }
    node
}

/// Parses one operation against the current state, like `generateNativeDocumentOperation`.
pub fn generate(name: &str, args: &Map<String, Value>, state: &DocumentState) -> Result<Operation, String> {
    generate_with_diagnostics(name, args, state).map(|(operation, _)| operation)
}

/// Like `generate`, with the observations an operation reports (only `importBibtex` has any).
pub fn generate_with_diagnostics(name: &str, args: &Map<String, Value>, state: &DocumentState) -> Result<(Operation, Vec<OperationDiagnostic>), String> {
    if name == "importBibtex" {
        return generate_import_bibtex(args, state).map(|(operation, diagnostics)| (Operation::ImportBibtex(operation), diagnostics));
    }
    generate_native(name, args, state).map(|operation| (operation, Vec::new()))
}

fn generate_native(name: &str, args: &Map<String, Value>, state: &DocumentState) -> Result<Operation, String> {
    if let Some(result) = extended::generate(name, args, state) {
        return result.map(Operation::Extended);
    }
    match name {
        "replaceDocumentState" => {
            let state: DocumentState = serde_json::from_value(args.get("state").cloned().unwrap_or(Value::Null)).map_err(|e| format!("Invalid V2 document state: {e}"))?;
            validate_state(&state)?;
            Ok(Operation::ReplaceDocumentState(state))
        }
        "insertNodes" => {
            let Some(nodes) = args.get("nodes").and_then(Value::as_array).filter(|n| !n.is_empty() && n.len() <= 100) else {
                return err("insertNodes requires a non-empty nodes array");
            };
            let nodes: Vec<Value> = nodes.iter().cloned().map(normalize_node).collect();
            for node in &nodes {
                if let Some(message) = content_error(std::slice::from_ref(node)) {
                    return err(message);
                }
            }
            let ids: Vec<&str> = nodes.iter().filter_map(node_id).collect();
            let current: HashSet<&str> = state.content.iter().filter_map(node_id).collect();
            if ids.iter().collect::<HashSet<_>>().len() != ids.len() || ids.iter().any(|id| current.contains(id)) {
                return err("insertNodes contains duplicate or already-used node IDs");
            }
            let (before_id, after_id) = anchor(args)?;
            if before_id.as_ref().or(after_id.as_ref()).is_some_and(|t| !current.contains(t.as_str())) {
                return err("Insertion target node was not found");
            }
            Ok(Operation::InsertNodes { nodes, before_id, after_id })
        }
        "replaceNode" => {
            let node_id_arg = args.get("nodeId").and_then(Value::as_str).unwrap_or("");
            let node = args.get("node");
            if node_id_arg.is_empty() || !node.is_some_and(Value::is_object) || node.and_then(node_id) != Some(node_id_arg) {
                return err("Replacement node must retain nodeId");
            }
            let node = normalize_node(node.cloned().unwrap_or(Value::Null));
            if let Some(message) = content_error(std::slice::from_ref(&node)) {
                return err(message);
            }
            if state.top_level_index(node_id_arg).is_none() {
                return err("Replacement node was not found");
            }
            Ok(Operation::ReplaceNode { node_id: node_id_arg.to_string(), node })
        }
        "replaceElement" => {
            let id = args.get("nodeId").and_then(Value::as_str).unwrap_or("");
            let node = args.get("node");
            let existing = index_elements(&state.content);
            let existing = existing.get(id);
            let valid = !id.is_empty()
                && existing.is_some_and(|e| node.and_then(node_id) == Some(id) && node.and_then(|n| n.get("type")).and_then(Value::as_str) == Some(e.kind.as_str()) && node.and_then(|n| n.get("children")).is_some_and(Value::is_array));
            if !valid {
                return err("Replacement element must retain its stable ID and native type");
            }
            let node = normalize_node(node.cloned().unwrap_or(Value::Null));
            if let Some(message) = content_error(std::slice::from_ref(&node)) {
                return err(message);
            }
            Ok(Operation::ReplaceElement { node_id: id.to_string(), node })
        }
        "removeElements" => {
            let Some(node_ids) = string_ids(args.get("nodeIds")).filter(|ids| !ids.is_empty()) else { return err("removeElements requires element IDs") };
            let elements = index_elements(&state.content);
            for id in &node_ids {
                let Some(element) = elements.get(id) else { return err("An element to remove was not found") };
                if is_structural(&element.kind) {
                    return err(format!("Structural {} elements must be edited with their dedicated table or layout operations", element.kind));
                }
                if element.ancestors.iter().any(|a| node_ids.contains(a)) {
                    return err("removeElements cannot include both an element and one of its descendants");
                }
            }
            Ok(Operation::RemoveElements { node_ids })
        }
        "removeNodes" => {
            let Some(node_ids) = string_ids(args.get("nodeIds")).filter(|ids| !ids.is_empty()) else { return err("removeNodes requires nodeIds") };
            if node_ids.iter().collect::<HashSet<_>>().len() != node_ids.len() {
                return err("removeNodes contains duplicate node IDs");
            }
            if let Some(missing) = node_ids.iter().find(|id| state.top_level_index(id).is_none()) {
                return err(format!("A node to remove was not found: no top-level block has id \"{missing}\" (removeElements reaches nested ones)"));
            }
            Ok(Operation::RemoveNodes { node_ids })
        }
        "moveNodes" => {
            let ids = string_ids(args.get("nodeIds")).filter(|ids| !ids.is_empty());
            let anchored = anchor(args);
            let (Some(node_ids), Ok((before_id, after_id))) = (ids, anchored) else { return err("moveNodes requires nodeIds and one optional target") };
            if node_ids.iter().collect::<HashSet<_>>().len() != node_ids.len() {
                return err("moveNodes contains duplicate node IDs");
            }
            let target = before_id.as_ref().or(after_id.as_ref());
            if let Some(missing) = node_ids.iter().chain(target).find(|id| state.top_level_index(id).is_none()) {
                return err(format!("A move node or target was not found: no top-level block has id \"{missing}\""));
            }
            if target.is_some_and(|t| node_ids.contains(t)) {
                return err("A move target cannot be moved at the same time");
            }
            Ok(Operation::MoveNodes { node_ids, before_id, after_id })
        }
        "setTitle" => match args.get("title").and_then(Value::as_str) {
            Some(title) if title.chars().count() <= MAX_TITLE_CHARACTERS => Ok(Operation::SetTitle(title.to_string())),
            _ => err("Title must be a string of at most 500 characters"),
        },
        "setPublishing" => {
            let Some(publishing) = args.get("publishing") else {
                return err("setPublishing replaces every publishing setting and takes {publishing: {...}}; to change only some settings, use updatePublishing with those fields, e.g. {headingNumbering: \"1\"}");
            };
            let Some(requested) = publishing.as_object() else {
                return err(format!("Invalid input: expected object, received {}", crate::schema::received_name(Some(publishing))));
            };
            // Theme and style get their own messages: they list what is allowed instead of a schema path.
            let issues = crate::theme::style_issues(requested.get("theme"), requested.get("style"));
            if !issues.is_empty() {
                return err(issues.iter().map(|i| i.message.as_str()).collect::<Vec<_>>().join(" "));
            }
            // null removes a setting (JSON cannot carry undefined); headingNumbering has its own handling.
            let cleared: Vec<&String> = requested.iter().filter(|(k, v)| v.is_null() && *k != "headingNumbering").map(|(k, _)| k).collect();
            let mut kept = requested.clone();
            for key in &cleared {
                kept.shift_remove(key.as_str());
            }
            let numbering_off = matches!(kept.get("headingNumbering"), Some(Value::Null | Value::Bool(false))) || kept.get("headingNumbering").and_then(Value::as_str) == Some("none");
            let mut checked = kept.clone();
            if numbering_off {
                checked.shift_remove("headingNumbering");
            }
            if let Some(issue) = crate::publishing::publishing_issue(&checked) {
                let path = if issue.path.is_empty() { String::new() } else { format!("publishing.{}: ", issue.path.join(".")) };
                return err(format!("{path}{}", issue.message));
            }
            if let Some(extra) = args.keys().find(|k| *k != "publishing") {
                return err(format!("Unrecognized key: \"{extra}\""));
            }
            let mut merged = state.publishing.clone();
            for (key, value) in &kept {
                merged.insert(key.clone(), value.clone());
            }
            if numbering_off {
                merged.shift_remove("headingNumbering");
            }
            for key in cleared {
                merged.shift_remove(key.as_str());
            }
            Ok(Operation::SetPublishing(merged))
        }
        "setVariables" => {
            let variables: Vec<Variable> = serde_json::from_value(args.get("variables").cloned().unwrap_or(Value::Null)).map_err(|e| e.to_string())?;
            if variables.len() > 200 {
                return err("Too many variables");
            }
            let mut keys = HashSet::new();
            if variables.iter().any(|v| !keys.insert(v.key.as_str())) {
                return err("Variable keys must be unique");
            }
            Ok(Operation::SetVariables(variables))
        }
        other => err(format!("Unsupported document operation: {other}. The operations are listed in the guide resource underleaf://guide/operations.")),
    }
}

fn insertion_index(content: &[Value], before: Option<&String>, after: Option<&String>) -> Option<usize> {
    let Some(target) = before.or(after) else { return Some(content.len()) };
    let index = content.iter().position(|n| node_id(n) == Some(target))?;
    Some(index + usize::from(after.is_some()))
}

fn next_state(state: &DocumentState, operation: &Operation) -> Option<DocumentState> {
    let mut next = state.clone();
    match operation {
        Operation::ReplaceDocumentState(replacement) => return Some(replacement.clone()),
        Operation::SetTitle(title) => {
            next.title = title.clone();
            return Some(with_synced_title(next, Changed::Title, None));
        }
        Operation::SetPublishing(publishing) => {
            next.publishing = publishing.clone();
            return Some(with_synced_title(next, Changed::FrontMatter, Some(state)));
        }
        Operation::Extended(operation) => return extended::apply(state, operation),
        Operation::ImportBibtex(operation) => return apply_import_bibtex(state, operation),
        Operation::SetVariables(variables) => next.variables = variables.clone(),
        Operation::InsertNodes { nodes, before_id, after_id } => {
            let index = insertion_index(&next.content, before_id.as_ref(), after_id.as_ref())?;
            next.content.splice(index..index, nodes.iter().cloned());
        }
        Operation::ReplaceNode { node_id, node } => {
            let index = next.top_level_index(node_id)?;
            next.content[index] = node.clone();
        }
        Operation::ReplaceElement { node_id, node } => {
            if !replace_nested(&mut next.content, node_id, node) {
                return None;
            }
        }
        Operation::RemoveElements { node_ids } => {
            let elements = index_elements(&next.content);
            if node_ids.iter().any(|id| !elements.contains_key(id)) {
                return None;
            }
            remove_nested(&mut next.content, &node_ids.iter().map(String::as_str).collect());
        }
        Operation::RemoveNodes { node_ids } => {
            if node_ids.iter().any(|id| next.top_level_index(id).is_none()) {
                return None;
            }
            next.content.retain(|n| !node_id(n).is_some_and(|id| node_ids.iter().any(|x| x == id)));
        }
        Operation::MoveNodes { node_ids, before_id, after_id } => {
            let (moving, mut remaining): (Vec<Value>, Vec<Value>) = next.content.into_iter().partition(|n| node_id(n).is_some_and(|id| node_ids.iter().any(|x| x == id)));
            let index = insertion_index(&remaining, before_id.as_ref(), after_id.as_ref())?;
            remaining.splice(index..index, moving);
            next.content = remaining;
        }
    }
    Some(next)
}

/// Applies one operation through the validation boundary (`applyNativeDocumentOperation`).
pub fn apply(state: &DocumentState, operation: &Operation) -> Result<DocumentState, String> {
    let next = next_state(state, operation).ok_or("Operation target was not found")?;
    validate_state(&next)?;
    Ok(next)
}

/// A batch that applied: the final state and what the operations reported.
#[derive(Debug)]
pub struct BatchApplied {
    pub state: DocumentState,
    pub diagnostics: Vec<OperationDiagnostic>,
}

/// Validates and applies every operation to a private copy; a failure returns no state.
pub fn apply_batch(state: &DocumentState, operations: &[(String, Map<String, Value>)]) -> Result<BatchApplied, BatchError> {
    validate_state(state).map_err(|error| BatchError { error, failed_index: None })?;
    let mut working = state.clone();
    let mut diagnostics = Vec::new();
    for (index, (name, args)) in operations.iter().enumerate() {
        let fail = |error: String| BatchError { error, failed_index: Some(index) };
        let (operation, reported) = generate_with_diagnostics(name, args, &working).map_err(fail)?;
        working = apply(&working, &operation).map_err(|error| BatchError { error, failed_index: Some(index) })?;
        diagnostics.extend(reported);
    }
    Ok(BatchApplied { state: working, diagnostics })
}

/// Validates and applies every operation to a private copy; a failure returns no state.
pub fn apply_all(state: &DocumentState, operations: &[(String, Map<String, Value>)]) -> Result<DocumentState, BatchError> {
    apply_batch(state, operations).map(|applied| applied.state)
}

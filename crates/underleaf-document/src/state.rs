use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Variable {
    pub key: String,
    pub value: String,
}

/// Content and metadata an operation reads and writes (`NativeDocumentState` in TypeScript).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DocumentState {
    pub content: Vec<Value>,
    pub title: String,
    #[serde(default)]
    pub publishing: Map<String, Value>,
    #[serde(default)]
    pub variables: Vec<Variable>,
}

impl DocumentState {
    pub fn top_level_index(&self, id: &str) -> Option<usize> {
        self.content.iter().position(|node| node_id(node) == Some(id))
    }
}

pub fn node_id(node: &Value) -> Option<&str> {
    node.get("id").and_then(Value::as_str)
}

/// Where a node sits: its type and the ids of the elements above it (`indexNativeElements`).
pub struct ElementLocation {
    pub kind: String,
    pub ancestors: Vec<String>,
}

pub fn index_elements(content: &[Value]) -> std::collections::HashMap<String, ElementLocation> {
    let mut elements = std::collections::HashMap::new();
    let mut pending: Vec<(&Value, Vec<String>)> = content.iter().rev().map(|n| (n, vec![])).collect();
    while let Some((node, ancestors)) = pending.pop() {
        let Some(map) = node.as_object() else { continue };
        let id = map.get("id").and_then(Value::as_str);
        let mut below = ancestors.clone();
        if let Some(id) = id {
            below.push(id.to_string());
        }
        if let (Some(id), Some(kind)) = (id, map.get("type").and_then(Value::as_str)) {
            elements.insert(id.to_string(), ElementLocation { kind: kind.to_string(), ancestors });
        }
        if let Some(children) = map.get("children").and_then(Value::as_array) {
            for child in children.iter().rev() {
                pending.push((child, below.clone()));
            }
        }
    }
    elements
}

pub fn is_structural(kind: &str) -> bool {
    matches!(kind, "table" | "tr" | "td" | "th" | "table_row" | "table_cell" | "table_header_cell" | "column_group" | "column" | "li" | "lic")
}

/// Replaces the element with this id wherever it is; false when none matched.
pub fn replace_nested(nodes: &mut [Value], id: &str, replacement: &Value) -> bool {
    for node in nodes.iter_mut() {
        if node_id(node) == Some(id) {
            *node = replacement.clone();
            return true;
        }
        if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut)
            && replace_nested(children, id, replacement)
        {
            return true;
        }
    }
    false
}

pub fn remove_nested(nodes: &mut Vec<Value>, removed: &std::collections::HashSet<&str>) {
    nodes.retain(|n| !node_id(n).is_some_and(|id| removed.contains(id)));
    for node in nodes.iter_mut() {
        if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) {
            remove_nested(children, removed);
        }
    }
}

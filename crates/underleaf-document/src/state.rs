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

pub const CURRENT_DOCUMENT_VERSION: u64 = 2;
pub const CURRENT_SCHEMA_REVISION: u64 = 2;

/// The persisted document: what a `.underleaf` file holds (`UNDERLEAF_DOCUMENT_SCHEMA`).
/// Field order is the schema's, so serialising matches the TypeScript output.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnderleafDocument {
    pub version: u64,
    pub schema_revision: u64,
    pub id: String,
    pub title: String,
    pub content: Vec<Value>,
    #[serde(default)]
    pub variables: Vec<Variable>,
    #[serde(default)]
    pub publishing: Map<String, Value>,
    pub created_at: String,
    pub updated_at: String,
}

impl UnderleafDocument {
    pub fn state(&self) -> DocumentState {
        DocumentState { content: self.content.clone(), title: self.title.clone(), publishing: self.publishing.clone(), variables: self.variables.clone() }
    }

    /// Parses and validates untrusted JSON; the error is the first problem, in the TypeScript wording where one exists.
    pub fn parse(value: Value) -> Result<UnderleafDocument, String> {
        let mut document: UnderleafDocument = serde_json::from_value(value).map_err(|e| e.to_string())?;
        // A drawing written without its `strokes` (only shapes, or nothing yet) is read as one with none, instead of
        // the whole document being refused for it.
        repair_nodes(&mut document.content);
        if document.version != CURRENT_DOCUMENT_VERSION || document.schema_revision != CURRENT_SCHEMA_REVISION {
            let newer = document.version > CURRENT_DOCUMENT_VERSION || document.schema_revision > CURRENT_SCHEMA_REVISION;
            return Err(if newer {
                format!("Unsupported document version: this document (version {}, schema revision {}) was made by a newer Underleaf. Update Underleaf to open it.", document.version, document.schema_revision)
            } else {
                format!("Unsupported document version: this document (version {}, schema revision {}) comes from an early Underleaf that this version can no longer read. Open it in its own version and copy its text into a new document.", document.version, document.schema_revision)
            });
        }
        if document.id.is_empty() {
            return Err("Document id is required".into());
        }
        crate::validate::validate_state(&document.state())?;
        Ok(document)
    }

    /// The bytes written to disk: two-space JSON and a final newline.
    pub fn to_file_bytes(&self) -> Vec<u8> {
        let mut text = serde_json::to_string_pretty(self).unwrap_or_default();
        text.push('\n');
        text.into_bytes()
    }
}

/// Also drops the `"children": null` that importing Markdown once wrote on every text, which made reads and
/// Markdown exports spell each block out as JSON.
fn repair_nodes(nodes: &mut [Value]) {
    for node in nodes {
        let Some(map) = node.as_object_mut() else { continue };
        if map.get("type").and_then(Value::as_str) == Some("drawing") && !map.contains_key("strokes") {
            map.insert("strokes".into(), Value::Array(vec![]));
        }
        if map.contains_key("text") && map.get("children").is_some_and(Value::is_null) {
            map.remove("children");
        }
        if let Some(Value::Array(children)) = map.get_mut("children") {
            repair_nodes(children);
        }
    }
}

/// A new empty document (`createBlankDocument`): one empty paragraph.
pub fn create_blank_document(title: &str, id: &str, created_at: &str) -> UnderleafDocument {
    UnderleafDocument {
        version: CURRENT_DOCUMENT_VERSION,
        schema_revision: CURRENT_SCHEMA_REVISION,
        id: id.to_string(),
        title: title.to_string(),
        content: vec![serde_json::json!({ "id": format!("{id}:paragraph"), "type": "p", "children": [{ "text": "" }] })],
        variables: vec![],
        publishing: Map::new(),
        created_at: created_at.to_string(),
        updated_at: created_at.to_string(),
    }
}

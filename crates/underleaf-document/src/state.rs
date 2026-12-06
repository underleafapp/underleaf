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

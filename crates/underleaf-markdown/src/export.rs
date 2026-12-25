//! Markdown downloads use the same Underleaf grammar as agent reads.

use serde_json::Value;

use crate::codec::{SerializeOptions, serialize};
use crate::front_matter::publishing_yaml;

pub fn export_markdown(request: &Value) -> Value {
    let Some(content) = request.get("content").and_then(Value::as_array) else {
        return Value::Null;
    };
    let yaml = request["publishing"].as_object().map(|p| publishing_yaml(p, false)).unwrap_or_default();
    let body = serialize(content, &SerializeOptions::default());
    Value::String(if yaml.is_empty() { body } else { format!("{yaml}\n\n{body}") })
}

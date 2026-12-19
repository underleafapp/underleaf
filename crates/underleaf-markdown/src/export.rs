//! Markdown downloads use the same Underleaf grammar as agent reads.

use serde_json::Value;

use crate::codec::{SerializeOptions, serialize};
use crate::front_matter::{front_matter_yaml, parse_front_matter};

pub fn export_markdown(request: &Value) -> Value {
    let Some(content) = request.get("content").and_then(Value::as_array) else {
        return Value::Null;
    };
    let publishing = &request["publishing"];
    let numbered = publishing["headingNumbering"].as_str().is_some_and(|s| !s.is_empty());
    let front = parse_front_matter(publishing.get("frontMatter"));
    let yaml = front_matter_yaml(
        front.as_ref(),
        numbered.then_some(true),
        publishing.get("coverPage"),
        publishing.get("maxPages"),
        false,
    );
    let body = serialize(content, &SerializeOptions::default());
    Value::String(if yaml.is_empty() { body } else { format!("{yaml}\n\n{body}") })
}

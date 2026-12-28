//! How tool results reach the agent: structured content plus the same JSON as text, a compact read
//! as plain Markdown, and every failure in the one `{ok: false, error}` shape.

use serde_json::{json, Map, Value};
use underleaf_service::contracts::AgentError;

const MAX_STRUCTURED_RESULT_BYTES: usize = 2_000_000;

/// A tool call's answer before it is put on the wire.
pub struct ToolOutput {
    pub text: String,
    pub structured: Option<Value>,
    pub is_error: bool,
}

/// PNGs travel as image blocks or CLI files. Avoid serializing a second copy as
/// text or rejecting a batch of images against the text-only response budget.
pub fn preview(value: Value) -> ToolOutput {
    let bytes = |v: &Value| v["png"].as_str().map_or(0, str::len);
    let size = bytes(&value) + value["previews"].as_array().into_iter().flatten().map(bytes).sum::<usize>();
    if size > 32_000_000 {
        return failure(&AgentError::new("INVALID_INPUT", "Preview exceeds 32 MB. Select fewer pages or set contactSheet: true."));
    }
    ToolOutput { text: String::new(), structured: Some(value), is_error: false }
}

pub fn success(value: Value) -> ToolOutput {
    if let Some(map) = value.as_object() {
        // A compact read is the Markdown the agent edits from: its metadata as one JSON line, then the Markdown unescaped.
        if map.get("format").and_then(Value::as_str) == Some("compact") {
            if let Some(markdown) = map.get("markdown").and_then(Value::as_str) {
                let metadata: Map<String, Value> = map.iter().filter(|(k, _)| !matches!(k.as_str(), "markdown" | "content")).map(|(k, v)| (k.clone(), v.clone())).collect();
                let json = Value::Object(metadata).to_string();
                if json.len() + markdown.len() > MAX_STRUCTURED_RESULT_BYTES {
                    return failure(&too_large());
                }
                return ToolOutput { text: format!("{json}\n\n{markdown}"), structured: None, is_error: false };
            }
        }
    }
    let json = value.to_string();
    if json.len() > MAX_STRUCTURED_RESULT_BYTES {
        return failure(&too_large());
    }
    let structured = if value.is_object() { value } else { json!({ "result": value }) };
    let is_error = structured.get("ok") == Some(&Value::Bool(false));
    ToolOutput { text: json, structured: Some(structured), is_error }
}

fn too_large() -> AgentError {
    AgentError::new("INVALID_INPUT", "The result exceeds the 2 MB MCP response limit. Request a smaller page or lower the document read byte budget.")
}

fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

pub fn failure(error: &AgentError) -> ToolOutput {
    let mut clipped = error.clone();
    clipped.message = if error.message.is_empty() { "The Underleaf tool could not complete the request.".to_string() } else { clip(&error.message, 2_000) };
    clipped.recovery_action = error.recovery_action.as_deref().map(|action| clip(action, 1_000));
    let mut result = json!({ "apiVersion": 1, "ok": false, "error": clipped.to_json() });
    let mut text = result.to_string();
    if text.len() > MAX_STRUCTURED_RESULT_BYTES {
        result = json!({ "apiVersion": 1, "ok": false, "error": { "code": error.code, "message": "The tool failed, but its error details exceed the 2 MB MCP response limit.", "retryable": error.retryable } });
        text = result.to_string();
    }
    ToolOutput { text, structured: Some(result), is_error: true }
}

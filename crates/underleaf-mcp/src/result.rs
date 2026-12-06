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

/// Drops secret fields (raw bytes) so they never reach an agent.
fn sanitize(value: &Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.iter().map(sanitize).collect()),
        Value::Object(map) => Value::Object(map.iter().filter(|(k, _)| k.as_str() != "bytes").map(|(k, v)| (k.clone(), sanitize(v))).collect()),
        other => other.clone(),
    }
}

fn is_domain_failure(value: &Map<String, Value>) -> bool {
    value.get("ok") == Some(&Value::Bool(false))
        || value.get("success") == Some(&Value::Bool(false))
        || value.get("status").and_then(Value::as_str) == Some("failed")
        || value.get("operation").and_then(Value::as_object).is_some_and(|o| o.get("ok") == Some(&Value::Bool(false)))
}

pub fn success(value: Value) -> ToolOutput {
    let safe = sanitize(&value);
    if let Some(map) = safe.as_object() {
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
    let json = safe.to_string();
    if json.len() > MAX_STRUCTURED_RESULT_BYTES {
        return failure(&too_large());
    }
    let structured = if safe.is_object() { safe } else { json!({ "result": safe }) };
    let is_error = structured.as_object().is_some_and(is_domain_failure);
    ToolOutput { text: json, structured: Some(structured), is_error }
}

fn too_large() -> AgentError {
    AgentError::new("INVALID_INPUT", "The result exceeds the 2 MB MCP response limit. Request a smaller page or lower the document read byte budget.")
}

fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

pub fn failure(error: &AgentError) -> ToolOutput {
    let message = if error.message.is_empty() { "The Underleaf tool could not complete the request.".to_string() } else { clip(&error.message, 2_000) };
    let mut body = Map::new();
    body.insert("code".into(), error.code.into());
    body.insert("message".into(), message.clone().into());
    body.insert("retryable".into(), error.retryable.into());
    if let Some(action) = &error.recovery_action {
        body.insert("recoveryAction".into(), clip(action, 1_000).into());
    }
    if let Some(details) = &error.details {
        body.insert("details".into(), sanitize(&Value::Object(details.clone())));
    }
    let mut result = json!({ "apiVersion": 1, "ok": false, "error": Value::Object(body) });
    let mut text = result.to_string();
    if text.len() > MAX_STRUCTURED_RESULT_BYTES {
        result = json!({ "apiVersion": 1, "ok": false, "error": { "code": error.code, "message": "The tool failed, but its error details exceed the 2 MB MCP response limit.", "retryable": error.retryable } });
        text = result.to_string();
    }
    ToolOutput { text, structured: Some(result), is_error: true }
}

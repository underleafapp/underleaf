//! A bounded, revision-checked view over the canonical V2 document
//! (`createBoundedDocumentReader`).

use serde_json::{json, Map, Value};
use underleaf_document::canonical::canonical_json;
use underleaf_markdown::codec::{serialize_blocks, SerializeOptions};

use crate::contracts::AgentError;
use crate::repository::LocalRepository;

const MAX_ITEMS: u64 = 1000;
const MAX_BYTES: u64 = 2_000_000;
const MIN_ELIDED_LENGTH: usize = 1024;

fn invalid(message: impl Into<String>) -> AgentError {
    AgentError::new("INVALID_INPUT", message)
}

struct ReadRequest {
    path: String,
    target: Value,
    expected_revision: Option<String>,
    offset: usize,
    limit: usize,
    max_bytes: usize,
    compact: bool,
}

fn type_name(value: &Value) -> &'static str {
    match value {
        Value::String(_) => "string",
        Value::Bool(_) => "boolean",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
        Value::Null => "null",
        Value::Number(_) => "number",
    }
}

fn integer(map: &Map<String, Value>, key: &str, default: u64, min: u64, max: u64) -> Result<u64, AgentError> {
    match map.get(key) {
        None => Ok(default),
        Some(value) => {
            let n = value.as_u64().ok_or_else(|| invalid(format!("Invalid input: expected number, received {}", type_name(value))))?;
            if n < min {
                return Err(invalid(format!("Too small: expected number to be >={min}")));
            }
            if n > max {
                return Err(invalid(format!("Too big: expected number to be <={max}")));
            }
            Ok(n)
        }
    }
}

fn parse_request(raw: &Value) -> Result<ReadRequest, AgentError> {
    let map = raw.as_object().ok_or_else(|| invalid("Invalid input: expected object, received a non-object"))?;
    for key in map.keys() {
        if !matches!(key.as_str(), "target" | "expectedRevision" | "offset" | "limit" | "maxBytes" | "format") {
            return Err(invalid(format!("Unrecognized key: \"{key}\"")));
        }
    }
    let target = map.get("target").and_then(Value::as_object).ok_or_else(|| invalid("Invalid input: expected object, received undefined"))?;
    let path = match (target.get("kind").and_then(Value::as_str), target.get("path").and_then(Value::as_str)) {
        (Some("local"), Some(path)) if !path.is_empty() => path.to_string(),
        _ => return Err(invalid("Invalid input: expected a local document target")),
    };
    let expected_revision = match map.get("expectedRevision") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if !s.trim().is_empty() && s.trim().len() <= 1000 => Some(s.trim().to_string()),
        Some(_) => return Err(invalid("Invalid input: expectedRevision must be a non-empty string")),
    };
    let compact = match map.get("format").and_then(Value::as_str) {
        None | Some("json") => false,
        Some("compact") => true,
        Some(_) => return Err(invalid("Invalid option: expected one of \"json\"|\"compact\"")),
    };
    Ok(ReadRequest {
        target: Value::Object(target.clone()),
        path,
        expected_revision,
        offset: integer(map, "offset", 0, 0, 1_000_000)? as usize,
        limit: integer(map, "limit", 20, 1, MAX_ITEMS)? as usize,
        max_bytes: integer(map, "maxBytes", 250_000, 1_024, MAX_BYTES)? as usize,
        compact,
    })
}

fn collect_ids(nodes: &[Value]) -> Vec<String> {
    let mut ids = Vec::new();
    let mut pending: Vec<&Value> = nodes.iter().collect();
    while let Some(node) = pending.pop() {
        let Some(map) = node.as_object() else { continue };
        if let Some(id) = map.get("id").and_then(Value::as_str) {
            if !ids.iter().any(|existing| existing == id) {
                ids.push(id.to_string());
            }
        }
        if let Some(children) = map.get("children").and_then(Value::as_array) {
            pending.extend(children.iter());
        }
    }
    ids
}

/// A copy of `value` with every long `data:` URL string replaced by a marker.
pub fn elide_data_urls(value: &Value) -> Value {
    match value {
        Value::String(text) => {
            let length = text.encode_utf16().count();
            if length >= MIN_ELIDED_LENGTH && text.starts_with("data:") {
                let kind = text[5..].split([';', ',']).next().filter(|k| !k.is_empty()).unwrap_or("data");
                let kind = if text[5..].starts_with([';', ',']) { "data" } else { kind };
                let kb = ((length as f64) / 1024.0).round().max(1.0) as u64;
                Value::String(format!("[omitted {kind}, {kb} KB; pass a new data URL to replace it, null to remove it]"))
            } else {
                value.clone()
            }
        }
        Value::Array(items) => Value::Array(items.iter().map(elide_data_urls).collect()),
        Value::Object(map) => Value::Object(map.iter().map(|(k, v)| (k.clone(), elide_data_urls(v))).collect()),
        other => other.clone(),
    }
}

fn byte_length(value: &Value) -> usize {
    serde_json::to_string(value).map(|s| s.len()).unwrap_or(usize::MAX)
}

/// Reads one page of a document; `raw` is a `DocumentReadRequest`.
pub fn read_document(repository: &LocalRepository, raw: &Value) -> Result<Value, AgentError> {
    let request = parse_request(raw)?;
    let Some(snapshot) = repository.read(&request.path)? else {
        return Err(AgentError::new("TARGET_NOT_FOUND", "The selected document target does not exist."));
    };
    let revision = snapshot.revision.clone();
    if request.expected_revision.as_deref().is_some_and(|expected| expected != revision) {
        return Err(AgentError::new("STALE_REVISION", "The document changed since the requested revision.").retryable().recovery("Read the latest revision and retry."));
    }
    let document = &snapshot.document;
    let total = document.content.len();
    let start = request.offset;
    let stop = total.min(start.saturating_add(request.limit));
    let publishing = if request.compact { elide_data_urls(&Value::Object(document.publishing.clone())) } else { Value::Object(document.publishing.clone()) };
    let window: &[Value] = if start >= stop { &[] } else { &document.content[start..stop] };
    let blocks = if request.compact { serialize_blocks(window, &SerializeOptions { document_ids: collect_ids(&document.content) }) } else { vec![] };
    let variables = serde_json::to_value(&document.variables).unwrap_or(json!([]));

    let make = |items: Vec<Value>, count: usize, too_large: bool| -> Value {
        let next_offset = start + count;
        let truncated = next_offset < total;
        let mut result = Map::new();
        result.insert("apiVersion".into(), json!(1));
        result.insert("target".into(), request.target.clone());
        result.insert("documentId".into(), json!(document.id));
        result.insert("revision".into(), json!(revision));
        result.insert("fileDigest".into(), json!(snapshot.file_digest));
        result.insert("title".into(), json!(document.title));
        result.insert("publishing".into(), publishing.clone());
        result.insert("variables".into(), variables.clone());
        result.insert("content".into(), Value::Array(items));
        if request.compact {
            let markdown: String = blocks.iter().take(count).enumerate().map(|(i, b)| format!("{}{}", if i == 0 { "" } else { b.join_previous }, b.markdown)).collect();
            result.insert("format".into(), json!("compact"));
            result.insert("markdown".into(), json!(markdown));
        }
        result.insert("offset".into(), json!(start));
        result.insert("returned".into(), json!(count));
        result.insert("total".into(), json!(total));
        result.insert("truncated".into(), json!(truncated));
        if truncated {
            result.insert("nextOffset".into(), json!(next_offset));
        }
        if too_large {
            result.insert("itemTooLarge".into(), json!(true));
        }
        Value::Object(result)
    };

    let mut content: Vec<Value> = Vec::new();
    let mut item_too_large = false;
    let mut count = 0;
    let available = if request.compact { blocks.len() } else { stop.saturating_sub(start) };
    for index in 0..available {
        let detached = if request.compact {
            None
        } else {
            let Some(node) = document.content.get(start + index) else { break };
            Some(serde_json::from_str::<Value>(&canonical_json(node)).unwrap_or_else(|_| node.clone()))
        };
        let mut candidate_items = if request.compact { vec![] } else { content.clone() };
        if let Some(node) = &detached {
            candidate_items.push(node.clone());
        }
        let size = byte_length(&make(candidate_items, index + 1, false));
        if size > request.max_bytes {
            item_too_large = true;
            // A first block bigger than the budget is still returned (up to the hard limit), so that
            // following nextOffset always moves forward instead of returning nothing again.
            if index > 0 || size > MAX_BYTES as usize {
                break;
            }
        }
        if let Some(node) = detached {
            content.push(node);
        }
        count = index + 1;
        if item_too_large {
            break;
        }
    }
    let mut result = make(content.clone(), count, item_too_large);
    while count > 1 && byte_length(&result) > request.max_bytes {
        count -= 1;
        content.pop();
        result = make(content.clone(), count, true);
    }
    if count == 0 && available > 0 {
        return Err(invalid(format!(
            "The block at offset {start} is larger than the {MAX_BYTES} byte read limit, so it cannot be read in one piece; read the blocks after it with offset {}.",
            start + 1
        )));
    }
    if count == 0 && byte_length(&result) > request.max_bytes {
        return Err(invalid("maxBytes is too small for the selected target metadata; increase the read budget."));
    }
    Ok(result)
}

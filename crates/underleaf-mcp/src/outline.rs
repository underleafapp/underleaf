use crate::Runtime;
use serde_json::{Map, Value, json};
use underleaf_service::contracts::AgentError;

pub(crate) fn plain(node: &Value) -> String {
    if let Some(text) = node["text"].as_str() {
        return text.into();
    }
    node["children"]
        .as_array()
        .into_iter()
        .flatten()
        .map(plain)
        .collect()
}

pub(crate) fn level(node: &Value) -> Option<u8> {
    let n = node["type"].as_str()?.strip_prefix('h')?.parse().ok()?;
    (1..=6).contains(&n).then_some(n)
}

pub fn outline(rt: &Runtime, input: Map<String, Value>) -> Result<Value, AgentError> {
    let snapshot = rt.capture(input["target"]["path"].as_str().unwrap_or_default())?;
    let blocks = &snapshot.document.content;
    let headings: Vec<_> = blocks
        .iter()
        .enumerate()
        .filter_map(|(offset, block)| {
            Some(
                json!({"headingId": block["id"], "level": level(block)?, "offset": offset,
            "title": plain(block).chars().take(200).collect::<String>()}),
            )
        })
        .collect();
    Ok(
        json!({"title":snapshot.document.title, "total":blocks.len(), "headings":headings,
        "expectedRevision":{"fileDigest":snapshot.file_digest}}),
    )
}

pub fn section(rt: &Runtime, input: Map<String, Value>) -> Result<Value, AgentError> {
    let snapshot = rt.capture(input["target"]["path"].as_str().unwrap_or_default())?;
    let blocks = &snapshot.document.content;
    let (start, depth) = blocks
        .iter()
        .enumerate()
        .find_map(|(i, b)| {
            if input.get("headingId") == b.get("id") && input.contains_key("headingId") {
                Some((i, level(b)?))
            } else {
                None
            }
        })
        .ok_or_else(|| {
            AgentError::new("INVALID_INPUT", "Use a headingId from document_read with mode=outline.")
        })?;
    let count = 1 + blocks[start + 1..]
        .iter()
        .take_while(|b| level(b).is_none_or(|n| n > depth))
        .count();
    let offset = input["offset"].as_u64().unwrap_or_default() as usize;
    if offset >= count {
        return Err(AgentError::new(
            "INVALID_INPUT",
            "Offset is outside this section.",
        ));
    }
    let limit = (input.get("limit").and_then(Value::as_u64).unwrap_or(100) as usize).min(1000).min(count - offset);
    let read = rt.read(
        &json!({"target":input["target"], "format":"compact", "offset":start+offset,
        "expectedRevision":snapshot.revision, "limit":limit, "maxBytes":input["maxBytes"]}),
    )?;
    let mut result = rt.shape_read(read, true);
    let next = offset + result["returned"].as_u64().unwrap_or_default() as usize;
    result["total"] = json!(count);
    result["offset"] = json!(offset);
    result["truncated"] = json!(next < count);
    result["nextOffset"] = if next < count {
        json!(next)
    } else {
        Value::Null
    };
    Ok(result)
}

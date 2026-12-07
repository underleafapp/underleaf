//! Agent-facing result shaping: the `expectedRevision` for the next write, quiet write results,
//! short lists of generated IDs, and the compact read an agent edits from.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{json, Map, Value};
use underleaf_markdown::front_matter::{cover_field_in_yaml, front_matter_yaml, parse_front_matter};

static GENERATED_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^md-[0-9a-f]{8}-\d+$").unwrap());

/// Fields every write result carries that an agent never acts on; `expectedRevision` replaces the revision fields.
const QUIET_WRITE_FIELDS: [&str; 8] = ["apiVersion", "operationId", "target", "persisted", "writeKnown", "revision", "fileDigest", "documentId"];

/// The exact expectedRevision to pass to the next mutation: 16 hex characters, resolved exactly on the way back in.
fn expectation_of(value: &Map<String, Value>) -> Option<Value> {
    let digest = value.get("fileDigest")?.as_str()?;
    Some(json!({ "fileDigest": digest.chars().take(16).collect::<String>() }))
}

pub fn shape_write_result(value: Value) -> Value {
    let Value::Object(source) = &value else { return value };
    let mut shaped = source.clone();
    if source.get("ok") == Some(&Value::Bool(true)) && source.contains_key("applied") {
        for key in QUIET_WRITE_FIELDS {
            shaped.shift_remove(key);
        }
        if source.get("applied") == Some(&Value::Bool(true)) {
            shaped.shift_remove("applied");
        }
    }
    if let Some(expected) = expectation_of(source) {
        if source.get("ok") != Some(&Value::Bool(false)) {
            shaped.insert("expectedRevision".into(), expected);
        }
    }
    if let Some(changes) = source.get("changes").and_then(Value::as_object) {
        let mut changes = changes.clone();
        for key in ["inserted", "updated", "removed", "metadata"] {
            let Some(ids) = changes.get(key).and_then(Value::as_array).cloned() else { continue };
            if ids.is_empty() {
                changes.shift_remove(key);
                continue;
            }
            if ids.len() <= 12 {
                continue;
            }
            let named: Vec<Value> = ids.iter().filter(|id| id.as_str().is_some_and(|s| !GENERATED_ID.is_match(s))).cloned().collect();
            changes.insert(key.into(), Value::Array(named));
            changes.insert(format!("{key}Count"), json!(ids.len()));
        }
        shaped.insert("changes".into(), Value::Object(changes));
    }
    Value::Object(shaped)
}

/// A compact read is what the agent edits from: the Markdown (with the title block as the YAML front
/// matter a write accepts) plus only what the next write needs.
pub fn shape_compact_read(value: Value) -> Value {
    let Some(map) = value.as_object() else { return value };
    let Some(markdown) = map.get("markdown").and_then(Value::as_str) else { return value };
    let publishing = map.get("publishing").and_then(Value::as_object).cloned().unwrap_or_default();
    let mut other: Map<String, Value> = publishing.iter().filter(|(k, _)| !matches!(k.as_str(), "frontMatter" | "headingNumbering" | "coverPage" | "maxPages")).map(|(k, v)| (k.clone(), v.clone())).collect();
    let numbered = publishing.get("headingNumbering").and_then(Value::as_str).is_some_and(|s| !s.is_empty());
    let yaml = if map.get("offset").and_then(Value::as_u64) == Some(0) {
        front_matter_yaml(parse_front_matter(publishing.get("frontMatter")).as_ref(), numbered.then_some(true), publishing.get("coverPage"), publishing.get("maxPages"), false)
    } else {
        String::new()
    };
    // The cover's text fields are in the YAML; only what YAML cannot hold (a logo, a font) stays in the header.
    if let Some(cover) = publishing.get("coverPage").and_then(Value::as_object) {
        let rest: Map<String, Value> = cover.iter().filter(|(k, _)| !cover_field_in_yaml(k)).map(|(k, v)| (k.clone(), v.clone())).collect();
        if yaml.is_empty() || cover.get("enabled") == Some(&Value::Bool(false)) {
            other.insert("coverPage".into(), Value::Object(cover.clone()));
        } else if !rest.is_empty() {
            other.insert("coverPage".into(), Value::Object(rest));
        }
    }
    let mut shaped = Map::new();
    shaped.insert("format".into(), "compact".into());
    if let Some(expected) = expectation_of(map) {
        shaped.insert("expectedRevision".into(), expected);
    }
    for key in ["offset", "returned", "total"] {
        if let Some(v) = map.get(key) {
            shaped.insert(key.into(), v.clone());
        }
    }
    if map.get("truncated") == Some(&Value::Bool(true)) {
        shaped.insert("truncated".into(), true.into());
        if let Some(next) = map.get("nextOffset") {
            shaped.insert("nextOffset".into(), next.clone());
        }
    }
    if !other.is_empty() {
        shaped.insert("publishing".into(), Value::Object(other));
    }
    if let Some(variables) = map.get("variables").and_then(Value::as_array).filter(|v| !v.is_empty()) {
        shaped.insert("variables".into(), Value::Array(variables.clone()));
    }
    shaped.insert("markdown".into(), if yaml.is_empty() { markdown.to_string() } else { format!("{yaml}\n\n{markdown}") }.into());
    Value::Object(shaped)
}

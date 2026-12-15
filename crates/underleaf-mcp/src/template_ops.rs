//! Personal templates kept on this computer: one JSON file each under `<state>/templates/`
//! (`packages/runtime-node/src/templates/`). A template holds a document's native state.

use std::fs;
use std::path::PathBuf;

use regex::Regex;
use serde_json::{json, Map, Value};
use time::OffsetDateTime;
use underleaf_document::canonical::digest;
use underleaf_document::validate::validate_state;
use underleaf_document::DocumentState;
use underleaf_service::contracts::AgentError;
use underleaf_store::io::{read_bounded, write_atomic, WriteOptions};
use underleaf_store::history::iso;

use crate::state_directory;
use crate::runtime::Runtime;

fn invalid(message: &str) -> AgentError {
    AgentError::new("INVALID_INPUT", message)
}

fn storage(message: &str) -> AgentError {
    AgentError::new("STORAGE_UNAVAILABLE", message)
}

fn directory() -> PathBuf {
    state_directory().join("templates")
}

fn check_id(id: &str) -> Result<(), AgentError> {
    if Regex::new(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$").unwrap().is_match(id) {
        Ok(())
    } else {
        Err(invalid("The template ID is not valid."))
    }
}

/// `sha256:` over the editable fields, as `templateRevision` computes it.
fn revision(template: &Value) -> String {
    let get = |key: &str, default: Value| template.get(key).filter(|v| !v.is_null()).cloned().unwrap_or(default);
    format!(
        "sha256:{}",
        digest(&json!({
            "name": template["name"], "description": get("description", json!("")), "content": template["content"],
            "pdfDefaults": get("pdfDefaults", json!({})), "variables": get("variables", json!([])),
            "styleDefaults": {}, "preamble": ""
        }))
    )
}

fn get(id: &str) -> Result<Option<Value>, AgentError> {
    check_id(id)?;
    match read_bounded(&directory().join(format!("{id}.json")), 10 * 1024 * 1024) {
        Ok(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(|_| storage(&format!("Local template '{id}' could not be read."))),
        Err(underleaf_store::StoreError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(storage(&format!("Local template '{id}' could not be read."))),
    }
}

fn all() -> Result<Vec<Value>, AgentError> {
    let names = match fs::read_dir(directory()) {
        Ok(entries) => entries.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".json")).take(500).collect::<Vec<_>>(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(_) => return Err(storage("Local templates could not be listed.")),
    };
    Ok(names.iter().filter_map(|name| get(&name[..name.len() - 5]).ok().flatten()).collect())
}

fn summary(template: &Value) -> Value {
    let stamp = template["updatedAt"].as_i64().unwrap_or(0);
    let millis = if stamp < 100_000_000_000 { stamp * 1000 } else { stamp };
    let time = OffsetDateTime::from_unix_timestamp_nanos(millis as i128 * 1_000_000).unwrap_or(OffsetDateTime::UNIX_EPOCH);
    json!({ "id": template["id"], "title": template["name"], "description": template.get("description").cloned().unwrap_or(json!("")), "updatedAt": iso(time), "revision": revision(template) })
}

pub fn list(query: Option<&str>, cursor: Option<&str>, limit: usize) -> Result<Value, AgentError> {
    if !(1..=100).contains(&limit) {
        return Err(invalid("Choose a template page size from 1 to 100."));
    }
    let mut templates: Vec<Value> = all()?.into_iter().filter(|t| query.map_or(true, |q| t["name"].as_str().unwrap_or_default().to_lowercase().contains(&q.to_lowercase()))).collect();
    templates.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    let start = match cursor {
        Some(cursor) => templates.iter().position(|t| t["id"] == cursor).map(|i| i + 1).ok_or_else(|| invalid("The template cursor changed. Restart the list."))?,
        None => 0,
    };
    let page: Vec<&Value> = templates.iter().skip(start).take(limit).collect();
    let truncated = start + page.len() < templates.len();
    let mut result = Map::new();
    result.insert("templates".into(), Value::Array(page.iter().map(|t| summary(t)).collect()));
    result.insert("truncated".into(), json!(truncated));
    if truncated && !page.is_empty() {
        result.insert("nextCursor".into(), page[page.len() - 1]["id"].clone());
    }
    Ok(Value::Object(result))
}

fn find(id: &str) -> Result<Value, AgentError> {
    get(id)?.ok_or_else(|| AgentError::new("TARGET_NOT_FOUND", "The template does not exist."))
}

fn definition(template: &Value) -> Value {
    json!({
        "title": template["name"],
        "description": template.get("description").cloned().unwrap_or(json!("")),
        "state": { "title": template["name"], "content": template["content"], "publishing": template.get("pdfDefaults").cloned().unwrap_or(json!({})), "variables": template.get("variables").cloned().unwrap_or(json!([])) },
    })
}

pub fn read(id: &str) -> Result<Value, AgentError> {
    let template = find(id)?;
    Ok(json!({ "summary": summary(&template), "definition": definition(&template) }))
}

pub fn save(template_id: Option<&str>, expected: Option<&str>, operation_id: &str, def: &Value) -> Result<Value, AgentError> {
    if let Some(id) = template_id
        && find(id).is_err()
    {
        return Err(AgentError::new("TARGET_NOT_FOUND", format!("There is no template {id} to update. To save a new template, leave out templateId and expectedRevision; template_list shows the existing ones.")));
    }
    if template_id.is_some() != expected.is_some() {
        return Err(invalid(if template_id.is_some() {
            "The tool input does not match its schema (expectedRevision: updating a template needs the revision template_list shows for it)."
        } else {
            "The tool input does not match its schema (expectedRevision: a new template takes none; give templateId too to update one)."
        }));
    }
    let id = match template_id {
        Some(id) => id.to_string(),
        None => format!("agent-{}", &digest(&Value::String(operation_id.into()))[..40]),
    };
    check_id(&id)?;
    let state: DocumentState = serde_json::from_value(def["state"].clone()).map_err(|e| invalid(&format!("The template state is not valid: {e}")))?;
    validate_state(&state).map_err(|m| invalid(&format!("The template state is not valid: {m}")))?;
    let request_hash = digest(&json!({ "operationId": operation_id, "id": id, "definition": def, "expectedRevision": expected }));
    let existing = get(&id)?;
    if let Some(existing) = &existing {
        if existing["requestHash"].as_str() == Some(request_hash.as_str()) {
            return Ok(summary(existing));
        }
        match expected {
            None => return Err(AgentError::new("CONFLICT", "A local template with this ID exists. Pass its revision to replace it.")),
            Some(expected) if expected != revision(existing) => return Err(AgentError::new("STALE_REVISION", "The local template changed. Read it again before saving.")),
            _ => {}
        }
    } else if expected.is_some() {
        return Err(AgentError::new("TARGET_NOT_FOUND", "The local template does not exist."));
    }
    let saved = json!({
        "id": id, "name": def["title"], "description": def.get("description").cloned().unwrap_or(json!("")),
        "content": state.content, "pdfDefaults": state.publishing, "variables": state.variables,
        "updatedAt": (OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000) as i64, "requestHash": request_hash,
    });
    let mut bytes = serde_json::to_vec_pretty(&saved).map_err(|_| storage("The template could not be saved."))?;
    bytes.push(b'\n');
    write_atomic(&directory().join(format!("{id}.json")), &bytes, &WriteOptions { overwrite: true, ..Default::default() }).map_err(|_| storage("The template could not be saved."))?;
    Ok(summary(&saved))
}

pub fn delete(id: &str, expected: &str, operation_id: &str) -> Result<Value, AgentError> {
    let existing = find(id)?;
    if expected != revision(&existing) {
        return Err(AgentError::new("STALE_REVISION", "The local template changed. Read it again before deleting it."));
    }
    fs::remove_file(directory().join(format!("{id}.json"))).map_err(|_| storage("The template could not be deleted."))?;
    Ok(json!({ "templateId": id, "deleted": true, "operationId": operation_id, "replayed": false }))
}

pub fn apply(runtime: &Runtime, id: &str, path: &str, expected: &Value, operation_id: &str) -> Result<Value, AgentError> {
    let state = read(id)?["definition"]["state"].clone();
    if matches!(runtime.repository.read(path), Ok(None)) {
        return Err(AgentError::new("TARGET_NOT_FOUND", "Apply replaces an existing document with the template, and this one does not exist. Make it first with underleaf_document create, then apply the template to it."));
    }
    let envelope = json!({ "apiVersion": 1, "operationId": operation_id, "target": { "kind": "local", "path": path }, "expectedRevision": expected, "operations": [{ "name": "replaceDocumentState", "args": { "state": state } }] });
    Ok(crate::preview::apply(runtime, &envelope))
}

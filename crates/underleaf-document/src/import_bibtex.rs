//! The `importBibtex` operation (`packages/document-core/src/bibliography-operations.ts`):
//! BibTeX text merged into the document's bibliography block, or a new block.

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use crate::bibtex::{merge_bibliography_entries, parse_bibtex};
use crate::node_schemas::node_data_issue;
use crate::schema::{S, check, strict_object};
use crate::state::{DocumentState, node_id};

/// A non-fatal observation an operation reports alongside its result.
#[derive(Debug, Clone, PartialEq)]
pub struct OperationDiagnostic {
    pub code: String,
    pub severity: &'static str,
    pub message: String,
    /// Block the observation is about.
    pub path: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ImportBibtex {
    pub bibliography_id: String,
    /// True when no bibliography exists yet and one is appended.
    pub create: bool,
    /// Entries to add, or replace by key; skipped conflicts are already removed.
    pub entries: Vec<Value>,
}

const MAX_DIAGNOSTICS: usize = 500;

/// 32-bit FNV-1a over UTF-16 code units, as eight hex digits: a stable fingerprint for generated IDs.
pub fn fingerprint(value: &str) -> String {
    let mut hash: u32 = 0x811c_9dc5;
    for unit in value.encode_utf16() {
        hash ^= u32::from(unit);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    format!("{hash:08x}")
}

fn arguments_schema() -> S {
    strict_object(vec![
        ("bibtex", S::Str { min: Some(1), max: Some(4_000_000), pattern: None }, false),
        ("bibliographyId", S::Trimmed { min: Some(1), max: Some(256), pattern: None }, true),
        ("onConflict", S::Enum(&["skip", "replace"]), true),
    ])
}

pub fn generate_import_bibtex(args: &Map<String, Value>, state: &DocumentState) -> Result<(ImportBibtex, Vec<OperationDiagnostic>), String> {
    if let Some(issue) = check(&arguments_schema(), &Value::Object(args.clone())) {
        return Err(issue.message);
    }
    let bibtex = args["bibtex"].as_str().unwrap_or_default();
    let bibliography_id = args.get("bibliographyId").and_then(Value::as_str).map(|s| s.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}'));
    let replace = args.get("onConflict").and_then(Value::as_str) == Some("replace");

    let existing = match bibliography_id {
        Some(id) => state.content.iter().find(|n| node_id(n) == Some(id)),
        None => state.content.iter().find(|n| n.get("type").and_then(Value::as_str) == Some("bibliography")),
    };
    if bibliography_id.is_some() && existing.is_none_or(|n| n.get("type").and_then(Value::as_str) != Some("bibliography")) {
        return Err("The bibliography block was not found".into());
    }
    if existing.is_some_and(|n| node_data_issue(n).is_some()) {
        return Err("The existing bibliography is invalid and cannot be merged into".into());
    }

    let parsed = parse_bibtex(bibtex);
    if parsed.entries.is_empty() {
        let first = parsed.diagnostics.iter().find(|d| d.severity == "error");
        return Err(format!("The BibTeX contains no importable entries{}", first.map_or(".".to_string(), |d| format!(": {}", d.message))));
    }

    let id = match existing.and_then(node_id) {
        Some(id) => id.to_string(),
        None => {
            let used: HashSet<&str> = state.content.iter().filter_map(node_id).collect();
            let base = format!("bibliography-{}", fingerprint(bibtex));
            let mut id = base.clone();
            let mut suffix = 2;
            while used.contains(id.as_str()) {
                id = format!("{base}-{suffix}");
                suffix += 1;
            }
            id
        }
    };
    let path = Some(vec![id.clone()]);
    let mut diagnostics: Vec<OperationDiagnostic> = parsed
        .diagnostics
        .iter()
        .map(|d| OperationDiagnostic {
            code: d.code.to_string(),
            severity: d.severity,
            message: format!("{}{}", d.key.as_ref().map_or(String::new(), |k| format!("{k}: ")), d.message),
            path: path.clone(),
        })
        .collect();
    let current: Vec<Value> = existing.and_then(|n| n.get("entries")).and_then(Value::as_array).cloned().unwrap_or_default();
    let merge = merge_bibliography_entries(&current, &parsed.entries, replace);
    for key in &merge.replaced {
        diagnostics.push(OperationDiagnostic { code: "bibtex-key-conflict".into(), severity: "info", message: format!("{key}: replaced the existing bibliography entry with the imported one."), path: path.clone() });
    }
    for key in &merge.skipped {
        diagnostics.push(OperationDiagnostic {
            code: "bibtex-key-conflict".into(),
            severity: "warning",
            message: format!("{key}: kept the existing bibliography entry and skipped the imported one. Use onConflict \"replace\" to overwrite."),
            path: path.clone(),
        });
    }
    let entries: Vec<Value> = parsed.entries.iter().filter(|e| !merge.skipped.iter().any(|k| Some(k.as_str()) == e.get("key").and_then(Value::as_str))).cloned().collect();
    if diagnostics.len() > MAX_DIAGNOSTICS {
        let omitted = diagnostics.len() - MAX_DIAGNOSTICS + 1;
        diagnostics.truncate(MAX_DIAGNOSTICS - 1);
        diagnostics.push(OperationDiagnostic { code: "bibtex-diagnostics-truncated".into(), severity: "info", message: format!("{omitted} further import diagnostics were omitted."), path });
    }
    Ok((ImportBibtex { bibliography_id: id, create: existing.is_none(), entries }, diagnostics))
}

pub fn apply_import_bibtex(state: &DocumentState, operation: &ImportBibtex) -> Option<DocumentState> {
    let mut next = state.clone();
    if operation.create {
        if state.content.iter().any(|n| node_id(n) == Some(operation.bibliography_id.as_str())) {
            return None;
        }
        next.content.push(json!({ "id": operation.bibliography_id, "type": "bibliography", "style": "ieee", "entries": operation.entries, "children": [{ "text": "" }] }));
        return Some(next);
    }
    let mut found = false;
    for node in &mut next.content {
        if node_id(node) != Some(operation.bibliography_id.as_str()) || node.get("type").and_then(Value::as_str) != Some("bibliography") {
            continue;
        }
        found = true;
        if node_data_issue(node).is_some() {
            continue;
        }
        let existing: Vec<Value> = node["entries"].as_array().cloned().unwrap_or_default();
        let key = |e: &Value| e.get("key").and_then(Value::as_str).unwrap_or("").to_string();
        let present: HashSet<String> = existing.iter().map(key).collect();
        let mut merged: Vec<Value> = existing.iter().map(|e| operation.entries.iter().find(|i| key(i) == key(e)).cloned().unwrap_or_else(|| e.clone())).collect();
        merged.extend(operation.entries.iter().filter(|e| !present.contains(&key(e))).cloned());
        node["entries"] = Value::Array(merged);
    }
    found.then_some(next)
}

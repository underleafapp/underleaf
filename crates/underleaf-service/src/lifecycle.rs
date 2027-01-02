//! Whole-document lifecycle over local files: list, create, rename, duplicate,
//! star, trash, restore and delete. Flags live beside the file (`.<name>.state.json`) and
//! never enter document content. Every mutation is bound to its operation ID
//! and recorded in a journal, so a retry answers with the first result.

use std::fs;
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde_json::{json, Map, Value};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;
use underleaf_document::canonical::{digest, document_revision};
use underleaf_document::{create_blank_document, UnderleafDocument};
use underleaf_store::history::iso;
use underleaf_store::io::{file_digest, publish_under_lock, read_bounded, FileLock, WriteOptions, DEFAULT_FILE_LIMIT};
use underleaf_store::library::{read_flags, write_flags, Flags};

use crate::apply::OperationService;
use crate::contracts::{Actor, AgentError};
use crate::repository::{bind_identity, read_json, side_file, write_replacing, LocalRepository};

const MAX_LIST_SCAN: usize = 10_000;
const MAX_TITLE: usize = 500;

fn invalid(label: &str, message: impl std::fmt::Display) -> AgentError {
    AgentError::new("INVALID_INPUT", format!("{label}: {message}"))
}

fn unknown_keys(map: &Map<String, Value>, allowed: &[&str], label: &str) -> Result<(), AgentError> {
    match map.keys().find(|key| !allowed.contains(&key.as_str())) {
        Some(key) => Err(invalid(label, format!("Unrecognized key: \"{key}\""))),
        None => Ok(()),
    }
}

fn object<'a>(value: &'a Value, label: &str) -> Result<&'a Map<String, Value>, AgentError> {
    value.as_object().ok_or_else(|| invalid(label, "Invalid input: expected object"))
}

fn operation_id(map: &Map<String, Value>, label: &str) -> Result<String, AgentError> {
    match map.get("operationId").and_then(Value::as_str).map(str::trim) {
        Some(id) if !id.is_empty() && id.len() <= 128 => Ok(id.to_string()),
        _ => Err(invalid(label, "Invalid input: operationId must be 1 to 128 characters")),
    }
}

fn collection_root(map: &Map<String, Value>, label: &str) -> Result<String, AgentError> {
    let scope = map.get("scope").and_then(Value::as_object).ok_or_else(|| invalid(label, "Invalid input: expected object, received undefined"))?;
    unknown_keys(scope, &["kind", "rootPath"], label)?;
    match (scope.get("kind").and_then(Value::as_str), scope.get("rootPath").and_then(Value::as_str).map(str::trim)) {
        (Some("local"), Some(root)) if !root.is_empty() && root.len() <= 4096 && !root.contains('\0') => Ok(root.to_string()),
        _ => Err(invalid(label, "Invalid input: expected a local document collection")),
    }
}

fn target_path(map: &Map<String, Value>, label: &str) -> Result<String, AgentError> {
    let target = map.get("target").and_then(Value::as_object).ok_or_else(|| invalid(label, "Invalid input: expected object, received undefined"))?;
    match (target.get("kind").and_then(Value::as_str), target.get("path").and_then(Value::as_str)) {
        (Some("local"), Some(path)) if !path.is_empty() => Ok(path.to_string()),
        _ => Err(invalid(label, "Invalid input: expected a local document target")),
    }
}

/// A local file is matched by the digest the person observed, and only that.
fn expected_digest(map: &Map<String, Value>, label: &str) -> Result<String, AgentError> {
    let expected = map.get("expectedRevision").and_then(Value::as_object).ok_or_else(|| invalid(label, "Invalid input: expected object, received undefined"))?;
    match (expected.get("fileDigest").and_then(Value::as_str), expected.get("revision")) {
        (Some(digest), None) if (1..=64).contains(&digest.len()) && digest.bytes().all(|b| b.is_ascii_hexdigit()) => Ok(digest.to_string()),
        (Some(digest), None) => Err(AgentError::new("INVALID_INPUT", format!("expectedRevision.fileDigest \"{}\" is not a digest: pass the fileDigest from underleaf_read document_read (hex characters).", digest.chars().take(80).collect::<String>()))),
        _ => Err(AgentError::new("INVALID_INPUT", "Local mutations require only the observed fileDigest")),
    }
}

/// Why `name` cannot name a file on every system the app runs on (macOS, Windows, Linux), if it cannot.
pub fn file_name_problem(name: &str) -> Option<String> {
    if name.is_empty() || name.chars().count() > 200 {
        return Some("fileName must be 1 to 200 characters".into());
    }
    if name.contains(['/', '\\']) {
        return Some("fileName must not contain path separators".into());
    }
    if let Some(c) = name.chars().find(|c| c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')) {
        return Some(format!("fileName must not contain {}: Windows cannot name a file with it", if c.is_control() { "control characters".to_string() } else { format!("\"{c}\"") }));
    }
    if name.ends_with(['.', ' ']) || name.starts_with(' ') || name.starts_with('.') {
        return Some("fileName must not start with a dot or a space, or end with one".into());
    }
    let stem = name.split('.').next().unwrap_or("").trim().to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit() && stem.as_bytes()[3] != b'0');
    reserved.then(|| format!("fileName \"{name}\" is reserved on Windows; choose another"))
}

fn safe_file_stem(title: &str) -> String {
    let cleaned: String = title.chars().filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '_' | '-')).collect();
    let cleaned: String = cleaned.trim().chars().take(100).collect();
    if cleaned.is_empty() { "Untitled".into() } else { cleaned }
}

pub struct Lifecycle<'a> {
    repository: &'a LocalRepository,
}

pub struct Creation {
    pub result: Value,
    pub initial_digest: String,
    pub fresh: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Change {
    Star(bool),
    Trash(bool),
    Delete,
}

impl<'a> Lifecycle<'a> {
    pub fn new(repository: &'a LocalRepository) -> Lifecycle<'a> {
        Lifecycle { repository }
    }

    fn intent_path(file: &Path, operation_id: &str) -> PathBuf {
        side_file(file, "lifecycle", operation_id)
    }

    fn read_intent(file: &Path, operation_id: &str) -> Result<Option<Value>, AgentError> {
        let path = Self::intent_path(file, operation_id);
        let damaged = || AgentError::new("STORAGE_UNAVAILABLE", "A local lifecycle journal could not be read. Preserve it before retrying.");
        match read_json(&path, 1_000_000) {
            Ok(Some(value)) if value["requestHash"].is_string() && value["receipt"].is_object() => Ok(Some(value)),
            Ok(Some(_)) | Err(_) => Err(damaged()),
            Ok(None) => Ok(None),
        }
    }

    /// The receipt of an earlier attempt, finishing it first when it was cut short.
    fn recovered(&self, file: &Path, operation_id: &str, request_hash: &str) -> Result<Option<Value>, AgentError> {
        let Some(intent) = Self::read_intent(file, operation_id)? else { return Ok(None) };
        if intent["requestHash"] != request_hash {
            return Err(AgentError::new("OPERATION_ID_REUSED", "This operation ID was already used with different arguments."));
        }
        if intent["committed"] == true {
            return Ok(Some(intent["receipt"].clone()));
        }
        let deleted = intent["deleted"] == true;
        match read_bounded(file, DEFAULT_FILE_LIMIT) {
            Ok(bytes) => {
                let actual = file_digest(&bytes);
                if intent["beforeDigest"].as_str() == Some(actual.as_str()) {
                    return Ok(None);
                }
                if !deleted && intent["beforeDigest"].is_null() && intent["afterDigest"].as_str() != Some(actual.as_str()) {
                    // A create refused because the name was taken (before 0.4.34 the journal was
                    // written first and left behind): it changed nothing, so forget it.
                    let _ = fs::remove_file(Self::intent_path(file, operation_id));
                    return Ok(None);
                }
                if deleted || intent["afterDigest"].as_str() != Some(actual.as_str()) {
                    return Err(AgentError::new("COMMIT_UNKNOWN", "An interrupted lifecycle operation needs recovery before another change."));
                }
            }
            Err(underleaf_store::StoreError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => {
                if !deleted && intent["beforeDigest"].is_null() {
                    return Ok(None);
                }
                if !deleted {
                    return Err(AgentError::new("COMMIT_UNKNOWN", "An interrupted lifecycle operation needs recovery before another change."));
                }
            }
            Err(e) => return Err(e.into()),
        }
        self.finish(file, operation_id, &intent)?;
        Ok(Some(intent["receipt"].clone()))
    }

    fn finish(&self, file: &Path, operation_id: &str, intent: &Value) -> Result<(), AgentError> {
        let unconfirmed = || AgentError::new("COMMIT_UNKNOWN", "The lifecycle change is present, but its receipt or flags could not be confirmed. Retry the same operation ID.");
        if let Some(flags) = intent.get("flags").filter(|f| f.is_object()) {
            let flags = Flags { starred: flags["starred"] == true, trashed: flags["trashed"] == true };
            write_flags(file, flags).map_err(|_| unconfirmed())?;
        }
        let mut committed = intent.clone();
        committed["committed"] = true.into();
        write_replacing(&Self::intent_path(file, operation_id), &committed).map_err(|_| unconfirmed())
    }

    fn pending_recovery(&self, file: &Path) -> Result<(), AgentError> {
        let directory = side_file(file, "lifecycle", "x").parent().map(Path::to_path_buf).unwrap_or_default();
        let Ok(entries) = fs::read_dir(&directory) else { return Ok(()) };
        let mut names: Vec<_> = entries.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "json")).collect();
        names.sort();
        for path in names {
            let Ok(Some(intent)) = read_json(&path, 1_000_000) else { continue };
            if intent["committed"] == true {
                continue;
            }
            let Some(operation_id) = intent["operationId"].as_str().map(String::from).or_else(|| intent["receipt"]["result"]["operationId"].as_str().map(String::from)) else {
                return Err(AgentError::new("COMMIT_UNKNOWN", "An interrupted lifecycle change cannot be matched to its operation ID. Preserve its journal before retrying."));
            };
            let hash = intent["requestHash"].as_str().unwrap_or_default().to_string();
            self.recovered(file, &operation_id, &hash)?;
        }
        Ok(())
    }

    // --- list -------------------------------------------------------------------------------

    pub fn list(&self, raw: &Value, _actor: &Actor) -> Result<Value, AgentError> {
        let label = "list request";
        let map = object(raw, label)?;
        unknown_keys(map, &["scope", "query", "cursor", "limit", "includeTrashed"], label)?;
        let root = collection_root(map, label)?;
        let query = map.get("query").and_then(Value::as_str).map(|q| q.trim().to_lowercase()).unwrap_or_default();
        if query.chars().count() > 200 {
            return Err(invalid(label, "Too big: expected string to have <=200 characters"));
        }
        let limit = match map.get("limit") {
            None => 20,
            Some(v) => v.as_u64().filter(|n| (1..=100).contains(n)).ok_or_else(|| invalid(label, "Invalid input: limit must be between 1 and 100"))? as usize,
        };
        let include_trashed = map.get("includeTrashed").and_then(Value::as_bool).unwrap_or(false);
        let directory = self.repository.resolve(&root, false)?;
        let scope_digest = digest(&json!({ "directory": directory.to_string_lossy(), "query": query, "includeTrashed": include_trashed }));
        let cursor = match map.get("cursor").and_then(Value::as_str) {
            None => String::new(),
            Some(text) => decode_cursor(text, &scope_digest)?,
        };
        let entries = fs::read_dir(&directory).map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound { AgentError::new("TARGET_NOT_FOUND", "The local document collection could not be listed.") } else { AgentError::new("STORAGE_UNAVAILABLE", "The local document collection could not be listed.") }
        })?;
        let mut candidates: Vec<String> = entries
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|name| name.ends_with(".underleaf") && name.as_str() > cursor.as_str())
            .collect();
        candidates.sort();
        let mut documents = Vec::new();
        let mut unreadable: Vec<Value> = Vec::new();
        let mut last = cursor.clone();
        let mut truncated = false;
        for (index, name) in candidates.iter().enumerate() {
            if index >= MAX_LIST_SCAN {
                truncated = true;
                break;
            }
            let file = directory.join(name);
            let summary = {
                let _lock = FileLock::acquire(&file)?;
                self.pending_recovery(&file)?;
                let read = match self.repository.read(&file.to_string_lossy()) {
                    // One damaged file is named, not allowed to hide the rest of the folder.
                    Err(error) if error.code == "DOCUMENT_INVALID" => {
                        unreadable.push(json!({ "target": { "kind": "local", "path": file.to_string_lossy() }, "error": error.message }));
                        None
                    }
                    other => other?,
                };
                match read {
                    None => None,
                    Some(snapshot) => {
                        let flags = read_flags(&file);
                        if (flags.trashed && !include_trashed) || (!query.is_empty() && !snapshot.document.title.to_lowercase().contains(&query)) {
                            None
                        } else {
                            Some(json!({
                                "target": { "kind": "local", "path": file.to_string_lossy() },
                                "title": snapshot.document.title,
                                "updatedAt": snapshot.document.updated_at,
                                "revision": snapshot.revision,
                                "starred": flags.starred,
                                "trashed": flags.trashed,
                            }))
                        }
                    }
                }
            };
            if summary.is_some() && documents.len() >= limit {
                truncated = true;
                break;
            }
            if let Some(summary) = summary {
                documents.push(summary);
            }
            last = name.clone();
        }
        let mut result = Map::new();
        result.insert("documents".into(), Value::Array(documents));
        result.insert("truncated".into(), truncated.into());
        if !unreadable.is_empty() {
            result.insert("unreadable".into(), Value::Array(unreadable));
            result.insert("unreadableHelp".into(), "These files do not read as documents. Repair one with underleaf_history restore (snapshotId vN from underleaf_read history_list); no revision is needed.".into());
        }
        if truncated {
            let cursor = json!({ "version": 1, "scopeDigest": scope_digest, "lastName": last });
            result.insert("nextCursor".into(), URL_SAFE_NO_PAD.encode(cursor.to_string()).into());
        }
        Ok(Value::Object(result))
    }

    // --- create -----------------------------------------------------------------------------

    pub fn create(&self, raw: &Value, _actor: &Actor) -> Result<Value, AgentError> {
        Ok(self.create_inner(raw, None)?.result)
    }

    /// Bind both phases to the original authoring request, including Markdown and
    /// publishing, before generating starter IDs and timestamps that vary on retry.
    pub fn create_for_authoring(&self, raw: &Value, intent: &Value) -> Result<Creation, AgentError> {
        self.create_inner(raw, Some(digest(&json!({"action":"author","input":intent}))))
    }

    fn create_inner(&self, raw: &Value, identity: Option<String>) -> Result<Creation, AgentError> {
        let label = "create request";
        let map = object(raw, label)?;
        unknown_keys(map, &["scope", "operationId", "fileName", "document", "title"], label)?;
        let root = collection_root(map, label)?;
        let operation_id = operation_id(map, label)?;
        let file_name = match map.get("fileName") {
            None => None,
            Some(Value::String(name)) => {
                if let Some(problem) = file_name_problem(name.trim()) {
                    return Err(invalid(label, problem));
                }
                Some(name.trim().to_string())
            }
            Some(_) => return Err(invalid(label, "Invalid input: expected string")),
        };
        let document = match (map.get("document"), map.get("title")) {
            (Some(document), None) => UnderleafDocument::parse(document.clone()).map_err(|issue| invalid(label, issue))?,
            (None, Some(Value::String(title))) if title.chars().count() <= MAX_TITLE => self.blank_claim(&root, title, file_name.as_deref(), &operation_id)?,
            _ => return Err(invalid(label, "Invalid input: provide either a document or a title")),
        };
        let stem = safe_file_stem(&document.title);
        let name = match file_name {
            None => format!("{stem}-{}.underleaf", &digest(&Value::String(operation_id.clone()))[..8]),
            Some(name) if name.ends_with(".underleaf") => name,
            Some(name) => format!("{name}.underleaf"),
        };
        let path = Path::new(&root).join(name);
        let created = self.create_at(&path.to_string_lossy(), &document, &operation_id, identity);
        // The claim keeps a retry's id and dates stable, so a create that made the file (or may have) keeps it; a
        // refused one leaves nothing behind.
        if matches!(&created, Err(e) if matches!(e.code, "CONFLICT" | "INVALID_INPUT" | "FORBIDDEN")) {
            self.drop_claim(&root, &operation_id);
        }
        created
    }

    fn drop_claim(&self, root: &str, operation_id: &str) {
        let Ok(collection) = self.repository.resolve(root, true) else { return };
        let directory = collection.join(".underleaf-creation");
        let name = format!("{}.json", digest(&Value::String(operation_id.to_string())));
        let _ = fs::remove_file(directory.join(&name));
        let _ = fs::remove_file(directory.join(format!(".{name}.lock")));
        // Only removed when empty: another create may hold a claim there.
        let _ = fs::remove_dir(&directory);
    }

    /// A claim keeps generated fields (id, dates) stable across retries and restarts.
    fn blank_claim(&self, root: &str, title: &str, file_name: Option<&str>, operation_id: &str) -> Result<UnderleafDocument, AgentError> {
        let collection = self.repository.resolve(root, true)?;
        let directory = collection.join(".underleaf-creation");
        fs::create_dir_all(&directory).map_err(|_| AgentError::new("STORAGE_UNAVAILABLE", "The document creation claim could not be written."))?;
        let claim = directory.join(format!("{}.json", digest(&Value::String(operation_id.to_string()))));
        let _lock = FileLock::acquire(&claim)?;
        match read_json(&claim, 64_000) {
            Ok(Some(value)) => {
                let valid = value["operationId"] == operation_id;
                let document = UnderleafDocument::parse(value["document"].clone());
                match (valid, document) {
                    (true, Ok(document)) => {
                        // A claim from before file names were kept has none, and matches any.
                        let other_file = value.get("fileName").is_some_and(|f| f.as_str() != file_name);
                        if document.title != title || other_file {
                            return Err(AgentError::new("OPERATION_ID_REUSED", "This creation operation ID was already used with different arguments."));
                        }
                        Ok(document)
                    }
                    _ => Err(AgentError::new("STORAGE_UNAVAILABLE", "The document creation claim is invalid. Preserve it before retrying.")),
                }
            }
            Ok(None) => {
                // Claims only matter to retries: ones older than a week are let go.
                for entry in fs::read_dir(&directory).into_iter().flatten().flatten() {
                    let old = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > std::time::Duration::from_secs(7 * 24 * 3600));
                    if old && entry.path() != claim && entry.file_name().to_string_lossy().ends_with(".json") {
                        let _ = fs::remove_file(entry.path());
                    }
                }
                let document = create_blank_document(title, &uuid::Uuid::new_v4().to_string(), &iso(OffsetDateTime::now_utc()));
                let value = json!({ "version": 1, "operationId": operation_id, "fileName": file_name, "document": document });
                publish_under_lock(&claim, value.to_string().as_bytes(), &WriteOptions::default()).map_err(|_| AgentError::new("STORAGE_UNAVAILABLE", "The document creation claim could not be written."))?;
                Ok(document)
            }
            Err(_) => Err(AgentError::new("STORAGE_UNAVAILABLE", "The document creation claim could not be read. Preserve it before retrying.")),
        }
    }

    fn create_at(&self, path: &str, document: &UnderleafDocument, operation_id: &str, identity_hash: Option<String>) -> Result<Creation, AgentError> {
        let file = self.repository.resolve(path, true)?;
        let target = json!({ "kind": "local", "path": file.to_string_lossy() });
        let hash = identity_hash.unwrap_or_else(|| digest(&json!({ "action": "create", "target": target, "document": document })));
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent).map_err(|_| AgentError::new("STORAGE_UNAVAILABLE", "The document folder could not be created."))?;
        }
        let _lock = FileLock::acquire(&file)?;
        self.pending_recovery(&file)?;
        if !bind_identity(&file, operation_id, "lifecycle", &hash)? {
            return Err(AgentError::new("OPERATION_ID_REUSED", "This operation ID is already bound to a different local mutation."));
        }
        if let Some(receipt) = self.recovered(&file, operation_id, &hash)? {
            return Ok(Creation {
                result: json!({ "target": receipt["target"], "revision": receipt["revision"] }),
                initial_digest: receipt["initialDigest"].as_str().unwrap_or_default().into(),
                fresh: false,
            });
        }
        if fs::symlink_metadata(&file).is_ok() {
            // Checked before the journal is written, so a refused create leaves nothing behind.
            return Err(AgentError::new("CONFLICT", "A file with this name already exists. Choose another fileName, or edit the existing document."));
        }
        let data = document.to_file_bytes();
        let revision = document_revision(&document.content, &document.title, &document.publishing, &document.variables);
        let initial_digest = file_digest(&data);
        let receipt = json!({ "requestHash": hash, "target": target, "revision": revision, "initialDigest": initial_digest });
        let intent = json!({ "operationId": operation_id, "requestHash": hash, "beforeDigest": null, "afterDigest": initial_digest, "receipt": receipt, "deleted": false, "committed": false });
        let intent_path = Self::intent_path(&file, operation_id);
        write_replacing(&intent_path, &intent)?;
        if let Err(error) = publish_under_lock(&file, &data, &WriteOptions::default()) {
            // Nothing was written: drop the journal so it doesn't ask for a recovery that has nothing to recover.
            let _ = fs::remove_file(&intent_path);
            return Err(error.into());
        }
        self.finish(&file, operation_id, &intent).map_err(|_| AgentError::new("COMMIT_UNKNOWN", "The document was created, but its receipt could not be confirmed. Retry the same operation ID."))?;
        Ok(Creation { result: json!({ "target": target, "revision": revision }), initial_digest, fresh: true })
    }

    // --- rename / duplicate -----------------------------------------------------------------

    pub fn rename(&self, raw: &Value, actor: &Actor) -> Result<Value, AgentError> {
        let label = "rename request";
        let map = object(raw, label)?;
        unknown_keys(map, &["target", "title", "expectedRevision", "operationId"], label)?;
        let path = target_path(map, label)?;
        let title = match map.get("title").and_then(Value::as_str) {
            Some(title) if title.trim().is_empty() => return Err(invalid(label, "Invalid input: title cannot be empty; give the document a name")),
            Some(title) if title.chars().count() <= MAX_TITLE => title,
            _ => return Err(invalid(label, "Invalid input: title must be a string of at most 500 characters")),
        };
        let digest = expected_digest(map, label)?;
        let operation_id = operation_id(map, label)?;
        let file = self.repository.resolve(&path, false)?;
        let envelope = json!({
            "apiVersion": 1,
            "operationId": operation_id,
            "target": { "kind": "local", "path": file.to_string_lossy() },
            "expectedRevision": { "fileDigest": digest },
            "operations": [{ "name": "setTitle", "args": { "title": title } }],
        });
        // A refusal keeps its details and recovery advice: the result is flagged `ok: false`.
        Ok(OperationService::new(self.repository).apply(&envelope, actor))
    }

    pub fn duplicate(&self, raw: &Value, _actor: &Actor) -> Result<Value, AgentError> {
        let label = "duplicate request";
        let map = object(raw, label)?;
        unknown_keys(map, &["target", "expectedRevision", "operationId"], label)?;
        let path = target_path(map, label)?;
        let expected = expected_digest(map, label)?;
        let operation_id = operation_id(map, label)?;
        let file = self.repository.resolve(&path, true)?;
        let suffix = digest(&Value::String(operation_id.clone()))[..12].to_string();
        let stem = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let copy = file.with_file_name(format!("{stem}-copy-{suffix}.underleaf"));
        let source_target = json!({ "kind": "local", "path": file.to_string_lossy() });
        let hash = digest(&json!({ "action": "duplicate", "target": source_target, "expectedRevision": { "fileDigest": expected } }));
        {
            let _lock = FileLock::acquire(&copy)?;
            self.pending_recovery(&copy)?;
            if let Some(previous) = self.recovered(&copy, &operation_id, &hash)? {
                return Ok(json!({ "target": previous["target"], "revision": previous["revision"] }));
            }
        }
        let snapshot = self.repository.read(&file.to_string_lossy())?.ok_or_else(|| AgentError::new("TARGET_NOT_FOUND", "The source document does not exist."))?;
        if snapshot.file_digest != expected {
            return Err(AgentError::new("STALE_REVISION", "The source document changed before duplication."));
        }
        let clone_id = |id: &str| format!("copy-{suffix}-{}", &file_digest(id.as_bytes())[..24]);
        fn collect_ids(value: &Value, ids: &mut std::collections::HashSet<String>) {
            match value {
                Value::Array(items) => items.iter().for_each(|v| collect_ids(v, ids)),
                Value::Object(map) => {
                    if let Some(Value::String(id)) = map.get("id") {
                        ids.insert(id.clone());
                    }
                    map.values().for_each(|v| collect_ids(v, ids));
                }
                _ => {}
            }
        }
        fn clone_ids(value: &Value, known: &std::collections::HashSet<String>, clone_id: &dyn Fn(&str) -> String) -> Value {
            match value {
                Value::Array(items) => Value::Array(items.iter().map(|v| clone_ids(v, known, clone_id)).collect()),
                Value::Object(map) => {
                    let is_ref = map.get("type").and_then(Value::as_str) == Some("ref");
                    Value::Object(map.iter().map(|(k, v)| (k.clone(), match (k.as_str(), v) {
                        ("id", Value::String(id)) => Value::String(clone_id(id)),
                        ("target", Value::String(id)) if is_ref && known.contains(id) => Value::String(clone_id(id)),
                        ("ref", Value::String(id)) if known.contains(id) => Value::String(clone_id(id)),
                        _ => clone_ids(v, known, clone_id),
                    })).collect())
                }
                other => other.clone(),
            }
        }
        let source = &snapshot.document;
        let mut known_ids = std::collections::HashSet::new();
        source.content.iter().for_each(|node| collect_ids(node, &mut known_ids));
        let mut document = source.clone();
        document.id = clone_id(&source.id);
        document.title = format!("{} (copy)", source.title).chars().take(MAX_TITLE).collect();
        document.content = source.content.iter().map(|node| clone_ids(node, &known_ids, &clone_id)).collect();
        let document = UnderleafDocument::parse(serde_json::to_value(&document).unwrap_or_default()).map_err(|issue| invalid(label, issue))?;
        Ok(self.create_at(&copy.to_string_lossy(), &document, &operation_id, Some(hash))?.result)
    }

    // --- flags and removal ------------------------------------------------------------------

    pub fn set_starred(&self, raw: &Value, _actor: &Actor) -> Result<Value, AgentError> {
        let starred = raw.get("starred").and_then(Value::as_bool).ok_or_else(|| invalid("star request", "Invalid input: expected boolean, received undefined"))?;
        self.mutate(raw, "star request", &["target", "expectedRevision", "operationId", "starred"], Change::Star(starred))
    }

    pub fn trash(&self, raw: &Value, _actor: &Actor) -> Result<Value, AgentError> {
        self.mutate(raw, "trash request", &["target", "expectedRevision", "operationId"], Change::Trash(true))
    }

    pub fn restore(&self, raw: &Value, _actor: &Actor) -> Result<Value, AgentError> {
        self.mutate(raw, "restore request", &["target", "expectedRevision", "operationId"], Change::Trash(false))
    }

    pub fn delete(&self, raw: &Value, _actor: &Actor) -> Result<Value, AgentError> {
        self.mutate(raw, "delete request", &["target", "expectedRevision", "operationId"], Change::Delete)
    }

    fn mutate(&self, raw: &Value, label: &str, allowed: &[&str], change: Change) -> Result<Value, AgentError> {
        let map = object(raw, label)?;
        unknown_keys(map, allowed, label)?;
        let path = target_path(map, label)?;
        let expected = expected_digest(map, label)?;
        let operation_id = operation_id(map, label)?;
        let file = self.repository.resolve(&path, true)?;
        let target = json!({ "kind": "local", "path": file.to_string_lossy() });
        let patch = match change {
            Change::Star(starred) => json!({ "starred": starred }),
            Change::Trash(trashed) => json!({ "trashed": trashed }),
            Change::Delete => json!("delete"),
        };
        let hash = digest(&json!({ "target": target, "expectedRevision": { "fileDigest": expected }, "patch": patch }));
        // Checked before the lock, which would leave a lock file and an operation record for a file that is not there.
        if !file.exists() && self.recovered(&file, &operation_id, &hash).ok().flatten().is_none() {
            return Err(AgentError::new("TARGET_NOT_FOUND", "The local document does not exist."));
        }
        let _lock = FileLock::acquire(&file)?;
        self.pending_recovery(&file)?;
        if !bind_identity(&file, &operation_id, "lifecycle", &hash)? {
            return Err(AgentError::new("OPERATION_ID_REUSED", "This operation ID is already bound to a different local mutation."));
        }
        if let Some(receipt) = self.recovered(&file, &operation_id, &hash)? {
            if receipt["result"]["ok"] == true {
                return Ok(receipt["result"].clone());
            }
        }
        let current = self.repository.read(&file.to_string_lossy())?.ok_or_else(|| AgentError::new("TARGET_NOT_FOUND", "The local document does not exist."))?;
        if current.file_digest != expected {
            return Err(AgentError::new("STALE_REVISION", "The local document changed. Read it before retrying."));
        }
        let now = OffsetDateTime::now_utc();
        let previous = OffsetDateTime::parse(&current.document.updated_at, &Rfc3339).ok();
        let updated_at = match previous {
            Some(previous) => now.max(previous + time::Duration::milliseconds(1)),
            None => now,
        };
        let mut document = current.document.clone();
        document.updated_at = iso(updated_at);
        let data = document.to_file_bytes();
        let flags = (change != Change::Delete).then(|| {
            let mut flags = read_flags(&file);
            match change {
                Change::Star(starred) => flags.starred = starred,
                Change::Trash(trashed) => flags.trashed = trashed,
                Change::Delete => {}
            }
            flags
        });
        let mut result = Map::new();
        result.insert("apiVersion".into(), json!(1));
        result.insert("ok".into(), true.into());
        result.insert("operationId".into(), operation_id.clone().into());
        result.insert("target".into(), target.clone());
        result.insert("applied".into(), true.into());
        result.insert("persisted".into(), true.into());
        result.insert("writeKnown".into(), true.into());
        result.insert("revision".into(), current.revision.clone().into());
        if change != Change::Delete {
            result.insert("fileDigest".into(), file_digest(&data).into());
        }
        result.insert("changes".into(), json!({ "inserted": [], "updated": [], "removed": [] }));
        result.insert("diagnostics".into(), json!([]));
        let result = Value::Object(result);
        let receipt = json!({ "requestHash": hash, "target": target, "revision": current.revision, "result": result, "recordedAt": iso(now) });
        let mut intent = json!({
            "operationId": operation_id,
            "requestHash": hash,
            "beforeDigest": current.file_digest,
            "afterDigest": file_digest(&data),
            "receipt": receipt,
            "deleted": change == Change::Delete,
            "committed": false,
        });
        if let Some(flags) = flags {
            intent["flags"] = json!({ "starred": flags.starred, "trashed": flags.trashed });
        }
        write_replacing(&Self::intent_path(&file, &operation_id), &intent)?;
        if change == Change::Delete {
            underleaf_store::library::remove_document_files(&file);
        } else {
            publish_under_lock(&file, &data, &WriteOptions { overwrite: false, expected_digest: Some(expected) })?;
        }
        self.finish(&file, &operation_id, &intent).map_err(|_| AgentError::new("COMMIT_UNKNOWN", "The lifecycle change was written, but its receipt could not be confirmed. Retry the same operation ID."))?;
        if change == Change::Delete {
            // Of a deleted document only the delete's own small receipt stays, so retrying it answers the same; its
            // flag lock goes too.
            let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let _ = fs::remove_file(file.with_file_name(format!("..{name}.state.json.lock")));
        }
        Ok(result)
    }

    /// Only roll back our own untouched seed. Never delete a previous success,
    /// a concurrent edit, or unrelated files that happen to share its prefix.
    pub fn discard_created(&self, creation: &Creation, operation_id: &str) -> bool {
        if !creation.fresh { return false; }
        let Some(path) = creation.result["target"]["path"].as_str() else { return false };
        let Ok(file) = self.repository.resolve(path, false) else { return false };
        let Ok(lock) = FileLock::acquire(&file) else { return false };
        let Ok(bytes) = read_bounded(&file, DEFAULT_FILE_LIMIT) else { return false };
        if file_digest(&bytes) != creation.initial_digest || fs::remove_file(&file).is_err() { return false; }
        for suffix in ["lifecycle", "operation-identities"] {
            let side = side_file(&file, suffix, operation_id);
            let _ = fs::remove_file(&side);
            if let Some(dir) = side.parent() { let _ = fs::remove_dir(dir); }
        }
        drop(lock);
        let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let _ = fs::remove_file(file.with_file_name(format!(".{name}.lock")));
        true
    }

    /// The receipt of an earlier lifecycle change, if this operation ID made one.
    pub fn find_mutation_receipt(&self, path: &str, operation_id: &str) -> Result<Option<Value>, AgentError> {
        let file = self.repository.resolve(path, true)?;
        let _lock = FileLock::acquire(&file)?;
        self.pending_recovery(&file)?;
        let Some(intent) = Self::read_intent(&file, operation_id)? else { return Ok(None) };
        let hash = intent["requestHash"].as_str().unwrap_or_default().to_string();
        let Some(receipt) = self.recovered(&file, operation_id, &hash)? else { return Ok(None) };
        if receipt["result"]["ok"] != true {
            return Ok(None);
        }
        Ok(Some(json!({ "operationId": operation_id, "requestHash": receipt["requestHash"], "result": receipt["result"], "recordedAt": receipt["recordedAt"] })))
    }
}

fn decode_cursor(text: &str, scope_digest: &str) -> Result<String, AgentError> {
    let bad = || AgentError::new("INVALID_INPUT", "The local document cursor is invalid or belongs to a different query.");
    if text.len() > 1024 {
        return Err(bad());
    }
    let bytes = URL_SAFE_NO_PAD.decode(text).map_err(|_| bad())?;
    let value: Value = serde_json::from_slice(&bytes).map_err(|_| bad())?;
    if value["version"] != 1 || value["scopeDigest"] != scope_digest {
        return Err(bad());
    }
    value["lastName"].as_str().filter(|n| !n.is_empty() && n.len() <= 255).map(String::from).ok_or_else(bad)
}

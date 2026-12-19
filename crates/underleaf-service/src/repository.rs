//! Portable native files with a durable, target-scoped intent journal
//! (`packages/runtime-node/src/documents/local-repository.ts`). The document
//! file, its journal and the operation identities share one lock.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};
use time::OffsetDateTime;
use underleaf_document::UnderleafDocument;
use underleaf_document::canonical::{digest, document_revision};
use underleaf_store::StoreError;
use underleaf_store::history::{Author, AuthorKind, Previous, RecordInput, iso, read_object, record_version};
use underleaf_store::io::{DEFAULT_FILE_LIMIT, FileLock, WriteOptions, file_digest, publish_under_lock, read_bounded, write_atomic};
use underleaf_store::paths::resolve_project_path;

use crate::contracts::{Actor, AgentError, RevisionExpectation, Source};

/// A document as read from disk.
pub struct Snapshot {
    pub document: UnderleafDocument,
    pub revision: String,
    pub file_digest: String,
}

pub struct Receipt {
    pub operation_id: String,
    pub request_hash: String,
    /// The request's hash without its expectedRevision: the same change resent against a later read.
    pub intent_hash: String,
    /// The `OperationResult` JSON, always an `ok: true` one.
    pub result: Value,
    pub recorded_at: String,
}

pub enum CommitOutcome {
    Committed(Receipt),
    Conflict { current_revision: String },
    OperationIdReused,
    Unknown,
}

pub struct CommitRequest<'a> {
    pub path: &'a str,
    pub expected: &'a RevisionExpectation,
    pub operation_id: &'a str,
    pub request_hash: &'a str,
    pub intent_hash: &'a str,
    pub document: &'a UnderleafDocument,
    pub actor: &'a Actor,
    pub applied: bool,
    pub summary: &'a str,
    /// The result an agent receives, before the write is known to have landed.
    pub prepared_result: &'a Value,
}

pub struct LocalRepository {
    root: PathBuf,
}

fn encode(value: &Value) -> Vec<u8> {
    let mut text = serde_json::to_string_pretty(value).unwrap_or_default();
    text.push('\n');
    text.into_bytes()
}

pub(crate) fn side_file(file: &Path, suffix: &str, operation_id: &str) -> PathBuf {
    let key = file_digest(operation_id.as_bytes());
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    file.with_file_name(format!(".{name}.{suffix}")).join(format!("{key}.json"))
}

/// Receipts and operation IDs kept per document: a retry after a lost answer comes within minutes, so a day's worth,
/// and at most this many, are enough (each write left files that were never removed: 500 after 60 writes).
const SIDE_FILES_KEPT: usize = 200;
const SIDE_FILE_AGE: std::time::Duration = std::time::Duration::from_secs(24 * 60 * 60);
const SIDE_FILE_YOUNGEST_PRUNED: std::time::Duration = std::time::Duration::from_secs(10 * 60);

/// Removes old receipts and operation IDs beside `file`: those over a day old, and past the newest
/// [`SIDE_FILES_KEPT`] those over ten minutes old.
pub(crate) fn prune_side_files(file: &Path) {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let now = std::time::SystemTime::now();
    for suffix in ["operations", "operation-identities"] {
        let Ok(entries) = fs::read_dir(file.with_file_name(format!(".{name}.{suffix}"))) else { continue };
        let mut files: Vec<(std::time::Duration, PathBuf)> = entries
            .filter_map(Result::ok)
            .filter(|e| e.file_type().is_ok_and(|t| t.is_file()) && e.file_name().to_string_lossy().ends_with(".json"))
            .filter_map(|e| Some((now.duration_since(e.metadata().ok()?.modified().ok()?).unwrap_or_default(), e.path())))
            .collect();
        files.sort_by_key(|(age, _)| *age);
        for (index, (age, path)) in files.iter().enumerate() {
            if *age > SIDE_FILE_AGE || (index >= SIDE_FILES_KEPT && *age > SIDE_FILE_YOUNGEST_PRUNED) {
                let _ = fs::remove_file(path);
            }
        }
    }
}

fn journal_path(file: &Path, operation_id: &str) -> PathBuf {
    side_file(file, "operations", operation_id)
}

pub(crate) fn read_json(file: &Path, max: u64) -> Result<Option<Value>, StoreError> {
    match read_bounded(file, max) {
        Ok(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(|_| StoreError::Storage("The stored record is not valid JSON.".into())),
        Err(StoreError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

pub(crate) fn write_replacing(file: &Path, value: &Value) -> Result<(), StoreError> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent)?;
    }
    write_atomic(file, &encode(value), &WriteOptions { overwrite: true, ..Default::default() })?;
    Ok(())
}

/// The JSON of a document file, with a message that names what is wrong with it.
/// Files kept beside a document are named after it (`.<name>.history`, `.<name>.operations`…) and a file name has
/// at most 255 bytes: a document whose name leaves no room for them can be read but not changed.
pub const MAX_NAME_BYTES: usize = 200;

pub fn long_name_problem(file: &Path) -> Result<(), AgentError> {
    let length = file.file_name().map(|n| n.to_string_lossy().len()).unwrap_or(0);
    if length > MAX_NAME_BYTES {
        return Err(AgentError::new("INVALID_INPUT", format!("This document's file name is {length} bytes long, and Underleaf keeps its history in files named after it, which must fit in 255 bytes. Rename the file to at most {MAX_NAME_BYTES} bytes to save changes.")));
    }
    Ok(())
}

pub fn parse_document_json(bytes: &[u8]) -> Result<Value, AgentError> {
    let invalid = |message: String| AgentError::new("DOCUMENT_INVALID", message);
    let text = std::str::from_utf8(bytes).map_err(|e| invalid(format!("The file is not UTF-8 text (byte {} is not).", e.valid_up_to())))?;
    // Some editors start UTF-8 files with a byte order mark; JSON has none, so it is skipped.
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let value: Value = serde_json::from_str(text).map_err(|e| {
        if e.to_string().contains("recursion limit") {
            invalid("The document is nested too deeply: blocks may be nested at most 100 levels.".into())
        } else {
            invalid(format!("The file is not valid JSON: {e}."))
        }
    })?;
    match value.get("version") {
        Some(Value::Number(n)) if n.as_u64() != Some(2) => return Err(invalid(format!("This document is version {n}; this Underleaf reads version 2."))),
        _ => {}
    }
    Ok(value)
}

impl LocalRepository {
    pub fn new(root: impl Into<PathBuf>) -> LocalRepository {
        LocalRepository { root: root.into() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn resolve(&self, path: &str, allow_missing: bool) -> Result<PathBuf, AgentError> {
        Ok(resolve_project_path(&self.root, path, allow_missing)?)
    }

    fn read_file(&self, file: &Path) -> Result<Option<Snapshot>, AgentError> {
        let bytes = match read_bounded(file, DEFAULT_FILE_LIMIT) {
            Ok(bytes) => bytes,
            Err(StoreError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e.into()),
        };
        const REPAIR: &str = "List its versions with underleaf_history list and put the last good one back with underleaf_history restore (snapshotId vN); no revision is needed for a damaged file, and the damaged bytes are kept beside it.";
        let value = parse_document_json(&bytes).map_err(|e| e.recovery(REPAIR))?;
        let document = UnderleafDocument::parse(value).map_err(|issue| AgentError::new("DOCUMENT_INVALID", format!("The file is not a valid Underleaf document: {issue}.")).details(json!({ "issues": [{ "message": issue }] })).recovery(REPAIR))?;
        let revision = document_revision(&document.content, &document.title, &document.publishing, &document.variables);
        Ok(Some(Snapshot { document, revision, file_digest: file_digest(&bytes) }))
    }

    /// The document at `path`, or `None` when there is no such file.
    pub fn read(&self, path: &str) -> Result<Option<Snapshot>, AgentError> {
        let file = match self.resolve(path, false) {
            Ok(file) => file,
            Err(e) if e.code == "TARGET_NOT_FOUND" => return Ok(None),
            Err(e) => return Err(e),
        };
        self.read_file(&file)
    }

    /// The document exactly as it was at this file digest (from version history), or `None`.
    pub fn read_revision(&self, path: &str, digest: &str) -> Option<UnderleafDocument> {
        let file = self.resolve(path, false).ok()?;
        let bytes = read_object(&file, digest)?;
        UnderleafDocument::parse(serde_json::from_slice(&bytes).ok()?).ok()
    }

    fn journal(&self, file: &Path, operation_id: &str) -> Result<Option<Value>, AgentError> {
        let damaged = || AgentError::new("STORAGE_UNAVAILABLE", "The document's operation journal is damaged. Preserve it before attempting recovery.");
        let Some(value) = read_json(&journal_path(file, operation_id), DEFAULT_FILE_LIMIT).map_err(|_| damaged())? else { return Ok(None) };
        let valid = value["version"] == 1 && value["beforeDigest"].is_string() && value["afterDigest"].is_string() && value["receipt"]["result"]["ok"] == true;
        if valid { Ok(Some(value)) } else { Err(damaged()) }
    }

    fn receipt_from(journal: &Value) -> Receipt {
        let receipt = &journal["receipt"];
        Receipt {
            operation_id: receipt["operationId"].as_str().unwrap_or_default().to_string(),
            request_hash: receipt["requestHash"].as_str().unwrap_or_default().to_string(),
            intent_hash: receipt["intentHash"].as_str().unwrap_or_default().to_string(),
            result: receipt["result"].clone(),
            recorded_at: receipt["recordedAt"].as_str().unwrap_or_default().to_string(),
        }
    }

    fn recover(&self, file: &Path, journal: &Value) -> Result<Option<Receipt>, AgentError> {
        if journal["receipt"]["result"]["writeKnown"] == true {
            return Ok(Some(Self::receipt_from(journal)));
        }
        let actual = file_digest(&read_bounded(file, DEFAULT_FILE_LIMIT)?);
        if journal["beforeDigest"].as_str() == Some(actual.as_str()) {
            return Ok(None);
        }
        if journal["afterDigest"].as_str() != Some(actual.as_str()) {
            return Err(AgentError::new("COMMIT_UNKNOWN", "The document changed while an operation was recovering. Read it and inspect the operation before retrying."));
        }
        let mut recovered = journal.clone();
        let result = recovered["receipt"]["result"].as_object_mut().ok_or_else(|| AgentError::new("STORAGE_UNAVAILABLE", "Invalid intended operation result."))?;
        result.insert("persisted".into(), true.into());
        result.insert("writeKnown".into(), true.into());
        result.insert("fileDigest".into(), actual.into());
        let operation_id = recovered["receipt"]["operationId"].as_str().unwrap_or_default().to_string();
        write_replacing(&journal_path(file, &operation_id), &recovered)?;
        Ok(Some(Self::receipt_from(&recovered)))
    }

    /// Version keys of the actual committed edit, even when a stale batch was rebased.
    pub fn mutation_versions(&self, path: &str, operation_id: &str) -> Option<(String,String)> {
        let file = self.resolve(path, false).ok()?;
        let journal = self.journal(&file, operation_id).ok()??;
        if journal["receipt"]["result"]["persisted"] != true { return None; }
        Some((journal["beforeDigest"].as_str()?.into(), journal["afterDigest"].as_str()?.into()))
    }

    pub fn find_mutation_receipt(&self, path: &str, operation_id: &str) -> Result<Option<Receipt>, AgentError> {
        let file = self.resolve(path, true)?;
        if !file.exists() {
            return Ok(None);
        }
        let _lock = FileLock::acquire(&file)?;
        match self.journal(&file, operation_id)? {
            Some(journal) => self.recover(&file, &journal),
            None => Ok(None),
        }
    }

    /// Binds one operation ID to one mutation family and request for a local target.
    fn bind_identity(&self, file: &Path, operation_id: &str, request_hash: &str) -> Result<bool, AgentError> {
        bind_identity(file, operation_id, "document", request_hash)
    }

    /// History is best effort: the write already committed, so a failure here never fails it, but the answer
    /// says so (see `commit_mutation`). Whether the version was recorded.
    fn record_version(&self, file: &Path, request: &CommitRequest, bytes: &[u8], previous: &[u8]) -> bool {
        let author = match request.actor.source {
            Source::Website => Author { kind: AuthorKind::Person, name: None },
            Source::Mcp => Author { kind: AuthorKind::Agent, name: Some("Agent (MCP)".into()) },
            _ => Author { kind: AuthorKind::Agent, name: Some("Agent (CLI)".into()) },
        };
        record_version(
            file,
            &RecordInput {
                bytes,
                author,
                summary: request.summary.to_string(),
                operation_id: Some(request.operation_id.to_string()),
                label: None,
                previous: Some(Previous { bytes: previous, file_digest: file_digest(previous) }),
                coalesce: false,
                now: None,
            },
        )
        .is_ok()
    }

    pub fn commit_mutation(&self, request: &CommitRequest) -> Result<CommitOutcome, AgentError> {
        let file = self.resolve(request.path, false)?;
        long_name_problem(&file)?;
        let _lock = FileLock::acquire(&file)?;
        let previous = self.journal(&file, request.operation_id)?;
        if previous.as_ref().is_some_and(|p| p["receipt"]["requestHash"].as_str() != Some(request.request_hash)) {
            return Ok(CommitOutcome::OperationIdReused);
        }
        if !self.bind_identity(&file, request.operation_id, request.request_hash)? {
            return Ok(CommitOutcome::OperationIdReused);
        }
        if let Some(previous) = &previous {
            if let Some(receipt) = self.recover(&file, previous)? {
                return Ok(CommitOutcome::Committed(receipt));
            }
        }
        let Some(current) = self.read_file(&file)? else { return Err(AgentError::new("TARGET_NOT_FOUND", "The local document no longer exists.")) };
        let expected = request.expected;
        if expected.file_digest.as_deref() != Some(current.file_digest.as_str()) || expected.revision.as_ref().is_some_and(|r| *r != current.revision) {
            return Ok(CommitOutcome::Conflict { current_revision: current.revision });
        }
        let bytes = request.document.to_file_bytes();
        let after = file_digest(&bytes);
        let mut prepared = request.prepared_result.clone();
        if let Some(map) = prepared.as_object_mut() {
            map.insert("fileDigest".into(), after.clone().into());
        }
        let intended = json!({
            "version": 1,
            "beforeDigest": current.file_digest,
            "afterDigest": after,
            "receipt": {
                "operationId": request.operation_id,
                "requestHash": request.request_hash,
                "intentHash": request.intent_hash,
                "recordedAt": iso(OffsetDateTime::now_utc()),
                "result": prepared,
            },
        });
        let journal_file = journal_path(&file, request.operation_id);
        write_replacing(&journal_file, &intended)?;
        let previous_bytes = if request.applied { Some(read_bounded(&file, DEFAULT_FILE_LIMIT)?) } else { None };
        match publish_under_lock(&file, &bytes, &WriteOptions { overwrite: false, expected_digest: Some(current.file_digest.clone()) }) {
            Ok(_) => {
                let mut committed = intended.clone();
                let mut result: Map<String, Value> = request.prepared_result.as_object().cloned().unwrap_or_default();
                result.insert("persisted".into(), true.into());
                result.insert("writeKnown".into(), true.into());
                result.insert("fileDigest".into(), after.into());
                committed["receipt"]["result"] = Value::Object(result);
                write_replacing(&journal_file, &committed).map_err(|_| AgentError::new("COMMIT_UNKNOWN", "The document was written, but its receipt could not be recorded."))?;
                prune_side_files(&file);
                let recorded = previous_bytes.is_none_or(|previous_bytes| self.record_version(&file, request, &bytes, &previous_bytes));
                let mut receipt = Self::receipt_from(&committed);
                if !recorded {
                    if let Some(list) = receipt.result.get_mut("diagnostics").and_then(Value::as_array_mut) {
                        list.push(crate::contracts::diagnostic(
                            "HISTORY_NOT_RECORDED",
                            "warning",
                            "The change was saved, but it could not be added to the document's version history (another program may be holding it). It will show up in history as a change made outside Underleaf.",
                            None,
                        ));
                    }
                }
                Ok(CommitOutcome::Committed(receipt))
            }
            Err(StoreError::StaleRevision(_)) => {
                // The guarded publish proved this write did not replace the document. Remove its pending
                // intent so recovery cannot mistake an unrelated later file state for an ambiguous commit.
                if let Err(e) = fs::remove_file(&journal_file) {
                    if e.kind() != std::io::ErrorKind::NotFound {
                        return Err(AgentError::new("STORAGE_UNAVAILABLE", "The stale write did not commit, but its recovery intent could not be cleared.").details(json!({ "operationId": request.operation_id })));
                    }
                }
                let latest = self.read_file(&file).ok().flatten().map_or_else(|| "unknown".to_string(), |s| s.revision);
                Ok(CommitOutcome::Conflict { current_revision: latest })
            }
            Err(error) => {
                // When the file still holds what was read, nothing was written (no permission, a
                // full disk, a name the system refuses): drop the intent and say what failed.
                let unchanged = read_bounded(&file, DEFAULT_FILE_LIMIT).is_ok_and(|bytes| file_digest(&bytes) == current.file_digest);
                if unchanged && fs::remove_file(&journal_file).is_ok() {
                    return Err(error.into());
                }
                // A durable intent exists. Retrying this operation ID can establish the outcome.
                Ok(CommitOutcome::Unknown)
            }
        }
    }
}

/// The request hash that binds an operation ID to a request.
pub fn request_hash(envelope: &Value) -> String {
    digest(envelope)
}

/// Binds one operation ID to one mutation family and request for a target file.
/// `false` means the ID is already bound to something else.
pub(crate) fn bind_identity(file: &Path, operation_id: &str, namespace: &str, request_hash: &str) -> Result<bool, AgentError> {
    let identity = side_file(file, "operation-identities", operation_id);
    let damaged = |_| AgentError::new("STORAGE_UNAVAILABLE", "The local operation identity record is damaged. Preserve it before retrying.");
    if let Some(current) = read_json(&identity, 4096).map_err(damaged)? {
        return Ok(current["namespace"] == namespace && current["requestHash"].as_str() == Some(request_hash));
    }
    write_replacing(&identity, &json!({ "namespace": namespace, "requestHash": request_hash }))
        .map_err(|_| AgentError::new("STORAGE_UNAVAILABLE", "The local operation ID could not be recorded safely."))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_receipts_are_pruned_and_recent_ones_kept() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("doc.underleaf");
        let receipts = dir.path().join(".doc.underleaf.operations");
        fs::create_dir_all(&receipts).unwrap();
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(2 * 24 * 60 * 60);
        for index in 0..300 {
            let path = receipts.join(format!("{index}.json"));
            fs::write(&path, "{}").unwrap();
            if index < 50 {
                fs::File::options().write(true).open(&path).unwrap().set_modified(old).unwrap();
            }
        }
        prune_side_files(&file);
        // The 50 day-old ones go; the 250 written just now stay (none is ten minutes old yet).
        assert_eq!(fs::read_dir(&receipts).unwrap().count(), 250);
    }
}

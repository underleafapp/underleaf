//! What the editor needs from disk: open a file, save its state without clobbering an outside change,
//! and notice when the file changed under it. The file stays the stored copy, edits are saved through here, and outside writes
//! (agents, git, other editors) are merged into what the editor shows.

pub mod versions;
pub mod library;
pub mod new_documents;
pub mod docx;
pub mod import;
pub mod merge;
mod omml;
pub mod telemetry;

use serde_json::{json, Value};
use time::OffsetDateTime;
use underleaf_document::{DocumentState, UnderleafDocument};
use underleaf_document::validate::validate_state;
use underleaf_service::contracts::AgentError;
use underleaf_service::repository::{LocalRepository, Snapshot};
use underleaf_store::history::{iso, record_version, Author, AuthorKind, RecordInput};
use underleaf_store::io::{file_digest, publish_under_lock, read_bounded, read_bounded_with_stamp, FileLock, FileStamp, WriteOptions};

fn differing_block_ids(current: &DocumentState, mine: &DocumentState) -> Vec<String> {
    let before: std::collections::HashMap<&str, &Value> = current
        .content
        .iter()
        .filter_map(|b| Some((b.get("id").and_then(Value::as_str)?, b)))
        .collect();
    let mut seen = std::collections::HashSet::new();
    let mut diff = Vec::new();
    for block in &mine.content {
        if let Some(id) = block.get("id").and_then(Value::as_str) {
            seen.insert(id);
            if before.get(id) != Some(&block) {
                diff.push(id.to_string());
            }
        }
    }
    for id in before.keys() {
        if !seen.contains(id) {
            diff.push((*id).to_string());
        }
    }
    if current.title != mine.title || current.publishing != mine.publishing || current.variables != mine.variables {
        diff.push("@settings".to_string());
    }
    diff
}

pub struct Opened {
    pub document: Value,
    pub file_digest: String,
}

pub struct Saved {
    pub file_digest: String,
    /// The merged document, when the file had changed meanwhile and the editor must take it.
    pub merged: Option<Value>,
    pub kept_editor_blocks: Vec<String>,
    /// False when the state already matched the file, so nothing was written.
    pub written: bool,
}

pub struct Editor {
    repository: LocalRepository,
}

/// The states this process last opened, saw or wrote, by file and digest. Editor saves fold into
/// one history version per editing session, so the version a second page (or a page that missed a
/// save) started from can be gone from history; without its base a save would overwrite the other
/// page's edits instead of merging with them.
static RECENT: std::sync::LazyLock<std::sync::Mutex<std::collections::VecDeque<(std::path::PathBuf, String, DocumentState)>>> =
    std::sync::LazyLock::new(Default::default);
const RECENT_LIMIT: usize = 24;

fn remember(file: &std::path::Path, digest: &str, state: DocumentState) {
    let Ok(mut recent) = RECENT.lock() else { return };
    if recent.iter().any(|(f, d, _)| f == file && d == digest) {
        return;
    }
    if recent.len() >= RECENT_LIMIT {
        recent.pop_front();
    }
    recent.push_back((file.to_path_buf(), digest.to_string(), state));
}

fn recalled(file: &std::path::Path, digest: &str) -> Option<DocumentState> {
    RECENT.lock().ok()?.iter().rev().find(|(f, d, _)| f == file && d == digest).map(|(_, _, state)| state.clone())
}

fn document_value(document: &UnderleafDocument) -> Value {
    let mut value = serde_json::to_value(document).unwrap_or(Value::Null);
    // Drawings an older engine saved as shapes only are rebuilt, so the page draws them.
    underleaf_document::drawing_shapes::compile_missing_drawings(&mut value);
    value
}

impl Editor {
    pub fn new(root: impl Into<std::path::PathBuf>) -> Editor {
        Editor { repository: LocalRepository::new(root) }
    }

    pub fn repository(&self) -> &LocalRepository {
        &self.repository
    }

    fn snapshot(&self, path: &str) -> Result<Snapshot, AgentError> {
        self.repository.read(path)?.ok_or_else(|| AgentError::new("TARGET_NOT_FOUND", "The local document does not exist."))
    }

    pub fn open(&self, path: &str) -> Result<Opened, AgentError> {
        let snapshot = self.snapshot(path)?;
        if let Ok(file) = self.repository.resolve(path, false) {
            remember(&file, &snapshot.file_digest, snapshot.document.state());
        }
        Ok(Opened { document: document_value(&snapshot.document), file_digest: snapshot.file_digest })
    }

    /// The file when it is no longer what the editor last saw or opened (`known_digest`), else nothing.
    pub fn changed_since(&self, path: &str, known_digest: &str) -> Result<Option<Opened>, AgentError> {
        Ok(self.changed_since_with_stamp(path, known_digest)?.map(|(opened, _)| opened))
    }

    /// Like `changed_since`, also returning the `FileStamp` captured from the open handle that was read.
    pub fn changed_since_with_stamp(&self, path: &str, known_digest: &str) -> Result<Option<(Opened, Option<FileStamp>)>, AgentError> {
        let file = self.repository.resolve(path, false)?;
        let Ok((bytes, stamp)) = read_bounded_with_stamp(&file, 256 * 1024 * 1024) else { return Ok(None) };
        let digest = file_digest(&bytes);
        if digest == known_digest {
            return Ok(None);
        }
        // A file mid-write or not valid JSON is not sent to the editor.
        let Ok(document) = serde_json::from_slice::<UnderleafDocument>(&bytes) else { return Ok(None) };
        let state = document.state();
        if validate_state(&state).is_err() {
            return Ok(None);
        }
        remember(&file, &digest, state);
        Ok(Some((Opened { document: document_value(&document), file_digest: digest }, stamp)))
    }

    /// Saves the editor's state. `base_digest` is the file digest the editor last synced; when the file
    /// has moved on, the editor's changes are merged into it by block instead of replacing it.
    pub fn save(&self, path: &str, state: &Value, base_digest: &str) -> Result<Saved, AgentError> {
        self.save_as(path, state, base_digest, None)
    }

    /// A save with its own line in the version history (`summary`, such as a restore), instead of being
    /// folded into the editing session's version.
    pub fn save_as(&self, path: &str, state: &Value, base_digest: &str, summary: Option<&str>) -> Result<Saved, AgentError> {
        let mine: DocumentState = serde_json::from_value(state.clone()).map_err(|e| AgentError::new("INVALID_INPUT", format!("The editor produced an invalid document: {e}")))?;
        validate_state(&mine).map_err(|m| AgentError::new("INVALID_INPUT", format!("The editor produced an invalid document: {m}")))?;
        // Resolved as for a new file, so a file deleted while open can be written back.
        let file = self.repository.resolve(path, true)?;
        underleaf_service::repository::long_name_problem(&file)?;
        let _lock = FileLock::acquire(&file).map_err(|e| AgentError::new("STORAGE_UNAVAILABLE", e.to_string()))?;
        if !file.exists() {
            // The file was deleted or moved while it was open: what the editor shows is the only
            // copy left, so it is written back where it was instead of being lost.
            return self.recreate(&file, mine);
        }
        let before = read_bounded(&file, 256 * 1024 * 1024).map_err(|e| match e {
            underleaf_store::StoreError::Io(io) if io.kind() == std::io::ErrorKind::NotFound => AgentError::new("TARGET_NOT_FOUND", "The local document does not exist."),
            other => AgentError::new("STORAGE_UNAVAILABLE", other.to_string()),
        })?;
        let current_digest = file_digest(&before);
        let current_doc: UnderleafDocument = serde_json::from_slice(&before).map_err(|e| AgentError::new("STORAGE_UNAVAILABLE", format!("The local document could not be read: {e}")))?;
        let current_state = current_doc.state();
        let (target, merged, kept) = if current_digest == base_digest {
            (mine, false, vec![])
        } else {
            match self.repository.read_revision(path, base_digest).map(|base| base.state()).or_else(|| recalled(&file, base_digest)) {
                Some(base) => {
                    let outcome = merge::merge(&base, &current_state, &mine);
                    (outcome.state, true, outcome.kept_editor_blocks)
                }
                // The version the editor started from is gone: the editor's state wins, but report every
                // block that differed from disk so the editor warns the user instead of silently overwriting.
                None => {
                    let kept = differing_block_ids(&current_state, &mine);
                    (mine, true, kept)
                }
            }
        };
        if target == current_state {
            return Ok(Saved { file_digest: current_digest, merged: merged.then(|| document_value(&current_doc)), kept_editor_blocks: kept, written: false });
        }
        let mut document = current_doc;
        document.content = target.content;
        document.title = target.title;
        document.publishing = target.publishing;
        document.variables = target.variables;
        document.updated_at = iso(OffsetDateTime::now_utc());
        let bytes = document.to_file_bytes();
        publish_under_lock(&file, &bytes, &WriteOptions { overwrite: false, expected_digest: Some(current_digest.clone()) })
            .map_err(|e| AgentError::new("STORAGE_UNAVAILABLE", format!("The file could not be written: {e}")))?;
        // Editor saves fold into one version per editing session.
        if let Err(error) = record_version(
            &file,
            &RecordInput {
                bytes: &bytes,
                author: Author { kind: AuthorKind::Person, name: Some("Editor".into()) },
                summary: summary.map(|s| s.chars().take(200).collect()).unwrap_or_else(|| "Edited in the editor".into()),
                operation_id: None,
                label: None,
                previous: Some(&before),
                coalesce: summary.is_none(),
                now: None,
            },
        ) {
            eprintln!("underleaf: could not record version history for {}: {error}", file.display());
        }
        let digest = file_digest(&bytes);
        remember(&file, &current_digest, current_state);
        remember(&file, &digest, document.state());
        Ok(Saved { file_digest: digest, merged: merged.then(|| document_value(&document)), kept_editor_blocks: kept, written: true })
    }

    fn recreate(&self, file: &std::path::Path, state: DocumentState) -> Result<Saved, AgentError> {
        let now = iso(OffsetDateTime::now_utc());
        let mut document = underleaf_document::state::create_blank_document(&state.title, &uuid::Uuid::new_v4().to_string(), &now);
        document.content = state.content;
        document.publishing = state.publishing;
        document.variables = state.variables;
        let bytes = document.to_file_bytes();
        publish_under_lock(file, &bytes, &WriteOptions::default()).map_err(|e| AgentError::new("STORAGE_UNAVAILABLE", format!("The file was gone and could not be written again: {e}")))?;
        let digest = file_digest(&bytes);
        remember(file, &digest, document.state());
        Ok(Saved { file_digest: digest, merged: None, kept_editor_blocks: vec![], written: true })
    }

    pub fn result_json(saved: &Saved) -> Value {
        json!({ "fileDigest": saved.file_digest, "merged": saved.merged, "keptEditorBlocks": saved.kept_editor_blocks, "written": saved.written })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(title: &str, content: Vec<Value>) -> DocumentState {
        DocumentState {
            title: title.into(),
            content,
            publishing: serde_json::Map::new(),
            variables: vec![],
        }
    }

    #[test]
    fn differing_block_ids_reports_modified_added_deleted_and_settings() {
        let on_disk = state("Old", vec![json!({"id":"a","type":"p"}), json!({"id":"b","type":"p"}), json!({"id":"deleted","type":"p"})]);
        let mine = state("New", vec![json!({"id":"a","type":"p"}), json!({"id":"b","type":"h1"}), json!({"id":"added","type":"p"})]);
        let mut diff = differing_block_ids(&on_disk, &mine);
        diff.sort();
        assert_eq!(diff, vec!["@settings", "added", "b", "deleted"]);
    }

    #[test]
    fn differing_block_ids_is_empty_when_identical() {
        let same = state("Same", vec![json!({"id":"a","type":"p"})]);
        assert!(differing_block_ids(&same, &same).is_empty());
    }
}

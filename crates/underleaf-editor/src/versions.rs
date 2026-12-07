//! The version list the editor's history panel shows, read from the file's own `.<name>.history/`
//! (the same history the CLI and MCP write). Matches `local-editor/history-routes.ts`.

use serde_json::{json, Value};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;
use underleaf_service::contracts::AgentError;
use underleaf_store::history::{list_versions, read_version, record_version, Author, AuthorKind, Entry, RecordInput};
use underleaf_store::io::read_bounded;

use crate::{document_value, Editor};

fn storage(e: impl std::fmt::Display) -> AgentError {
    AgentError::new("STORAGE_UNAVAILABLE", e.to_string())
}

/// The history panel's shape for a version: the cloud API's, with person mapped to user.
fn editor_version(entry: &Entry) -> Value {
    let created = OffsetDateTime::parse(&entry.created_at, &Rfc3339).map(|t| (t.unix_timestamp_nanos() / 1_000_000) as i64).unwrap_or(0);
    let kind = match entry.author.kind {
        AuthorKind::Person => "user",
        AuthorKind::Agent => "agent",
        AuthorKind::Unknown => "unknown",
    };
    let mut actor = json!({ "type": kind });
    if let Some(name) = &entry.author.name {
        actor["name"] = json!(name);
    }
    let mut out = json!({
        "version": entry.version,
        "createdAt": created,
        "actor": actor,
        "summary": entry.label.clone().unwrap_or_else(|| entry.summary.clone()),
        "fromVersion": entry.version,
        "versionCount": 1,
    });
    if let Some(label) = &entry.label {
        out["label"] = json!(label);
    }
    out
}

impl Editor {
    /// Versions newest first, a page of `limit` older than `before`.
    pub fn versions(&self, path: &str, before: Option<u64>, limit: usize) -> Result<Value, AgentError> {
        let file = self.repository().resolve(path, false)?;
        let all = list_versions(&file).map_err(storage)?;
        let limit = limit.clamp(1, 100);
        let page: Vec<&Entry> = all.iter().filter(|e| before.is_none_or(|b| e.version < b)).take(limit).collect();
        let more = page.last().is_some_and(|last| all.iter().any(|e| e.version < last.version));
        let mut out = json!({ "currentVersion": all.first().map_or(0, |e| e.version), "versions": page.iter().map(|e| editor_version(e)).collect::<Vec<_>>() });
        if more {
            out["nextCursor"] = json!(page.last().unwrap().version.to_string());
        }
        Ok(out)
    }

    /// One version with its document.
    pub fn version(&self, path: &str, version: u64) -> Result<Value, AgentError> {
        let file = self.repository().resolve(path, false)?;
        let (entry, _) = read_version(&file, version).map_err(|e| AgentError::new("TARGET_NOT_FOUND", e.to_string()))?;
        let document = self.repository().read_revision(path, &entry.object).ok_or_else(|| AgentError::new("TARGET_NOT_FOUND", format!("Version {version} could not be read.")))?;
        let mut out = editor_version(&entry);
        out["document"] = document_value(&document);
        Ok(out)
    }

    /// Compares a stored historical version against `current_content` using BLAKE3 node hashes.
    pub fn compare_version(
        &self,
        path: &str,
        version: u64,
        current_content: &[Value],
    ) -> Result<underleaf_document::diff::VersionChanges, AgentError> {
        let file = self.repository().resolve(path, false)?;
        let (entry, _) = read_version(&file, version).map_err(|e| AgentError::new("TARGET_NOT_FOUND", e.to_string()))?;
        let document = self.repository().read_revision(path, &entry.object).ok_or_else(|| AgentError::new("TARGET_NOT_FOUND", format!("Version {version} could not be read.")))?;
        Ok(underleaf_document::diff::compare_version_blocks(&document.content, current_content))
    }

    /// Records the file as it is now as a labelled version.
    pub fn checkpoint(&self, path: &str, label: &str) -> Result<(), AgentError> {
        let file = self.repository().resolve(path, false)?;
        let bytes = read_bounded(&file, 256 * 1024 * 1024).map_err(storage)?;
        let label = label.trim();
        let label = if label.is_empty() { "Checkpoint".to_string() } else { label.chars().take(200).collect() };
        record_version(
            &file,
            &RecordInput { bytes: &bytes, author: Author { kind: AuthorKind::Person, name: Some("Editor".into()) }, summary: label.clone(), operation_id: None, label: Some(label), previous: None, coalesce: false, now: None },
        )
        .map_err(storage)?;
        Ok(())
    }

    /// The Agent panel's saved conversations for the document, if any.
    pub fn chats(&self, path: &str) -> Result<Option<Value>, AgentError> {
        let file = self.repository().resolve(path, false)?;
        Ok(underleaf_store::chats::read_chats(&file))
    }

    /// The document's comments as the page reads them.
    pub fn comments(&self, path: &str) -> Result<Value, AgentError> {
        let file = self.repository().resolve(path, false)?;
        Ok(underleaf_store::comments::to_json(&underleaf_store::comments::read_comments(&file)))
    }

    /// Applies the page's comment changes (see `comments::apply_change`) to what is on disk and returns the result.
    pub fn change_comments(&self, path: &str, changes: &[Value]) -> Result<Value, AgentError> {
        use underleaf_store::comments::{apply_change, now_iso, update_comments};
        let file = self.repository().resolve(path, false)?;
        let now = now_iso();
        let (_, comments) = update_comments(&file, |comments| {
            for change in changes {
                apply_change(comments, change, &now)?;
            }
            Ok(())
        })
        .map_err(storage)?;
        Ok(underleaf_store::comments::to_json(&comments))
    }

    pub fn save_chats(&self, path: &str, chats: &Value) -> Result<(), AgentError> {
        let file = self.repository().resolve(path, false)?;
        underleaf_store::chats::write_chats(&file, chats).map_err(storage)
    }
}

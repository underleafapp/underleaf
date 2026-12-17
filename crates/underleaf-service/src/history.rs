//! Version history as agents use it: list, read, diff, name a checkpoint, undo and restore
//! (`packages/runtime-node/src/history/service.ts`). Every save is a version kept beside the file;
//! checkpoints are the older named list in `<file>.versions`. Restoring is an ordinary guarded write.

/// The reason an undo's version carries, before the version it went back to.
const UNDO_PREFIX: &str = "Undid back to version ";

use serde_json::{json, Map, Value};
use time::OffsetDateTime;
use underleaf_document::canonical::{digest, document_revision};
use underleaf_document::{DocumentState, UnderleafDocument};
use underleaf_store::history::{iso, list_versions, read_version, Entry};
use underleaf_store::io::{file_digest, read_bounded, write_atomic, FileLock, WriteOptions};

use crate::apply::OperationService;
use crate::changes::derive_document_changes;
use crate::contracts::{Actor, AgentError};
use crate::repository::{LocalRepository, Snapshot};

const CHECKPOINT_LIMIT: usize = 50;

fn invalid(message: &str) -> AgentError {
    AgentError::new("INVALID_INPUT", message)
}

/// `v12` names saved version 12; anything else names a checkpoint.
fn parse_version_id(id: &str) -> Option<u64> {
    let digits = id.strip_prefix('v')?;
    (!digits.is_empty() && digits.len() <= 15 && digits.bytes().all(|b| b.is_ascii_digit())).then(|| digits.parse().ok()).flatten()
}

fn revision_of(state: &DocumentState) -> String {
    document_revision(&state.content, &state.title, &state.publishing, &state.variables)
}

fn state_value(state: &DocumentState) -> Value {
    json!({ "content": state.content, "title": state.title, "publishing": state.publishing, "variables": state.variables })
}

pub struct History<'a> {
    repository: &'a LocalRepository,
}

struct Summary {
    value: Value,
    time_ms: i128,
    version: u64,
    id: String,
}

impl<'a> History<'a> {
    pub fn new(repository: &'a LocalRepository) -> History<'a> {
        History { repository }
    }

    fn capture(&self, path: &str) -> Result<Snapshot, AgentError> {
        self.repository.read(path)?.ok_or_else(|| AgentError::new("TARGET_NOT_FOUND", "The selected document could not be read."))
    }

    fn checkpoints(&self, path: &str) -> Result<Vec<Value>, AgentError> {
        let file = self.repository.resolve(path, false)?;
        let versions = file.with_file_name(format!("{}.versions", file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
        match read_bounded(&versions, 16 * 1024 * 1024) {
            Ok(bytes) => {
                let list: Vec<Value> = serde_json::from_slice(&bytes).map_err(|_| AgentError::new("STORAGE_UNAVAILABLE", "The history file could not be read."))?;
                Ok(list)
            }
            Err(underleaf_store::StoreError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
            Err(_) => Err(AgentError::new("STORAGE_UNAVAILABLE", "The history file could not be read.")),
        }
    }

    fn checkpoint_state(snapshot: &Value) -> Option<DocumentState> {
        serde_json::from_value(snapshot.get("data")?.clone()).ok()
    }

    fn checkpoint_summary(&self, snapshot: &Value, path: &str) -> Summary {
        let timestamp = snapshot["timestamp"].as_f64().unwrap_or(0.0) as i128;
        let revision = Self::checkpoint_state(snapshot).map(|s| revision_of(&s));
        let mut map = Map::new();
        let id = snapshot["id"].as_str().unwrap_or_default().to_string();
        map.insert("snapshotId".into(), json!(id));
        map.insert("kind".into(), json!("checkpoint"));
        map.insert("target".into(), json!({ "kind": "local", "path": path }));
        if let Some(revision) = revision {
            map.insert("revision".into(), json!(revision));
        }
        map.insert("createdAt".into(), json!(iso(OffsetDateTime::from_unix_timestamp_nanos(timestamp * 1_000_000).unwrap_or(OffsetDateTime::UNIX_EPOCH))));
        if let Some(label) = snapshot["label"].as_str().filter(|l| !l.is_empty()) {
            map.insert("reason".into(), json!(label));
        }
        if let Some(actor) = snapshot.get("actor").filter(|a| !a.is_null()) {
            map.insert("actor".into(), actor.clone());
        }
        Summary { value: Value::Object(map), time_ms: timestamp, version: 0, id }
    }

    fn local_summary(&self, entry: &Entry, path: &str, current_digest: Option<&str>) -> Summary {
        let mut map = Map::new();
        let id = format!("v{}", entry.version);
        map.insert("snapshotId".into(), json!(id));
        map.insert("kind".into(), json!("version"));
        map.insert("version".into(), json!(entry.version));
        map.insert("target".into(), json!({ "kind": "local", "path": path }));
        map.insert("createdAt".into(), json!(entry.created_at));
        map.insert("reason".into(), json!(entry.label.clone().unwrap_or_else(|| entry.summary.clone())));
        map.insert("author".into(), serde_json::to_value(&entry.author).unwrap_or(Value::Null));
        map.insert("versionCount".into(), json!(1));
        if current_digest == Some(entry.file_digest.as_str()) {
            map.insert("current".into(), json!(true));
        }
        let time_ms = OffsetDateTime::parse(&entry.created_at, &time::format_description::well_known::Rfc3339).map(|t| t.unix_timestamp_nanos() / 1_000_000).unwrap_or(0);
        Summary { value: Value::Object(map), time_ms, version: entry.version, id }
    }

    /// Every item, newest first, with checkpoints placed in time order.
    fn all(&self, path: &str) -> Result<Vec<Summary>, AgentError> {
        let file = self.repository.resolve(path, false)?;
        let current = read_bounded(&file, 256 * 1024 * 1024).ok().map(|b| file_digest(&b));
        let mut items: Vec<Summary> = list_versions(&file).map_err(AgentError::from)?.iter().map(|e| self.local_summary(e, path, current.as_deref())).collect();
        items.extend(self.checkpoints(path)?.iter().map(|c| self.checkpoint_summary(c, path)));
        items.sort_by(|a, b| b.time_ms.cmp(&a.time_ms).then(b.version.cmp(&a.version)).then(a.id.cmp(&b.id)));
        Ok(items)
    }

    pub fn list(&self, path: &str, cursor: Option<&str>, limit: u64) -> Result<Value, AgentError> {
        if !(1..=100).contains(&limit) {
            return Err(invalid("Choose a history page size from 1 to 100."));
        }
        let all = self.all(path)?;
        let start = match cursor {
            Some(cursor) => all.iter().position(|s| s.id == cursor).map(|i| i + 1).ok_or_else(|| invalid("The history cursor no longer exists. Restart the list."))?,
            None => 0,
        };
        let items: Vec<&Summary> = all.iter().skip(start).take(limit as usize).collect();
        let next = (start + items.len() < all.len() && !items.is_empty()).then(|| items[items.len() - 1].id.clone());
        let mut result = Map::new();
        result.insert("snapshots".into(), Value::Array(items.iter().map(|s| s.value.clone()).collect()));
        result.insert("truncated".into(), json!(next.is_some()));
        if let Some(next) = next {
            result.insert("nextCursor".into(), json!(next));
        }
        Ok(Value::Object(result))
    }

    /// The snapshot's summary and the whole document it holds.
    fn read_full(&self, path: &str, snapshot_id: &str) -> Result<(Value, UnderleafDocument), AgentError> {
        let file = self.repository.resolve(path, false)?;
        if let Some(version) = parse_version_id(snapshot_id) {
            let (entry, bytes) = read_version(&file, version).map_err(|e| AgentError::new("TARGET_NOT_FOUND", e.to_string()))?;
            let value: Value = serde_json::from_slice(&bytes).map_err(|_| AgentError::new("STORAGE_UNAVAILABLE", "The stored version is damaged."))?;
            let document = UnderleafDocument::parse(value).map_err(|m| AgentError::new("DOCUMENT_INVALID", m))?;
            let mut summary = self.local_summary(&entry, path, None).value;
            summary["revision"] = json!(revision_of(&document.state()));
            return Ok((summary, document));
        }
        let checkpoint = self.checkpoints(path)?.into_iter().find(|c| c["id"].as_str() == Some(snapshot_id)).ok_or_else(|| AgentError::new("TARGET_NOT_FOUND", "The selected history snapshot does not exist."))?;
        let current = self.capture(path)?;
        let state = Self::checkpoint_state(&checkpoint).ok_or_else(|| AgentError::new("STORAGE_UNAVAILABLE", "The stored checkpoint is damaged."))?;
        let mut document = current.document.clone();
        document.content = state.content;
        document.title = state.title;
        document.publishing = state.publishing;
        document.variables = state.variables;
        Ok((self.checkpoint_summary(&checkpoint, path).value, document))
    }

    pub fn read(&self, path: &str, snapshot_id: &str, offset: u64, limit: u64, max_bytes: u64) -> Result<Value, AgentError> {
        if !(1..=100).contains(&limit) || !(1024..=2_000_000).contains(&max_bytes) {
            return Err(invalid("Choose valid history page and byte limits."));
        }
        let (snapshot, document) = self.read_full(path, snapshot_id)?;
        let revision = snapshot["revision"].as_str().map(String::from).unwrap_or_else(|| revision_of(&document.state()));
        let total = document.content.len() as u64;
        let build = |content: &[Value]| -> Value {
            let end = offset + content.len() as u64;
            let mut map = Map::new();
            map.insert("snapshot".into(), snapshot.clone());
            map.insert("documentId".into(), json!(document.id));
            map.insert("revision".into(), json!(revision));
            map.insert("title".into(), json!(document.title));
            map.insert("publishing".into(), Value::Object(document.publishing.clone()));
            map.insert("variables".into(), json!(document.variables));
            map.insert("content".into(), Value::Array(content.to_vec()));
            map.insert("offset".into(), json!(offset));
            map.insert("total".into(), json!(total));
            map.insert("truncated".into(), json!(end < total));
            if end < total {
                map.insert("nextOffset".into(), json!(end));
            }
            Value::Object(map)
        };
        let mut content: Vec<Value> = Vec::new();
        for node in document.content.iter().skip(offset as usize).take(limit as usize) {
            content.push(node.clone());
            if build(&content).to_string().len() as u64 > max_bytes {
                content.pop();
                break;
            }
        }
        if build(&content).to_string().len() as u64 > max_bytes {
            return Err(invalid("Increase the history byte limit to read this snapshot's metadata."));
        }
        if content.is_empty() && offset < total {
            return Err(invalid("This history item exceeds the byte limit. Increase maxBytes to read it."));
        }
        Ok(build(&content))
    }

    pub fn diff(&self, path: &str, from: &str, to: Option<&str>) -> Result<Value, AgentError> {
        let (_, before) = self.read_full(path, from)?;
        let after = match to {
            Some(id) => self.read_full(path, id)?.1,
            None => self.capture(path)?.document,
        };
        let changes = derive_document_changes(&before.state(), &after.state());
        Ok(json!({ "changes": changes.to_json(), "fromRevision": revision_of(&before.state()), "toRevision": revision_of(&after.state()) }))
    }

    /// Names the current state as a checkpoint.
    pub fn create(&self, path: &str, expected: &Value, operation_id: &str, reason: Option<&str>, actor: &Actor) -> Result<Value, AgentError> {
        let id = format!("agent-{}", &digest(&Value::String(operation_id.into()))[..40]);
        let captured = self.capture(path)?;
        let request_hash = digest(&json!({ "documentId": captured.document.id, "expectedRevision": expected, "reason": reason.unwrap_or("") }));
        let existing = |list: &[Value]| list.iter().find(|c| c["id"].as_str() == Some(&id)).cloned();
        if let Some(found) = existing(&self.checkpoints(path)?) {
            if found["requestHash"].as_str().is_some_and(|h| h != request_hash) {
                return Err(AgentError::new("OPERATION_ID_REUSED", "This snapshot operation ID was used with different arguments."));
            }
            return Ok(self.checkpoint_summary(&found, path).value);
        }
        let file = self.repository.resolve(path, false)?;
        let _lock = FileLock::acquire(&file).map_err(AgentError::from)?;
        let current = self.capture(path)?;
        // Either name of what the agent read will do: the fileDigest, or the revision that read and apply return.
        let digest_matches = expected.get("fileDigest").and_then(Value::as_str) == Some(current.file_digest.as_str());
        let revision_matches = expected.get("revision").and_then(Value::as_str) == Some(revision_of(&current.document.state()).as_str());
        if !digest_matches && !revision_matches {
            return Err(AgentError::new("STALE_REVISION", "The document changed before this snapshot was requested.").recovery("Read the document again and pass its fileDigest or revision."));
        }
        let mut list = self.checkpoints(path)?;
        if let Some(found) = existing(&list) {
            return Ok(self.checkpoint_summary(&found, path).value);
        }
        let mut snapshot = Map::new();
        snapshot.insert("id".into(), json!(id));
        snapshot.insert("draftId".into(), json!(path));
        snapshot.insert("timestamp".into(), json!((OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000) as u64));
        snapshot.insert("data".into(), state_value(&current.document.state()));
        if let Some(reason) = reason {
            snapshot.insert("label".into(), json!(reason));
        }
        snapshot.insert("requestHash".into(), json!(request_hash));
        snapshot.insert("actor".into(), json!({ "source": actor.source.name() }));
        let snapshot = Value::Object(snapshot);
        list.insert(0, snapshot.clone());
        list.truncate(CHECKPOINT_LIMIT);
        let versions = file.with_file_name(format!("{}.versions", file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
        let bytes = serde_json::to_vec_pretty(&list).map_err(|e| AgentError::new("STORAGE_UNAVAILABLE", e.to_string()))?;
        write_atomic(&versions, &bytes, &WriteOptions { overwrite: true, ..Default::default() }).map_err(AgentError::from)?;
        Ok(self.checkpoint_summary(&snapshot, path).value)
    }

    pub fn restore(&self, path: &str, snapshot_id: &str, expected: &Value, operation_id: &str, actor: &Actor) -> Result<Value, AgentError> {
        self.restore_as(path, snapshot_id, expected, operation_id, actor, false)
    }

    /// A restore; `undo` marks it as an undo's, which a following undo walks back past (a plain restore
    /// is itself a step an undo takes back).
    fn restore_as(&self, path: &str, snapshot_id: &str, expected: &Value, operation_id: &str, actor: &Actor, undo: bool) -> Result<Value, AgentError> {
        // A damaged file has no revision to name: restoring a version is how it is repaired.
        if let Err(error) = self.repository.read(path)
            && error.code == "DOCUMENT_INVALID"
            && let Some(version) = parse_version_id(snapshot_id)
        {
            return self.recover(path, version, &error);
        }
        let (snapshot, document) = self.read_full(path, snapshot_id)?;
        let reason = if undo && snapshot["kind"] == "version" {
            format!("{UNDO_PREFIX}{}", snapshot["version"])
        } else if snapshot["kind"] == "version" {
            format!("Restored version {}", snapshot["version"])
        } else {
            match snapshot["reason"].as_str() {
                Some(r) => format!("Restored checkpoint \"{}\"", r.chars().take(120).collect::<String>()),
                None => "Restored checkpoint".to_string(),
            }
        };
        let envelope = json!({
            "apiVersion": 1,
            "operationId": operation_id,
            "target": { "kind": "local", "path": path },
            "expectedRevision": expected,
            "reason": reason,
            "operations": [{ "name": "replaceDocumentState", "args": { "state": state_value(&document.state()) } }],
        });
        Ok(OperationService::new(self.repository).apply(&envelope, actor))
    }

    /// Puts version `version` back over a file that no longer reads, keeping the damaged bytes beside it
    /// as `<name>.damaged-<time>`, so nothing is lost.
    fn recover(&self, path: &str, version: u64, damage: &AgentError) -> Result<Value, AgentError> {
        let file = self.repository.resolve(path, false)?;
        let (_, bytes) = read_version(&file, version).map_err(|e| AgentError::new("TARGET_NOT_FOUND", e.to_string()))?;
        let value: Value = serde_json::from_slice(&bytes).map_err(|_| AgentError::new("STORAGE_UNAVAILABLE", "The stored version is damaged."))?;
        let document = UnderleafDocument::parse(value).map_err(|m| AgentError::new("DOCUMENT_INVALID", m))?;
        let _lock = FileLock::acquire(&file).map_err(AgentError::from)?;
        let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let kept = file.with_file_name(format!("{name}.damaged-{}", OffsetDateTime::now_utc().unix_timestamp()));
        std::fs::copy(&file, &kept).map_err(|e| AgentError::new("STORAGE_UNAVAILABLE", format!("Could not keep the damaged file: {e}")))?;
        underleaf_store::io::publish_under_lock(&file, &bytes, &WriteOptions { overwrite: true, ..Default::default() }).map_err(AgentError::from)?;
        let digest = file_digest(&bytes);
        Ok(json!({
            "ok": true,
            "applied": true,
            "recovered": true,
            "message": format!("The file did not read ({}); version {version} was put back and the damaged file kept as {}.", damage.message, kept.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()),
            "target": { "kind": "local", "path": path },
            "revision": revision_of(&document.state()),
            "expectedRevision": { "fileDigest": digest },
        }))
    }

    /// Undo goes back one version from the current one. A restore is a version like any other, so undoing
    /// right after one goes back to what was there before it; undoing again after an undo keeps walking back.
    pub fn undo(&self, path: &str, expected: &Value, steps: u64, operation_id: &str, actor: &Actor) -> Result<Value, AgentError> {
        if !(1..=50).contains(&steps) {
            return Err(invalid("Undo between 1 and 50 steps."));
        }
        let versions: Vec<Summary> = self.all(path)?.into_iter().filter(|s| s.value["kind"] == "version").collect();
        let current_first = versions.first().is_some_and(|s| s.value["current"] == true);
        let mut earlier: Vec<&Summary> = if current_first { versions.iter().skip(1).collect() } else { versions.iter().collect() };
        // Undoing again after an undo keeps walking back instead of redoing.
        if current_first {
            let reason = versions[0].value["reason"].as_str().unwrap_or_default();
            if let Some(number) = reason.strip_prefix(UNDO_PREFIX).filter(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())).and_then(|n| n.parse::<u64>().ok()) {
                earlier.retain(|s| s.version < number);
            }
        }
        let chosen = earlier.get(steps as usize - 1).ok_or_else(|| {
            AgentError::new("TARGET_NOT_FOUND", if earlier.is_empty() { "There is no earlier version to go back to.".to_string() } else { format!("Only {} earlier version(s) exist.", earlier.len()) })
        })?;
        let mut result = self.restore_as(path, &chosen.id, expected, operation_id, actor, true)?;
        if result["ok"] == true {
            result["restoredSnapshotId"] = json!(chosen.id);
        }
        Ok(result)
    }
}

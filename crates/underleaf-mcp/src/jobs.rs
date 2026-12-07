//! Render jobs and the artifacts they produce, kept in the per-user state folder so a job can be
//! read after the call that started it (`FileJobStore`). Renders run in-process and finish before the
//! call returns, so a job is already `succeeded` when an agent first sees it.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use time::OffsetDateTime;
use underleaf_document::canonical::digest_bytes;
use underleaf_service::contracts::AgentError;
use underleaf_store::history::iso;
use underleaf_store::io::{read_bounded, write_atomic, WriteOptions};
use uuid::Uuid;

const MAX_ARTIFACT_BYTES: u64 = 256 * 1024 * 1024;

/// `UNDERLEAF_CONFIG_DIR`, else `~/.config/underleaf`.
pub fn state_directory() -> PathBuf {
    if let Some(dir) = std::env::var_os("UNDERLEAF_CONFIG_DIR") {
        return dir.into();
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    home.join(".config").join("underleaf")
}

pub struct Jobs {
    directory: PathBuf,
}

fn handle(id: &str) -> Result<&str, AgentError> {
    if !id.is_empty() && id.len() <= 128 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        Ok(id)
    } else {
        Err(AgentError::new("INVALID_INPUT", "Invalid job or artifact handle."))
    }
}

fn storage(message: &str) -> AgentError {
    AgentError::new("STORAGE_UNAVAILABLE", message)
}

pub struct Artifact {
    pub file_name: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
}

impl Jobs {
    pub fn new(directory: impl Into<PathBuf>) -> Jobs {
        Jobs { directory: directory.into() }
    }

    fn job_file(&self, id: &str) -> PathBuf {
        self.directory.join("jobs").join(format!("{id}.json"))
    }

    fn artifact_files(&self, id: &str) -> (PathBuf, PathBuf) {
        (self.directory.join("artifacts").join(format!("{id}.bin")), self.directory.join("artifacts").join(format!("{id}.json")))
    }

    fn write(&self, file: &Path, bytes: &[u8]) -> Result<(), AgentError> {
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent).map_err(|_| storage("The private jobs directory could not be initialized."))?;
        }
        write_atomic(file, bytes, &WriteOptions { overwrite: true, ..Default::default() }).map(|_| ()).map_err(|_| storage("The generated artifact could not be saved."))
    }

    /// Stores a finished render and returns its job status.
    pub fn finish(&self, artifact: Artifact, diagnostics: Vec<Value>, provenance: Value) -> Result<Value, AgentError> {
        if artifact.bytes.len() as u64 > MAX_ARTIFACT_BYTES {
            return Err(AgentError::new("INVALID_INPUT", "The generated artifact exceeds the 256 MiB limit."));
        }
        let artifact_id = Uuid::new_v4().to_string();
        let sha256 = digest_bytes(&artifact.bytes);
        let metadata = json!({ "id": artifact_id, "name": artifact.file_name, "mimeType": artifact.mime_type, "byteLength": artifact.bytes.len(), "sha256": sha256 });
        let (binary, meta_file) = self.artifact_files(&artifact_id);
        self.write(&binary, &artifact.bytes)?;
        self.write(&meta_file, metadata.to_string().as_bytes())?;
        let now = iso(OffsetDateTime::now_utc());
        let job_id = Uuid::new_v4().to_string();
        let status = json!({
            "jobId": job_id,
            "status": "succeeded",
            "diagnostics": diagnostics,
            "artifacts": [metadata],
            "createdAt": now,
            "updatedAt": now,
            "canCancel": false,
            "provenance": provenance,
        });
        self.write(&self.job_file(&job_id), status.to_string().as_bytes())?;
        Ok(status)
    }

    pub fn status(&self, id: &str) -> Result<Value, AgentError> {
        let id = handle(id)?;
        match read_bounded(&self.job_file(id), 1_000_000) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| storage("The requested job could not be read.")),
            Err(underleaf_store::StoreError::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => Err(AgentError::new("TARGET_NOT_FOUND", "The requested job could not be read.")),
            Err(_) => Err(storage("The requested job could not be read.")),
        }
    }

    /// Jobs finish before they are returned, so waiting is reading.
    pub fn wait(&self, id: &str) -> Result<Value, AgentError> {
        self.status(id)
    }

    /// A finished job cannot be cancelled; its status comes back unchanged.
    pub fn cancel(&self, id: &str) -> Result<Value, AgentError> {
        self.status(id)
    }

    pub fn artifact(&self, id: &str) -> Result<(Value, Vec<u8>), AgentError> {
        let id = handle(id)?;
        let (binary, meta_file) = self.artifact_files(id);
        let missing = |e: underleaf_store::StoreError| match e {
            underleaf_store::StoreError::Io(io) if io.kind() == std::io::ErrorKind::NotFound => AgentError::new("TARGET_NOT_FOUND", "The requested artifact could not be found."),
            _ => storage("The requested artifact could not be read."),
        };
        let metadata: Value = serde_json::from_slice(&read_bounded(&meta_file, 64 * 1024).map_err(missing)?).map_err(|_| storage("The stored artifact metadata is invalid."))?;
        let bytes = read_bounded(&binary, MAX_ARTIFACT_BYTES).map_err(missing)?;
        if metadata["sha256"].as_str() != Some(digest_bytes(&bytes).as_str()) || metadata["byteLength"].as_u64() != Some(bytes.len() as u64) {
            return Err(storage("The stored artifact is damaged."));
        }
        Ok((metadata, bytes))
    }

    pub fn artifact_path(&self, id: &str) -> PathBuf {
        self.artifact_files(id).0
    }
}

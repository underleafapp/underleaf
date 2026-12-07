//! The open document, in Rust: the page opens a file, saves its state and hears about outside changes
//! through these commands, replacing the local server's live session (`/api/live/sessions`) and the
//! Yjs room. The file stays the stored copy; saves go through `underleaf-editor`, which merges an
//! outside change (an agent, git, another editor) by block instead of overwriting it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use rustc_hash::FxHashMap;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, State};
use underleaf_document::delta::{BlockPatch, DeltaDocument, DocumentDelta};
use underleaf_document::diff::VersionChanges;
use underleaf_document::state::Variable;
use underleaf_editor::Editor;
use underleaf_markdown::parse::{parse_underleaf_markdown, ParseContext};

/// Directory events arrive in bursts (a write, a rename); the file is read once after they settle.
const SETTLE: Duration = Duration::from_millis(200);
/// Watchers miss events on some platforms, so the file is also checked on this interval.
const POLL: Duration = Duration::from_millis(1000);

struct Watch {
    /// The digest the page last saved or was last sent.
    known: Arc<Mutex<String>>,
    stop: std::sync::mpsc::Sender<()>,
    _watcher: Option<RecommendedWatcher>,
}

#[derive(Default)]
pub struct Sessions {
    watches: Mutex<HashMap<String, Watch>>,
    live: parking_lot::Mutex<FxHashMap<String, Arc<parking_lot::Mutex<DeltaDocument>>>>,
}

impl Sessions {
    fn live_doc(&self, path: &str) -> Arc<parking_lot::Mutex<DeltaDocument>> {
        self.live
            .lock()
            .entry(path.to_string())
            .or_insert_with(|| Arc::new(parking_lot::Mutex::new(DeltaDocument::default())))
            .clone()
    }

    /// The files open in an editor right now.
    pub fn open_paths(&self) -> Vec<PathBuf> {
        self.watches.lock().map(|w| w.keys().map(PathBuf::from).collect()).unwrap_or_default()
    }

    pub fn is_open(&self, file: &Path) -> bool {
        self.watches.lock().map(|w| w.contains_key(&file.to_string_lossy().into_owned())).unwrap_or(false)
    }

    /// Stops watching a file (it is being deleted).
    pub fn close_path(&self, file: &Path) {
        let key = file.to_string_lossy().into_owned();
        if let Ok(mut watches) = self.watches.lock() {
            if let Some(watch) = watches.remove(&key) {
                let _ = watch.stop.send(());
            }
        }
        self.live.lock().remove(&key);
    }
}

fn split(path: &str) -> Result<(PathBuf, String), String> {
    let file = Path::new(path);
    let name = file.file_name().and_then(|n| n.to_str()).ok_or("The document path has no file name.")?.to_string();
    let directory = file.parent().filter(|p| !p.as_os_str().is_empty()).map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
    Ok((directory, name))
}

fn editor_for(path: &str) -> Result<(Editor, String), String> {
    let (directory, name) = split(path)?;
    Ok((Editor::new(directory), name))
}

fn error(e: underleaf_service::contracts::AgentError) -> String {
    e.message
}

#[tauri::command]
pub async fn editor_open(app: AppHandle, sessions: State<'_, Sessions>, path: String) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let opened = tauri::async_runtime::spawn_blocking(move || editor.open(&name).map_err(error)).await.map_err(|e| e.to_string())??;
    let known = Arc::new(Mutex::new(opened.file_digest.clone()));
    let (stop, stopped) = channel::<()>();
    let (events, changes) = channel::<()>();
    let (directory, name) = split(&path)?;
    let mut watcher = notify::recommended_watcher({
        let name = name.clone();
        let comments_name = format!(".{name}.comments.json");
        move |event: notify::Result<notify::Event>| {
            if let Ok(event) = event {
                if event.paths.iter().any(|p| p.file_name().is_some_and(|n| n.to_string_lossy() == name || n.to_string_lossy() == comments_name)) {
                    let _ = events.send(());
                }
            }
        }
    })
    .ok();
    if let Some(watcher) = watcher.as_mut() {
        // The directory is watched: an atomic save replaces the file, which a watch on the file would lose.
        let _ = watcher.watch(&directory, RecursiveMode::NonRecursive);
    }
    let thread_known = known.clone();
    let thread_path = path.clone();
    std::thread::spawn(move || {
        let editor = Editor::new(directory);
        let mut known_comments = editor.comments(&name).ok();
        loop {
            // Wait for an event, or poll when none comes; stop when the session closes.
            let triggered = match changes.recv_timeout(POLL) {
                Ok(()) => {
                    while changes.recv_timeout(SETTLE).is_ok() {}
                    true
                }
                Err(RecvTimeoutError::Timeout) => false,
                Err(RecvTimeoutError::Disconnected) => true,
            };
            if !matches!(stopped.try_recv(), Err(std::sync::mpsc::TryRecvError::Empty)) {
                return;
            }
            let _ = triggered;
            // Comments an agent added, answered or resolved show up beside the page.
            if let Ok(comments) = editor.comments(&name) {
                if known_comments.as_ref() != Some(&comments) {
                    known_comments = Some(comments.clone());
                    let _ = app.emit("editor-comments-changed", json!({ "path": thread_path, "comments": comments }));
                }
            }
            let digest = thread_known.lock().map(|d| d.clone()).unwrap_or_default();
            if let Ok(Some(changed)) = editor.changed_since(&name, &digest) {
                if let Ok(mut known) = thread_known.lock() {
                    *known = changed.file_digest.clone();
                }
                let _ = app.emit("editor-changed", json!({ "path": thread_path, "document": changed.document, "fileDigest": changed.file_digest }));
            }
        }
    });
    let mut watches = sessions.watches.lock().map_err(|e| e.to_string())?;
    if let Some(old) = watches.insert(path, Watch { known, stop, _watcher: watcher }) {
        let _ = old.stop.send(());
    }
    Ok(json!({ "document": opened.document, "fileDigest": opened.file_digest }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDeltaRequest {
    #[serde(default)]
    pub reset: bool,
    pub order: Option<Vec<String>>,
    #[serde(default)]
    pub updated: Vec<BlockPatch>,
    pub title: Option<String>,
    pub publishing: Option<Map<String, Value>>,
    pub variables: Option<Vec<Variable>>,
}

fn sync_live_after_save(live: &mut DeltaDocument, saved: &underleaf_editor::Saved, fallback: Option<&Value>) {
    if let Some(merged) = saved.merged.as_ref() {
        live.replace_from_value(json!({
            "title": merged["title"],
            "content": merged["content"],
            "publishing": merged["publishing"],
            "variables": merged["variables"],
        }));
    } else if let Some(state) = fallback {
        live.replace_from_value(state.clone());
    }
}

#[tauri::command]
pub async fn editor_save(sessions: State<'_, Sessions>, path: String, state: Value, base_digest: String) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let live_slot = sessions.live_doc(&path);
    let saved = tauri::async_runtime::spawn_blocking(move || {
        let saved = editor.save(&name, &state, &base_digest).map_err(error)?;
        sync_live_after_save(&mut live_slot.lock(), &saved, Some(&state));
        Ok::<_, String>(saved)
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Some(watch) = sessions.watches.lock().map_err(|e| e.to_string())?.get(&path) {
        // What was just written is not an outside change.
        if let Ok(mut known) = watch.known.lock() {
            *known = saved.file_digest.clone();
        }
    }
    Ok(Editor::result_json(&saved))
}

#[tauri::command]
pub async fn editor_save_delta(
    sessions: State<'_, Sessions>,
    path: String,
    delta: SaveDeltaRequest,
    base_digest: String,
) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let live_slot = sessions.live_doc(&path);
    let saved = tauri::async_runtime::spawn_blocking(move || {
        let mut live = live_slot.lock();
        live.apply_delta(DocumentDelta {
            reset: delta.reset,
            order: delta.order,
            updated: delta.updated,
            title: delta.title,
            publishing: delta.publishing,
            variables: delta.variables,
        })
        .map_err(|e| e.to_string())?;
        match editor.save(&name, &live.value, &base_digest) {
            Ok(saved) => {
                sync_live_after_save(&mut live, &saved, None);
                Ok(saved)
            }
            Err(err) => {
                live.initialized = false;
                Err(error(err))
            }
        }
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Some(watch) = sessions.watches.lock().map_err(|e| e.to_string())?.get(&path) {
        if let Ok(mut known) = watch.known.lock() {
            *known = saved.file_digest.clone();
        }
    }
    Ok(Editor::result_json(&saved))
}

#[tauri::command]
pub fn editor_close(sessions: State<'_, Sessions>, path: String) {
    if let Ok(mut watches) = sessions.watches.lock() {
        if let Some(watch) = watches.remove(&path) {
            let _ = watch.stop.send(());
        }
    }
    sessions.live.lock().remove(&path);
}

/// The version list for the history panel: a page of `limit` versions older than `before`.
#[tauri::command]
pub async fn editor_versions(path: String, before: Option<String>, limit: Option<usize>) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let before = before.and_then(|b| b.parse::<u64>().ok());
    tauri::async_runtime::spawn_blocking(move || editor.versions(&name, before, limit.unwrap_or(50)).map_err(error)).await.map_err(|e| e.to_string())?
}

/// One version with its document.
#[tauri::command]
pub async fn editor_version(path: String, version: u64) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    tauri::async_runtime::spawn_blocking(move || editor.version(&name, version).map_err(error)).await.map_err(|e| e.to_string())?
}

/// Compares a stored historical version against the live document state (or optional `current_content`).
#[tauri::command]
pub async fn editor_compare_version(
    sessions: State<'_, Sessions>,
    path: String,
    version: u64,
    current_content: Option<Vec<Value>>,
) -> Result<VersionChanges, String> {
    let (editor, name) = editor_for(&path)?;
    let live_slot = sessions.live_doc(&path);
    tauri::async_runtime::spawn_blocking(move || {
        let blocks = if let Some(explicit) = current_content {
            explicit
        } else {
            let live = live_slot.lock();
            if live.initialized {
                live.content().to_vec()
            } else {
                drop(live);
                let opened = editor.open(&name).map_err(error)?;
                opened
                    .document
                    .get("content")
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default()
            }
        };
        editor.compare_version(&name, version, &blocks).map_err(error)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownPasteRequest {
    pub markdown: String,
    #[serde(default)]
    pub existing_ids: Vec<String>,
    #[serde(default)]
    pub citation_keys: Vec<String>,
    #[serde(default)]
    pub has_bibliography: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownPasteResponse {
    pub nodes: Vec<Value>,
    pub bibtex_imports: Vec<String>,
}

/// Parses clipboard Underleaf Markdown into Plate nodes + BibTeX imports off the UI thread.
#[tauri::command]
pub async fn markdown_parse_paste(request: MarkdownPasteRequest) -> Result<Option<MarkdownPasteResponse>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = parse_underleaf_markdown(
            &request.markdown,
            &ParseContext {
                existing_ids: request.existing_ids,
                citation_keys: request.citation_keys,
                has_bibliography: request.has_bibliography,
                id_factory: None,
                known_bare_citations_only: true,
                regenerate_conflicts: true,
                chat_export: false,
                known_ids: vec![],
            },
        );
        if result
            .diagnostics
            .iter()
            .any(|d| d.severity == "error" && d.code == "markdown-invalid-content")
        {
            return Ok(None);
        }
        if result.content.is_empty() && result.bibtex_imports.is_empty() {
            return Ok(None);
        }
        Ok(Some(MarkdownPasteResponse {
            nodes: result.content,
            bibtex_imports: result.bibtex_imports,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Records the file as it is now as a labelled version.
#[tauri::command]
pub async fn editor_checkpoint(path: String, label: String) -> Result<(), String> {
    let (editor, name) = editor_for(&path)?;
    tauri::async_runtime::spawn_blocking(move || editor.checkpoint(&name, &label).map_err(error)).await.map_err(|e| e.to_string())?
}

/// The Agent panel's saved conversations for the document (null when there are none).
#[tauri::command]
pub async fn editor_chats(path: String) -> Result<Option<Value>, String> {
    let (editor, name) = editor_for(&path)?;
    tauri::async_runtime::spawn_blocking(move || editor.chats(&name).map_err(error)).await.map_err(|e| e.to_string())?
}

/// The document's comments (`{version, comments}`).
#[tauri::command]
pub async fn editor_comments(path: String) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    tauri::async_runtime::spawn_blocking(move || editor.comments(&name).map_err(error)).await.map_err(|e| e.to_string())?
}

/// Applies comment changes to the file and answers with the comments as they are then.
#[tauri::command]
pub async fn editor_change_comments(path: String, changes: Vec<Value>) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    tauri::async_runtime::spawn_blocking(move || editor.change_comments(&name, &changes).map_err(error)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn editor_save_chats(path: String, chats: Value) -> Result<(), String> {
    let (editor, name) = editor_for(&path)?;
    tauri::async_runtime::spawn_blocking(move || editor.save_chats(&name, &chats).map_err(error)).await.map_err(|e| e.to_string())?
}

const IMAGE_TYPES: [(&str, &str); 10] = [
    ("image/png", "png"),
    ("image/jpeg", "jpg"),
    ("image/gif", "gif"),
    ("image/webp", "webp"),
    ("image/svg+xml", "svg"),
    ("image/avif", "avif"),
    ("image/bmp", "bmp"),
    ("image/tiff", "tiff"),
    ("image/heic", "heic"),
    ("image/heif", "heif"),
];
const MAX_IMAGE_BYTES: usize = 25 * 1024 * 1024;

fn header(request: &Request<'_>, name: &str) -> Option<String> {
    let raw = request.headers().get(name)?.to_str().ok()?;
    Some(percent_decode(raw))
}

pub(crate) fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 3 <= bytes.len() {
            if let Ok(byte) = u8::from_str_radix(&value[i + 1..i + 3], 16) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// `<name>.assets/` beside the document holds the images added in the editor, referenced by relative path
/// (which the renderer resolves too). Nothing is uploaded anywhere. The body is the image; headers `path`
/// (the document, URL-encoded), `key` and `x-content-type`.
#[tauri::command]
pub async fn editor_upload(request: Request<'_>) -> Result<Value, String> {
    let path = header(&request, "path").ok_or("missing document path")?;
    let key = header(&request, "key").unwrap_or_default();
    let content_type = header(&request, "x-content-type").unwrap_or_default().split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    let InvokeBody::Raw(bytes) = request.body() else { return Err("expected the image's bytes".into()) };
    let bytes = bytes.clone();
    let extension = IMAGE_TYPES.iter().find(|(t, _)| *t == content_type).map(|(_, e)| *e).ok_or("Only image files can be added to a document.")?;
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err("Images must be between 1 byte and 25 MiB.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let (directory, name) = split(&path)?;
        let stem = name.strip_suffix(".underleaf").or_else(|| name.strip_suffix(".uleaf")).unwrap_or(&name).to_string();
        let safe: String = key.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(64).collect();
        let safe = if safe.is_empty() { uuid::Uuid::new_v4().to_string() } else { safe };
        let folder = format!("{stem}.assets");
        let relative = format!("{folder}/{safe}.{extension}");
        std::fs::create_dir_all(directory.join(&folder)).map_err(|e| e.to_string())?;
        underleaf_store::io::write_atomic(&directory.join(&relative), &bytes, &underleaf_store::io::WriteOptions { overwrite: true, ..Default::default() }).map_err(|e| e.to_string())?;
        Ok(json!({ "url": relative, "contentType": content_type, "key": safe }))
    })
    .await
    .map_err(|e| e.to_string())?
}

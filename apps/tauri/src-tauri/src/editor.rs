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
use serde_json::{json, Value};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, State};
use underleaf_editor::Editor;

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
}

impl Sessions {
    /// The files open in an editor right now.
    pub fn open_paths(&self) -> Vec<PathBuf> {
        self.watches.lock().map(|w| w.keys().map(PathBuf::from).collect()).unwrap_or_default()
    }

    pub fn is_open(&self, file: &Path) -> bool {
        self.watches.lock().map(|w| w.contains_key(&file.to_string_lossy().into_owned())).unwrap_or(false)
    }

    /// Stops watching a file (it is being deleted).
    pub fn close_path(&self, file: &Path) {
        if let Ok(mut watches) = self.watches.lock() {
            if let Some(watch) = watches.remove(&file.to_string_lossy().into_owned()) {
                let _ = watch.stop.send(());
            }
        }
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

#[tauri::command]
pub async fn editor_save(sessions: State<'_, Sessions>, path: String, state: Value, base_digest: String) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let saved = tauri::async_runtime::spawn_blocking(move || editor.save(&name, &state, &base_digest).map_err(error)).await.map_err(|e| e.to_string())??;
    if let Some(watch) = sessions.watches.lock().map_err(|e| e.to_string())?.get(&path) {
        // What was just written is not an outside change.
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

fn percent_decode(value: &str) -> String {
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

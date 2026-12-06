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
        move |event: notify::Result<notify::Event>| {
            if let Ok(event) = event {
                if event.paths.iter().any(|p| p.file_name().is_some_and(|n| n.to_string_lossy() == name)) {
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

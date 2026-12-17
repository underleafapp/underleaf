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

pub fn open(sessions: &Sessions, path: String) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let opened = editor.open(&name).map_err(error)?;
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
                crate::emit("editor-changed", json!({ "path": thread_path, "document": changed.document, "fileDigest": changed.file_digest }));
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

pub fn save(sessions: &Sessions, path: String, state: Value, base_digest: String) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let live_slot = sessions.live_doc(&path);
    let saved = editor.save(&name, &state, &base_digest).map_err(error)?;
    sync_live_after_save(&mut live_slot.lock(), &saved, Some(&state));
    if let Some(watch) = sessions.watches.lock().map_err(|e| e.to_string())?.get(&path) {
        // What was just written is not an outside change.
        if let Ok(mut known) = watch.known.lock() {
            *known = saved.file_digest.clone();
        }
    }
    Ok(Editor::result_json(&saved))
}

pub fn save_delta(sessions: &Sessions, path: String, delta: SaveDeltaRequest, base_digest: String) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let live_slot = sessions.live_doc(&path);
    let saved = (|| {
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
    })()?;
    if let Some(watch) = sessions.watches.lock().map_err(|e| e.to_string())?.get(&path) {
        if let Ok(mut known) = watch.known.lock() {
            *known = saved.file_digest.clone();
        }
    }
    Ok(Editor::result_json(&saved))
}

/// The version list for the history panel: a page of `limit` versions older than `before`.
pub fn versions(path: String, before: Option<Value>, limit: Option<usize>) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let before = before.and_then(|b| match b {
        Value::Number(n) => n.as_u64(),
        Value::String(s) => s.parse::<u64>().ok(),
        _ => None,
    });
    editor.versions(&name, before, limit.unwrap_or(50)).map_err(error)
}

/// One version with its document.
pub fn version(path: String, version: u64) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    editor.version(&name, version).map_err(error)
}

/// Compares a stored historical version against the live document state (or optional `current_content`).
pub fn compare_version(sessions: &Sessions, path: String, version: u64, current_content: Option<Vec<Value>>) -> Result<Value, String> {
    let (editor, name) = editor_for(&path)?;
    let live_slot = sessions.live_doc(&path);
    let changes: VersionChanges = (|| {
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
    })()?;
    serde_json::to_value(changes).map_err(|e| e.to_string())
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
pub fn parse_paste(request: MarkdownPasteRequest) -> Result<Value, String> {
    let parsed: Option<MarkdownPasteResponse> = (|| {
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
            return None;
        }
        if result.content.is_empty() && result.bibtex_imports.is_empty() {
            return None;
        }
        Some(MarkdownPasteResponse {
            nodes: result.content,
            bibtex_imports: result.bibtex_imports,
        })
    })();
    serde_json::to_value(parsed).map_err(|e| e.to_string())
}

/// Records the file as it is now as a labelled version.
pub fn checkpoint(path: String, label: String) -> Result<(), String> {
    let (editor, name) = editor_for(&path)?;
    editor.checkpoint(&name, &label).map_err(error)
}

/// The Agent panel's saved conversations for the document (null when there are none). A file this app did not
/// seal (one inside an imported `.uleaf`, or put beside the document by someone else) comes with
/// `trusted: false`, and the page then never resumes, replays or hands its folders to an agent.
pub fn chats(path: String) -> Result<Option<Value>, String> {
    let (editor, name) = editor_for(&path)?;
    Ok(editor.chats(&name).map_err(error)?.map(chats_seal::open))
}

pub fn save_chats(path: String, chats: Value) -> Result<(), String> {
    let (editor, name) = editor_for(&path)?;
    editor.save_chats(&name, &chats_seal::seal(chats)).map_err(error)
}

/// An HMAC-SHA256 over the chats file with a key only this user's app has (`<config>/chats.key`).
pub(crate) mod chats_seal {
    use serde_json::Value;
    use sha2::{Digest, Sha256};

    const FIELD: &str = "seal";

    fn key() -> Option<Vec<u8>> {
        let file = crate::locations::config_dir().join("chats.key");
        if let Ok(text) = std::fs::read_to_string(&file) {
            if text.trim().len() >= 32 {
                return Some(text.trim().as_bytes().to_vec());
            }
        }
        let fresh = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
        std::fs::create_dir_all(file.parent()?).ok()?;
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        match options.open(&file) {
            Ok(mut out) => {
                std::io::Write::write_all(&mut out, fresh.as_bytes()).ok()?;
                Some(fresh.into_bytes())
            }
            // Another window made it first.
            Err(_) => std::fs::read_to_string(&file).ok().map(|t| t.trim().as_bytes().to_vec()).filter(|k| k.len() >= 32),
        }
    }

    fn hmac(key: &[u8], message: &[u8]) -> String {
        let mut block = [0u8; 64];
        if key.len() > 64 {
            block[..32].copy_from_slice(&Sha256::digest(key));
        } else {
            block[..key.len()].copy_from_slice(key);
        }
        let inner: Vec<u8> = block.iter().map(|b| b ^ 0x36).collect();
        let outer: Vec<u8> = block.iter().map(|b| b ^ 0x5c).collect();
        let inner_hash = Sha256::new().chain_update(&inner).chain_update(message).finalize();
        let digest = Sha256::new().chain_update(&outer).chain_update(inner_hash).finalize();
        digest.iter().map(|b| format!("{b:02x}")).collect()
    }

    fn bare(mut chats: Value) -> Value {
        if let Some(map) = chats.as_object_mut() {
            map.remove(FIELD);
            map.remove("trusted");
        }
        chats
    }

    pub fn seal(chats: Value) -> Value {
        seal_with(key(), chats)
    }

    pub fn open(chats: Value) -> Value {
        open_with(key(), chats)
    }

    fn seal_with(key: Option<Vec<u8>>, chats: Value) -> Value {
        let mut chats = bare(chats);
        if let (Some(key), Ok(bytes)) = (key, serde_json::to_vec(&chats)) {
            if let Some(map) = chats.as_object_mut() {
                map.insert(FIELD.into(), hmac(&key, &bytes).into());
            }
        }
        chats
    }

    fn open_with(key: Option<Vec<u8>>, chats: Value) -> Value {
        let seal = chats.get(FIELD).and_then(Value::as_str).map(String::from);
        let mut chats = bare(chats);
        let sealed = match (seal, key, serde_json::to_vec(&chats)) {
            (Some(seal), Some(key), Ok(bytes)) => hmac(&key, &bytes) == seal,
            _ => false,
        };
        if let Some(map) = chats.as_object_mut() {
            map.insert("trusted".into(), sealed.into());
        }
        chats
    }

    #[cfg(test)]
    mod tests {
        use serde_json::json;

        #[test]
        fn only_what_this_app_sealed_is_trusted() {
            let key = || Some(b"0123456789abcdef0123456789abcdef".to_vec());
            let chats = json!({ "version": 1, "chats": [{ "id": "a", "resume": "r1" }], "sources": ["/x"] });
            let sealed = super::seal_with(key(), chats.clone());
            let opened = super::open_with(key(), serde_json::from_slice(&serde_json::to_vec(&sealed).unwrap()).unwrap());
            assert_eq!(opened["trusted"], true);
            assert_eq!(opened["sources"], json!(["/x"]));
            assert_eq!(super::open_with(key(), chats.clone())["trusted"], false);
            let mut forged = sealed.clone();
            forged["sources"] = json!(["/root"]);
            assert_eq!(super::open_with(key(), forged)["trusted"], false);
            assert_eq!(super::open_with(Some(b"another key, another computer...".to_vec()), sealed)["trusted"], false);
        }
    }
}

use underleaf_store::uleaf::IMAGE_TYPES;
use underleaf_store::uleaf::MAX_IMAGE_BYTES;

/// `<name>.assets/` beside the document holds the images added in the editor, referenced by relative path
/// (which the renderer resolves too). Nothing is uploaded anywhere. The body is the image; headers `path`
/// (the document, URL-encoded), `key` and `x-content-type`.
/// Files the person may attach to an Agent message: images, PDFs, Word files and text of any kind.
const ATTACHABLE: [&str; 34] = [
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "svg", "avif", "heic", "pdf", "docx", "txt", "md", "markdown", "csv", "tsv", "json", "yaml", "yml", "toml",
    "xml", "html", "htm", "tex", "bib", "rtf", "py", "js", "ts", "rs", "r", "log",
];

/// The folder beside a document that holds the files attached to its Agent messages.
pub fn attachments_dir(path: &Path) -> PathBuf {
    let directory = path.parent().filter(|p| !p.as_os_str().is_empty()).map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("document");
    let stem = name.strip_suffix(".underleaf").or_else(|| name.strip_suffix(".uleaf")).unwrap_or(name);
    directory.join(format!("{stem}.assets")).join("attachments")
}

/// A name safe on every file system, keeping the extension.
fn safe_file_name(name: &str) -> String {
    let base = Path::new(name).file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let cleaned: String = base.chars().map(|c| if c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ') { c } else { '-' }).collect();
    let cleaned = cleaned.trim_matches(|c: char| c == '.' || c == ' ').to_string();
    let cleaned: String = cleaned.chars().rev().take(80).collect::<Vec<_>>().into_iter().rev().collect();
    if cleaned.is_empty() { "file".into() } else { cleaned }
}

/// Saves a file attached to an Agent message in `<name>.assets/attachments/` beside the document, so the agent
/// can read it (and place an image from where it already is). Returns `{path, name, kind}`.
pub fn attach(path: String, name: String, content_type: String, bytes: Vec<u8>) -> Result<Value, String> {
    let mut safe = safe_file_name(&name);
    let mut extension = Path::new(&safe).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if extension.is_empty() {
        let from_type = IMAGE_TYPES.iter().find(|(t, _)| *t == content_type.split(';').next().unwrap_or("").trim()).map(|(_, e)| *e);
        let from_type = from_type.or(if content_type.starts_with("text/") { Some("txt") } else { None }).ok_or("This kind of file can't be attached.")?;
        safe = format!("{safe}.{from_type}");
        extension = from_type.to_string();
    }
    if !ATTACHABLE.contains(&extension.as_str()) {
        return Err(format!("{name} can't be attached: Underleaf reads images, PDFs, Word files and text."));
    }
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err(format!("{name} is empty or larger than 25 MiB."));
    }
    let folder = attachments_dir(Path::new(&path));
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let id = uuid::Uuid::new_v4().simple().to_string();
    let file_name = format!("{}-{safe}", &id[..6]);
    let target = folder.join(&file_name);
    underleaf_store::io::write_atomic(&target, &bytes, &underleaf_store::io::WriteOptions { overwrite: false, ..Default::default() }).map_err(|e| e.to_string())?;
    let kind = if IMAGE_TYPES.iter().any(|(_, e)| *e == extension) || matches!(extension.as_str(), "jpeg" | "tif" | "heic") { "image" } else { "file" };
    // The page shows it from where the document's own images are served: relative to the document's folder.
    let assets = folder.parent().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let name = if name.trim().is_empty() { safe.clone() } else { name };
    Ok(json!({ "path": target.to_string_lossy(), "name": name, "kind": kind, "url": format!("{assets}/attachments/{file_name}") }))
}

pub fn upload(path: String, key: String, content_type: String, bytes: Vec<u8>) -> Result<Value, String> {
    let relative = underleaf_store::uleaf::save_document_image(Path::new(&path), &key, &content_type, &bytes)?;
    let safe = Path::new(&relative).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(json!({ "url": relative, "contentType": content_type.split(';').next().unwrap_or("").trim().to_ascii_lowercase(), "key": safe }))
}

#[cfg(test)]
mod attach_tests {
    use super::*;

    #[test]
    fn attached_files_are_kept_beside_the_document() {
        let dir = std::env::temp_dir().join(format!("ul-attach-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let doc = dir.join("Heart guide.underleaf").to_string_lossy().into_owned();
        let saved = attach(doc.clone(), "Valve scan.png".into(), "image/png".into(), b"png".to_vec()).unwrap();
        assert_eq!(saved["kind"], "image");
        assert_eq!(saved["name"], "Valve scan.png");
        let url = saved["url"].as_str().unwrap();
        assert!(url.starts_with("Heart guide.assets/attachments/") && url.ends_with("-Valve scan.png"), "{url}");
        assert_eq!(std::fs::read(saved["path"].as_str().unwrap()).unwrap(), b"png");
        // A pasted picture has no name of its own.
        let pasted = attach(doc.clone(), "".into(), "image/jpeg".into(), b"jpg".to_vec()).unwrap();
        assert!(pasted["url"].as_str().unwrap().ends_with(".jpg"));
        assert_eq!(attach(doc.clone(), "notes.md".into(), "".into(), b"# Notes".to_vec()).unwrap()["kind"], "file");
        assert!(attach(doc.clone(), "tool.exe".into(), "".into(), b"MZ".to_vec()).is_err());
        assert!(attach(doc.clone(), "empty.txt".into(), "".into(), Vec::new()).is_err());
        // A name can't climb out of the folder.
        let sneaky = attach(doc, "../../escape.txt".into(), "".into(), b"x".to_vec()).unwrap();
        assert!(Path::new(sneaky["path"].as_str().unwrap()).starts_with(dir.join("Heart guide.assets/attachments")));
        std::fs::remove_dir_all(dir).ok();
    }
}

//! The Open screen's library, in Rust: the page lists, creates, renames and removes documents through
//! these commands instead of the local server's `/api/local/*` routes. Paths are relative to the
//! library folder (`locations::library_dir`), as the page already expects.

use std::path::PathBuf;

use serde_json::{json, Value};
use tauri::ipc::{InvokeBody, Request};
use tauri::State;
use tauri_plugin_dialog::DialogExt;
use underleaf_editor::library::Library;

use crate::editor::Sessions;
use crate::locations::library_dir;

fn library() -> Result<Library, String> {
    library_dir().map(Library::new).map_err(|e| e.to_string())
}

/// What the page opens a document by: its absolute path behind a prefix, URL-encoded as a route parameter.
fn editor_url(path: &std::path::Path) -> String {
    let id = format!("file:{}", path.to_string_lossy());
    format!("/live/{}", urlencoding(&id))
}

fn urlencoding(text: &str) -> String {
    text.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn library_list(sessions: State<'_, Sessions>, trashed: Option<bool>) -> Result<Value, String> {
    let open: Vec<PathBuf> = sessions.open_paths();
    blocking(move || Ok(library()?.list(&open, trashed.unwrap_or(false)))).await
}

#[tauri::command]
pub async fn library_preview(path: String) -> Result<Value, String> {
    blocking(move || library()?.preview(&path)).await
}

#[tauri::command]
pub async fn library_templates() -> Result<Value, String> {
    blocking(|| Ok(library()?.templates_with(&crate::marketplace::catalog()))).await
}

#[tauri::command]
pub async fn library_create(title: String, template: Option<String>) -> Result<Value, String> {
    blocking(move || {
        let library = library()?;
        let path = library.create_with(&title.chars().take(200).collect::<String>(), template.as_deref(), &crate::marketplace::known_catalog())?;
        Ok(json!({ "path": path, "url": editor_url(&library.absolute(&path)?) }))
    })
    .await
}

#[tauri::command]
pub async fn library_open(path: String) -> Result<Value, String> {
    blocking(move || Ok(json!({ "url": editor_url(&library()?.absolute(&path)?) }))).await
}

#[tauri::command]
pub async fn library_rename(sessions: State<'_, Sessions>, path: String, title: String) -> Result<Value, String> {
    let library_root = library_dir().map_err(|e| e.to_string())?;
    let is_open = sessions.is_open(&library_root.join(&path));
    blocking(move || library()?.rename(&path, &title.chars().take(200).collect::<String>(), !is_open)).await
}

#[tauri::command]
pub async fn library_duplicate(path: String) -> Result<Value, String> {
    blocking(move || Ok(json!({ "path": library()?.duplicate(&path)? }))).await
}

#[tauri::command]
pub async fn library_trash(path: String) -> Result<Value, String> {
    blocking(move || library()?.trash(&path).map(|()| json!({ "trashed": true }))).await
}

#[tauri::command]
pub async fn library_restore(path: String) -> Result<Value, String> {
    blocking(move || library()?.restore(&path).map(|()| json!({ "restored": true }))).await
}

#[tauri::command]
pub async fn library_delete(sessions: State<'_, Sessions>, path: String) -> Result<Value, String> {
    let library_root = library_dir().map_err(|e| e.to_string())?;
    sessions.close_path(&library_root.join(&path));
    blocking(move || library()?.delete(&path).map(|()| json!({ "deleted": true }))).await
}

/// Adds a copy of a `.uleaf` file (its bytes are the request body) to the library.
#[tauri::command]
pub async fn library_import(request: Request<'_>) -> Result<Value, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("expected the file's bytes".into()) };
    let bytes = bytes.clone();
    blocking(move || {
        let library = library()?;
        let path = library.import(&bytes)?;
        Ok(json!({ "path": path, "url": editor_url(&library.absolute(&path)?) }))
    })
    .await
}

/// Saves a library document as `.uleaf` where the person chooses; false when they cancel.
#[tauri::command]
pub async fn library_export(app: tauri::AppHandle, path: String) -> Result<bool, String> {
    let (bytes, name) = blocking(move || {
        // The open editor's file may be anywhere; a library document is named relative to the library.
        let file = std::path::Path::new(&path);
        if file.is_absolute() {
            return underleaf_store::uleaf::pack_uleaf(file).map(|(bytes, name, _)| (bytes, name)).map_err(|e| e.to_string());
        }
        library()?.export(&path)
    })
    .await?;
    let (sender, receiver) = std::sync::mpsc::channel();
    app.dialog().file().set_file_name(&name).add_filter("Underleaf document", &["uleaf"]).save_file(move |chosen| {
        let _ = sender.send(chosen);
    });
    let Some(chosen) = tauri::async_runtime::spawn_blocking(move || receiver.recv().ok().flatten()).await.map_err(|e| e.to_string())? else { return Ok(false) };
    let destination = chosen.into_path().map_err(|e| e.to_string())?;
    std::fs::write(destination, bytes).map_err(|e| e.to_string())?;
    Ok(true)
}

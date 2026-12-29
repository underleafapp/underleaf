//! The Open screen's library: lists, creates, renames and removes documents. Paths are relative to the
//! library folder (`locations::library_dir`), as the page expects.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use underleaf_editor::library::{template_document, Library};
use underleaf_editor::new_documents;

use crate::editor::Sessions;
use crate::locations::{config_dir, library_dir};

fn library() -> Result<Library, String> {
    library_dir().map(Library::new).map_err(|e| e.to_string())
}

/// What the page opens a document by: its absolute path behind a prefix, URL-encoded as a route parameter.
pub fn editor_url(path: &Path) -> String {
    format!("/live/{}", encode_component(&format!("file:{}", path.to_string_lossy())))
}

/// `text` as one part of an address, as `encodeURIComponent` writes it.
pub fn encode_component(text: &str) -> String {
    text.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

pub fn list(sessions: &Sessions, trashed: Option<bool>) -> Result<Value, String> {
    let open: Vec<PathBuf> = sessions.open_paths();
    let mut listing = library()?.list(&open, trashed.unwrap_or(false));
    mark_shared(&mut listing)?;
    Ok(listing)
}

/// Adds `shareId` to the documents that have a public link.
fn mark_shared(listing: &mut Value) -> Result<(), String> {
    let root = library_dir().map_err(|e| e.to_string())?;
    let Some(files) = listing.get_mut("files").and_then(Value::as_array_mut) else { return Ok(()) };
    let paths: Vec<PathBuf> = files.iter().map(|file| root.join(file["path"].as_str().unwrap_or_default())).collect();
    for (file, link) in files.iter_mut().zip(crate::share::links_of(&paths)) {
        if let Some(id) = link {
            file["shareId"] = json!(id);
        }
    }
    Ok(())
}

pub fn preview(path: String) -> Result<Value, String> {
    library()?.preview(&path)
}

pub fn templates() -> Result<Value, String> {
    Ok(library()?.templates_with(&crate::marketplace::catalog()))
}

pub fn create(title: String, template: Option<String>) -> Result<Value, String> {
    let library = library()?;
    let path = library.create_with(&title.chars().take(200).collect::<String>(), template.as_deref(), &crate::marketplace::known_catalog(), new_document_publishing())?;
    Ok(json!({ "path": path, "url": editor_url(&library.file(&path)?) }))
}

/// A template as the document it makes, for the picture of its first page: `{ title, document }`.
pub fn template(id: String) -> Result<Value, String> {
    let document = template_document("", &id, &crate::marketplace::known_catalog())?;
    Ok(json!({ "title": document.title, "document": document }))
}

/// Apply the preset only at creation. Older files without a theme keep Classic.
pub fn new_document_publishing() -> serde_json::Map<String, Value> {
    let saved = new_documents::read(&config_dir());
    if saved.is_empty() {
        return serde_json::from_str(include_str!("../../../packages/document-core/src/new-document.json"))
            .expect("valid bundled publishing settings");
    }
    saved
}

pub fn defaults() -> Value {
    json!({ "publishing": new_document_publishing() })
}

pub fn set_defaults(publishing: serde_json::Map<String, Value>) -> Result<Value, String> {
    new_documents::write(&config_dir(), publishing)?;
    Ok(defaults())
}

pub fn open(path: String) -> Result<Value, String> {
    Ok(json!({ "url": editor_url(&library()?.file(&path)?) }))
}

pub fn rename(sessions: &Sessions, path: String, title: String) -> Result<Value, String> {
    let root = library_dir().map_err(|e| e.to_string())?;
    let is_open = sessions.is_open(&root.join(&path));
    let library = library()?;
    // Read before the rename: afterwards nothing is at the old path to resolve.
    let shared = library.file(&path).ok().map(|file| crate::share::file_key(&file));
    let renamed = library.rename(&path, &title.chars().take(200).collect::<String>(), !is_open)?;
    if let (Some(before), Some(after)) = (shared, renamed["path"].as_str().and_then(|p| library.file(p).ok())) {
        crate::share::moved(&before, &after);
    }
    Ok(renamed)
}

/// Documents with some words in their title or text: `{ matches: [{ path, snippet? }] }`.
pub fn search(query: String) -> Result<Value, String> {
    Ok(library()?.search(&query.chars().take(200).collect::<String>()))
}

pub fn duplicate(path: String) -> Result<Value, String> {
    Ok(json!({ "path": library()?.duplicate(&path)? }))
}

pub fn trash(path: String) -> Result<Value, String> {
    library()?.trash(&path).map(|()| json!({ "trashed": true }))
}

pub fn restore(path: String) -> Result<Value, String> {
    library()?.restore(&path).map(|()| json!({ "restored": true }))
}

pub fn delete(sessions: &Sessions, path: String) -> Result<Value, String> {
    let root = library_dir().map_err(|e| e.to_string())?;
    sessions.close_path(&root.join(&path));
    crate::share::deleting(&root.join(&path));
    library()?.delete(&path).map(|()| json!({ "deleted": true }))
}

/// Adds a copy of a document (Underleaf, Markdown or Word, told by `name`) to the library.
pub fn import(bytes: Vec<u8>, name: &str, folder: Option<&Path>) -> Result<Value, String> {
    let library = library()?;
    let path = library.import(&bytes, name, folder)?;
    Ok(json!({ "path": path, "url": editor_url(&library.file(&path)?) }))
}

/// Adds a copy of a document file on disk (Finder, the Dock icon, File > Import) to the library.
pub fn import_file(file: String) -> Result<Value, String> {
    let file = Path::new(&file);
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let data = std::fs::read(file).map_err(|_| format!("{name} could not be read."))?;
    // The pictures a Markdown file shows are beside it.
    import(data, &name, file.parent())
}

/// A document packed as `.uleaf`: `{ name, bytes }` (base64), for the window to save where the person chooses.
pub fn export(sessions: &Sessions, path: String) -> Result<Value, String> {
    use base64::Engine as _;
    let file = Path::new(&path);
    // The open editor's file may be anywhere; a library document is named relative to the library.
    let (bytes, name) = if file.is_absolute() {
        // Only an Underleaf document, never any file the page names (a planted path, a system file).
        let is_document = file.extension().is_some_and(|e| e == "underleaf")
            && std::fs::symlink_metadata(file).is_ok_and(|m| m.file_type().is_file())
            && sessions.open_paths().iter().any(|open| same_file(open, file));
        if !is_document {
            return Err("Only an Underleaf document can be exported.".into());
        }
        underleaf_store::uleaf::pack_uleaf(file).map(|(bytes, name, _)| (bytes, name)).map_err(|e| e.to_string())?
    } else {
        library()?.export(&path)?
    };
    Ok(json!({ "name": name, "bytes": base64::engine::general_purpose::STANDARD.encode(bytes) }))
}

fn same_file(a: &Path, b: &Path) -> bool {
    a == b || matches!((a.canonicalize(), b.canonicalize()), (Ok(x), Ok(y)) if x == y)
}

/// The library's newest documents, for File > Open Recent: `[{ path, title, url }]`.
pub fn recent(limit: usize) -> Value {
    let Ok(library) = library() else { return json!([]) };
    let files = library.list(&[], false).get("files").and_then(|f| f.as_array()).cloned().unwrap_or_default();
    Value::Array(
        files
            .iter()
            .filter_map(|f| {
                let path = f.get("path")?.as_str()?;
                let url = editor_url(&library.file(path).ok()?);
                Some(json!({ "path": path, "title": f.get("title").and_then(|t| t.as_str()).unwrap_or(""), "url": url }))
            })
            .take(limit)
            .collect(),
    )
}

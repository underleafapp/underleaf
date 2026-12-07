//! The Open screen's library: list, create (blank or from a starter template), rename, duplicate,
//! trash, restore, delete, import and export `.uleaf` (`local-editor/files-routes.ts`). Paths in and
//! out are relative to the library folder, with forward slashes.

use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use serde_json::{json, Map, Value};
use time::OffsetDateTime;
use underleaf_document::state::create_blank_document;
use underleaf_document::UnderleafDocument;
use underleaf_markdown::parse::{parse_underleaf_markdown, ParseContext};
use underleaf_store::history::iso;
use underleaf_store::io::{write_atomic, WriteOptions};
use underleaf_store::library::{
    create_document, delete_document, duplicate_document, import_document, list_documents, preview_block, read_preview, rename_document, restore_document, trash_document, write_unique,
};
use underleaf_store::paths::resolve_project_path;
use underleaf_store::uleaf::pack_uleaf;
use underleaf_store::StoreError;

const MAX_PREVIEW_BLOCKS: usize = 8;

static TEMPLATES: LazyLock<Vec<Value>> = LazyLock::new(|| serde_json::from_str(include_str!("../assets/local-templates.json")).expect("bundled templates are valid JSON"));

pub type Result<T> = std::result::Result<T, String>;

fn text(e: StoreError) -> String {
    e.to_string()
}

pub struct Library {
    root: PathBuf,
}

impl Library {
    pub fn new(root: impl Into<PathBuf>) -> Library {
        let root = root.into();
        Library { root: root.canonicalize().unwrap_or(root) }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn file(&self, path: &str) -> Result<PathBuf> {
        if !path.ends_with(".underleaf") {
            return Err("Choose an .underleaf file.".into());
        }
        resolve_project_path(&self.root, path, false).map_err(text)
    }

    fn relative(&self, file: &Path) -> String {
        file.strip_prefix(&self.root).unwrap_or(file).to_string_lossy().replace('\\', "/")
    }

    pub fn absolute(&self, path: &str) -> Result<PathBuf> {
        self.file(path)
    }

    pub fn list(&self, open: &[PathBuf], trashed: bool) -> Value {
        let listing = list_documents(&self.root, open, trashed);
        json!({ "folder": self.root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), "files": listing.files, "truncated": listing.truncated })
    }

    pub fn preview(&self, path: &str) -> Result<Value> {
        Ok(json!({ "blocks": read_preview(&self.file(path)?) }))
    }

    pub fn templates(&self) -> Value {
        let list: Vec<Value> = TEMPLATES
            .iter()
            .map(|template| {
                let parsed = parse_underleaf_markdown(template["markdown"].as_str().unwrap_or_default(), &ParseContext::default());
                let mut blocks: Vec<Value> = parsed.front_matter.as_ref().and_then(|f| f.get("title")).and_then(Value::as_str).map(|t| vec![json!({ "kind": "heading", "text": t })]).unwrap_or_default();
                blocks.extend(parsed.content.iter().filter_map(preview_block).filter_map(|b| serde_json::to_value(b).ok()));
                blocks.truncate(MAX_PREVIEW_BLOCKS);
                json!({ "id": template["id"], "name": template["name"], "description": template["description"], "blocks": blocks })
            })
            .collect();
        json!({ "templates": list })
    }

    /// A new document, blank or from a starter template; returns its relative path.
    pub fn create(&self, title: &str, template: Option<&str>) -> Result<String> {
        let Some(id) = template else {
            return Ok(self.relative(&create_document(&self.root, title).map_err(text)?));
        };
        let template = TEMPLATES.iter().find(|t| t["id"] == id).ok_or("That template does not exist.")?;
        let parsed = parse_underleaf_markdown(template["markdown"].as_str().unwrap_or_default(), &ParseContext::default());
        let person = title.trim();
        let name = template["name"].as_str().unwrap_or("Untitled");
        let front_title = parsed.front_matter.as_ref().and_then(|f| f.get("title")).and_then(Value::as_str).map(String::from);
        let document_title = if !person.is_empty() { person.to_string() } else { front_title.clone().unwrap_or_else(|| name.to_string()) };
        let mut document = create_blank_document(&document_title, &uuid::Uuid::new_v4().to_string(), &iso(OffsetDateTime::now_utc()));
        let mut publishing: Map<String, Value> = template["publishing"].as_object().cloned().unwrap_or_default();
        if let Some(mut front) = parsed.front_matter.clone() {
            if !person.is_empty() && front.contains_key("title") {
                front.insert("title".into(), json!(person));
            }
            publishing.insert("frontMatter".into(), Value::Object(front));
        }
        document.content = parsed.content;
        document.publishing = publishing;
        let value = serde_json::to_value(&document).map_err(|e| e.to_string())?;
        UnderleafDocument::parse(value).map_err(|m| format!("The {name} template is not a valid document: {m}"))?;
        let file_title = if person.is_empty() { document.title.clone() } else { person.to_string() };
        let created = write_unique(&self.root, "", &file_title, |file| write_atomic(file, &document.to_file_bytes(), &WriteOptions::default()).map(|_| ())).map_err(text)?;
        Ok(self.relative(&created))
    }

    pub fn import(&self, bytes: &[u8]) -> Result<String> {
        Ok(self.relative(&import_document(&self.root, bytes).map_err(text)?))
    }

    pub fn rename(&self, path: &str, title: &str, file_may_move: bool) -> Result<Value> {
        let renamed = rename_document(&self.file(path)?, title, file_may_move).map_err(text)?;
        Ok(json!({ "title": if title.trim().is_empty() { "Untitled" } else { title.trim() }, "path": self.relative(&renamed) }))
    }

    pub fn duplicate(&self, path: &str) -> Result<String> {
        Ok(self.relative(&duplicate_document(&self.root, &self.file(path)?).map_err(text)?))
    }

    pub fn trash(&self, path: &str) -> Result<()> {
        trash_document(&self.file(path)?).map_err(text)
    }

    pub fn restore(&self, path: &str) -> Result<()> {
        restore_document(&self.file(path)?).map_err(text)
    }

    pub fn delete(&self, path: &str) -> Result<()> {
        delete_document(&self.file(path)?).map_err(text)
    }

    /// The `.uleaf` bytes and the file name to offer for a library document.
    pub fn export(&self, path: &str) -> Result<(Vec<u8>, String)> {
        pack_uleaf(&self.file(path)?).map(|(bytes, name, _)| (bytes, name)).map_err(text)
    }
}

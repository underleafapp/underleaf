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
    create_document_with, delete_document, duplicate_document, list_documents, preview_block, read_preview, rename_document, restore_document, trash_document, write_unique,
};
use underleaf_store::paths::resolve_project_path;
use underleaf_store::search::search_documents;
use underleaf_store::uleaf::pack_uleaf;
use underleaf_store::StoreError;

use crate::import::import_file;
use crate::new_documents;

const MAX_PREVIEW_BLOCKS: usize = 8;

static TEMPLATES: LazyLock<Vec<Value>> = LazyLock::new(|| serde_json::from_str(include_str!("../assets/local-templates.json")).expect("bundled templates are valid JSON"));

/// The marketplace catalog as of this build (`scripts/build-template-catalog.ts`), used until the app
/// has downloaded a newer one from the website and whenever it is offline.
pub static MARKETPLACE_SEED: LazyLock<Value> = LazyLock::new(|| serde_json::from_str(include_str!("../../../public/templates/catalog.json")).expect("the bundled template catalog is valid JSON"));

/// The category bundled starter templates are listed under.
const STARTERS: &str = "Starters";

/// The usable templates in a marketplace catalog (`{version, templates: [...]}`): each needs an id of
/// lowercase words and hyphens, a name and a body, and may not reuse a starter template's id.
pub fn marketplace_templates(catalog: &Value) -> Vec<Value> {
    let Some(list) = catalog.get("templates").and_then(Value::as_array) else { return vec![] };
    let valid_id = |id: &str| !id.is_empty() && id.len() <= 64 && id.split('-').all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()));
    let mut seen: Vec<&str> = TEMPLATES.iter().filter_map(|t| t["id"].as_str()).collect();
    let mut out = vec![];
    for template in list {
        let (Some(id), Some(name), Some(markdown)) = (template["id"].as_str(), template["name"].as_str(), template["markdown"].as_str()) else { continue };
        // Every field the Open screen shows must be text, and the Markdown of a size and depth the codec reads
        // quickly: one bad entry is left out rather than breaking the list.
        let text_or_absent = |key: &str| template.get(key).is_none_or(|v| v.is_null() || v.as_str().is_some_and(|t| t.chars().count() <= 2_000));
        if !valid_id(id) || seen.contains(&id) || !(template["publishing"].is_null() || template["publishing"].is_object()) {
            continue;
        }
        if name.trim().is_empty() || name.chars().count() > 200 || !text_or_absent("description") || !text_or_absent("category") || template["category"].as_str().is_some_and(|c| c.chars().count() > 60) || !sane_markdown(markdown) {
            continue;
        }
        seen.push(id);
        out.push(template.clone());
    }
    out
}

/// Markdown read whole (a template, an imported file): at most 2 MB, and no line nested deeper than 32 levels of quotes or lists.
pub(crate) fn sane_markdown(markdown: &str) -> bool {
    markdown.len() <= 2 * 1024 * 1024
        && markdown.lines().all(|line| {
            let nesting = line.chars().take_while(|c| matches!(c, '>' | ' ' | '\t' | '-' | '*' | '+')).filter(|c| matches!(c, '>' | '-' | '*' | '+')).count();
            let indent = line.chars().take_while(|c| *c == ' ' || *c == '\t').count();
            nesting <= 32 && indent <= 128
        })
}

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

    /// Every template, with the marketplace catalog this build bundles.
    pub fn templates(&self) -> Value {
        self.templates_with(&MARKETPLACE_SEED)
    }

    /// Every template the Open screen offers: the bundled starters, then the marketplace catalog's,
    /// each with its category, where it comes from and the first blocks of what it makes.
    pub fn templates_with(&self, catalog: &Value) -> Value {
        let starters = TEMPLATES.iter().map(|t| (t, "bundled"));
        let market = marketplace_templates(catalog);
        let list: Vec<Value> = starters
            .chain(market.iter().map(|t| (t, "marketplace")))
            .map(|(template, source)| {
                let parsed = parse_underleaf_markdown(template["markdown"].as_str().unwrap_or_default(), &ParseContext::default());
                let front_title = parsed.front_matter.as_ref().and_then(|f| f.get("title")).and_then(Value::as_str);
                let cover_title = template["publishing"]["coverPage"]["enabled"].as_bool().filter(|on| *on).and(template["name"].as_str());
                let mut blocks: Vec<Value> = front_title.or(cover_title).map(|t| vec![json!({ "kind": "heading", "text": t })]).unwrap_or_default();
                for node in &parsed.content {
                    match resume_preview(node) {
                        Some(parts) => blocks.extend(parts),
                        None => blocks.extend(preview_block(node).and_then(|b| serde_json::to_value(b).ok())),
                    }
                }
                blocks.truncate(MAX_PREVIEW_BLOCKS);
                let category = template["category"].as_str().unwrap_or(STARTERS);
                json!({ "id": template["id"], "name": template["name"], "description": template["description"], "category": category, "source": source, "blocks": blocks })
            })
            .collect();
        json!({ "templates": list })
    }

    /// A new document, blank or from a starter template; returns its relative path.
    pub fn create(&self, title: &str, template: Option<&str>) -> Result<String> {
        self.create_with(title, template, &MARKETPLACE_SEED, Map::new())
    }

    /// As `create`, looking the template up among the starters and then in a marketplace catalog. A blank
    /// document starts with `defaults`, the person's settings for new documents; a template has its own.
    pub fn create_with(&self, title: &str, template: Option<&str>, catalog: &Value, defaults: Map<String, Value>) -> Result<String> {
        let Some(id) = template else {
            return Ok(self.relative(&create_document_with(&self.root, title, new_documents::usable(defaults)).map_err(text)?));
        };
        let document = template_document(title, id, catalog)?;
        let created = write_unique(&self.root, "", &document.title, |file| write_atomic(file, &document.to_file_bytes(), &WriteOptions::default()).map(|_| ())).map_err(text)?;
        Ok(self.relative(&created))
    }

    /// Adds a copy of a document file; see `import::import_file`.
    pub fn import(&self, bytes: &[u8], name: &str, folder: Option<&Path>) -> Result<String> {
        Ok(self.relative(&import_file(&self.root, bytes, name, folder)?))
    }

    /// The documents whose title or text has `query`, newest first, each with the words around its first match.
    pub fn search(&self, query: &str) -> Value {
        json!({ "matches": search_documents(&self.root, query) })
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

/// The document a template makes, titled `title` or else as the template is.
pub fn template_document(title: &str, id: &str, catalog: &Value) -> Result<UnderleafDocument> {
    let market = marketplace_templates(catalog);
    let template = TEMPLATES.iter().chain(market.iter()).find(|t| t["id"] == id).ok_or("That template does not exist.")?;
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
    // `cover:` in the front matter fills in the cover page the template's settings start.
    if let Some(cover) = &parsed.cover {
        let mut merged = publishing.get("coverPage").and_then(Value::as_object).cloned().unwrap_or_default();
        merged.extend(cover.clone());
        publishing.insert("coverPage".into(), Value::Object(merged));
    }
    document.content = parsed.content;
    document.publishing = publishing;
    let value = serde_json::to_value(&document).map_err(|e| e.to_string())?;
    UnderleafDocument::parse(value).map_err(|m| format!("The {name} template is not a valid document: {m}"))?;
    Ok(document)
}

/// A resume block has no text children, so its card is built from its own data: the name, the
/// contact line, then each section's title with its first entry.
fn resume_preview(node: &Value) -> Option<Vec<Value>> {
    if node["type"] != "entry" || node["kind"] != "resume" {
        return None;
    }
    let text = |value: &Value, key: &str| value.get(key).and_then(Value::as_str).unwrap_or_default().to_string();
    let mut blocks = vec![json!({ "kind": "heading", "text": text(node, "name") })];
    let links: Vec<String> = node["links"].as_array().into_iter().flatten().map(|l| text(l, "label")).filter(|l| !l.is_empty()).collect();
    if !links.is_empty() {
        blocks.push(json!({ "kind": "body", "text": links.join(" · ") }));
    }
    for section in node["sections"].as_array().into_iter().flatten() {
        blocks.push(json!({ "kind": "heading", "text": text(section, "title") }));
        if let Some(first) = section["entries"].as_array().and_then(|e| e.first()) {
            let line = [text(first, "title"), text(first, "titleRight")].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
            if !line.is_empty() {
                blocks.push(json!({ "kind": "body", "text": line }));
            }
        }
    }
    Some(blocks)
}

#[cfg(test)]
mod resume_template_tests {
    use super::*;

    #[test]
    fn resume_template_is_a_resume_block_in_latin_modern_with_a_preview() {
        let template = TEMPLATES.iter().find(|t| t["id"] == "resume").unwrap();
        assert_eq!(template["publishing"]["theme"], "classic");
        let parsed = parse_underleaf_markdown(template["markdown"].as_str().unwrap(), &ParseContext::default());
        assert_eq!(parsed.content.len(), 1);
        assert_eq!(parsed.content[0]["type"], "entry");
        assert_eq!(parsed.content[0]["kind"], "resume");
        let preview = resume_preview(&parsed.content[0]).unwrap();
        assert_eq!(preview[0]["text"], "Your Name");
        assert!(preview.iter().any(|b| b["text"] == "Experience"));
    }
}

#[cfg(test)]
mod marketplace_tests {
    use super::*;

    #[test]
    fn a_bad_template_is_left_out_and_the_rest_listed() {
        let good = serde_json::json!({ "id": "good", "name": "Good", "markdown": "# Hi", "description": "Fine" });
        let catalog = serde_json::json!({ "version": 1, "templates": [
            good,
            { "id": "object", "name": "X", "markdown": "x", "description": { "a": 1 } },
            { "id": "deep", "name": "Deep", "markdown": ">".repeat(50_000) },
            { "id": "nameless", "name": " ", "markdown": "x" },
        ] });
        let listed = marketplace_templates(&catalog);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0]["id"], "good");
    }
}

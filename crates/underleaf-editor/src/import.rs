//! Bringing documents into the library: Underleaf's own files and Markdown.
//! Word (`.docx`) import is temporarily disabled.

use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};

use serde_json::{json, Map, Value};
use time::OffsetDateTime;
use underleaf_document::state::create_blank_document;
use underleaf_document::UnderleafDocument;
use underleaf_markdown::front_matter::{split_front_matter, Split};
use underleaf_markdown::parse::{parse_underleaf_markdown, ParseContext};
use underleaf_store::history::iso;
use underleaf_store::library::{import_document, write_unique};
use underleaf_store::uleaf::{write_imported_document, Imported, MAX_IMAGE_BYTES};

use crate::docx::{is_docx, picture_extension};
use crate::library::sane_markdown;

/// What a person can choose to import, by file extension.
pub const IMPORTABLE: [&str; 4] = ["underleaf", "uleaf", "md", "markdown"];

const DOCX_DISABLED: &str = "Word (.docx) import is temporarily disabled.";

/// A copy of a file as a new document in `root`. `name` is the file's name: it says what kind of file this is and
/// titles a document that names itself nowhere. Pictures a Markdown file refers to are read from `folder`.
pub fn import_file(root: &Path, bytes: &[u8], name: &str, folder: Option<&Path>) -> Result<PathBuf, String> {
    let file = Path::new(name);
    let extension = file.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let stem = file.file_stem().map(|s| s.to_string_lossy().trim().to_string()).filter(|s| !s.is_empty()).unwrap_or_else(|| "Untitled".into());
    let imported = match extension.as_str() {
        "md" | "markdown" => from_markdown(bytes, &stem, folder)?,
        "docx" => return Err(DOCX_DISABLED.into()),
        "doc" => return Err("Older .doc files can't be imported.".into()),
        // No name, or one that says nothing: the bytes tell.
        _ if is_docx(bytes) => return Err(DOCX_DISABLED.into()),
        _ => return import_document(root, bytes).map_err(|e| e.to_string()),
    };
    write_unique(root, "", &imported.document.title.clone(), |file| write_imported_document(file, &imported)).map_err(|e| e.to_string())
}

fn document(title: &str, content: Vec<Value>, publishing: Map<String, Value>) -> Result<UnderleafDocument, String> {
    let title: String = title.chars().take(200).collect();
    let mut document = create_blank_document(title.trim(), &uuid::Uuid::new_v4().to_string(), &iso(OffsetDateTime::now_utc()));
    document.content = content;
    document.publishing = publishing;
    let value = serde_json::to_value(&document).map_err(|e| e.to_string())?;
    UnderleafDocument::parse(value).map_err(|message| format!("This file could not be made into a document: {message}"))
}

fn from_markdown(bytes: &[u8], stem: &str, folder: Option<&Path>) -> Result<Imported, String> {
    let text = std::str::from_utf8(bytes).map_err(|_| "This Markdown file is not saved as UTF-8 text.")?.trim_start_matches('\u{feff}');
    if !sane_markdown(text) {
        return Err("This Markdown file is larger than 2 MB, or its lists or quotes are nested too deeply.".into());
    }
    let mut parsed = parse_underleaf_markdown(text, &ParseContext { regenerate_conflicts: true, ..Default::default() });
    // Front matter that can't be read sets no title block, so its lines stay on the page rather than being lost.
    let unread = match split_front_matter(text) {
        Split::Invalid { rest, .. } => text.strip_suffix(rest.as_str()).map(str::trim_end).filter(|head| head.lines().count() > 1),
        _ => None,
    };
    if parsed.content.is_empty() && unread.is_none() {
        parsed.content.push(json!({ "type": "p", "id": uuid::Uuid::new_v4().to_string(), "children": [{ "text": "" }] }));
    }
    let front_title = parsed.front_matter.as_ref().and_then(|f| f.get("title")).and_then(Value::as_str).map(str::to_string);
    let title = front_title
        .or_else(|| parsed.content.first().filter(|n| n["type"] == "h1").map(underleaf_document::node_text))
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| stem.to_string());
    if let Some(head) = unread {
        let lines: Vec<Value> = head.lines().map(|line| json!({ "type": "code_line", "id": uuid::Uuid::new_v4().to_string(), "children": [{ "text": line }] })).collect();
        parsed.content.insert(0, json!({ "type": "code_block", "id": uuid::Uuid::new_v4().to_string(), "lang": "yaml", "children": lines }));
    }
    let mut publishing = Map::new();
    if let Some(parsed_pub) = parsed.publishing {
        publishing.extend(parsed_pub);
    }
    if parsed.number_sections == Some(true) && !publishing.contains_key("headingNumbering") {
        publishing.insert("headingNumbering".into(), "1".into());
    }
    if let Some(Some(max_pages)) = parsed.max_pages {
        publishing.insert("maxPages".into(), json!(max_pages));
    }
    publishing.retain(|_, value| !value.is_null());
    if let Some(front) = parsed.front_matter.filter(|front| !front.is_empty()) {
        publishing.insert("frontMatter".into(), Value::Object(front));
    }
    if let Some(cover) = parsed.cover {
        publishing.insert("coverPage".into(), Value::Object(cover));
    }
    let mut assets = BTreeMap::new();
    if let Some(folder) = folder.and_then(|f| f.canonicalize().ok()) {
        let mut taken = BTreeMap::new();
        parsed.content.iter_mut().for_each(|node| take_pictures(node, &folder, &mut assets, &mut taken));
    }
    Ok(Imported { document: document(&title, parsed.content, publishing)?, assets, chats: None })
}

/// Copies the pictures kept beside a Markdown file, so the document does not depend on where that file was.
fn take_pictures(node: &mut Value, folder: &Path, assets: &mut BTreeMap<String, Vec<u8>>, taken: &mut BTreeMap<PathBuf, String>) {
    if node["type"] == "img" {
        let file = node["url"].as_str().and_then(|url| picture_beside(folder, url));
        if let Some(file) = file {
            let name = taken.get(&file).cloned().or_else(|| {
                let size = std::fs::metadata(&file).ok()?.len();
                if size > MAX_IMAGE_BYTES as u64 {
                    return None;
                }
                let bytes = std::fs::read(&file).ok()?;
                let name = format!("image-{}.{}", assets.len() + 1, picture_extension(&bytes)?);
                assets.insert(name.clone(), bytes);
                taken.insert(file.clone(), name.clone());
                Some(name)
            });
            if let Some(name) = name {
                node["url"] = json!(format!("assets/{name}"));
            }
        }
    }
    // Not `node["children"]`, which would give every text a `"children": null`.
    for child in node.get_mut("children").and_then(Value::as_array_mut).into_iter().flatten() {
        take_pictures(child, folder, assets, taken);
    }
}

/// A picture's file when `url` is a relative path that stays inside the Markdown file's own folder.
fn picture_beside(folder: &Path, url: &str) -> Option<PathBuf> {
    if url.contains(':') || url.starts_with(['/', '\\', '#']) {
        return None;
    }
    let plain = |path: &str| -> Option<PathBuf> {
        let relative = Path::new(path);
        if path.is_empty() || relative.components().any(|c| !matches!(c, Component::Normal(_) | Component::CurDir)) {
            return None;
        }
        let file = folder.join(relative).canonicalize().ok()?;
        (file.starts_with(folder) && file.is_file()).then_some(file)
    };
    plain(url).or_else(|| plain(&underleaf_document::percent_decode(url)))
}

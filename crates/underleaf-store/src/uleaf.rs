//! `.uleaf` is the file people share, import and export: one zip holding
//! `uleaf.json` (format marker), `document.json` (the V2 document) and
//! `assets/` (its images). Inside a library a document is a `.underleaf` file
//! with its images in `<name>.assets/` beside it; packing and unpacking
//! rewrite the image paths between the two layouts.

use std::collections::BTreeMap;
use std::io::{Cursor, Read, Write};
use std::path::Path;

use serde_json::Value;
use underleaf_document::UnderleafDocument;
use zip::write::SimpleFileOptions;

use crate::io::{FileLock, WriteOptions, publish_under_lock, read_bounded, write_atomic, DEFAULT_FILE_LIMIT};
use crate::{Result, StoreError};

pub const ULEAF_EXTENSION: &str = ".uleaf";
const PACKAGE_ASSETS: &str = "assets";
pub const MAX_ULEAF_BYTES: usize = 200 * 1024 * 1024;
const MAX_UNPACKED_BYTES: usize = 500 * 1024 * 1024;

fn valid_asset_name(name: &str) -> bool {
    let mut chars = name.chars();
    name.len() <= 128 && chars.next().is_some_and(|c| c.is_ascii_alphanumeric()) && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

pub fn asset_directory(file: &Path) -> String {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let stem = if name.to_lowercase().ends_with(".underleaf") { &name[..name.len() - ".underleaf".len()] } else { &name };
    format!("{stem}.assets")
}

/// The image types a document keeps beside it, with the extension each is saved under.
pub const IMAGE_TYPES: [(&str, &str); 10] = [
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
/// The image type a file's extension says it is.
pub fn image_mime(file: &Path) -> Option<&'static str> {
    let extension = file.extension()?.to_string_lossy().to_ascii_lowercase();
    let extension = match extension.as_str() {
        "jpeg" => "jpg",
        "tif" => "tiff",
        other => other,
    };
    IMAGE_TYPES.iter().find(|(_, e)| *e == extension).map(|(t, _)| *t)
}
pub const MAX_IMAGE_BYTES: usize = 25 * 1024 * 1024;

/// Saves an image in `<name>.assets/` beside the document and returns the path a node refers to it by (relative to
/// the document's folder). The editor's paste and drop and an agent's `underleaf_asset add` both store images here.
/// `key` names the file (letters, digits, `_` and `-`; a new id when empty).
pub fn save_document_image(file: &Path, key: &str, content_type: &str, bytes: &[u8]) -> std::result::Result<String, String> {
    let content_type = content_type.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    let extension = IMAGE_TYPES.iter().find(|(t, _)| *t == content_type).map(|(_, e)| *e).ok_or("Only image files (PNG, JPEG, GIF, WebP, SVG, AVIF, BMP, TIFF, HEIC) can be added to a document.")?;
    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err("Images must be between 1 byte and 25 MiB.".into());
    }
    match extension {
        "tiff" => return Err("TIFF pictures can't be shown in a PDF. Convert it to PNG or JPEG and add it again.".into()),
        "heic" | "heif" => return Err("HEIC pictures can't be shown in a PDF. Convert it to JPEG and add it again.".into()),
        _ => {}
    }
    if !looks_like(extension, bytes) {
        return Err(format!("This file is not a {} picture, so it can't be added.", extension.to_uppercase()));
    }
    let directory = file.parent().filter(|p| !p.as_os_str().is_empty()).map(Path::to_path_buf).unwrap_or_else(|| std::path::PathBuf::from("."));
    let safe: String = key.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(64).collect();
    let safe = if safe.is_empty() { uuid::Uuid::new_v4().to_string() } else { safe };
    let folder = asset_directory(file);
    let relative = format!("{folder}/{safe}.{extension}");
    std::fs::create_dir_all(directory.join(&folder)).map_err(|e| e.to_string())?;
    crate::io::write_atomic(&directory.join(&relative), bytes, &crate::io::WriteOptions { overwrite: true, ..Default::default() }).map_err(|e| e.to_string())?;
    Ok(relative)
}

/// Whether `bytes` begin as a picture of the type named (a mislabelled or broken file would print as "Image unavailable").
fn looks_like(extension: &str, bytes: &[u8]) -> bool {
    match extension {
        "png" => bytes.starts_with(b"\x89PNG"),
        "jpg" => bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
        "gif" => bytes.starts_with(b"GIF8"),
        "webp" => bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        "avif" => bytes.len() >= 12 && &bytes[4..8] == b"ftyp" && matches!(&bytes[8..12], b"avif" | b"avis"),
        "bmp" => bytes.starts_with(b"BM"),
        "svg" => {
            let head = String::from_utf8_lossy(&bytes[..bytes.len().min(512)]).to_ascii_lowercase();
            head.trim_start_matches('\u{feff}').trim_start().starts_with('<') && head.contains("<svg")
                || head.trim_start().starts_with("<?xml")
                || head.trim_start().starts_with("<!--")
        }
        _ => true,
    }
}

/// Every asset URL field (`url`, `imageUrl`, `logo`, `image`) that starts with `from/` now starts with `to/`.
pub(crate) fn rewrite_asset_paths(value: &mut Value, from: &str, to: &str) {
    let prefix = format!("{from}/");
    match value {
        Value::Array(items) => items.iter_mut().for_each(|v| rewrite_asset_paths(v, from, to)),
        Value::Object(map) => {
            for (key, v) in map.iter_mut() {
                if matches!(key.as_str(), "url" | "imageUrl" | "logo" | "image") {
                    if let Value::String(s) = v {
                        if let Some(rest) = s.strip_prefix(&prefix) {
                            *s = format!("{to}/{rest}");
                        }
                        continue;
                    }
                }
                rewrite_asset_paths(v, from, to);
            }
        }
        _ => {}
    }
}

/// A file name for the document's title, as the export's suggested name.
pub fn uleaf_file_name(title: &str) -> String {
    let cleaned: String = title.chars().filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && !c.is_control()).collect();
    let stem: String = cleaned.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(120).collect();
    let stem = stem.trim();
    format!("{}{ULEAF_EXTENSION}", if stem.is_empty() { "Untitled" } else { stem })
}

fn zip_error(e: impl std::fmt::Display) -> StoreError {
    StoreError::Storage(e.to_string())
}

/// Packs a library document and its images into `.uleaf` bytes.
pub fn pack_uleaf(file: &Path) -> Result<(Vec<u8>, String, UnderleafDocument)> {
    let raw = read_bounded(file, DEFAULT_FILE_LIMIT)?;
    let value: Value = serde_json::from_slice(&raw).map_err(|e| StoreError::InvalidInput(e.to_string()))?;
    let document = UnderleafDocument::parse(value).map_err(StoreError::InvalidInput)?;
    let mut portable = serde_json::to_value(&document).map_err(zip_error)?;
    rewrite_asset_paths(&mut portable, &asset_directory(file), PACKAGE_ASSETS);

    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    zip.start_file("uleaf.json", options).map_err(zip_error)?;
    zip.write_all(br#"{"format":"uleaf","version":1}"#)?;
    zip.start_file("document.json", options).map_err(zip_error)?;
    zip.write_all(serde_json::to_string_pretty(&portable).map_err(zip_error)?.as_bytes())?;
    if let Some(mut chats) = crate::chats::read_chats(file) {
        scrub_local_paths(&mut chats, file);
        zip.start_file("chats.json", options).map_err(zip_error)?;
        zip.write_all(serde_json::to_string(&chats).map_err(zip_error)?.as_bytes())?;
    }
    let assets = file.with_file_name(asset_directory(file));
    if let Ok(entries) = std::fs::read_dir(&assets) {
        let mut names: Vec<_> = entries.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file())).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| valid_asset_name(n)).collect();
        names.sort();
        for name in names {
            zip.start_file(format!("{PACKAGE_ASSETS}/{name}"), options).map_err(zip_error)?;
            zip.write_all(&std::fs::read(assets.join(&name))?)?;
        }
    }
    let bytes = zip.finish().map_err(zip_error)?.into_inner();
    let name = uleaf_file_name(&document.title);
    Ok((bytes, name, document))
}

pub struct Imported {
    pub document: UnderleafDocument,
    pub assets: BTreeMap<String, Vec<u8>>,
    /// The Agent panel's saved conversations, when the file carried them.
    pub chats: Option<Value>,
}

/// Reads `.uleaf` bytes (or a plain `.underleaf` JSON document) into a new
/// document with a fresh id, and its images. Nothing is written.
pub fn unpack_uleaf(bytes: &[u8]) -> Result<Imported> {
    let invalid = |m: &str| StoreError::InvalidInput(m.into());
    if bytes.len() > MAX_ULEAF_BYTES {
        return Err(invalid("This file is larger than 200 MB."));
    }
    let not_underleaf = || invalid("This is not an Underleaf document.");
    let mut assets = BTreeMap::new();
    let mut chats = None;
    let raw: Value = if bytes.first() == Some(&b'{') {
        serde_json::from_slice(bytes).map_err(|_| not_underleaf())?
    } else {
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| not_underleaf())?;
        let mut read = |name: &str| -> Option<Vec<u8>> {
            let mut file = zip.by_name(name).ok()?;
            let mut out = Vec::new();
            (&mut file).take(MAX_UNPACKED_BYTES as u64 + 1).read_to_end(&mut out).ok()?;
            (out.len() <= MAX_UNPACKED_BYTES).then_some(out)
        };
        let (Some(marker), Some(body)) = (read("uleaf.json"), read("document.json")) else { return Err(not_underleaf()) };
        let marker: Value = serde_json::from_slice(&marker).map_err(|_| not_underleaf())?;
        if marker.get("format").and_then(Value::as_str) != Some("uleaf") {
            return Err(not_underleaf());
        }
        if marker.get("version").and_then(Value::as_u64).is_some_and(|v| v > 1) {
            return Err(invalid("This document was made by a newer Underleaf. Update Underleaf to open it."));
        }
        chats = read("chats.json").and_then(|bytes| crate::chats::parse_packed(&bytes));
        let body: Value = serde_json::from_slice(&body).map_err(|_| StoreError::InvalidInput("This Underleaf document is damaged.".into()))?;
        let mut total = 0usize;
        for index in 0..zip.len() {
            let Ok(mut entry) = zip.by_index(index) else { continue };
            let Some(name) = entry.name().strip_prefix("assets/").map(str::to_string) else { continue };
            // Only flat, plain names: nothing can be written outside the document's image folder.
            if entry.is_dir() || !valid_asset_name(&name) {
                continue;
            }
            let mut data = Vec::new();
            // Read no further than the total still allows: an entry can inflate to far more than it claims.
            (&mut entry).take((MAX_UNPACKED_BYTES - total) as u64 + 1).read_to_end(&mut data)?;
            total += data.len();
            if total > MAX_UNPACKED_BYTES {
                return Err(invalid("This document's images are too large."));
            }
            assets.insert(name, data);
        }
        body
    };
    let mut document = UnderleafDocument::parse(raw).map_err(|_| StoreError::InvalidInput("This Underleaf document is damaged or from an unsupported version.".into()))?;
    // An imported document is a copy: it gets its own id so it never collides with the original.
    document.id = uuid::Uuid::new_v4().to_string();
    Ok(Imported { document, assets, chats })
}

/// Writes an unpacked document as `file` with its images beside it, pointing its image paths there.
pub fn write_imported_document(file: &Path, imported: &Imported) -> Result<()> {
    let directory = asset_directory(file);
    let mut value = serde_json::to_value(&imported.document).map_err(zip_error)?;
    rewrite_asset_paths(&mut value, PACKAGE_ASSETS, &directory);
    let mut text = serde_json::to_string_pretty(&value).map_err(zip_error)?;
    text.push('\n');

    let _lock = FileLock::acquire(file)?;
    if file.symlink_metadata().is_ok() {
        return Err(StoreError::Conflict(format!("{} already exists.", file.display())));
    }
    let assets = file.with_file_name(&directory);
    if !imported.assets.is_empty() {
        match std::fs::create_dir(&assets) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                return Err(StoreError::Conflict(format!("{} already exists.", assets.display())));
            }
            Err(error) => return Err(error.into()),
        }
    }
    let options = WriteOptions::default();
    let mut written_assets = Vec::new();
    let mut written_chats = false;
    let result = (|| {
        for (name, data) in &imported.assets {
            let path = assets.join(name);
            write_atomic(&path, data, &options)?;
            written_assets.push(path);
        }
        if let Some(chats) = &imported.chats {
            crate::chats::write_chats_with_options(file, chats, &options)?;
            written_chats = true;
        }
        publish_under_lock(file, text.as_bytes(), &options).map(|_| ())
    })();
    if result.is_err() {
        if written_chats {
            let _ = std::fs::remove_file(crate::chats::chats_file(file));
        }
        for path in written_assets {
            let _ = std::fs::remove_file(path);
        }
        if !imported.assets.is_empty() {
            let _ = std::fs::remove_dir(assets);
        }
    }
    result
}

/// A shared `.uleaf` says nothing about the computer it came from: the chats' source folders go, and paths in the
/// conversation are written relative to the document's folder (`.`) or the home folder (`~`).
fn scrub_local_paths(chats: &mut Value, file: &Path) {
    if let Some(map) = chats.as_object_mut() {
        map.remove("sources");
    }
    let folder = file.parent().map(|p| p.to_string_lossy().into_owned()).filter(|p| p.len() > 1);
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(|h| h.to_string_lossy().into_owned()).filter(|h| h.len() > 1);
    fn walk(value: &mut Value, folder: Option<&str>, home: Option<&str>) {
        match value {
            Value::String(text) => {
                if let Some(folder) = folder {
                    if text.contains(folder) {
                        *text = text.replace(folder, ".");
                    }
                }
                if let Some(home) = home {
                    if text.contains(home) {
                        *text = text.replace(home, "~");
                    }
                }
            }
            Value::Array(items) => items.iter_mut().for_each(|item| walk(item, folder, home)),
            Value::Object(map) => map.values_mut().for_each(|item| walk(item, folder, home)),
            _ => {}
        }
    }
    walk(chats, folder.as_deref(), home.as_deref());
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn document() -> Value {
        json!({
            "version": 2, "schemaRevision": 2, "id": "doc-1", "title": "A: Guide?",
            "content": [{"id": "i", "type": "img", "url": "Guide.assets/pic.png", "children": [{"text": ""}]}],
            "variables": [], "publishing": {}, "createdAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z"
        })
    }

    #[test]
    fn concurrent_imports_keep_the_winning_documents_images() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Guide.underleaf");
        let gate = std::sync::Barrier::new(2);
        let import = |marker: u8| {
            let mut value = document();
            value["content"][0]["url"] = json!("assets/pic.png");
            value["title"] = json!(marker.to_string());
            let imported = Imported {
                document: UnderleafDocument::parse(value).unwrap(),
                assets: BTreeMap::from([("pic.png".into(), vec![marker])]),
                chats: None,
            };
            gate.wait();
            write_imported_document(&file, &imported)
        };
        let (first, second) = std::thread::scope(|scope| {
            let first = scope.spawn(|| import(1));
            let second = import(2);
            (first.join().unwrap(), second)
        });
        assert_ne!(first.is_ok(), second.is_ok());
        let saved: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        let marker = saved["title"].as_str().unwrap().parse::<u8>().unwrap();
        assert_eq!(std::fs::read(dir.path().join("Guide.assets/pic.png")).unwrap(), [marker]);
    }

    #[test]
    fn packs_and_unpacks_with_asset_paths_rewritten() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Guide.underleaf");
        std::fs::write(&file, serde_json::to_vec(&document()).unwrap()).unwrap();
        std::fs::create_dir(dir.path().join("Guide.assets")).unwrap();
        std::fs::write(dir.path().join("Guide.assets/pic.png"), b"png").unwrap();
        std::fs::write(dir.path().join("Guide.assets/.hidden"), b"x").unwrap();
        let folder = dir.path().to_string_lossy().into_owned();
        crate::chats::write_chats(&file, &json!({"version": 1, "chats": [{"id": "c", "note": format!("{folder}/notes.txt")}], "sources": [folder]})).unwrap();

        let (bytes, name, _) = pack_uleaf(&file).unwrap();
        assert_eq!(name, "A Guide.uleaf");
        let imported = unpack_uleaf(&bytes).unwrap();
        assert_ne!(imported.document.id, "doc-1");
        assert_eq!(imported.assets.keys().collect::<Vec<_>>(), vec!["pic.png"]);
        assert_eq!(imported.document.content[0]["url"], "assets/pic.png");

        let target = dir.path().join("Copy.underleaf");
        write_imported_document(&target, &imported).unwrap();
        let written: Value = serde_json::from_slice(&std::fs::read(&target).unwrap()).unwrap();
        assert_eq!(written["content"][0]["url"], "Copy.assets/pic.png");
        assert_eq!(std::fs::read(dir.path().join("Copy.assets/pic.png")).unwrap(), b"png");
        let chats = crate::chats::read_chats(&target).unwrap();
        assert_eq!(chats["chats"][0]["id"], "c");
        assert_eq!(chats["chats"][0]["note"], "./notes.txt");
        assert!(chats.get("sources").is_none());
        assert!(matches!(write_imported_document(&target, &imported), Err(StoreError::Conflict(_))));
    }

    #[test]
    fn rejects_other_files() {
        assert!(matches!(unpack_uleaf(b"not a zip"), Err(StoreError::InvalidInput(m)) if m == "This is not an Underleaf document."));
        assert!(matches!(unpack_uleaf(b"{\"version\":1}"), Err(StoreError::InvalidInput(m)) if m.contains("damaged")));
    }
}

#[cfg(test)]
mod image_tests {
    use super::*;

    #[test]
    fn only_pictures_a_pdf_can_show_are_saved() {
        let dir = std::env::temp_dir().join(format!("ul-images-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let doc = dir.join("Paper.underleaf");
        assert!(save_document_image(&doc, "a", "image/png", b"\x89PNG\r\n\x1a\nrest").is_ok());
        assert!(save_document_image(&doc, "s", "image/svg+xml", b"<svg xmlns='http://www.w3.org/2000/svg'/>").is_ok());
        assert!(save_document_image(&doc, "b", "image/tiff", b"II*\0rest").unwrap_err().contains("TIFF"));
        assert!(save_document_image(&doc, "c", "image/heic", b"\0\0\0\x18ftypheic").unwrap_err().contains("HEIC"));
        assert!(save_document_image(&doc, "d", "image/png", b"MZ\x90\0 an exe").unwrap_err().contains("not a PNG"));
        assert!(save_document_image(&doc, "e", "image/jpeg", b"<!doctype html>").is_err());
        assert!(save_document_image(&doc, "f", "image/png", b"").is_err());
        std::fs::remove_dir_all(dir).ok();
    }
}

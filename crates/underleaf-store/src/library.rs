//! The library: the documents in a folder, and what the home screen does with
//! them: list, create, import, rename, duplicate, trash, restore, delete. Flags live beside each file as
//! `.<name>.state.json`, the same file `underleaf documents trash` writes.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use time::OffsetDateTime;
use underleaf_document::create_blank_document;

use crate::history::iso;
use crate::io::{file_digest, DEFAULT_FILE_LIMIT, FileLock, WriteOptions, publish_under_lock, read_bounded, write_atomic};
use crate::paths::resolve_project_path;
use crate::uleaf::{Imported, asset_directory, unpack_uleaf, write_imported_document};
use crate::{Result, StoreError};

/// Documents looked at in one listing; past this the listing says it is incomplete.
const MAX_FILES: usize = 20_000;
const MAX_DEPTH: usize = 4;
const TITLE_SCAN_BYTES: usize = 16 * 1024;
const MAX_PREVIEW_FILE_BYTES: u64 = 8 * 1024 * 1024;
const MAX_PREVIEW_BLOCKS: usize = 8;
const MAX_PREVIEW_TEXT: usize = 240;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileSummary {
    /// Relative to the library folder, with forward slashes.
    pub path: String,
    pub title: String,
    pub modified_at: String,
    pub size: u64,
    /// The document is open in an editor right now.
    pub open: bool,
    /// When it was moved to the trash; only for the trash's own listing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trashed_at: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Listing {
    pub files: Vec<FileSummary>,
    pub truncated: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Flags {
    #[serde(default)]
    pub starred: bool,
    #[serde(default)]
    pub trashed: bool,
}

fn flags_file(file: &Path) -> PathBuf {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    file.with_file_name(format!(".{name}.state.json"))
}

pub fn read_flags(file: &Path) -> Flags {
    read_bounded(&flags_file(file), 1000).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// When the flags were last written, which for a trashed document is when it was trashed.
fn flags_written(file: &Path) -> Option<String> {
    Some(modified_iso(fs::metadata(flags_file(file)).ok()?.modified().ok()?))
}

pub fn write_flags(file: &Path, flags: Flags) -> Result<()> {
    let mut text = serde_json::to_string_pretty(&flags).map_err(|e| StoreError::Storage(e.to_string()))?;
    text.push('\n');
    write_atomic(&flags_file(file), text.as_bytes(), &WriteOptions { overwrite: true, ..Default::default() })?;
    Ok(())
}

/// The document's own title (its top-level `"title"`, never one inside a block such as a callout's), read
/// from the head of the file without parsing it all; a file whose title comes later is parsed whole when small.
fn read_title(file: &Path) -> Option<String> {
    use std::io::Read;
    if !fs::symlink_metadata(file).ok()?.is_file() {
        return None;
    }
    let mut buffer = vec![0u8; TITLE_SCAN_BYTES];
    let read = fs::File::open(file).ok()?.read(&mut buffer).ok()?;
    let title = match top_level_title(&buffer[..read]) {
        Some(found) => found,
        None if read == TITLE_SCAN_BYTES && fs::metadata(file).ok()?.len() <= MAX_PREVIEW_FILE_BYTES => {
            let value: Value = serde_json::from_slice(&fs::read(file).ok()?).ok()?;
            value.get("title")?.as_str()?.to_string()
        }
        None => return None,
    };
    let title = title.trim();
    (!title.is_empty()).then(|| title.to_string())
}

/// The string value of the key `"title"` at the top level of a JSON object, scanning bytes and tracking depth.
fn top_level_title(bytes: &[u8]) -> Option<String> {
    let mut depth = 0usize;
    let mut i = 0;
    let mut expecting_key = false;
    while i < bytes.len() {
        match bytes[i] {
            b'{' => {
                depth += 1;
                expecting_key = depth == 1;
            }
            b'[' => depth += 1,
            b'}' | b']' => depth = depth.saturating_sub(1),
            b',' => expecting_key = depth == 1,
            b'"' => {
                let start = i;
                i += 1;
                while i < bytes.len() && bytes[i] != b'"' {
                    if bytes[i] == b'\\' {
                        i += 1;
                    }
                    i += 1;
                }
                let end = (i + 1).min(bytes.len());
                if depth == 1 && expecting_key {
                    expecting_key = false;
                    if &bytes[start..end] == b"\"title\"" {
                        let mut j = end;
                        while j < bytes.len() && (bytes[j] as char).is_ascii_whitespace() {
                            j += 1;
                        }
                        if bytes.get(j) != Some(&b':') {
                            return None;
                        }
                        j += 1;
                        while j < bytes.len() && (bytes[j] as char).is_ascii_whitespace() {
                            j += 1;
                        }
                        let value_start = j;
                        if bytes.get(j) != Some(&b'"') {
                            return None;
                        }
                        j += 1;
                        while j < bytes.len() && bytes[j] != b'"' {
                            if bytes[j] == b'\\' {
                                j += 1;
                            }
                            j += 1;
                        }
                        return serde_json::from_slice::<String>(bytes.get(value_start..j + 1)?).ok();
                    }
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

fn stem(file: &Path) -> String {
    file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
}

fn modified_iso(time: SystemTime) -> String {
    iso(OffsetDateTime::from(time))
}

/// Every `.underleaf` file under `root`, newest first, or only the trashed ones, last trashed first.
/// Hidden folders and node_modules are skipped.
pub fn list_documents(root: &Path, open_paths: &[PathBuf], trashed: bool) -> Listing {
    let root = dunce::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let open_paths: std::collections::HashSet<_> = open_paths.iter().map(|p| dunce::canonicalize(p).unwrap_or_else(|_| p.clone())).collect();
    let mut found: Vec<PathBuf> = vec![];
    let mut truncated = false;
    fn walk(directory: &Path, depth: usize, found: &mut Vec<PathBuf>, truncated: &mut bool) {
        let Ok(entries) = fs::read_dir(directory) else { return };
        for entry in entries.flatten() {
            if found.len() >= MAX_FILES {
                *truncated = true;
                return;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                if depth < MAX_DEPTH && name != "node_modules" {
                    walk(&entry.path(), depth + 1, found, truncated);
                }
            } else if kind.is_file() && name.ends_with(".underleaf") {
                found.push(entry.path());
            }
        }
    }
    walk(&root, 0, &mut found, &mut truncated);
    let mut files: Vec<FileSummary> = found
        .into_iter()
        .filter_map(|file| {
            if read_flags(&file).trashed != trashed {
                return None;
            }
            let meta = fs::metadata(&file).ok()?;
            let relative = file.strip_prefix(&root).unwrap_or(&file);
            Some(FileSummary {
                path: relative.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/"),
                title: read_title(&file).unwrap_or_else(|| stem(&file)),
                modified_at: modified_iso(meta.modified().ok()?),
                size: meta.len(),
                open: open_paths.contains(&file),
                trashed_at: if trashed { flags_written(&file) } else { None },
            })
        })
        .collect();
    files.sort_by(|a, b| b.trashed_at.cmp(&a.trashed_at).then_with(|| b.modified_at.cmp(&a.modified_at)));
    Listing { files, truncated }
}

/// A file name from a title: letters, digits, spaces and dashes, never empty.
pub fn file_name_for_title(title: &str) -> String {
    let cleaned: String = title.chars().filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '_' | '-')).collect();
    let base: String = cleaned.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
    let base = base.trim();
    if base.is_empty() { "Untitled".into() } else { base.into() }
}

/// Writes a new document named after `title` in `directory`; never overwrites, adds " 2", " 3", … instead.
pub fn write_unique(root: &Path, directory: &str, title: &str, write: impl Fn(&Path) -> Result<()>) -> Result<PathBuf> {
    let base = file_name_for_title(title);
    for attempt in 1..=100 {
        let name = if attempt == 1 { format!("{base}.underleaf") } else { format!("{base} {attempt}.underleaf") };
        let relative = if directory.is_empty() { name } else { format!("{directory}/{name}") };
        let file = resolve_project_path(root, &relative, true)?;
        if file.exists() {
            continue;
        }
        match write(&file) {
            Ok(()) => return Ok(file),
            Err(StoreError::Conflict(_)) => continue,
            Err(_) if file.exists() => continue,
            Err(e) => return Err(e),
        }
    }
    Err(StoreError::Conflict("Pick another title: too many documents already use this one.".into()))
}

/// Creates a blank document in `root` that starts with these publishing settings.
pub fn create_document_with(root: &Path, title: &str, publishing: serde_json::Map<String, Value>) -> Result<PathBuf> {
    let title = if title.trim().is_empty() { "Untitled" } else { title.trim() };
    let mut document = create_blank_document(title, &uuid::Uuid::new_v4().to_string(), &iso(OffsetDateTime::now_utc()));
    document.publishing = publishing;
    write_unique(root, "", title, |file| write_atomic(file, &document.to_file_bytes(), &WriteOptions::default()).map(|_| ()))
}

/// Imports `.uleaf` (or `.underleaf`) bytes into `root` as a new document.
pub fn import_document(root: &Path, bytes: &[u8]) -> Result<PathBuf> {
    let imported: Imported = unpack_uleaf(bytes)?;
    write_unique(root, "", &imported.document.title.clone(), |file| write_imported_document(file, &imported))
}

pub fn trash_document(file: &Path) -> Result<()> {
    write_flags(file, Flags { trashed: true, ..read_flags(file) })
}

pub fn restore_document(file: &Path) -> Result<()> {
    write_flags(file, Flags { trashed: false, ..read_flags(file) })
}

/// Deletes a trashed document for good: the file, its images, its history and its flags.
pub fn delete_document(file: &Path) -> Result<()> {
    if !read_flags(file).trashed {
        return Err(StoreError::Conflict("Move the document to the trash before deleting it.".into()));
    }
    remove_document_files(file);
    Ok(())
}

/// The older named checkpoints, `<name>.versions`.
pub fn checkpoints_file(file: &Path) -> PathBuf {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    file.with_file_name(format!("{name}.versions"))
}

/// Everything kept beside a document for it: its images, history, checkpoints, flags, agent chats and write receipts.
/// Delete removes them all and Rename takes them along.
fn companions(file: &Path) -> [PathBuf; 7] {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    [
        file.with_file_name(asset_directory(file)),
        crate::history::history_directory(file),
        checkpoints_file(file),
        flags_file(file),
        crate::chats::chats_file(file),
        file.with_file_name(format!(".{name}.operations")),
        file.with_file_name(format!(".{name}.operation-identities")),
    ]
}

/// Removes a document with everything kept beside it. The app's Delete and the MCP server's `delete` both end
/// here, so neither leaves anything the other would.
pub fn remove_document_files(file: &Path) {
    let _ = fs::remove_file(file);
    for path in companions(file) {
        let _ = if path.is_dir() { fs::remove_dir_all(&path) } else { fs::remove_file(&path) };
    }
    // The write lock goes too (a delete's own receipt, in `.lifecycle`, stays for retries).
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let _ = fs::remove_file(file.with_file_name(format!(".{name}.lock")));
}

fn read_document_value(file: &Path) -> Result<Map<String, Value>> {
    let bytes = read_bounded(file, DEFAULT_FILE_LIMIT)?;
    match serde_json::from_slice::<Value>(&bytes) {
        Ok(Value::Object(map)) => Ok(map),
        _ => Err(StoreError::InvalidInput("This file is not an Underleaf document.".into())),
    }
}

fn document_bytes(value: &Value) -> Result<Vec<u8>> {
    let mut bytes = serde_json::to_vec_pretty(value).map_err(|e| StoreError::Storage(e.to_string()))?;
    bytes.push(b'\n');
    Ok(bytes)
}

/// Another document in the same folder already called `title` (ignoring case), if any.
fn title_taken_by(file: &Path, title: &str) -> Option<PathBuf> {
    let directory = file.parent()?;
    let wanted = title.trim().to_lowercase();
    for entry in fs::read_dir(directory).ok()?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let other = entry.path();
        if !entry.file_type().ok()?.is_file() || !name.ends_with(".underleaf") || name.starts_with('.') || other == file {
            continue;
        }
        let other_title = read_title(&other).unwrap_or_else(|| stem(&other));
        if other_title.trim().to_lowercase() == wanted && !read_flags(&other).trashed {
            return Some(other);
        }
    }
    None
}

/// Moves a document and what lives beside it to `target`.
fn move_document_files(file: &Path, target: &Path) -> Result<()> {
    rename_no_clobber(file, target)?;
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    for (source, destination) in companions(file).into_iter().zip(companions(target)) {
        if !source.exists() {
            continue;
        }
        let result = if destination.exists() || fs::symlink_metadata(&destination).is_ok() {
            Err(StoreError::Conflict(format!("{} already exists.", destination.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())))
        } else {
            rename_no_clobber(&source, &destination)
        };
        if let Err(error) = result {
            for (old_src, old_dst) in moved.into_iter().rev() {
                if let Err(rollback_err) = rename_no_clobber(&old_dst, &old_src) {
                    eprintln!("underleaf: could not roll back {} to {}: {rollback_err}", old_dst.display(), old_src.display());
                }
            }
            if let Err(rollback_err) = rename_no_clobber(target, file) {
                eprintln!("underleaf: could not roll back {} to {}: {rollback_err}", target.display(), file.display());
            }
            return Err(error);
        }
        moved.push((source, destination));
    }
    Ok(())
}

/// Serializes renames in this process: the title check and the move happen as one step.
static RENAME_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Renames `from` to `to` only if nothing is at `to`, even if another process makes it meanwhile: a plain rename
/// replaces what is there. A file is linked under the new name first (which fails if the name is taken), then
/// the old name removed; a folder, or a file system without links, falls back to a check and a rename.
fn rename_no_clobber(from: &Path, to: &Path) -> Result<()> {
    if from.is_file() {
        match fs::hard_link(from, to) {
            Ok(()) => {
                fs::remove_file(from)?;
                return Ok(());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                return Err(StoreError::Conflict(format!("{} already exists.", to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())));
            }
            Err(_) => {}
        }
    }
    if to.exists() || fs::symlink_metadata(to).is_ok() {
        return Err(StoreError::Conflict(format!("{} already exists.", to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())));
    }
    fs::rename(from, to)?;
    Ok(())
}

/// Gives a document a new title. Two documents in one folder never share a
/// title. With `rename_file` the file and its companions take a name from the
/// title too. Returns the document's path afterwards.
pub fn rename_document(file: &Path, title: &str, rename_file: bool) -> Result<PathBuf> {
    let _serial = RENAME_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _source = FileLock::acquire(file)?;
    // The digest also guards against changes from programs that do not take the lock.
    let read = file_digest(&read_bounded(file, DEFAULT_FILE_LIMIT)?);
    let mut document = read_document_value(file)?;
    let next = if title.trim().is_empty() { "Untitled" } else { title.trim() };
    if title_taken_by(file, next).is_some() {
        return Err(StoreError::Conflict(format!("Another document is already called “{next}”.")));
    }
    document.insert("title".into(), Value::String(next.into()));
    document.insert("updatedAt".into(), Value::String(iso(OffsetDateTime::now_utc())));
    let base = file_name_for_title(next);
    let options = WriteOptions { expected_digest: Some(read), ..Default::default() };
    let document = Value::Object(document);
    if rename_file && stem(file) != base {
        let old_assets = asset_directory(file);
        for attempt in 1..=100 {
            let name = if attempt == 1 { format!("{base}.underleaf") } else { format!("{base} {attempt}.underleaf") };
            let target = file.with_file_name(name);
            if target == file {
                break;
            }
            if target.symlink_metadata().is_ok() {
                continue;
            }
            let _destination = FileLock::acquire(&target)?;
            let mut copy = document.clone();
            crate::uleaf::rewrite_asset_paths(&mut copy, &old_assets, &asset_directory(&target));
            let bytes = document_bytes(&copy)?;
            match move_document_files(file, &target) {
                Ok(()) => {
                    if let Err(error) = publish_under_lock(&target, &bytes, &options) {
                        if let Err(rollback) = move_document_files(&target, file) {
                            return Err(StoreError::Storage(format!("The document moved to {} but could not be updated ({error}) or moved back ({rollback}).", target.display())));
                        }
                        return Err(error);
                    }
                    return Ok(target);
                }
                Err(StoreError::Conflict(_)) => continue,
                Err(e) => return Err(e),
            }
        }
    }
    publish_under_lock(file, &document_bytes(&document)?, &options)?;
    Ok(file.to_path_buf())
}

fn copy_dir(from: &Path, to: &Path) -> Result<()> {
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            fs::create_dir(&target)?;
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// Copies a document (with its images) beside the original as "<title> copy".
pub fn duplicate_document(root: &Path, file: &Path) -> Result<PathBuf> {
    let _source = FileLock::acquire(file)?;
    let mut document = read_document_value(file)?;
    let current = document.get("title").and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty()).map(str::to_string).unwrap_or_else(|| stem(file));
    let title = format!("{current} copy");
    let now = iso(OffsetDateTime::now_utc());
    document.insert("id".into(), Value::String(uuid::Uuid::new_v4().to_string()));
    document.insert("title".into(), Value::String(title.clone()));
    document.insert("createdAt".into(), Value::String(now.clone()));
    document.insert("updatedAt".into(), Value::String(now));
    let relative_dir = file.parent().and_then(|p| p.strip_prefix(dunce::canonicalize(root).unwrap_or_else(|_| root.to_path_buf())).ok()).map(|p| p.to_string_lossy().replace('\\', "/")).unwrap_or_default();
    let old_assets = asset_directory(file);
    let source_assets = file.with_file_name(&old_assets);
    let chats = crate::chats::read_chats(file);
    write_unique(root, &relative_dir, &title, |target| {
        let mut copy = Value::Object(document.clone());
        let new_assets = asset_directory(target);
        crate::uleaf::rewrite_asset_paths(&mut copy, &old_assets, &new_assets);
        let bytes = document_bytes(&copy)?;
        let _destination = FileLock::acquire(target)?;
        if target.symlink_metadata().is_ok() {
            return Err(StoreError::Conflict(format!("{} already exists.", target.display())));
        }
        let assets = target.with_file_name(new_assets);
        let copy_assets = source_assets.is_dir();
        if copy_assets {
            match fs::create_dir(&assets) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                    return Err(StoreError::Conflict(format!("{} already exists.", assets.display())));
                }
                Err(error) => return Err(error.into()),
            }
        }
        let options = WriteOptions::default();
        let mut copied_chats = false;
        let result = (|| {
            if copy_assets {
                copy_dir(&source_assets, &assets)?;
            }
            if let Some(chats) = &chats {
                crate::chats::write_chats_with_options(target, chats, &options)?;
                copied_chats = true;
            }
            publish_under_lock(target, &bytes, &options).map(|_| ())
        })();
        if result.is_err() {
            if copied_chats {
                let _ = fs::remove_file(crate::chats::chats_file(target));
            }
            if copy_assets {
                let _ = fs::remove_dir_all(assets);
            }
        }
        result
    })
}

/// The first blocks of a document, as plain text, for the home screen's cards.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct PreviewBlock {
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

fn plain_text(node: &Value, separator: &str) -> String {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        return text.to_string();
    }
    node.get("children").and_then(Value::as_array).map(|c| c.iter().map(|n| plain_text(n, separator)).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(separator)).unwrap_or_default()
}

fn clip(text: &str) -> String {
    // Runs of spaces (not newlines) collapse; newline runs lose their indentation.
    let mut out = String::new();
    let mut last_space = false;
    for c in text.chars() {
        if c == '\n' {
            while out.ends_with(' ') {
                out.pop();
            }
            out.push('\n');
            last_space = true;
        } else if c.is_whitespace() {
            if !last_space {
                out.push(' ');
            }
            last_space = true;
        } else {
            out.push(c);
            last_space = false;
        }
    }
    let flat = out.trim().to_string();
    if flat.chars().count() > MAX_PREVIEW_TEXT { format!("{}…", flat.chars().take(MAX_PREVIEW_TEXT - 1).collect::<String>()) } else { flat }
}

pub fn preview_block(node: &Value) -> Option<PreviewBlock> {
    node.as_object()?;
    let kind = node.get("type").and_then(Value::as_str).unwrap_or("p");
    if matches!(kind, "hr" | "pagebreak") {
        return Some(PreviewBlock { kind: "divider", text: None });
    }
    if matches!(kind, "img" | "image" | "media_embed") {
        return Some(PreviewBlock { kind: "media", text: None });
    }
    let (label, separator) = match kind {
        k if k.len() == 2 && k.starts_with('h') && k.as_bytes()[1].is_ascii_digit() && k != "h0" => ("heading", ""),
        "code_block" => ("code", "\n"),
        "table" => ("table", " · "),
        _ => ("body", ""),
    };
    let text = clip(&plain_text(node, separator));
    if !text.is_empty() {
        Some(PreviewBlock { kind: label, text: Some(text) })
    } else if label == "table" {
        Some(PreviewBlock { kind: label, text: None })
    } else {
        None
    }
}

pub fn read_preview(file: &Path) -> Vec<PreviewBlock> {
    // Only a plain file is read: a pipe or a device named .underleaf would never end.
    let Ok(bytes) = read_bounded(file, MAX_PREVIEW_FILE_BYTES) else { return vec![] };
    let Ok(document) = serde_json::from_slice::<Value>(&bytes) else { return vec![] };
    let Some(content) = document.get("content").and_then(Value::as_array) else { return vec![] };
    content.iter().filter_map(preview_block).take(MAX_PREVIEW_BLOCKS).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_document(root: &Path, title: &str) -> Result<PathBuf> {
        create_document_with(root, title, Default::default())
    }

    fn library() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn creates_unique_documents_and_lists_them() {
        let dir = library();
        let a = create_document(dir.path(), "My Paper").unwrap();
        let b = create_document(dir.path(), "My Paper").unwrap();
        assert!(a.ends_with("My Paper.underleaf") && b.ends_with("My Paper 2.underleaf"));
        let listing = list_documents(dir.path(), std::slice::from_ref(&a), false);
        assert_eq!(listing.files.len(), 2);
        assert!(listing.files.iter().any(|f| f.path == "My Paper.underleaf" && f.open && f.title == "My Paper"));
        assert!(!listing.truncated);
    }

    #[test]
    fn trash_restore_delete() {
        let dir = library();
        let file = create_document(dir.path(), "Gone").unwrap();
        assert!(matches!(delete_document(&file), Err(StoreError::Conflict(_))));
        trash_document(&file).unwrap();
        assert!(list_documents(dir.path(), &[], false).files.is_empty());
        assert_eq!(list_documents(dir.path(), &[], true).files.len(), 1);
        restore_document(&file).unwrap();
        assert_eq!(list_documents(dir.path(), &[], false).files.len(), 1);
        trash_document(&file).unwrap();
        delete_document(&file).unwrap();
        assert!(!file.exists() && !flags_file(&file).exists());
    }

    #[test]
    fn rename_moves_companions_and_refuses_taken_titles() {
        let dir = library();
        let file = create_document(dir.path(), "Old").unwrap();
        create_document(dir.path(), "Taken").unwrap();
        fs::create_dir(file.with_file_name("Old.assets")).unwrap();
        fs::write(file.with_file_name("Old.assets/p.png"), b"x").unwrap();
        crate::history::record_version(&file, &crate::history::RecordInput { bytes: &fs::read(&file).unwrap(), author: crate::history::Author { kind: crate::history::AuthorKind::Person, name: None }, summary: "s".into(), operation_id: None, label: None, previous: None, coalesce: false, now: None }).unwrap();
        assert!(matches!(rename_document(&file, "taken", true), Err(StoreError::Conflict(m)) if m.contains("already called")));
        let moved = rename_document(&file, "Brand New", true).unwrap();
        assert!(moved.ends_with("Brand New.underleaf") && !file.exists());
        assert!(moved.with_file_name("Brand New.assets/p.png").exists());
        assert_eq!(crate::history::list_versions(&moved).unwrap().len(), 1);
        assert_eq!(read_title(&moved).as_deref(), Some("Brand New"));
    }

    #[test]
    fn duplicates_with_images() {
        let dir = library();
        let file = create_document(dir.path(), "Orig").unwrap();
        fs::create_dir(file.with_file_name("Orig.assets")).unwrap();
        fs::write(file.with_file_name("Orig.assets/p.png"), b"x").unwrap();
        let copy = duplicate_document(dir.path(), &file).unwrap();
        assert!(copy.ends_with("Orig copy.underleaf"));
        assert!(copy.with_file_name("Orig copy.assets/p.png").exists());
        assert_eq!(read_title(&copy).as_deref(), Some("Orig copy"));
    }

    #[test]
    fn previews_the_first_blocks() {
        let dir = library();
        let file = dir.path().join("p.underleaf");
        let doc = serde_json::json!({"content": [
            {"id":"h","type":"h1","children":[{"text":"Title"}]},
            {"id":"p","type":"p","children":[{"text":"Some   text"}]},
            {"id":"e","type":"p","children":[{"text":""}]},
            {"id":"d","type":"hr","children":[{"text":""}]},
        ]});
        fs::write(&file, doc.to_string()).unwrap();
        let blocks = read_preview(&file);
        assert_eq!(blocks, vec![PreviewBlock { kind: "heading", text: Some("Title".into()) }, PreviewBlock { kind: "body", text: Some("Some text".into()) }, PreviewBlock { kind: "divider", text: None }]);
    }

    #[test]
    fn file_names() {
        assert_eq!(file_name_for_title("A: B/C?"), "A BC");
        assert_eq!(file_name_for_title("???"), "Untitled");
    }
}

#[cfg(test)]
mod title_tests {
    use super::*;

    #[test]
    fn the_title_is_the_documents_own_not_a_blocks() {
        assert_eq!(top_level_title(br#"{"content":[{"type":"callout","title":"Note"}],"title":"Real"}"#).as_deref(), Some("Real"));
        assert_eq!(top_level_title(br#"{"title":"A \"q\" b","content":[]}"#).as_deref(), Some("A \"q\" b"));
        assert_eq!(top_level_title(br#"{"content":[{"title":"x"}]"#), None);
    }

    #[test]
    fn every_document_is_listed_past_five_hundred() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..700 {
            fs::write(dir.path().join(format!("d{i}.underleaf")), format!(r#"{{"title":"Doc {i}"}}"#)).unwrap();
        }
        let listing = list_documents(dir.path(), &[], false);
        assert_eq!(listing.files.len(), 700);
        assert!(!listing.truncated);
    }

    #[test]
    fn two_renames_to_one_title_never_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.underleaf");
        let b = dir.path().join("b.underleaf");
        fs::write(&a, r#"{"title":"a"}"#).unwrap();
        fs::write(&b, r#"{"title":"b"}"#).unwrap();
        let (ta, tb) = (a.clone(), b.clone());
        let one = std::thread::spawn(move || rename_document(&ta, "Same", true));
        let two = std::thread::spawn(move || rename_document(&tb, "Same", true));
        let results = [one.join().unwrap(), two.join().unwrap()];
        let files: Vec<_> = fs::read_dir(dir.path()).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().ends_with(".underleaf") && !e.file_name().to_string_lossy().starts_with('.')).collect();
        assert_eq!(files.len(), 2, "{results:?}");
        assert!(results.iter().filter(|r| r.is_ok()).count() >= 1);
    }

    #[test]
    fn a_rename_never_replaces_a_file_that_appears_meanwhile() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.underleaf");
        let taken = dir.path().join("t.underleaf");
        fs::write(&a, "a").unwrap();
        fs::write(&taken, "keep").unwrap();
        assert!(rename_no_clobber(&a, &taken).is_err());
        assert_eq!(fs::read_to_string(&taken).unwrap(), "keep");
    }

    #[test]
    fn rename_rolls_back_when_companion_destination_exists() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Old.underleaf");
        fs::write(&file, r#"{"title":"Old"}"#).unwrap();
        let target = dir.path().join("New.underleaf");
        fs::create_dir(file.with_file_name("Old.assets")).unwrap();
        fs::write(file.with_file_name("Old.assets/keep.png"), b"old").unwrap();
        fs::create_dir(dir.path().join("New.assets")).unwrap();
        fs::write(dir.path().join("New.assets/stale.png"), b"stale").unwrap();
        assert!(matches!(move_document_files(&file, &target), Err(StoreError::Conflict(_))));
        assert!(file.exists() && !target.exists());
        assert!(file.with_file_name("Old.assets/keep.png").exists());
        assert!(dir.path().join("New.assets/stale.png").exists());
    }
}

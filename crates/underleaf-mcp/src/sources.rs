//! `underleaf_sources`: the material the person gave the agent for a document, read-only. The app starts the
//! server with `--sources <folder>` for the files attached to a message (kept in `<name>.assets/attachments/`)
//! and for each folder the person added to the document as its sources, like a project's knowledge, and with
//! `--document <file>` for the document they are for. `list` names the files; `read` returns a text file's text
//! (PDF and Word too), or an image to look at with the Markdown that places it in the document.

use std::io::Read;
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value};

pub const TOOL: &str = "underleaf_sources";
/// Entries one `list` answer shows; ask again with `offset` for more.
const PAGE: usize = 200;
/// Matches one `search` answer shows.
const MAX_MATCHES: usize = 100;
/// How far a walk goes, so a huge folder stays cheap: files looked at, and folders deep.
const MAX_WALKED: usize = 20_000;
// A tree of empty folders or skipped entries must also have a stopping point.
const MAX_ENTRIES: usize = MAX_WALKED * 2;
const MAX_DEPTH: usize = 12;
/// Files larger than this are not searched (read them in parts instead).
const MAX_SEARCH_BYTES: u64 = 4 * 1024 * 1024;
const CHUNK_CHARS: usize = 40_000;
const MAX_READ_BYTES: u64 = 60 * 1024 * 1024;
/// Images larger than this, or wider or taller than `VIEW_EDGE`, are sent to the agent scaled down as JPEG.
const MAX_IMAGE_BYTES: usize = 3_500_000;
const VIEW_EDGE: u32 = 1568;

#[derive(Debug, Default)]
pub struct SourcesConfig {
    /// Folders the agent may read: the message's attachments and the document's source folders.
    pub folders: Vec<PathBuf>,
    /// The document the material is for; images outside its folder are copied beside it once a write uses them.
    pub document: Option<PathBuf>,
    /// Images read from outside the document's folder, by the path `read` gave them beside the document. Reading
    /// changes nothing; the copy is made only when a write names that path (`materialize`).
    pub placed: std::sync::Mutex<std::collections::HashMap<String, PathBuf>>,
}

impl SourcesConfig {
    pub fn is_empty(&self) -> bool {
        self.folders.is_empty()
    }

    /// Copies beside the document the images `read` placed that this write's input names.
    pub fn materialize(&self, input: &str) {
        let Some(folder) = self.document.as_ref().and_then(|d| d.parent()).and_then(|f| std::fs::canonicalize(f).ok()) else { return };
        let Ok(placed) = self.placed.lock() else { return };
        for (relative, source) in placed.iter() {
            let target = folder.join(relative);
            if input.contains(relative.as_str()) && !target.exists() {
                if let (Some(parent), Ok(bytes)) = (target.parent(), std::fs::read(source)) {
                    if std::fs::create_dir_all(parent).is_ok() {
                        let _ = std::fs::write(&target, bytes);
                    }
                }
            }
        }
    }
}

pub struct SourceOutput {
    pub text: String,
    /// `(mime type, base64)` of an image for the agent to look at.
    pub image: Option<(String, String)>,
    pub is_error: bool,
}

fn failure(message: impl Into<String>) -> SourceOutput {
    SourceOutput { text: message.into(), image: None, is_error: true }
}

pub fn definition() -> Value {
    json!({
        "name": TOOL,
        "description": "The material the person gave you for this document (read-only): files attached to their message and the document's source folders. Nothing is read until you ask, so open only what the request needs. Actions: list{path?, glob?, offset?} (without glob: one folder's files and subfolders, the source folders themselves when path is left out; with glob such as \"**/*.md\" or \"*valve*\": every matching file below path), search{pattern, glob?, path?, ignoreCase?} (a regular expression over the text, Markdown, code, CSV and Word files, answering path:line: text; PDFs are not searched, read them), read{path, offset?} (a text, PDF or Word file's text, 40,000 characters at a time from offset; an image to look at, with the Markdown that places it in the document). Place images with the Markdown read returns, beside the text they belong to.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": { "type": "string", "enum": ["list", "search", "read"] },
                "path": { "type": "string", "description": "A file (read) or folder (list, search) as list returned it." },
                "glob": { "type": "string", "description": "list and search: only files whose path below the folder matches, e.g. \"**/*.md\", \"notes/*\", \"*.{png,jpg}\". Without a slash it matches the file name." },
                "pattern": { "type": "string", "description": "search: a regular expression (Rust syntax)." },
                "ignoreCase": { "type": "boolean" },
                "offset": { "type": "integer", "minimum": 0, "description": "read: the character to start from. list: the entry to start from." }
            },
            "required": ["action"],
            "additionalProperties": false
        },
        "annotations": { "readOnlyHint": true, "openWorldHint": false }
    })
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Image,
    Text,
    Pdf,
    Word,
    Other,
}

impl Kind {
    fn label(self) -> &'static str {
        match self {
            Kind::Image => "image",
            Kind::Text => "text",
            Kind::Pdf => "pdf",
            Kind::Word => "word",
            Kind::Other => "other",
        }
    }
}

const TEXT_EXTENSIONS: &[&str] = &[
    "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "yaml", "yml", "toml", "xml", "html", "htm", "tex", "bib", "rst", "org", "log", "ini", "cfg", "conf", "sql", "rs", "py", "js", "mjs", "cjs", "ts",
    "tsx", "jsx", "go", "java", "kt", "swift", "c", "h", "cpp", "hpp", "cc", "cs", "rb", "php", "sh", "zsh", "bash", "ps1", "r", "m", "scala", "lua", "dart", "css", "scss", "vue", "svelte", "ipynb", "srt", "vtt",
];
const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "svg", "heic", "heif", "avif"];

pub fn kind_of(path: &Path) -> Kind {
    let extension = path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    if IMAGE_EXTENSIONS.contains(&extension.as_str()) {
        Kind::Image
    } else if extension == "pdf" {
        Kind::Pdf
    } else if extension == "docx" {
        Kind::Word
    } else if TEXT_EXTENSIONS.contains(&extension.as_str()) || extension.is_empty() {
        Kind::Text
    } else {
        Kind::Other
    }
}

fn skipped(name: &str) -> bool {
    name.starts_with('.') || matches!(name, "node_modules" | "target" | "__pycache__" | "dist" | "build")
}

/// Bound enumeration before sorting: WalkDir's built-in sort reads a whole directory
/// even when filter_entry is about to prune it.
fn scan(dir: &Path, mut visit: impl FnMut(walkdir::DirEntry) -> bool) -> bool {
    let mut complete = true;
    let mut entries = walkdir::WalkDir::new(dir)
        .follow_root_links(false)
        .max_open(MAX_DEPTH + 2)
        .min_depth(1)
        .max_depth(MAX_DEPTH + 1)
        .into_iter();
    let mut remaining = MAX_ENTRIES;
    while let Some(entry) = entries.next() {
        if remaining == 0 {
            complete = false;
            break;
        }
        remaining -= 1;
        let Ok(entry) = entry else { continue };
        if skipped(&entry.file_name().to_string_lossy()) {
            if entry.file_type().is_dir() {
                entries.skip_current_dir();
            }
        } else if entry.file_type().is_dir() && entry.depth() > MAX_DEPTH {
            complete = false;
        } else if entry.file_type().is_file() && !visit(entry) {
            return false;
        }
    }
    complete
}

fn walk(dir: &Path, limit: usize, visit: impl FnMut(&Path) -> bool) -> bool {
    let mut files = Vec::new();
    let complete = scan(dir, |entry| {
        files.push(entry.into_path());
        true
    });
    // Path ordering compares components, so pagination follows folder order.
    files.sort_unstable();
    files.iter().take(limit).map(PathBuf::as_path).all(visit) && files.len() <= limit && complete
}

fn size_label(bytes: u64) -> String {
    if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    } else if bytes >= 1024 {
        format!("{} KB", bytes / 1024)
    } else {
        format!("{bytes} B")
    }
}

fn file_line(file: &Path) -> String {
    let size = std::fs::metadata(file).map(|m| m.len()).unwrap_or(0);
    format!("{}\t{}\t{}", file.to_string_lossy(), kind_of(file).label(), size_label(size))
}

/// A bare file name matches at any depth; a path is relative to the source folder.
fn source_glob(glob: &str) -> Result<globset::GlobSet, String> {
    let pattern = if glob.contains('/') { glob.to_owned() } else { format!("**/{glob}") };
    globset::GlobBuilder::new(&pattern)
        .literal_separator(true)
        .case_insensitive(true)
        .build()
        .and_then(|glob| globset::GlobSetBuilder::new().add(glob).build())
        .map_err(|_| format!("{glob} is not a glob this tool reads."))
}

fn slashed(path: &Path) -> String {
    path.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/")
}

/// The folders a `list` or `search` looks in: the one named (inside a source folder), or every source folder.
fn roots(config: &SourcesConfig, path: Option<&str>) -> Result<Vec<PathBuf>, String> {
    match path {
        Some(path) if !path.trim().is_empty() => {
            let folder = std::fs::canonicalize(path).map_err(|_| format!("{path} is not a folder you were given. Use a path from list."))?;
            let inside = config.folders.iter().filter_map(|f| std::fs::canonicalize(f).ok()).any(|root| folder.starts_with(&root));
            if !inside || !folder.is_dir() {
                return Err(format!("{path} is not a folder you were given. Use a path from list."));
            }
            Ok(vec![folder])
        }
        _ => Ok(config.folders.iter().filter(|f| f.is_dir()).filter_map(|f| {
            // Resolve only explicitly granted root links. Preserve other paths as supplied.
            if f.is_symlink() { f.canonicalize().ok() } else { Some(f.clone()) }
        }).collect()),
    }
}

fn page<T>(entries: Vec<T>, offset: usize, more: bool, what: &str, line: impl Fn(T) -> String) -> SourceOutput {
    let total = entries.len();
    let shown: Vec<String> = entries.into_iter().skip(offset).take(PAGE).map(line).collect();
    let mut text = if shown.is_empty() { format!("No {what}.") } else { shown.join("\n") };
    let end = offset + shown.len();
    if end < total {
        text.push_str(&format!("\n[{total} {what}{}; list again with offset {end} for more]", if more { " or more" } else { "" }));
    } else if more {
        text.push_str("\n[the folder is too large to look through completely; narrow it with path or glob]");
    }
    SourceOutput { text, image: None, is_error: false }
}

fn list(config: &SourcesConfig, path: Option<&str>, glob: Option<&str>, offset: usize) -> SourceOutput {
    let roots = match roots(config, path) {
        Ok(roots) => roots,
        Err(message) => return failure(message),
    };
    if let Some(glob) = glob.filter(|g| !g.trim().is_empty()) {
        let matcher = match source_glob(glob) {
            Ok(m) => m,
            Err(message) => return failure(message),
        };
        let mut lines = Vec::new();
        let mut complete = true;
        for root in &roots {
            complete &= walk(root, MAX_WALKED, |file| {
                if matcher.is_match(file.strip_prefix(root).unwrap_or(file)) {
                    lines.push(file.to_owned());
                }
                true
            });
        }
        return page(lines, offset, !complete, "matching files", |file| file_line(&file));
    }
    // Without a glob: one level. Folders show how many files they hold, counted cheaply up to a limit.
    let mut entries = Vec::new();
    let mut more = false;
    if path.is_none_or(|p| p.trim().is_empty()) {
        entries.extend(roots.into_iter().map(|root| (false, root)));
    } else if let Ok(mut children) = std::fs::read_dir(&roots[0]) {
        entries.extend(children.by_ref().take(MAX_ENTRIES).flatten().filter_map(|entry| {
            let kind = entry.file_type().ok()?;
            if skipped(&entry.file_name().to_string_lossy()) || !(kind.is_dir() || kind.is_file()) {
                return None;
            }
            Some((!kind.is_dir(), entry.path()))
        }));
        more = children.next().is_some();
        entries.sort_unstable();
    }
    page(entries, offset, more, "entries", |(file, path)| {
        if file { file_line(&path) } else { format!("{}/\tfolder\t{}", path.to_string_lossy(), count_label(&path)) }
    })
}

fn count_label(folder: &Path) -> String {
    let mut count = 0;
    let complete = scan(folder, |_| {
        if count == 2_000 {
            return false;
        }
        count += 1;
        true
    });
    if complete { format!("{count} files") } else { format!("{count}+ files") }
}

fn search(config: &SourcesConfig, pattern: &str, glob: Option<&str>, path: Option<&str>, ignore_case: bool) -> SourceOutput {
    let roots = match roots(config, path) {
        Ok(roots) => roots,
        Err(message) => return failure(message),
    };
    let matcher = match regex::RegexBuilder::new(pattern).case_insensitive(ignore_case).size_limit(1 << 20).build() {
        Ok(m) => m,
        Err(_) => return failure(format!("{pattern} is not a regular expression this tool reads.")),
    };
    let only = match glob.filter(|g| !g.trim().is_empty()).map(source_glob).transpose() {
        Ok(only) => only,
        Err(message) => return failure(message),
    };
    let mut lines = Vec::new();
    let mut files = 0;
    let mut complete = true;
    for root in &roots {
        complete &= walk(root, MAX_WALKED, |file| {
            if only.as_ref().is_some_and(|g| !g.is_match(file.strip_prefix(root).unwrap_or(file))) {
                return true;
            }
            let text = match kind_of(file) {
                Kind::Text if std::fs::metadata(file).map(|m| m.len()).unwrap_or(u64::MAX) <= MAX_SEARCH_BYTES => match std::fs::read(file) {
                    Ok(bytes) if !bytes.contains(&0) => String::from_utf8_lossy(&bytes).into_owned(),
                    _ => return true,
                },
                Kind::Word => match word_text(file) {
                    Ok(text) => text,
                    Err(_) => return true,
                },
                _ => return true,
            };
            let mut hit = false;
            for (number, line) in text.lines().enumerate() {
                if matcher.is_match(line) {
                    hit = true;
                    let line: String = line.trim().chars().take(300).collect();
                    lines.push(format!("{}:{}: {line}", file.to_string_lossy(), number + 1));
                    if lines.len() >= MAX_MATCHES {
                        return false;
                    }
                }
            }
            files += usize::from(hit);
            true
        });
        if lines.len() >= MAX_MATCHES {
            break;
        }
    }
    if lines.is_empty() {
        let note = if complete { "" } else { " (the folder is too large to search completely; narrow it with path or glob)" };
        return SourceOutput { text: format!("No matches for {pattern}{note}."), image: None, is_error: false };
    }
    let mut text = lines.join("\n");
    if lines.len() >= MAX_MATCHES {
        text.push_str(&format!("\n[the first {MAX_MATCHES} matches; narrow the search with a longer pattern, path or glob]"));
    } else if !complete {
        text.push_str("\n[the folder is too large to search completely; narrow it with path or glob]");
    } else {
        text.push_str(&format!("\n[{} matches in {files} files]", lines.len()));
    }
    SourceOutput { text, image: None, is_error: false }
}

/// The file, if it lies inside one of the folders (after following links and `..`).
fn allowed(config: &SourcesConfig, path: &str) -> Result<PathBuf, String> {
    let file = std::fs::canonicalize(path).map_err(|_| format!("{path} is not a file you were given. Use a path from list."))?;
    let inside = config.folders.iter().filter_map(|f| std::fs::canonicalize(f).ok()).any(|folder| file.starts_with(&folder));
    if !inside || !file.is_file() {
        return Err(format!("{path} is not a file you were given. Use a path from list."));
    }
    Ok(file)
}

fn chunk(text: &str, offset: usize, label: &str) -> SourceOutput {
    let total = text.chars().count();
    if offset >= total && total > 0 {
        return failure(format!("{label} has {total} characters; offset {offset} is past the end."));
    }
    let part: String = text.chars().skip(offset).take(CHUNK_CHARS).collect();
    let end = offset + part.chars().count();
    let note = if end < total { format!("\n\n[{label}: characters {offset} to {end} of {total}. Read again with offset {end} for the rest.]") } else { String::new() };
    SourceOutput { text: format!("{part}{note}"), image: None, is_error: false }
}

fn pdf_text(file: &Path) -> Result<String, String> {
    let bytes = std::fs::read(file).map_err(|e| e.to_string())?;
    let result = std::panic::catch_unwind(|| pdf_extract::extract_text_from_mem(&bytes));
    match result {
        Ok(Ok(text)) if !text.trim().is_empty() => Ok(text),
        Ok(Ok(_)) => Err("This PDF has no text to read (it may be scanned pages).".into()),
        _ => Err("This PDF could not be read.".into()),
    }
}

fn word_text(file: &Path) -> Result<String, String> {
    let reader = std::fs::File::open(file).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(reader).map_err(|_| "This Word file could not be read.".to_string())?;
    let mut xml = String::new();
    // The text is read only up to a limit: a small file can unpack to gigabytes.
    const MAX_XML: u64 = 64 * 1024 * 1024;
    let entry = archive.by_name("word/document.xml").map_err(|_| "This Word file could not be read.".to_string())?;
    entry.take(MAX_XML + 1).read_to_string(&mut xml).map_err(|_| "This Word file could not be read.".to_string())?;
    if xml.len() as u64 > MAX_XML {
        return Err("This Word file's text is too large to read (over 64 MB unpacked).".into());
    }
    let breaks = regex::Regex::new(r"</w:p>|<w:br[^>]*/>|<w:tab[^>]*/>").unwrap();
    let tags = regex::Regex::new(r"<[^>]+>").unwrap();
    let text = breaks.replace_all(&xml, |c: &regex::Captures| if c[0].starts_with("<w:tab") { "\t" } else { "\n" });
    let text = tags.replace_all(&text, "");
    Ok(text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&"))
}

fn safe_name(name: &str) -> String {
    let cleaned: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '-' }).collect();
    let trimmed = cleaned.trim_matches('-');
    if trimmed.is_empty() { "image".into() } else { trimmed.chars().take(80).collect() }
}

/// The URL that places this image in the document: its path relative to the document's folder, copying it into
/// `<name>.assets/sources/` first when it lies outside that folder (the page only shows the document's own files).
fn placed_url(config: &SourcesConfig, file: &Path) -> Option<String> {
    let document = config.document.as_ref()?;
    let folder = std::fs::canonicalize(document.parent()?).ok()?;
    let stem = document.file_name()?.to_string_lossy().trim_end_matches(".underleaf").trim_end_matches(".uleaf").to_string();
    let relative = match file.strip_prefix(&folder) {
        Ok(inside) => slashed(inside),
        Err(_) => {
            let bytes = std::fs::read(file).ok()?;
            let digest = underleaf_document::canonical::digest_bytes(&bytes);
            let name = format!("{}-{}", &digest[..8.min(digest.len())], safe_name(&file.file_name()?.to_string_lossy()));
            let target = PathBuf::from(format!("{stem}.assets")).join("sources").join(name);
            let relative = slashed(&target);
            if let Ok(mut placed) = config.placed.lock() {
                placed.insert(relative.clone(), file.to_path_buf());
            }
            relative
        }
    };
    Some(relative)
}

fn mime_of(extension: &str) -> Option<&'static str> {
    Some(match extension {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return None,
    })
}

/// The image as the agent should see it: as it is when small and in a format models read, else decoded and
/// scaled to `VIEW_EDGE` as JPEG. `None` when it cannot be decoded (HEIC, broken files).
fn viewable(file: &Path) -> Option<(String, String, Option<(u32, u32)>)> {
    let extension = file.extension()?.to_string_lossy().to_ascii_lowercase();
    let bytes = std::fs::read(file).ok()?;
    let decoded = image::load_from_memory(&bytes).ok();
    let size = decoded.as_ref().map(|i| (i.width(), i.height()));
    if let (Some(mime), true) = (mime_of(&extension), bytes.len() <= MAX_IMAGE_BYTES) {
        if size.is_none_or(|(w, h)| w <= VIEW_EDGE * 2 && h <= VIEW_EDGE * 2) {
            return Some((mime.to_string(), STANDARD.encode(&bytes), size));
        }
    }
    let image = decoded?;
    let scaled = if image.width() > VIEW_EDGE || image.height() > VIEW_EDGE { image.thumbnail(VIEW_EDGE, VIEW_EDGE) } else { image };
    let mut out = std::io::Cursor::new(Vec::new());
    scaled.to_rgb8().write_to(&mut out, image::ImageFormat::Jpeg).ok()?;
    Some(("image/jpeg".into(), STANDARD.encode(out.into_inner()), size))
}

fn read(config: &SourcesConfig, path: &str, offset: usize) -> SourceOutput {
    let file = match allowed(config, path) {
        Ok(file) => file,
        Err(message) => return failure(message),
    };
    let label = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if std::fs::metadata(&file).map(|m| m.len()).unwrap_or(0) > MAX_READ_BYTES {
        return failure(format!("{label} is larger than 60 MB and cannot be read."));
    }
    match kind_of(&file) {
        Kind::Image => {
            let url = placed_url(config, &file);
            let place = match &url {
                Some(url) => format!("To place it in the document, write this Markdown where it belongs (change the caption to say what it shows):\n![{}](<{url}>)", caption_of(&label)),
                None => "It cannot be placed in the document from here.".to_string(),
            };
            if file.extension().is_some_and(|e| e.eq_ignore_ascii_case("svg")) {
                let text = std::fs::read_to_string(&file).unwrap_or_default();
                return SourceOutput { text: format!("{label} is an SVG drawing:\n{}\n\n{place}", text.chars().take(CHUNK_CHARS).collect::<String>()), image: None, is_error: false };
            }
            match viewable(&file) {
                Some((mime, data, size)) => {
                    let dimensions = size.map(|(w, h)| format!(", {w} by {h} pixels")).unwrap_or_default();
                    SourceOutput { text: format!("{label} (image{dimensions}). {place}"), image: Some((mime, data)), is_error: false }
                }
                None => SourceOutput { text: format!("{label} is an image in a format that cannot be shown to you here. {place}"), image: None, is_error: false },
            }
        }
        Kind::Text => match std::fs::read(&file) {
            Ok(bytes) => chunk(&String::from_utf8_lossy(&bytes), offset, &label),
            Err(error) => failure(error.to_string()),
        },
        Kind::Pdf => match pdf_text(&file) {
            Ok(text) => chunk(&text, offset, &label),
            Err(message) => failure(message),
        },
        Kind::Word => match word_text(&file) {
            Ok(text) => chunk(&text, offset, &label),
            Err(message) => failure(message),
        },
        Kind::Other => failure(format!("{label} is not a kind of file that can be read here (text, Markdown, CSV, code, PDF, Word and images can).")),
    }
}

/// A first caption from a file name: `heart-diagram_v2.png` reads "Heart diagram v2".
fn caption_of(name: &str) -> String {
    let stem = name.rsplit_once('.').map(|(s, _)| s).unwrap_or(name);
    let words = stem.replace(['-', '_'], " ");
    let words = words.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = words.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => "Image".into(),
    }
}

pub fn run(config: &SourcesConfig, arguments: &Value) -> SourceOutput {
    match arguments.get("action").and_then(Value::as_str) {
        Some("list") => list(
            config,
            arguments.get("path").and_then(Value::as_str),
            arguments.get("glob").and_then(Value::as_str),
            arguments.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize,
        ),
        Some("search") => match arguments.get("pattern").and_then(Value::as_str).filter(|p| !p.is_empty()) {
            Some(pattern) => search(
                config,
                pattern,
                arguments.get("glob").and_then(Value::as_str),
                arguments.get("path").and_then(Value::as_str),
                arguments.get("ignoreCase").and_then(Value::as_bool).unwrap_or(false),
            ),
            None => failure("search needs a pattern."),
        },
        Some("read") => match arguments.get("path").and_then(Value::as_str) {
            Some(path) => read(config, path, arguments.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize),
            None => failure("read needs a path from list."),
        },
        _ => failure("Use action list, search or read."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, SourcesConfig) {
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("docs");
        let material = dir.path().join("material");
        std::fs::create_dir_all(docs.join("Heart guide.assets/attachments")).unwrap();
        std::fs::create_dir_all(material.join("notes")).unwrap();
        std::fs::write(docs.join("Heart guide.underleaf"), "{}").unwrap();
        std::fs::write(material.join("notes/valves.md"), "# Valves\n\nFour valves keep blood moving one way.").unwrap();
        std::fs::write(material.join(".hidden"), "secret").unwrap();
        let mut png = std::io::Cursor::new(Vec::new());
        image::RgbImage::from_pixel(40, 30, image::Rgb([200, 30, 30])).write_to(&mut png, image::ImageFormat::Png).unwrap();
        std::fs::write(material.join("heart photo.png"), png.get_ref()).unwrap();
        std::fs::write(docs.join("Heart guide.assets/attachments/scan.png"), png.get_ref()).unwrap();
        std::fs::write(dir.path().join("outside.txt"), "not yours").unwrap();
        let config = SourcesConfig { folders: vec![docs.join("Heart guide.assets/attachments"), material], document: Some(docs.join("Heart guide.underleaf")), ..Default::default() };
        (dir, config)
    }

    #[test]
    fn source_patterns_distinguish_names_and_relative_paths() {
        let names = source_glob("v?lves.{MD,txt}").unwrap();
        assert!(names.is_match("valves.md"));
        assert!(names.is_match("notes/Valves.txt"));
        assert!(!names.is_match("v/lves.txt"));
        assert!(!source_glob("notes/*.md").unwrap().is_match("notes/extra/a.md"));
        assert!(!source_glob("notes/*.md").unwrap().is_match("other/notes/a.md"));
        assert!(source_glob("notes/**/*.md").unwrap().is_match("notes/a.md"));
        assert!(source_glob("notes/**/*.md").unwrap().is_match("notes/extra/a.md"));
        assert!(source_glob("*.{md,txt").is_err());
    }

    #[test]
    fn walk_prunes_build_output_and_stops_in_name_order() {
        let dir = tempfile::tempdir().unwrap();
        for folder in ["a", "b", "dist", ".cache"] {
            let path = dir.path().join(folder);
            std::fs::create_dir(&path).unwrap();
            std::fs::write(path.join("note"), "").unwrap();
        }
        let mut names = Vec::new();
        assert!(!walk(dir.path(), 1, |file| {
            names.push(file.to_owned());
            true
        }));
        assert_eq!(names, [dir.path().join("a/note")]);
        assert!(walk(dir.path(), 2, |_| true));
        assert_eq!(count_label(dir.path()), "2 files");
    }

    #[test]
    fn depth_limit_includes_files_at_the_boundary_and_reports_truncation() {
        let dir = tempfile::tempdir().unwrap();
        let last = dir.path().join("sub/".repeat(MAX_DEPTH));
        std::fs::create_dir_all(last.join("deeper")).unwrap();
        std::fs::write(last.join("visible.md"), "needle").unwrap();
        std::fs::write(last.join("deeper/hidden.md"), "needle").unwrap();
        let config = SourcesConfig { folders: vec![dir.path().to_owned()], ..Default::default() };
        let result = search(&config, "needle", Some("*.MD"), None, false);
        assert!(result.text.contains("visible.md:1") && !result.text.contains("hidden.md"));
        assert!(result.text.contains("too large"));
    }

    #[cfg(unix)]
    #[test]
    fn follows_granted_roots_but_not_links_inside_them() {
        use std::os::unix::fs::symlink;
        let (dir, mut config) = setup();
        let root = dir.path().join("alias");
        symlink(&config.folders[1], &root).unwrap();
        symlink(dir.path().join("outside.txt"), root.join("linked.txt")).unwrap();
        symlink(dir.path().join("docs"), root.join("linked-folder")).unwrap();
        config.folders = vec![root.clone()];
        let one = list(&config, root.to_str(), None, 0);
        assert!(!one.text.contains("linked"));
        let all = list(&config, None, Some("**/*"), 0);
        assert!(all.text.contains("valves.md") && !all.text.contains("linked"));
        assert!(search(&config, "not yours", None, None, false).text.starts_with("No matches"));
    }

    #[test]
    fn lists_one_folder_at_a_time_and_skips_hidden_ones() {
        let (_dir, config) = setup();
        let top = run(&config, &json!({ "action": "list" }));
        assert!(!top.is_error);
        assert!(top.text.contains("attachments/\tfolder\t1 files"), "{}", top.text);
        assert!(top.text.contains("material/\tfolder\t2 files"), "{}", top.text);
        let material = config.folders[1].to_string_lossy().into_owned();
        let inside = run(&config, &json!({ "action": "list", "path": material }));
        assert!(inside.text.contains("notes/\tfolder\t1 files"), "{}", inside.text);
        assert!(inside.text.contains("heart photo.png\timage"));
        assert!(!inside.text.contains("valves.md") && !inside.text.contains(".hidden"));
        let all = run(&config, &json!({ "action": "list", "glob": "**/*" }));
        assert!(all.text.contains("valves.md\ttext") && all.text.contains("scan.png\timage"), "{}", all.text);
        let images = run(&config, &json!({ "action": "list", "glob": "*.{png,jpg}" }));
        assert!(images.text.contains("heart photo.png") && images.text.contains("scan.png") && !images.text.contains("valves.md"), "{}", images.text);
        let notes = run(&config, &json!({ "action": "list", "glob": "notes/*.md" }));
        assert!(notes.text.contains("valves.md") && !notes.text.contains(".png"), "{}", notes.text);
        let parent = config.folders[1].parent().unwrap().to_string_lossy().into_owned();
        assert!(run(&config, &json!({ "action": "list", "path": parent })).is_error);
    }

    #[test]
    fn searches_the_text_of_the_files() {
        let (_dir, config) = setup();
        let out = run(&config, &json!({ "action": "search", "pattern": "four VALVES", "ignoreCase": true }));
        assert!(!out.is_error);
        assert!(out.text.contains("valves.md:3: Four valves keep blood moving one way."), "{}", out.text);
        assert!(out.text.contains("1 matches in 1 files"));
        assert!(run(&config, &json!({ "action": "search", "pattern": "four valves" })).text.starts_with("No matches"));
        assert!(run(&config, &json!({ "action": "search", "pattern": "secret" })).text.starts_with("No matches"));
        assert!(run(&config, &json!({ "action": "search", "pattern": "Four", "glob": "*.txt" })).text.starts_with("No matches"));
        assert!(run(&config, &json!({ "action": "search", "pattern": "(" })).is_error);
    }

    #[test]
    fn a_large_folder_stays_cheap() {
        let dir = tempfile::tempdir().unwrap();
        for folder in 0..30 {
            let sub = dir.path().join(format!("chapter {folder:02}"));
            std::fs::create_dir_all(&sub).unwrap();
            for file in 0..100 {
                std::fs::write(sub.join(format!("note {file:03}.md")), format!("Note {folder}-{file}: the heart beats.\n")).unwrap();
            }
        }
        let config = SourcesConfig { folders: vec![dir.path().to_path_buf()], document: None, ..Default::default() };
        let started = std::time::Instant::now();
        let top = run(&config, &json!({ "action": "list" }));
        assert!(top.text.contains("2000+ files"), "{}", top.text);
        let one = run(&config, &json!({ "action": "list", "path": dir.path() }));
        assert_eq!(one.text.lines().filter(|l| l.contains("\tfolder\t100 files")).count(), 30);
        let all = run(&config, &json!({ "action": "list", "glob": "**/*.md" }));
        assert_eq!(all.text.lines().filter(|l| l.contains("\ttext\t")).count(), PAGE);
        assert!(all.text.contains("[3000 matching files; list again with offset 200 for more]"), "{}", all.text.lines().last().unwrap());
        let next = run(&config, &json!({ "action": "list", "glob": "**/*.md", "offset": 200 }));
        assert!(next.text.starts_with(&dir.path().join("chapter 02").join("note 000.md").to_string_lossy().into_owned()), "{}", next.text.lines().next().unwrap());
        let found = run(&config, &json!({ "action": "search", "pattern": "heart" }));
        assert_eq!(found.text.lines().filter(|l| l.contains(".md:1: ")).count(), MAX_MATCHES);
        assert!(found.text.contains("narrow the search"));
        let narrow = run(&config, &json!({ "action": "search", "pattern": "Note 17-42:" }));
        assert!(narrow.text.contains("1 matches in 1 files"), "{}", narrow.text);
        assert!(started.elapsed() < std::time::Duration::from_secs(10));
    }

    #[test]
    fn reads_text_and_refuses_files_outside_the_folders() {
        let (dir, config) = setup();
        let notes = config.folders[1].join("notes/valves.md");
        let out = run(&config, &json!({ "action": "read", "path": notes }));
        assert!(out.text.contains("Four valves"));
        let outside = run(&config, &json!({ "action": "read", "path": dir.path().join("outside.txt") }));
        assert!(outside.is_error);
        let sneaky = run(&config, &json!({ "action": "read", "path": config.folders[1].join("../outside.txt") }));
        assert!(sneaky.is_error);
    }

    #[test]
    fn an_image_comes_with_its_picture_and_the_markdown_that_places_it() {
        let (_dir, config) = setup();
        let attached = run(&config, &json!({ "action": "read", "path": config.folders[0].join("scan.png") }));
        assert_eq!(attached.image.as_ref().unwrap().0, "image/png");
        assert!(attached.text.contains("![Scan](<Heart guide.assets/attachments/scan.png>)"), "{}", attached.text);
        // From a folder outside the document's: reading changes nothing; a write that places it copies it beside the document.
        let photo = run(&config, &json!({ "action": "read", "path": config.folders[1].join("heart photo.png") }));
        let url = photo.text.split("](<").nth(1).unwrap().split(">)").next().unwrap().to_string();
        assert!(url.starts_with("Heart guide.assets/sources/"), "{url}");
        let placed = config.document.as_ref().unwrap().parent().unwrap().join(&url);
        assert!(!placed.exists());
        config.materialize(&format!("![Photo](<{url}>)"));
        assert!(placed.exists());
        assert!(photo.text.contains("40 by 30 pixels"));
    }

    #[test]
    fn long_text_comes_in_parts() {
        let (_dir, config) = setup();
        let long = config.folders[1].join("long.txt");
        std::fs::write(&long, "x".repeat(CHUNK_CHARS + 10)).unwrap();
        let first = run(&config, &json!({ "action": "read", "path": long }));
        assert!(first.text.contains(&format!("offset {CHUNK_CHARS}")));
        let rest = run(&config, &json!({ "action": "read", "path": long, "offset": CHUNK_CHARS }));
        assert!(rest.text.starts_with("xxxxxxxxxx") && !rest.text.contains("Read again"));
    }

    #[test]
    fn a_word_file_reads_as_text() {
        let (_dir, config) = setup();
        let file = config.folders[1].join("report.docx");
        let mut zip = zip::ZipWriter::new(std::fs::File::create(&file).unwrap());
        zip.start_file("word/document.xml", zip::write::SimpleFileOptions::default()).unwrap();
        std::io::Write::write_all(&mut zip, b"<w:document><w:body><w:p><w:r><w:t>Cardiac output &amp; rate</w:t></w:r></w:p><w:p><w:r><w:t>Second</w:t></w:r></w:p></w:body></w:document>").unwrap();
        zip.finish().unwrap();
        let out = run(&config, &json!({ "action": "read", "path": file }));
        assert!(out.text.contains("Cardiac output & rate\nSecond"), "{}", out.text);
    }

    #[test]
    fn a_pdf_reads_as_text() {
        let (_dir, config) = setup();
        let file = config.folders[1].join("stroke.pdf");
        std::fs::copy(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/stroke-volume.pdf"), &file).unwrap();
        let out = run(&config, &json!({ "action": "read", "path": file }));
        assert!(!out.is_error, "{}", out.text);
        assert!(out.text.contains("Stroke volume rises"), "{}", out.text);
    }
}

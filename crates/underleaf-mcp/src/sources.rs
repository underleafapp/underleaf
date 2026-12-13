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
const MAX_LISTED: usize = 400;
const MAX_DEPTH: usize = 6;
const CHUNK_CHARS: usize = 40_000;
const MAX_READ_BYTES: u64 = 60 * 1024 * 1024;
/// Images larger than this, or wider or taller than `VIEW_EDGE`, are sent to the agent scaled down as JPEG.
const MAX_IMAGE_BYTES: usize = 3_500_000;
const VIEW_EDGE: u32 = 1568;

#[derive(Clone, Debug, Default)]
pub struct SourcesConfig {
    /// Folders the agent may read: the message's attachments and the document's source folders.
    pub folders: Vec<PathBuf>,
    /// The document the material is for; images outside its folder are copied beside it when read.
    pub document: Option<PathBuf>,
}

impl SourcesConfig {
    pub fn is_empty(&self) -> bool {
        self.folders.is_empty()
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
        "description": "Read the material the person gave you for this document: files attached to their message and the document's source folders (read-only). Actions: list{} (every file, with its kind and size) read{path, offset?} (a text, Markdown, CSV, code, PDF or Word file's text, 40,000 characters at a time from offset; an image to look at, with the Markdown that places it in the document). Use what you read in your writing; place images with the Markdown read returns, beside the text they belong to.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": { "type": "string", "enum": ["list", "read"] },
                "path": { "type": "string", "description": "A path as list returned it." },
                "offset": { "type": "integer", "minimum": 0, "description": "For a long text: the character to start from (read tells the next one)." }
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

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > MAX_DEPTH || out.len() >= MAX_LISTED {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        if out.len() >= MAX_LISTED {
            return;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if skipped(&name) {
            continue;
        }
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            walk(&path, depth + 1, out);
        } else if kind.is_file() {
            out.push(path);
        }
    }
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

fn list(config: &SourcesConfig) -> SourceOutput {
    let mut lines = Vec::new();
    let mut total = 0;
    for folder in &config.folders {
        let mut files = Vec::new();
        walk(folder, 0, &mut files);
        total += files.len();
        lines.push(format!("{}:", folder.to_string_lossy()));
        if files.is_empty() {
            lines.push("  (empty)".into());
        }
        for file in files {
            let size = std::fs::metadata(&file).map(|m| m.len()).unwrap_or(0);
            lines.push(format!("  {}\t{}\t{}", file.to_string_lossy(), kind_of(&file).label(), size_label(size)));
        }
    }
    if total >= MAX_LISTED {
        lines.push(format!("(only the first {MAX_LISTED} files of a folder are listed)"));
    }
    SourceOutput { text: lines.join("\n"), image: None, is_error: false }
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
    archive.by_name("word/document.xml").map_err(|_| "This Word file could not be read.".to_string())?.read_to_string(&mut xml).map_err(|e| e.to_string())?;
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
        Ok(inside) => inside.to_path_buf(),
        Err(_) => {
            let bytes = std::fs::read(file).ok()?;
            let digest = underleaf_document::canonical::digest_bytes(&bytes);
            let name = format!("{}-{}", &digest[..8.min(digest.len())], safe_name(&file.file_name()?.to_string_lossy()));
            let target = PathBuf::from(format!("{stem}.assets")).join("sources").join(name);
            let absolute = folder.join(&target);
            if !absolute.exists() {
                std::fs::create_dir_all(absolute.parent()?).ok()?;
                std::fs::write(&absolute, bytes).ok()?;
            }
            target
        }
    };
    Some(relative.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/"))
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
        Some("list") => list(config),
        Some("read") => match arguments.get("path").and_then(Value::as_str) {
            Some(path) => read(config, path, arguments.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize),
            None => failure("read needs a path from list."),
        },
        _ => failure("Use action list or read."),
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
        let config = SourcesConfig { folders: vec![docs.join("Heart guide.assets/attachments"), material], document: Some(docs.join("Heart guide.underleaf")) };
        (dir, config)
    }

    #[test]
    fn lists_the_files_and_skips_hidden_ones() {
        let (_dir, config) = setup();
        let out = run(&config, &json!({ "action": "list" }));
        assert!(!out.is_error);
        assert!(out.text.contains("valves.md\ttext"), "{}", out.text);
        assert!(out.text.contains("heart photo.png\timage"));
        assert!(out.text.contains("scan.png\timage"));
        assert!(!out.text.contains(".hidden"));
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
        // From a folder outside the document's: copied beside the document first.
        let photo = run(&config, &json!({ "action": "read", "path": config.folders[1].join("heart photo.png") }));
        let url = photo.text.split("](<").nth(1).unwrap().split(">)").next().unwrap().to_string();
        assert!(url.starts_with("Heart guide.assets/sources/"), "{url}");
        assert!(config.document.as_ref().unwrap().parent().unwrap().join(&url).exists());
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

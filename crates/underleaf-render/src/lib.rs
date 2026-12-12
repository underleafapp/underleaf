//! Renders a document to PDF or page images: captures its images, draws its figures and hands the
//! result to the Typst engine (`crates/underleaf-typst`). Nothing here touches a browser.

pub mod charts;
pub mod color;
pub mod drawing;
pub mod expression;
pub mod figures;
mod gantt;
pub mod plot;
pub mod terminal;
pub mod jsnum;
pub mod media;
pub mod live;

use std::path::Path;
use std::sync::OnceLock;

use serde_json::{json, Map, Value};
pub use typst::foundations::Bytes;
use underleaf_document::UnderleafDocument;
use underleaf_typst::{inspect, layout, pdf, Fonts, Resources};

/// What to produce.
#[derive(Clone, Debug)]
pub enum Format {
    Pdf,
    /// Page images; every page when `pages` is empty.
    Png { pages: Vec<u32>, ppi: f64 },
}

pub struct PageImage {
    pub page_number: u32,
    pub png: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

pub struct Rendered {
    pub pdf: Option<Vec<u8>>,
    pub pages: Vec<PageImage>,
    pub page_count: u32,
    /// `{code, severity, message, path?}` as an agent sees them.
    pub diagnostics: Vec<Value>,
}

#[derive(Debug)]
pub struct RenderError {
    /// An agent error code: `ASSET_MISSING`, `RENDER_FAILED`, `INVALID_INPUT`.
    pub code: &'static str,
    pub message: String,
}

impl RenderError {
    pub fn new(code: &'static str, message: impl Into<String>) -> RenderError {
        RenderError { code, message: message.into() }
    }
}

impl std::fmt::Display for RenderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

/// The font catalog, parsed once per process.
pub fn fonts() -> &'static Fonts {
    static FONTS: OnceLock<Fonts> = OnceLock::new();
    FONTS.get_or_init(Fonts::embedded)
}

/// The engine's version, for render provenance.
pub fn engine_version() -> &'static str {
    "typst/0.15.1"
}

fn agent_diagnostic(d: &underleaf_typst::Diagnostic) -> Value {
    let mut map = Map::new();
    map.insert("code".into(), d.code.clone().into());
    map.insert("severity".into(), if d.severity == "error" { "error" } else if d.severity == "info" { "info" } else { "warning" }.into());
    map.insert("message".into(), d.message.clone().into());
    if let Some(id) = &d.node_id {
        map.insert("path".into(), json!([id]));
    }
    Value::Object(map)
}

/// Renders `document`. `directory` is where relative image paths start (the document's folder);
/// `root` is the project root they may not leave.
pub fn render(document: &UnderleafDocument, directory: &Path, root: &Path, format: &Format) -> Result<Rendered, RenderError> {
    let prepared = media::prepare_raw(document, directory, root)?;
    let figures = figures::collect(&document.content, &document.publishing);
    let mut resources = Resources::default();
    for (id, bytes) in prepared.images {
        resources.add_image(format!("ul-img:{id}"), bytes);
    }
    for (id, figure) in &figures {
        resources.add_figure(id.clone(), figure);
    }
    let request = json!({
        "title": document.title,
        "content": document.content,
        "publishing": document.publishing,
        "variables": document.variables,
    });
    let rendered = layout(&request, &resources, fonts()).map_err(|e| RenderError::new("RENDER_FAILED", format!("Typst could not lay out this document: {e}")))?;
    let page_count = rendered.document.pages().len() as u32;
    let mut diagnostics: Vec<Value> = rendered.diagnostics.iter().map(agent_diagnostic).collect();
    diagnostics.extend(inspect::overflow(&rendered, &Value::Object(document.publishing.clone())).iter().map(agent_diagnostic));
    diagnostics.extend(page_spill_diagnostics(document, page_count));
    let mut output = Rendered { pdf: None, pages: vec![], page_count, diagnostics };
    match format {
        Format::Pdf => output.pdf = Some(pdf(&rendered).map_err(|e| RenderError::new("RENDER_FAILED", format!("Typst could not print this document: {e}")))?),
        Format::Png { pages, ppi } => {
            let wanted: Vec<u32> = if pages.is_empty() { (1..=page_count).collect() } else { pages.clone() };
            for number in wanted {
                if number == 0 || number > page_count {
                    return Err(RenderError::new("INVALID_INPUT", format!("page {number} does not exist; the document has {page_count}")));
                }
                let (png, width, height) = inspect::png(&rendered, number as usize - 1, *ppi).map_err(|e| RenderError::new("RENDER_FAILED", e))?;
                output.pages.push(PageImage { page_number: number, png, width, height });
            }
        }
    }
    Ok(output)
}

/// A resume or invoice is one page by design; say so when the printed document runs longer, since
/// nothing else in a write result shows it. One page per such block, plus a cover page when set.
pub fn page_spill_diagnostics(document: &UnderleafDocument, page_count: u32) -> Vec<Value> {
    let blocks: Vec<&Value> = document.content.iter().filter(|n| n["type"] != "p" || n["children"] != json!([{ "text": "" }])).collect();
    let pages: Vec<&Value> = blocks.iter().copied().filter(|n| n["type"] == "entry" && (n["kind"] == "resume" || n["kind"] == "invoice")).collect();
    // Only a document that is all whole-page blocks has a known length.
    if pages.is_empty() || pages.len() != blocks.len() {
        return vec![];
    }
    let cover = u32::from(document.publishing.get("coverPage").and_then(|c| c.get("enabled")) == Some(&Value::Bool(true)));
    let expected = pages.len() as u32 + cover;
    if page_count <= expected {
        return vec![];
    }
    let kind = pages[0]["kind"].as_str().unwrap_or_default();
    vec![json!({
        "code": "layout-page-overflow",
        "severity": "warning",
        "message": format!("The {kind} prints on {page_count} pages, not {expected}. Shorten it (fewer or shorter bullets, a shorter summary) or tighten the page (updatePublishing {{margin: \"compact\"}} or a smaller fontSize) until it fits."),
        "path": [pages[0]["id"].as_str().unwrap_or_default()],
    })]
}

/// A file name stem from a title: control and path characters become spaces, never empty.
pub fn filename_stem(title: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    let normalized: String = title.nfkc().collect();
    let cleaned: String = normalized.chars().map(|c| if c.is_control() || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { ' ' } else { c }).collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_end_matches(['.', ' ']);
    let stem: String = trimmed.chars().take(120).collect();
    if stem.is_empty() { "untitled-document".into() } else { stem }
}

/// Page images as one stored zip.
pub fn zip_pages(files: &[(String, Vec<u8>)]) -> Result<Vec<u8>, RenderError> {
    use std::io::Write;
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut writer = zip::ZipWriter::new(&mut cursor);
        let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        for (name, bytes) in files {
            writer.start_file(name, options).map_err(|e| RenderError::new("RENDER_FAILED", e.to_string()))?;
            writer.write_all(bytes).map_err(|e| RenderError::new("RENDER_FAILED", e.to_string()))?;
        }
        writer.finish().map_err(|e| RenderError::new("RENDER_FAILED", e.to_string()))?;
    }
    Ok(cursor.into_inner())
}

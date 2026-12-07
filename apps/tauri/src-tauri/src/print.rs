//! PDF export: the page sends the document (and its figures as SVG or image
//! data URLs); the Typst engine lays it out in-process and a Save panel
//! writes the file. No webview printing is involved, on any platform.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Deserialize;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use underleaf_typst::{Fonts, Resources};

static FONTS: OnceLock<Fonts> = OnceLock::new();

/// The bundled fonts, parsed once (start warming them early).
pub fn fonts() -> &'static Fonts {
    FONTS.get_or_init(Fonts::embedded)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintRequest {
    pub title: String,
    /// `{title, content, publishing, variables}`.
    pub document: serde_json::Value,
    /// Rendered figures by node id: SVG text or an image data URL.
    #[serde(default)]
    pub figures: HashMap<String, String>,
    /// 0 keeps images as they are; higher shrinks them (underleaf_typst::compress).
    #[serde(default)]
    pub compression: u8,
}

fn file_name(title: &str) -> String {
    let stem: String = title.trim().chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { '_' } else { c }).collect();
    let stem = stem.trim_matches('.').trim();
    format!("{}.pdf", if stem.is_empty() { "Untitled" } else { stem })
}

/// The PDF at one compression level.
fn render(request: &PrintRequest, level: u8) -> Result<Vec<u8>, String> {
    let mut resources = Resources::default();
    for (id, figure) in &request.figures {
        resources.add_figure(id.clone(), figure);
    }
    let mut document = request.document.clone();
    underleaf_typst::compress::compress_images(&mut document, level);
    let rendered = underleaf_typst::layout(&document, &resources, fonts())?;
    underleaf_typst::pdf(&rendered)
}

/// The size in bytes of the PDF at every compression level, lightest first.
pub fn pdf_sizes(request: &PrintRequest) -> Result<Vec<usize>, String> {
    (0..underleaf_typst::compress::LEVELS).map(|level| render(request, level).map(|bytes| bytes.len())).collect()
}

/// Lays the document out and asks where to save it. `Ok(false)` when the panel is cancelled.
pub fn save_pdf(app: &AppHandle, request: PrintRequest) -> Result<bool, String> {
    let bytes = render(&request, request.compression)?;
    let Some(path) = app
        .dialog()
        .file()
        .set_title("Save PDF")
        .set_file_name(file_name(&request.title))
        .add_filter("PDF", &["pdf"])
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    let path = if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")) { path } else { path.with_extension("pdf") };
    std::fs::write(&path, bytes).map_err(|e| format!("Underleaf could not write {}: {e}", path.display()))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    #[test]
    fn safe_file_names() {
        assert_eq!(super::file_name("Q3: plan/review"), "Q3_ plan_review.pdf");
        assert_eq!(super::file_name("  "), "Untitled.pdf");
    }
}

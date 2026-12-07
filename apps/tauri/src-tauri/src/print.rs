//! PDF export: the page sends the document (and its figures as SVG or image
//! data URLs); the Typst engine lays it out in-process and a Save panel
//! writes the file. No webview printing is involved, on any platform.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Deserialize;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use rayon::prelude::*;
use underleaf_render::{
    figures::{self, FigureCache},
    media::{self, MediaCache},
};
use underleaf_typst::{Fonts, Resources};

static FONTS: OnceLock<Fonts> = OnceLock::new();
static MEDIA_CACHE: OnceLock<MediaCache> = OnceLock::new();
static FIGURE_CACHE: OnceLock<FigureCache> = OnceLock::new();

/// The bundled fonts, parsed once (start warming them early).
pub fn fonts() -> &'static Fonts {
    FONTS.get_or_init(Fonts::embedded)
}

pub fn media_cache() -> &'static MediaCache {
    MEDIA_CACHE.get_or_init(MediaCache::default)
}

pub fn figure_cache() -> &'static FigureCache {
    FIGURE_CACHE.get_or_init(FigureCache::default)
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
    /// Active `.underleaf` path so Rust resolves local media and figures without JS round-trips.
    #[serde(default)]
    pub document_path: Option<String>,
}

fn file_name(title: &str) -> String {
    let stem: String = title.trim().chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { '_' } else { c }).collect();
    let stem = stem.trim_matches('.').trim();
    format!("{}.pdf", if stem.is_empty() { "Untitled" } else { stem })
}

/// Populates `Resources` once for an export: explicit JS figures first, then any local disk media
/// and missing figures rendered in parallel in Rust.
pub(crate) fn build_resources(
    document: &serde_json::Value,
    explicit_figures: &HashMap<String, String>,
    document_path: Option<&str>,
) -> Resources {
    let mut resources = Resources::default();
    for (id, figure) in explicit_figures {
        resources.add_figure(id.clone(), figure);
    }
    let content = document.get("content").and_then(serde_json::Value::as_array);
    if let (Some(doc_path), Some(blocks)) = (document_path, content) {
        if let Some(dir) = std::path::Path::new(doc_path).parent() {
            for (key, (bytes, hash)) in media::resolve_document_images_hashed(blocks, dir, media_cache()) {
                resources.add_image_prehashed(key, bytes, hash);
            }
        }
    }
    if let Some(blocks) = content {
        let empty = serde_json::Map::new();
        let publishing = document
            .get("publishing")
            .and_then(serde_json::Value::as_object)
            .unwrap_or(&empty);
        for (id, (_, bytes, hash)) in figures::collect_cached_hashed(blocks, publishing, figure_cache()) {
            if !resources.figures.contains_key(&id) {
                resources.add_figure_prehashed(id, bytes, hash);
            }
        }
    }
    resources
}

fn render_with_resources(request: &PrintRequest, base_resources: &Resources, level: u8) -> Result<Vec<u8>, String> {
    let mut document = request.document.clone();
    let mut resources = base_resources.clone();
    underleaf_typst::compress::compress_images(&mut document, level);
    underleaf_typst::compress::compress_resources(&mut resources, level);
    let rendered = underleaf_typst::layout(&document, &resources, fonts())?;
    underleaf_typst::pdf(&rendered)
}

/// The PDF at one compression level.
fn render(request: &PrintRequest, level: u8) -> Result<Vec<u8>, String> {
    let base_resources = build_resources(&request.document, &request.figures, request.document_path.as_deref());
    render_with_resources(request, &base_resources, level)
}

/// The size in bytes of the PDF at every compression level, lightest first, computed in parallel.
pub fn pdf_sizes(request: &PrintRequest) -> Result<Vec<usize>, String> {
    let base_resources = build_resources(&request.document, &request.figures, request.document_path.as_deref());
    (0..underleaf_typst::compress::LEVELS)
        .into_par_iter()
        .map(|level| render_with_resources(request, &base_resources, level).map(|bytes| bytes.len()))
        .collect()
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

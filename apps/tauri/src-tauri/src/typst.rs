//! Live page layout and export rendering through the embedded Typst engine. The work is done by
//! `underleaf_render::live::LiveEngine` (one per window); these commands only route to it.

use std::sync::Arc;

use parking_lot::Mutex;
use rustc_hash::FxHashMap;
use tauri::ipc::{InvokeBody, Request, Response};
use underleaf_render::live::{Figures, LayoutDeltaRequest, LiveEngine};

/// Shared Typst sessions keyed by window label so background layouts never block Tokio async workers
/// and separate document windows never contend on each other.
#[derive(Default)]
pub struct Engine {
    windows: Mutex<FxHashMap<String, Arc<Mutex<LiveEngine>>>>,
}

impl Engine {
    fn window(&self, label: &str) -> Arc<Mutex<LiveEngine>> {
        let mut guard = self.windows.lock();
        guard.entry(label.to_string()).or_insert_with(|| Arc::new(Mutex::new(LiveEngine::new()))).clone()
    }

    pub fn close_window(&self, label: &str) {
        self.windows.lock().remove(label);
    }
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// Registers an image blob from the browser (such as a clipboard `blob:` URL).
#[tauri::command]
pub fn typst_set_image(engine: tauri::State<'_, Engine>, window: tauri::Window, request: Request<'_>) -> Result<(), String> {
    let key = request
        .headers()
        .get("key")
        .and_then(|v| v.to_str().ok())
        .map(crate::editor::percent_decode)
        .filter(|k| !k.is_empty())
        .ok_or_else(|| "Missing image key".to_string())?;
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        InvokeBody::Json(_) => return Err("Expected raw binary body".into()),
    };
    engine.window(window.label()).lock().set_image(key, bytes)
}

/// Registers explicit figures (override for browser-rendered SVGs/images).
#[tauri::command]
pub fn typst_set_figures(engine: tauri::State<'_, Engine>, window: tauri::Window, assets: Figures) -> Result<(), String> {
    engine.window(window.label()).lock().set_figures(assets);
    Ok(())
}

/// Full-document Typst layout (fallback when no delta session is established).
#[tauri::command]
pub async fn typst_layout(engine: tauri::State<'_, Engine>, window: tauri::Window, document: String) -> Result<String, String> {
    let slot = engine.window(window.label());
    blocking(move || slot.lock().layout(&document)).await
}

/// Incremental block-delta Typst layout: updates only changed blocks and renders figures/media in Rust.
#[tauri::command]
pub async fn typst_layout_delta(engine: tauri::State<'_, Engine>, window: tauri::Window, delta: LayoutDeltaRequest) -> Result<String, String> {
    let slot = engine.window(window.label());
    blocking(move || slot.lock().layout_delta(delta)).await
}

/// Builds PDF bytes off the async runtime, resolving local media and figures in Rust.
#[tauri::command]
pub async fn typst_pdf(
    engine: tauri::State<'_, Engine>,
    window: tauri::Window,
    document: String,
    document_path: Option<String>,
) -> Result<Response, String> {
    let slot = engine.window(window.label());
    Ok(Response::new(blocking(move || slot.lock().pdf(&document, document_path)).await?))
}

/// Renders a single page image off the async runtime, resolving local media and figures in Rust.
#[tauri::command]
pub async fn typst_png(
    engine: tauri::State<'_, Engine>,
    window: tauri::Window,
    document: String,
    page: usize,
    ppi: f64,
    document_path: Option<String>,
) -> Result<Response, String> {
    let slot = engine.window(window.label());
    Ok(Response::new(blocking(move || slot.lock().png(&document, page, ppi, document_path)).await?))
}

/// Returns the laid-out page count for this window.
#[tauri::command]
pub fn typst_page_count(engine: tauri::State<'_, Engine>, window: tauri::Window) -> Result<usize, String> {
    Ok(engine.window(window.label()).lock().page_count())
}

/// The SVG the engine laid out for a figure block (Mermaid, drawing, chart), so the editor can show what the PDF shows.
#[tauri::command]
pub fn typst_figure(engine: tauri::State<'_, Engine>, window: tauri::Window, id: String) -> Option<String> {
    engine.window(window.label()).lock().figure(&id)
}

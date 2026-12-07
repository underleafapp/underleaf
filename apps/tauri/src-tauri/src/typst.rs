//! Live page layout and export rendering through the embedded Typst engine.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use parking_lot::Mutex;
use rustc_hash::FxHashMap;
use serde::Deserialize;
use serde_json::{Map, Value};
use tauri::ipc::{InvokeBody, Request, Response};
use underleaf_document::delta::{BlockPatch, DeltaDocument, DocumentDelta};
use underleaf_document::state::Variable;
use underleaf_render::{figures, media, Bytes};
use underleaf_typst::{inspect, pdf, Resources, Session};

const MAX_IMAGE_BYTES: usize = 32 * 1024 * 1024;

struct WindowEngine {
    session: Session,
    doc: DeltaDocument,
    doc_path: Option<String>,
    explicit_images: FxHashMap<String, (Bytes, [u8; 32])>,
    explicit_figures: FxHashMap<String, (Bytes, [u8; 32])>,
}

impl WindowEngine {
    fn new() -> Self {
        Self {
            session: Session::new(crate::print::fonts().clone()),
            doc: DeltaDocument::default(),
            doc_path: None,
            explicit_images: FxHashMap::default(),
            explicit_figures: FxHashMap::default(),
        }
    }

    fn sync_resources(&mut self) {
        let mut resources = Resources::default();
        let content = self.doc.content();
        if let Some(dir) = self.doc_path.as_deref().and_then(|p| Path::new(p).parent()) {
            for (key, (bytes, hash)) in media::resolve_document_images_hashed(content, dir, crate::print::media_cache()) {
                resources.add_image_prehashed(key, bytes, hash);
            }
        }
        for (url, (bytes, hash)) in &self.explicit_images {
            resources.add_image_prehashed(url.clone(), bytes.clone(), *hash);
        }
        let empty = Map::new();
        let publishing = self.doc.publishing_map().unwrap_or(&empty);
        for (id, (_, bytes, hash)) in figures::collect_cached_hashed(content, publishing, crate::print::figure_cache()) {
            resources.add_figure_prehashed(id, bytes, hash);
        }
        for (id, (bytes, hash)) in &self.explicit_figures {
            resources.add_figure_prehashed(id.clone(), bytes.clone(), *hash);
        }
        self.session.resources = resources;
    }

    fn layout_current(&mut self) -> Result<String, String> {
        self.sync_resources();
        let rendered = self.session.update(&self.doc.value)?;
        let map = inspect::page_map(rendered);
        serde_json::to_string(&map).map_err(|e| e.to_string())
    }
}

/// Shared Typst sessions keyed by window label so background layouts never block Tokio async workers
/// and separate document windows never contend on each other.
#[derive(Default)]
pub struct Engine {
    windows: Mutex<FxHashMap<String, Arc<Mutex<WindowEngine>>>>,
}

impl Engine {
    fn window(&self, label: &str) -> Arc<Mutex<WindowEngine>> {
        let mut guard = self.windows.lock();
        guard
            .entry(label.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(WindowEngine::new())))
            .clone()
    }

    pub fn close_window(&self, label: &str) {
        self.windows.lock().remove(label);
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Figures {
    #[serde(default)]
    pub figures: HashMap<String, String>,
    #[serde(default)]
    pub removed_figures: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutDeltaRequest {
    #[serde(default)]
    pub reset: bool,
    pub document_path: Option<String>,
    pub order: Option<Vec<String>>,
    #[serde(default)]
    pub updated: Vec<BlockPatch>,
    pub title: Option<String>,
    pub publishing: Option<Map<String, Value>>,
    pub variables: Option<Vec<Variable>>,
}

/// Registers an image blob from the browser (such as a clipboard `blob:` URL).
#[tauri::command]
pub fn typst_set_image(
    engine: tauri::State<'_, Engine>,
    window: tauri::Window,
    request: Request<'_>,
) -> Result<(), String> {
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
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("Image exceeds the 32 MiB limit".into());
    }
    let hash = *blake3::hash(&bytes).as_bytes();
    let shared = Bytes::new(bytes);
    let slot = engine.window(window.label());
    let mut state = slot.lock();
    state.explicit_images.insert(key.clone(), (shared.clone(), hash));
    state.session.resources.add_image_prehashed(key, shared, hash);
    Ok(())
}

/// Registers explicit figures (override for browser-rendered SVGs/images).
#[tauri::command]
pub fn typst_set_figures(
    engine: tauri::State<'_, Engine>,
    window: tauri::Window,
    assets: Figures,
) -> Result<(), String> {
    let slot = engine.window(window.label());
    let mut state = slot.lock();
    for id in assets.removed_figures {
        state.explicit_figures.remove(&id);
        state.session.resources.remove_figure(&id);
    }
    for (id, figure) in assets.figures {
        let mut temp = Resources::default();
        temp.add_figure(id.clone(), &figure);
        if let (Some(bytes), Some(hash)) = (temp.figures.remove(&id), temp.figure_hashes.remove(&id)) {
            state.explicit_figures.insert(id.clone(), (bytes.clone(), hash));
            state.session.resources.add_figure_prehashed(id, bytes, hash);
        }
    }
    Ok(())
}

/// Full-document Typst layout (fallback when no delta session is established).
#[tauri::command]
pub async fn typst_layout(
    engine: tauri::State<'_, Engine>,
    window: tauri::Window,
    document: String,
) -> Result<String, String> {
    let slot = engine.window(window.label());
    tauri::async_runtime::spawn_blocking(move || {
        let value: Value = serde_json::from_str(&document).map_err(|e| e.to_string())?;
        let mut state = slot.lock();
        state.doc.replace_from_value(value);
        state.layout_current()
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Incremental block-delta Typst layout: updates only changed blocks and renders figures/media in Rust.
#[tauri::command]
pub async fn typst_layout_delta(
    engine: tauri::State<'_, Engine>,
    window: tauri::Window,
    delta: LayoutDeltaRequest,
) -> Result<String, String> {
    let slot = engine.window(window.label());
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = slot.lock();
        if delta.reset || delta.document_path.is_some() {
            if let Some(path) = delta.document_path {
                state.doc_path = Some(path);
            } else if delta.reset {
                state.doc_path = None;
            }
        }
        state
            .doc
            .apply_delta(DocumentDelta {
                reset: delta.reset,
                order: delta.order,
                updated: delta.updated,
                title: delta.title,
                publishing: delta.publishing,
                variables: delta.variables,
            })
            .map_err(|e| e.to_string())?;
        state.layout_current()
    })
    .await
    .map_err(|e| e.to_string())?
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
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let value: Value = serde_json::from_str(&document).map_err(|e| e.to_string())?;
        let mut state = slot.lock();
        if let Some(path) = document_path {
            state.doc_path = Some(path);
        }
        state.doc.replace_from_value(value);
        state.sync_resources();
        let state = &mut *state;
        let rendered = state.session.update(&state.doc.value)?;
        pdf(rendered)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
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
    let png = tauri::async_runtime::spawn_blocking(move || {
        let value: Value = serde_json::from_str(&document).map_err(|e| e.to_string())?;
        let mut state = slot.lock();
        if let Some(path) = document_path {
            state.doc_path = Some(path);
        }
        state.doc.replace_from_value(value);
        state.sync_resources();
        let state = &mut *state;
        let rendered = state.session.update(&state.doc.value)?;
        let index = page.checked_sub(1).ok_or_else(|| "Page number must be at least 1".to_string())?;
        let (png, _, _) = inspect::png(rendered, index, ppi)?;
        Ok::<Vec<u8>, String>(png)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(png))
}

/// Returns the laid-out page count for this window.
#[tauri::command]
pub fn typst_page_count(engine: tauri::State<'_, Engine>, window: tauri::Window) -> Result<usize, String> {
    let slot = engine.window(window.label());
    let count = slot.lock().session.last().map_or(0, |r| r.document.pages().len());
    Ok(count)
}

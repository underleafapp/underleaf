//! Live page layout and export rendering through the embedded Typst engine.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use parking_lot::Mutex;
use rustc_hash::{FxHashMap, FxHashSet};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use underleaf_document::delta::{BlockPatch, DeltaDocument, DocumentDelta};
use underleaf_document::state::{node_id, Variable};
use underleaf_render::{figures, media, Bytes};
use underleaf_typst::{pdf, Resources, Session};

const MAX_IMAGE_BYTES: usize = 32 * 1024 * 1024;

fn contains_resource_node(value: &Value) -> bool {
    let mut stack = vec![value];
    while let Some(cur) = stack.pop() {
        let Some(map) = cur.as_object() else { continue };
        if let Some(kind) = map.get("type").and_then(Value::as_str)
            && matches!(kind, "img" | "mermaid" | "drawing" | "barchart" | "plot" | "terminal")
        {
            return true;
        }
        if let Some(children) = map.get("children").and_then(Value::as_array) {
            stack.extend(children.iter());
        }
    }
    false
}

struct WindowEngine {
    session: Session,
    doc: DeltaDocument,
    doc_path: Option<String>,
    explicit_images: FxHashMap<String, (Bytes, [u8; 32])>,
    explicit_figures: FxHashMap<String, (Bytes, [u8; 32])>,
    resource_block_ids: FxHashSet<String>,
    resources_dirty: bool,
}

impl WindowEngine {
    fn new() -> Self {
        Self {
            session: Session::new(crate::print::fonts().clone()),
            doc: DeltaDocument::default(),
            doc_path: None,
            explicit_images: FxHashMap::default(),
            explicit_figures: FxHashMap::default(),
            resource_block_ids: FxHashSet::default(),
            resources_dirty: true,
        }
    }

    fn rebuild_resource_block_ids(&mut self) {
        self.resource_block_ids.clear();
        for node in self.doc.content() {
            if let Some(id) = node_id(node)
                && contains_resource_node(node)
            {
                self.resource_block_ids.insert(id.to_string());
            }
        }
    }

    fn sync_resources(&mut self) {
        if !self.resources_dirty {
            return;
        }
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
        self.resources_dirty = false;
    }

    fn layout_current(&mut self) -> Result<String, String> {
        self.sync_resources();
        self.session.invalidate_inspect();
        self.session.update(&self.doc.value)?;
        let map = self.session.page_map().ok_or_else(|| "Missing rendered layout".to_string())?;
        serde_json::to_string(&map).map_err(|e| e.to_string())
    }

    /// Lays the document out again after an edit. When one paragraph changed and its lines keep
    /// their shape, the band of its page that changed is drawn first and sent over `fast` (`{"page",
    /// "band": {"top", "height", "svg"}, "carets"}`, laid over the page's last drawing), so
    /// the editor shows the keystroke before the full layout is done; once it is, `{"page",
    /// "hash"}` follows if the full layout draws that page the same, so the editor need not fetch it.
    fn layout_current_delta(&mut self, dirty_ids: Option<&FxHashSet<String>>, fast: Option<&Channel<Value>>) -> Result<String, String> {
        self.sync_resources();
        let mut sent: Option<underleaf_typst::fast::FastPage> = None;
        let timing = std::env::var_os("UNDERLEAF_TYPST_TIMING").map(|_| std::time::Instant::now());
        match fast {
            Some(channel) => {
                let rendered = self.session.update_delta_fast(&self.doc.value, dirty_ids, |page| {
                    let _ = channel.send(json!({ "page": page.page, "band": { "top": page.band.top, "height": page.band.height, "svg": page.band.svg }, "carets": page.carets }));
                    if let Some(start) = timing {
                        eprintln!("typst: fast page {} sent after {:?}", page.page, start.elapsed());
                    }
                    sent = Some(page);
                })?;
                if let Some(start) = timing {
                    eprintln!("typst: full layout after {:?}", start.elapsed());
                }
                if let Some(page) = sent
                    && let Some(full) = rendered.document.pages().get(page.page - 1)
                    && underleaf_typst::fast::same_drawing(&page.drawn, full)
                {
                    let _ = channel.send(json!({ "page": page.page, "hash": underleaf_typst::inspect::page_hash(full) }));
                }
            }
            None => {
                self.session.update_delta(&self.doc.value, dirty_ids)?;
            }
        }
        let delta = self.session.page_map_delta().ok_or_else(|| "Missing rendered layout".to_string())?;
        serde_json::to_string(&delta).map_err(|e| e.to_string())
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
        state.rebuild_resource_block_ids();
        state.resources_dirty = true;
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
    fast: Channel<Value>,
) -> Result<String, String> {
    let slot = engine.window(window.label());
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = slot.lock();
        if delta.reset {
            state.session.invalidate_inspect();
            state.resources_dirty = true;
        }
        if delta.reset || delta.document_path.is_some() {
            if let Some(path) = delta.document_path {
                if state.doc_path.as_deref() != Some(path.as_str()) {
                    state.resources_dirty = true;
                }
                state.doc_path = Some(path);
            } else if delta.reset {
                state.doc_path = None;
            }
        }
        if delta.publishing.is_some() {
            state.resources_dirty = true;
        }
        let mut dirty_ids: FxHashSet<String> = FxHashSet::default();
        let mut all_dirty_have_ids = !delta.reset;
        if let Some(order) = delta.order.as_ref()
            && !state.resources_dirty
            && !state.resource_block_ids.is_empty()
        {
            let next_ids: FxHashSet<&str> = order.iter().map(String::as_str).collect();
            if state.resource_block_ids.iter().any(|id| !next_ids.contains(id.as_str())) {
                state.resources_dirty = true;
            }
        }
        for patch in &delta.updated {
            if let Some(id) = node_id(&patch.node) {
                dirty_ids.insert(id.to_string());
                if contains_resource_node(&patch.node) {
                    state.resource_block_ids.insert(id.to_string());
                    state.resources_dirty = true;
                } else if state.resource_block_ids.remove(id) {
                    state.resources_dirty = true;
                }
            } else {
                all_dirty_have_ids = false;
                if contains_resource_node(&patch.node) {
                    state.resources_dirty = true;
                }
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
            .map_err(|e| {
                state.session.invalidate_inspect();
                e.to_string()
            })?;
        if delta.reset {
            state.rebuild_resource_block_ids();
        }
        let dirty_ref = if all_dirty_have_ids { Some(&dirty_ids) } else { None };
        state.layout_current_delta(dirty_ref, Some(&fast))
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
        state.rebuild_resource_block_ids();
        state.resources_dirty = true;
        state.session.invalidate_inspect();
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
        state.rebuild_resource_block_ids();
        state.resources_dirty = true;
        state.session.invalidate_inspect();
        state.sync_resources();
        let state = &mut *state;
        let rendered = state.session.update(&state.doc.value)?;
        let index = page.checked_sub(1).ok_or_else(|| "Page number must be at least 1".to_string())?;
        let (png, _, _) = underleaf_typst::inspect::png(rendered, index, ppi)?;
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

/// The SVG the engine laid out for a figure block (Mermaid, drawing, chart), so the editor can show what the PDF shows.
#[tauri::command]
pub fn typst_figure(engine: tauri::State<'_, Engine>, window: tauri::Window, id: String) -> Option<String> {
    let slot = engine.window(window.label());
    let state = slot.lock();
    let bytes = state.session.resources.figures.get(&id)?;
    let text = std::str::from_utf8(bytes.as_slice()).ok()?;
    text.trim_start().starts_with('<').then(|| text.to_string())
}

/// One page (1-based) of the editor's last layout as SVG, the page the PDF prints. The answer is the
/// page's hash, a newline, the caret lines of the page's text as JSON (`[[id, lines], ...]`, see
/// `inspect::page_carets`), a newline, then the SVG: the page view draws its caret and selection over
/// the drawing from the same layout, and can tell which layout the drawing belongs to.
#[tauri::command]
pub async fn typst_page_svg(engine: tauri::State<'_, Engine>, window: tauri::Window, page: usize) -> Result<Response, String> {
    let slot = engine.window(window.label());
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let state = slot.lock();
        let rendered = state.session.last().ok_or_else(|| "Nothing laid out yet".to_string())?;
        let index = page.checked_sub(1).ok_or_else(|| "Page number must be at least 1".to_string())?;
        let hash = underleaf_typst::inspect::page_hashes(rendered).into_iter().nth(index).ok_or_else(|| "No such page".to_string())?;
        let svg = underleaf_typst::inspect::svg(rendered, index)?;
        let carets = serde_json::to_string(&underleaf_typst::inspect::page_carets(rendered, page)).map_err(|e| e.to_string())?;
        let mut out = Vec::with_capacity(hash.len() + carets.len() + 2 + svg.len());
        out.extend_from_slice(hash.as_bytes());
        out.push(b'\n');
        out.extend_from_slice(carets.as_bytes());
        out.push(b'\n');
        out.extend_from_slice(svg.as_bytes());
        Ok::<Vec<u8>, String>(out)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

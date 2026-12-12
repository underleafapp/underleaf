//! The editor's live layout: one Typst session per editor window, fed whole documents or block
//! deltas, with images and figures resolved here. The desktop app's `typst_*` commands
//! (`apps/tauri/src-tauri/src/typst.rs`) and the end-to-end test bridge (`crates/underleaf-e2e-bridge`)
//! both drive it, so the tests exercise the engine the app ships.

use std::collections::HashMap;
use std::path::Path;
use std::sync::OnceLock;

use rustc_hash::{FxHashMap, FxHashSet};
use serde::Deserialize;
use serde_json::{Map, Value};
use underleaf_document::delta::{BlockPatch, DeltaDocument, DocumentDelta};
use underleaf_document::state::{node_id, Variable};
use underleaf_typst::{Resources, Session};

use crate::figures::{self, FigureCache};
use crate::media::{self, MediaCache};
use crate::Bytes;

pub const MAX_IMAGE_BYTES: usize = 32 * 1024 * 1024;

/// Images read from disk, shared by every window and export.
pub fn media_cache() -> &'static MediaCache {
    static CACHE: OnceLock<MediaCache> = OnceLock::new();
    CACHE.get_or_init(MediaCache::default)
}

/// Figures drawn in Rust (Mermaid, charts, drawings), shared by every window and export.
pub fn figure_cache() -> &'static FigureCache {
    static CACHE: OnceLock<FigureCache> = OnceLock::new();
    CACHE.get_or_init(FigureCache::default)
}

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

/// One editor window's layout state.
pub struct LiveEngine {
    pub session: Session,
    doc: DeltaDocument,
    doc_path: Option<String>,
    explicit_images: FxHashMap<String, (Bytes, [u8; 32])>,
    explicit_figures: FxHashMap<String, (Bytes, [u8; 32])>,
    resource_block_ids: FxHashSet<String>,
    resources_dirty: bool,
}

impl Default for LiveEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl LiveEngine {
    pub fn new() -> Self {
        Self {
            session: Session::new(crate::fonts().clone()),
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
            for (key, (bytes, hash)) in media::resolve_document_images_hashed(content, dir, media_cache()) {
                resources.add_image_prehashed(key, bytes, hash);
            }
        }
        for (url, (bytes, hash)) in &self.explicit_images {
            resources.add_image_prehashed(url.clone(), bytes.clone(), *hash);
        }
        let empty = Map::new();
        let publishing = self.doc.publishing_map().unwrap_or(&empty);
        for (id, (_, bytes, hash)) in figures::collect_cached_hashed(content, publishing, figure_cache()) {
            resources.add_figure_prehashed(id, bytes, hash);
        }
        for (id, (bytes, hash)) in &self.explicit_figures {
            resources.add_figure_prehashed(id.clone(), bytes.clone(), *hash);
        }
        self.session.resources = resources;
        self.resources_dirty = false;
    }

    /// Registers an image blob from the page (such as a clipboard `blob:` URL).
    pub fn set_image(&mut self, key: String, bytes: Vec<u8>) -> Result<(), String> {
        if bytes.len() > MAX_IMAGE_BYTES {
            return Err("Image exceeds the 32 MiB limit".into());
        }
        let hash = *blake3::hash(&bytes).as_bytes();
        let shared = Bytes::new(bytes);
        self.explicit_images.insert(key.clone(), (shared.clone(), hash));
        self.session.resources.add_image_prehashed(key, shared, hash);
        Ok(())
    }

    /// Registers figures the page drew (they override the ones drawn in Rust).
    pub fn set_figures(&mut self, assets: Figures) {
        for id in assets.removed_figures {
            self.explicit_figures.remove(&id);
            self.session.resources.remove_figure(&id);
        }
        for (id, figure) in assets.figures {
            let mut temp = Resources::default();
            temp.add_figure(id.clone(), &figure);
            if let (Some(bytes), Some(hash)) = (temp.figures.remove(&id), temp.figure_hashes.remove(&id)) {
                self.explicit_figures.insert(id.clone(), (bytes.clone(), hash));
                self.session.resources.add_figure_prehashed(id, bytes, hash);
            }
        }
    }

    fn replace(&mut self, document: &str, document_path: Option<String>) -> Result<(), String> {
        let value: Value = serde_json::from_str(document).map_err(|e| e.to_string())?;
        if let Some(path) = document_path {
            self.doc_path = Some(path);
        }
        self.doc.replace_from_value(value);
        self.rebuild_resource_block_ids();
        self.resources_dirty = true;
        self.session.invalidate_inspect();
        self.sync_resources();
        Ok(())
    }

    /// Lays the whole document out; returns the page map as JSON.
    pub fn layout(&mut self, document: &str) -> Result<String, String> {
        self.replace(document, None)?;
        self.session.update(&self.doc.value)?;
        let map = self.session.page_map().ok_or_else(|| "Missing rendered layout".to_string())?;
        serde_json::to_string(&map).map_err(|e| e.to_string())
    }

    /// Updates only the changed blocks; returns the page map's changes as JSON.
    pub fn layout_delta(&mut self, delta: LayoutDeltaRequest) -> Result<String, String> {
        if delta.reset {
            self.session.invalidate_inspect();
            self.resources_dirty = true;
        }
        if delta.reset || delta.document_path.is_some() {
            if let Some(path) = delta.document_path {
                if self.doc_path.as_deref() != Some(path.as_str()) {
                    self.resources_dirty = true;
                }
                self.doc_path = Some(path);
            } else if delta.reset {
                self.doc_path = None;
            }
        }
        if delta.publishing.is_some() {
            self.resources_dirty = true;
        }
        let mut dirty_ids: FxHashSet<String> = FxHashSet::default();
        let mut all_dirty_have_ids = !delta.reset;
        if let Some(order) = delta.order.as_ref()
            && !self.resources_dirty
            && !self.resource_block_ids.is_empty()
        {
            let next_ids: FxHashSet<&str> = order.iter().map(String::as_str).collect();
            if self.resource_block_ids.iter().any(|id| !next_ids.contains(id.as_str())) {
                self.resources_dirty = true;
            }
        }
        for patch in &delta.updated {
            if let Some(id) = node_id(&patch.node) {
                dirty_ids.insert(id.to_string());
                if contains_resource_node(&patch.node) {
                    self.resource_block_ids.insert(id.to_string());
                    self.resources_dirty = true;
                } else if self.resource_block_ids.remove(id) {
                    self.resources_dirty = true;
                }
            } else {
                all_dirty_have_ids = false;
                if contains_resource_node(&patch.node) {
                    self.resources_dirty = true;
                }
            }
        }
        let applied = self.doc.apply_delta(DocumentDelta {
            reset: delta.reset,
            order: delta.order,
            updated: delta.updated,
            title: delta.title,
            publishing: delta.publishing,
            variables: delta.variables,
        });
        if let Err(e) = applied {
            self.session.invalidate_inspect();
            return Err(e.to_string());
        }
        if delta.reset {
            self.rebuild_resource_block_ids();
        }
        self.sync_resources();
        self.session.update_delta(&self.doc.value, if all_dirty_have_ids { Some(&dirty_ids) } else { None })?;
        let map = self.session.page_map_delta().ok_or_else(|| "Missing rendered layout".to_string())?;
        serde_json::to_string(&map).map_err(|e| e.to_string())
    }

    /// The document as a PDF, with local media and figures resolved here.
    pub fn pdf(&mut self, document: &str, document_path: Option<String>) -> Result<Vec<u8>, String> {
        self.replace(document, document_path)?;
        let rendered = self.session.update(&self.doc.value)?;
        underleaf_typst::pdf(rendered)
    }

    /// One page (1-based) as a PNG.
    pub fn png(&mut self, document: &str, page: usize, ppi: f64, document_path: Option<String>) -> Result<Vec<u8>, String> {
        self.replace(document, document_path)?;
        let rendered = self.session.update(&self.doc.value)?;
        let index = page.checked_sub(1).ok_or_else(|| "Page number must be at least 1".to_string())?;
        let (png, _, _) = underleaf_typst::inspect::png(rendered, index, ppi)?;
        Ok(png)
    }

    /// Pages in the last layout.
    pub fn page_count(&self) -> usize {
        self.session.last().map_or(0, |r| r.document.pages().len())
    }

    /// The SVG drawn for a figure block (Mermaid, drawing, chart), or None before the first layout.
    pub fn figure(&self, id: &str) -> Option<String> {
        let bytes = self.session.resources.figures.get(id)?;
        let text = std::str::from_utf8(bytes.as_slice()).ok()?;
        text.trim_start().starts_with('<').then(|| text.to_string())
    }
}

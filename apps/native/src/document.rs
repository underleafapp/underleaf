//! Reading a document and laying it out with Underleaf's Typst engine.

use std::path::{Path, PathBuf};

use std::sync::Arc;
use std::time::Instant;

use gpui::RenderImage;
use rustc_hash::FxHashSet;
use serde_json::Value;
use typst_layout::Page;
use underleaf_typst::inspect::PageMap;
use underleaf_typst::{Fonts, Session};

use crate::geometry::Geometry;
use crate::layout::{Change, Reply, Worker};
use crate::pages::Density;

/// A strip of a page redrawn by a keystroke, laid over the page's last image until its new one is ready.
pub struct Band {
    /// 0-based.
    pub page: usize,
    /// Points from the page's top.
    pub top: f32,
    pub height: f32,
    pub image: Arc<RenderImage>,
}

/// A document file and its laid-out pages.
pub struct Document {
    pub path: PathBuf,
    /// The file digest the document last matched on disk (the base for merging a save).
    pub digest: String,
    /// Counts edits, so a save knows whether the document moved on while it ran.
    pub revision: u64,
    /// The revision last written to the file.
    pub saved_revision: u64,
    pub title: String,
    pub value: Value,
    layout: Worker,
    /// Where every character sits on the pages, for the caret and clicks.
    pub geometry: Geometry,
    /// Strips redrawn by the fast path, newest last.
    pub bands: Vec<Band>,
    /// The revision the pages show (the last full layout taken).
    pub laid_revision: u64,
    /// The pixel density bands are drawn at (the window's, times the zoom).
    pub density: Density,
    /// Wait for every full layout (tests).
    pub sync: bool,
    /// The top-level block ids the layout thread holds, in order: while they match, an edit sends only its blocks.
    sent_order: Vec<String>,
    pub pages: Vec<Page>,
    /// Each page's content hash (`pages::page_hash`).
    pub hashes: Vec<u128>,
    /// Where each text block's lines sit on the pages (points), for the caret and clicks.
    pub map: Option<PageMap>,
    /// Milliseconds the last layout took, for the status line.
    pub layout_ms: f64,
}

impl Document {
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        let (editor, name) = store(path)?;
        let opened = editor.open(&name).map_err(|e| anyhow::anyhow!(e.message))?;
        let value = opened.document;
        let title = value
            .get("title")
            .and_then(Value::as_str)
            .filter(|t| !t.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
        let mut session = Session::new(Fonts::embedded());
        session.resources = resources(&value, path);
        let started = Instant::now();
        let rendered = session.update(&value).map_err(anyhow::Error::msg)?;
        let pages = rendered.document.pages().to_vec();
        let mut geometry = Geometry::default();
        geometry.update(pages.len(), underleaf_typst::inspect::pages_carets(rendered, |_| true));
        let hashes: Vec<u128> = pages.iter().map(crate::pages::page_hash).collect();
        let map = session.page_map();
        let layout_ms = started.elapsed().as_secs_f64() * 1e3;
        let layout = Worker::spawn(session, value.clone(), path.to_path_buf(), hashes.clone());
        let sent_order = value["content"].as_array().into_iter().flatten().map(|b| b.get("id").and_then(Value::as_str).unwrap_or("").to_string()).collect();
        Ok(Document {
            path: path.to_path_buf(),
            digest: opened.file_digest,
            revision: 0,
            saved_revision: 0,
            title,
            value,
            layout,
            geometry,
            bands: Vec::new(),
            laid_revision: 0,
            density: Density::new(2.0),
            sync: cfg!(test),
            sent_order,
            pages,
            hashes,
            map,
            layout_ms,
        })
    }

    /// Sends the edit to the layout thread. `dirty` names the top-level blocks that changed (None: any).
    /// Waits a moment for the edited paragraph's page, so a keystroke is drawn in the frame it was typed in.
    pub fn relayout(&mut self, dirty: Option<&FxHashSet<String>>) -> anyhow::Result<()> {
        self.revision += 1;
        // Images and drawn figures (diagrams, charts, graphs) only change with a block that isn't text.
        let figures = dirty.is_none_or(|ids| ids.iter().any(|id| !crate::editing::is_text_block(&self.value, id)));
        let ids = || self.value["content"].as_array().into_iter().flatten().map(|b| b.get("id").and_then(Value::as_str).unwrap_or(""));
        let same_order = self.sent_order.len() == ids().count() && ids().zip(&self.sent_order).all(|(a, b)| a == b);
        let blocks: Option<Vec<Value>> = dirty.filter(|_| same_order).and_then(|ids| ids.iter().map(|id| crate::editing::top_level_block(&self.value, id).cloned()).collect());
        if blocks.is_none() {
            self.sent_order = ids().map(str::to_string).collect();
        }
        let change = match blocks {
            Some(blocks) => Change::Blocks(blocks),
            None => Change::Whole(self.value.clone()),
        };
        self.layout.request(self.revision, change, dirty.cloned(), figures, self.density);
        let revision = self.revision;
        let deadline = Instant::now() + if self.sync { std::time::Duration::from_secs(120) } else { crate::layout::FAST_WAIT };
        while let Some(reply) = self.layout.next(Some(deadline)) {
            let done = match &reply {
                Reply::Fast { revision: r, .. } => *r == revision && !self.sync,
                Reply::Full { revision: r, .. } => *r == revision,
            };
            self.take_reply(reply);
            if done {
                break;
            }
        }
        Ok(())
    }

    /// Takes the layout thread's replies that are waiting. True when the pages changed.
    pub fn poll(&mut self) -> bool {
        let mut changed = false;
        while let Some(reply) = self.layout.next(None) {
            changed |= self.take_reply(reply);
        }
        changed
    }

    /// Wakes the window when a reply is waiting (take once).
    pub fn take_wake(&mut self) -> Option<futures::channel::mpsc::UnboundedReceiver<()>> {
        self.layout.take_wake()
    }

    /// The PDF of the document once its edits so far are laid out.
    pub fn pdf(&self) -> std::sync::mpsc::Receiver<Result<Vec<u8>, String>> {
        self.layout.pdf()
    }

    fn take_reply(&mut self, reply: Reply) -> bool {
        match reply {
            Reply::Fast { revision, fast: Some(fast) } if revision > self.laid_revision => {
                let index = fast.page - 1;
                if index >= self.pages.len() {
                    return false;
                }
                // The paragraph's lines kept their boxes: only where each line starts in the text moved.
                if let Some(map) = self.map.as_mut() {
                    for (id, lines) in &fast.carets {
                        let Some(block) = map.blocks.iter_mut().find(|b| &b.id == id) else { continue };
                        let on_page: Vec<_> = block.lines.iter_mut().filter(|l| l.page == fast.page).collect();
                        if on_page.len() == lines.len() {
                            for (line, caret) in on_page.into_iter().zip(lines) {
                                if let Some(first) = caret.stops.first() {
                                    line.start = first.0;
                                }
                            }
                        }
                    }
                }
                self.geometry.update(self.pages.len(), [(fast.page, fast.carets)]);
                self.pages[index] = fast.drawn;
                self.hashes[index] = fast.hash;
                let (top, height) = (fast.band_top as f32, fast.band_height as f32);
                self.bands.retain(|b| !(b.page == index && b.top < top + height && top < b.top + b.height));
                self.bands.push(Band { page: index, top, height, image: fast.band });
                true
            }
            Reply::Fast { .. } => false,
            Reply::Full { revision, result: Ok(full) } => {
                self.laid_revision = revision;
                self.geometry.update(full.pages.len(), full.carets);
                self.pages = full.pages;
                self.hashes = full.hashes;
                self.map = full.map;
                self.layout_ms = full.ms;
                self.bands.retain(|b| b.page < self.pages.len());
                true
            }
            Reply::Full { result: Err(e), .. } => {
                log::warn!("layout failed: {e}");
                false
            }
        }
    }

    /// What the file stores: the editor's part of the document.
    pub fn state(&self) -> Value {
        let v = &self.value;
        serde_json::json!({ "title": v["title"], "content": v["content"], "publishing": v.get("publishing").cloned().unwrap_or_else(|| serde_json::json!({})), "variables": v.get("variables").cloned().unwrap_or_else(|| serde_json::json!([])) })
    }

    /// A save to run off the main thread: the edits up to now, against the last known file.
    pub fn save_job(&self) -> SaveJob {
        SaveJob { path: self.path.clone(), state: self.state(), base: self.digest.clone(), revision: self.revision }
    }

    /// Takes a save's result. A merge with an outside change replaces the document,
    /// unless it was edited meanwhile: then the next save merges again from the old base.
    /// Returns true when the document's content changed.
    pub fn saved(&mut self, job: &SaveJob, saved: underleaf_editor::Saved) -> bool {
        let edited_since = self.revision != job.revision;
        match saved.merged {
            Some(_) if edited_since => false,
            Some(merged) => {
                self.digest = saved.file_digest;
                self.take(merged);
                self.saved_revision = self.revision;
                true
            }
            None => {
                self.digest = saved.file_digest;
                self.saved_revision = self.saved_revision.max(job.revision);
                false
            }
        }
    }

    /// Unsaved edits are waiting.
    pub fn dirty(&self) -> bool {
        self.saved_revision != self.revision
    }


    /// Shows a new version of the file from outside.
    pub fn reload(&mut self, opened: underleaf_editor::Opened) {
        self.digest = opened.file_digest;
        self.take(opened.document);
        self.saved_revision = self.revision;
    }

    fn take(&mut self, document: Value) {
        for key in ["title", "content", "publishing", "variables"] {
            if let Some(v) = document.get(key) {
                self.value[key] = v.clone();
            }
        }
        if let Err(e) = self.relayout(None) {
            log::warn!("layout failed: {e:#}");
        }
    }

}

/// A save of the document, run with `run` off the main thread.
pub struct SaveJob {
    path: PathBuf,
    state: Value,
    base: String,
    revision: u64,
}

impl SaveJob {
    /// Writes the file through the engine's store (atomic, locked, merged by block
    /// with any outside change since `base`, and a version in the file's history).
    pub fn run(&self) -> anyhow::Result<underleaf_editor::Saved> {
        let (editor, name) = store(&self.path)?;
        editor.save(&name, &self.state, &self.base).map_err(|e| anyhow::anyhow!(e.message))
    }
}

/// The file at `path` when something outside (an agent, git, another editor)
/// changed it since `digest`. Reads the file; run it off the main thread.
pub fn outside_change(path: &Path, digest: &str) -> Option<underleaf_editor::Opened> {
    let (editor, name) = store(path).ok()?;
    editor.changed_since(&name, digest).ok().flatten()
}

/// The engine's store for the folder that holds a file, and the file's name in it.
fn store(path: &Path) -> anyhow::Result<(underleaf_editor::Editor, String)> {
    let name = path.file_name().and_then(|n| n.to_str()).ok_or_else(|| anyhow::anyhow!("the path has no file name"))?.to_string();
    let directory = path.parent().filter(|p| !p.as_os_str().is_empty()).map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
    Ok((underleaf_editor::Editor::new(directory), name))
}

/// The pictures the page draws: images (beside the document or inline) and the
/// figures Typst can't draw itself (Mermaid, charts, graphs, drawings, terminals),
/// as SVG from the engine's renderer. Both are cached by content.
pub fn resources(value: &Value, path: &Path) -> underleaf_typst::Resources {
    static MEDIA: std::sync::OnceLock<underleaf_render::media::MediaCache> = std::sync::OnceLock::new();
    static FIGURES: std::sync::OnceLock<underleaf_render::figures::FigureCache> = std::sync::OnceLock::new();
    let mut resources = underleaf_typst::Resources::default();
    let content = value.get("content").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    let directory = path.parent().unwrap_or(Path::new("."));
    for (key, (bytes, hash)) in underleaf_render::media::resolve_document_images_hashed(content, directory, MEDIA.get_or_init(Default::default)) {
        resources.add_image_prehashed(key, bytes, hash);
    }
    let empty = serde_json::Map::new();
    let publishing = value.get("publishing").and_then(Value::as_object).unwrap_or(&empty);
    for (id, (_, bytes, hash)) in underleaf_render::figures::collect_cached_hashed(content, publishing, FIGURES.get_or_init(Default::default)) {
        resources.add_figure_prehashed(id, bytes, hash);
    }
    resources
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::editing;

    #[test]
    fn saves_and_merges_with_outside_changes() {
        let folder = std::env::temp_dir().join(format!("underleaf-native-{}", editing::new_id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("paper.underleaf");
        std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../crates/underleaf-typst/samples/paper.underleaf"), &path).unwrap();
        let mut document = Document::open(&path).unwrap();
        let ids: Vec<String> = document.value["content"].as_array().unwrap().iter().filter(|b| b["type"] == "p").map(|b| b["id"].as_str().unwrap().to_string()).collect();
        let (mine, theirs) = (&ids[0], &ids[1]);

        // An edit is saved to the file.
        editing::replace(&mut document.value, mine, 0..0, "Mine ");
        document.relayout(None).unwrap();
        assert!(document.dirty());
        let job = document.save_job();
        assert!(!document.saved(&job, job.run().unwrap()));
        assert!(!document.dirty());
        let on_disk = Document::open(&path).unwrap();
        assert!(editing::block_text(&on_disk.value, mine).unwrap().starts_with("Mine "));

        // Another program changes a different paragraph while this one is edited:
        // the save merges by block from the last saved version and keeps both.
        let mut file: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let other = file["content"].as_array_mut().unwrap().iter_mut().find(|b| b["id"] == theirs.as_str()).unwrap();
        other["children"] = serde_json::json!([{ "text": "Theirs." }]);
        std::fs::write(&path, serde_json::to_string(&file).unwrap()).unwrap();
        editing::replace(&mut document.value, mine, 0..0, "More ");
        document.relayout(None).unwrap();
        let job = document.save_job();
        assert!(document.saved(&job, job.run().unwrap()), "the merge replaces the document");
        assert_eq!(editing::block_text(&document.value, theirs).as_deref(), Some("Theirs."));
        assert!(editing::block_text(&document.value, mine).unwrap().starts_with("More Mine "));
        let on_disk = Document::open(&path).unwrap();
        assert_eq!(on_disk.value["content"], document.value["content"]);
        // Later another program changes it again; nothing is unsaved, so it is shown as is.
        let mut file: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let other = file["content"].as_array_mut().unwrap().iter_mut().find(|b| b["id"] == theirs.as_str()).unwrap();
        other["children"] = serde_json::json!([{ "text": "Theirs again." }]);
        std::fs::write(&path, serde_json::to_string(&file).unwrap()).unwrap();
        let opened = outside_change(&path, &document.digest).expect("the change is noticed");
        document.reload(opened);
        assert_eq!(editing::block_text(&document.value, theirs).as_deref(), Some("Theirs again."));

        let _ = std::fs::remove_dir_all(&folder);
    }
}

//! Reading a document and laying it out with Underleaf's Typst engine.

use std::path::{Path, PathBuf};

use serde_json::Value;
use typst_layout::Page;
use underleaf_typst::inspect::PageMap;
use underleaf_typst::{Fonts, Rendered, Session};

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
    session: Session,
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
        let started = std::time::Instant::now();
        let pages = session.update(&value).map_err(anyhow::Error::msg)?.document.pages().to_vec();
        let hashes = pages.iter().map(crate::pages::page_hash).collect();
        let layout_ms = started.elapsed().as_secs_f64() * 1e3;
        let map = session.page_map();
        Ok(Document { path: path.to_path_buf(), digest: opened.file_digest, revision: 0, saved_revision: 0, title, value, session, pages, hashes, map, layout_ms })
    }

    /// Lays the document out again after `value` changed (phase 2 calls this per keystroke).
    pub fn relayout(&mut self, dirty: Option<&rustc_hash::FxHashSet<String>>) -> anyhow::Result<()> {
        self.revision += 1;
        // Images and drawn figures (diagrams, charts, graphs) only change with a block that isn't text.
        let figures_changed = dirty.is_none_or(|ids| ids.iter().any(|id| !crate::editing::is_text_block(&self.value, id)));
        if figures_changed {
            self.session.resources = resources(&self.value, &self.path);
        }
        let started = std::time::Instant::now();
        self.pages = self.session.update_delta(&self.value, dirty).map_err(anyhow::Error::msg)?.document.pages().to_vec();
        self.hashes = self.pages.iter().map(crate::pages::page_hash).collect();
        self.layout_ms = started.elapsed().as_secs_f64() * 1e3;
        self.map = self.session.page_map();
        Ok(())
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

    /// The last layout, for caret positions and hit testing.
    pub fn rendered(&self) -> Option<&Rendered> {
        self.session.last()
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
fn resources(value: &Value, path: &Path) -> underleaf_typst::Resources {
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

//! Reading a document and laying it out with Underleaf's Typst engine.

use std::path::{Path, PathBuf};

use serde_json::Value;
use typst_layout::Page;
use underleaf_typst::{Fonts, Session};

/// A document file and its laid-out pages.
pub struct Document {
    pub path: PathBuf,
    pub title: String,
    pub value: Value,
    session: Session,
    pub pages: Vec<Page>,
    /// Milliseconds the last layout took, for the status line.
    pub layout_ms: f64,
}

impl Document {
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        let text = std::fs::read_to_string(path)?;
        let value: Value = serde_json::from_str(&text)?;
        let title = value
            .get("title")
            .and_then(Value::as_str)
            .filter(|t| !t.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
        let mut session = Session::new(Fonts::embedded());
        collect_images(&value, path.parent().unwrap_or(Path::new(".")), &mut session);
        let started = std::time::Instant::now();
        let pages = session.update(&value).map_err(anyhow::Error::msg)?.document.pages().to_vec();
        Ok(Document { path: path.to_path_buf(), title, value, session, pages, layout_ms: started.elapsed().as_secs_f64() * 1e3 })
    }

    /// Lays the document out again after `value` changed (phase 2 calls this per keystroke).
    #[allow(dead_code)]
    pub fn relayout(&mut self, dirty: Option<&rustc_hash::FxHashSet<String>>) -> anyhow::Result<()> {
        let started = std::time::Instant::now();
        self.pages = self.session.update_delta(&self.value, dirty).map_err(anyhow::Error::msg)?.document.pages().to_vec();
        self.layout_ms = started.elapsed().as_secs_f64() * 1e3;
        Ok(())
    }
}

/// Images stored beside the document (not data URLs) are read from disk, as the CLI does.
fn collect_images(node: &Value, base: &Path, session: &mut Session) {
    if node.get("type").and_then(Value::as_str) == Some("img")
        && let Some(url) = node.get("url").and_then(Value::as_str)
        && !url.starts_with("data:")
        && !url.contains("://")
        && let Ok(bytes) = std::fs::read(base.join(url))
    {
        session.resources.add_image(url, bytes);
    }
    for key in ["content", "children"] {
        if let Some(items) = node.get(key).and_then(Value::as_array) {
            for item in items {
                collect_images(item, base, session);
            }
        }
    }
}

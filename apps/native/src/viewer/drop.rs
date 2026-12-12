//! Files dropped on the desk, as main's `dnd-kit.tsx` takes them: images land as image blocks
//! beside the block nearest the drop; Underleaf documents (`.underleaf`, `.uleaf`) open in
//! their own window, as the home screen opens them.

use gpui::{Context, ExternalPaths, Window};
use serde_json::Value;

use super::Viewer;
use crate::editing;

const IMAGES: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "svg"];

/// What a dropped file is, by its extension.
#[derive(Debug, PartialEq)]
pub enum Dropped {
    Image(String),
    Document,
    Other,
}

pub fn kind(path: &std::path::Path) -> Dropped {
    let extension = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if IMAGES.contains(&extension.as_str()) {
        Dropped::Image(extension)
    } else if extension == "underleaf" || extension == "uleaf" {
        Dropped::Document
    } else {
        Dropped::Other
    }
}

impl Viewer {
    /// The top-level block nearest a point in the window, and whether the point is below its middle.
    pub(super) fn block_near(&self, position: gpui::Point<gpui::Pixels>) -> Option<(String, bool)> {
        let page = self.page_bounds.borrow().iter().find(|(_, b)| b.contains(&position)).map(|(page, _)| *page)?;
        let (_, y) = self.page_point(page, position)?;
        let document = self.document.as_ref()?;
        let map = document.map.as_ref()?;
        let y = f64::from(y);
        let block = map
            .blocks
            .iter()
            .filter(|b| b.page == page + 1)
            .filter(|b| editing::top_level(&document.value, &b.id).as_deref() == Some(b.id.as_str()))
            .min_by(|a, b| distance(a.top, a.bottom, y).total_cmp(&distance(b.top, b.bottom, y)))?;
        Some((block.id.clone(), y > (block.top + block.bottom) / 2.0))
    }

    pub(super) fn drop_files(&mut self, paths: &ExternalPaths, window: &mut Window, cx: &mut Context<Self>) {
        let mut images: Vec<Value> = Vec::new();
        let mut skipped = 0;
        for path in paths.paths() {
            match kind(path) {
                Dropped::Image(extension) => match std::fs::read(path) {
                    Ok(bytes) => images.push(editing::image(&bytes, &extension)),
                    Err(_) => skipped += 1,
                },
                Dropped::Document => {
                    let path = path.clone();
                    cx.defer(move |cx| crate::windows::open_dropped(cx, path));
                }
                Dropped::Other => skipped += 1,
            }
        }
        if skipped > 0 {
            self.save_status = "Only images and Underleaf documents can be dropped here".into();
        }
        if images.is_empty() {
            cx.notify();
            return;
        }
        match self.block_near(window.mouse_position()) {
            Some((id, after)) => self.change_top(&id, cx, move |content, i| {
                let at = if after { i + 1 } else { i };
                for (n, image) in images.into_iter().enumerate() {
                    content.insert(at + n, image);
                }
            }),
            None => self.edit(cx, move |e, d| e.insert_blocks(d, images)),
        }
    }
}

fn distance(top: f64, bottom: f64, y: f64) -> f64 {
    if y < top { top - y } else if y > bottom { y - bottom } else { 0.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dropped_files_are_sorted_by_extension() {
        assert_eq!(kind(std::path::Path::new("/a/Photo.JPG")), Dropped::Image("jpg".into()));
        assert_eq!(kind(std::path::Path::new("/a/paper.uleaf")), Dropped::Document);
        assert_eq!(kind(std::path::Path::new("/a/notes.txt")), Dropped::Other);
        assert_eq!(distance(10.0, 20.0, 15.0), 0.0);
        assert_eq!(distance(10.0, 20.0, 25.0), 5.0);
    }
}

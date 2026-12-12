//! Dragging a block by its handle, as main's `dnd-kit.tsx`: a line shows where it will land
//! (above or below the block nearest the pointer) and the drop moves it there, one undoable step.

use gpui::{Context, IntoElement, ParentElement, Render, SharedString, Styled, Window, div, px};
use serde_json::Value;

use super::Viewer;
use crate::editing;

#[derive(Clone)]
pub struct DraggedBlock {
    pub id: String,
    pub label: SharedString,
}

/// What follows the pointer while a block is dragged: its first words.
pub struct DragPreview(pub SharedString);

impl Render for DragPreview {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .px_2()
            .py_1()
            .max_w(px(280.0))
            .overflow_hidden()
            .whitespace_nowrap()
            .rounded(px(6.0))
            .bg(crate::theme::surface_raised())
            .border_1()
            .border_color(crate::theme::line())
            .shadow_md()
            .text_size(px(13.0))
            .text_color(crate::theme::ink())
            .child(self.0.clone())
    }
}

/// Where a block taken from `from` lands when dropped beside `target` (`after` it or not),
/// as an index into the content once it has been taken out.
pub fn landing(from: usize, target: usize, after: bool) -> usize {
    let at = if after { target + 1 } else { target };
    if from < at { at - 1 } else { at }
}

impl Viewer {
    pub(super) fn dragged_block(&self, id: &str) -> DraggedBlock {
        let text = self.document.as_ref().and_then(|d| editing::block(&d.value, id)).map(plain).unwrap_or_default();
        let text = text.split_whitespace().take(8).collect::<Vec<_>>().join(" ");
        DraggedBlock { id: id.to_string(), label: if text.is_empty() { "Block".into() } else { text.into() } }
    }

    pub(super) fn drag_moved(&mut self, position: gpui::Point<gpui::Pixels>, cx: &mut Context<Self>) {
        let target = self.block_near(position);
        if target != self.drop_line {
            self.drop_line = target;
            cx.notify();
        }
    }

    pub(super) fn drop_block(&mut self, dragged: &DraggedBlock, window: &mut Window, cx: &mut Context<Self>) {
        let target = self.drop_line.take().or_else(|| self.block_near(window.mouse_position()));
        cx.notify();
        let Some((target, after)) = target else { return };
        if target == dragged.id {
            return;
        }
        let Some(document) = &self.document else { return };
        let content = document.value.get("content").and_then(Value::as_array);
        let index = |id: &str| content.and_then(|c| c.iter().position(|b| b.get("id").and_then(Value::as_str) == Some(id)));
        let (Some(from), Some(to)) = (index(&dragged.id), index(&target)) else { return };
        let at = landing(from, to, after);
        if at == from {
            return;
        }
        self.edit(cx, move |editor, document| {
            editor.change_content(document, |content| {
                let block = content.remove(from);
                content.insert(at, block);
            })
        });
    }

    /// The drop line on a page while a block is dragged: its top in points.
    pub(super) fn drop_line_on(&self, page: usize) -> Option<f32> {
        let (id, after) = self.drop_line.as_ref()?;
        let map = self.document.as_ref()?.map.as_ref()?;
        let block = map.blocks.iter().find(|b| &b.id == id)?;
        if *after {
            (block.end_page.max(block.page) == page + 1).then_some(block.bottom as f32 + 3.0)
        } else {
            (block.page == page + 1).then_some(block.top as f32 - 3.0)
        }
    }
}

fn plain(node: &Value) -> String {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        return text.to_string();
    }
    node.get("children").and_then(Value::as_array).map(|c| c.iter().map(plain).collect::<Vec<_>>().join(" ")).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    #[test]
    fn blocks_land_where_the_line_shows() {
        use super::landing;
        // [a b c d]: a dropped after c lands between c and d.
        assert_eq!(landing(0, 2, true), 2);
        // d dropped before b.
        assert_eq!(landing(3, 1, false), 1);
        // b dropped after a stays put.
        assert_eq!(landing(1, 0, true), 1);
    }
}

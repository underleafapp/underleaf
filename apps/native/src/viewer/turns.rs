//! The window's side of the Agent tab: saves before a turn, shows the agent's
//! last write when it ends, rolls a turn back, tints blocks a pending turn
//! changed, and jumps to blocks the agent links to.

use gpui::{Context, Entity};
use serde_json::Value;

use super::Viewer;
use crate::agent::{AgentPanel, PanelEvent};
use crate::document::Document;
use crate::{editing, turn};

impl Viewer {
    pub(super) fn agent_event(&mut self, agent: Entity<AgentPanel>, event: &PanelEvent, cx: &mut Context<Self>) {
        match event {
            PanelEvent::Started => {
                // The agent reads the file: it must hold what is on screen.
                self.flush();
                let blocks = self.blocks();
                agent.update(cx, |agent, _| agent.set_before(blocks));
            }
            PanelEvent::Finished => {
                self.take_outside_change(cx);
                let blocks = self.blocks();
                agent.update(cx, |agent, cx| agent.set_after(&blocks, cx));
            }
            PanelEvent::Undo(index) => {
                let changes = agent.read(cx).changes(*index).to_vec();
                let mut blocks = self.blocks();
                let (_, kept) = turn::undo(&mut blocks, &changes);
                self.edit(cx, |editor, document| editor.replace_content(document, blocks));
                agent.update(cx, |agent, cx| agent.undone(*index, kept, cx));
            }
            PanelEvent::Reviewed => {
                self.turn_blocks = agent.read(cx).pending_blocks();
                cx.notify();
            }
            PanelEvent::Jump(id) => {
                let Some(document) = &self.document else { return };
                if editing::block(&document.value, id).is_none() {
                    return;
                }
                if editing::is_text_block(&document.value, id) {
                    self.editor.select_range(id, 0..0);
                } else {
                    self.editor.select_block_whole(id);
                }
                self.editor.refresh(document);
                self.reveal_caret();
                cx.notify();
            }
        }
    }

    fn blocks(&self) -> Vec<Value> {
        self.document.as_ref().and_then(|d| d.value["content"].as_array().cloned()).unwrap_or_default()
    }

    /// Reads the file now instead of waiting for the next check, so the turn's last write is in.
    fn take_outside_change(&mut self, cx: &mut Context<Self>) {
        let Some(document) = self.document.as_mut().filter(|d| !d.dirty()) else { return };
        if self.saving {
            return;
        }
        if let Some(opened) = crate::document::outside_change(&document.path, &document.digest) {
            document.reload(opened);
            self.reloaded(cx);
        }
    }

    /// Where blocks changed by a pending turn sit on a page, in points: (top, height).
    pub(super) fn turn_tints(&self, page: usize) -> Vec<(f32, f32)> {
        let Some(map) = self.document.as_ref().and_then(|d: &Document| d.map.as_ref()) else { return Vec::new() };
        if self.turn_blocks.is_empty() {
            return Vec::new();
        }
        map.blocks
            .iter()
            .filter(|b| self.turn_blocks.contains(&b.id) && b.page <= page && page <= b.end_page)
            .map(|b| {
                let top = if b.page == page { b.top as f32 } else { 0.0 };
                let bottom = if b.end_page == page { b.bottom as f32 } else { map.page_height as f32 };
                (top, (bottom - top).max(4.0))
            })
            .collect()
    }
}

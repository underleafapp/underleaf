//! Main's slash menu (`slash-node.tsx`): "/" in text opens a list of blocks under the caret;
//! typing filters it, Up and Down move, Return or a click puts the block in, Escape closes.
//! The text blocks (Text, headings, lists, Quote) turn the caret's block into that kind;
//! the rest go in its place when it is empty, else after it.

use gpui::{Context, Pixels, div, prelude::*, px};

use super::Viewer;
use crate::editing;
use crate::inserts::{GROUPS, Item};

/// The open menu: the block and offset of its "/", and the row picked.
#[derive(Clone, Debug, Default)]
pub struct Slash {
    pub block: String,
    pub start: usize,
    pub chosen: usize,
}

/// Rows that turn the caret's block instead of adding one, with the kind for `turn_into`.
fn turns(label: &str) -> Option<&'static str> {
    Some(match label {
        "Paragraph" => "p",
        "Heading 1" => "h1",
        "Heading 2" => "h2",
        "Heading 3" => "h3",
        "Bulleted list" => "ul",
        "Numbered list" => "ol",
        "Quote" => "blockquote",
        _ => return None,
    })
}

/// Main's inline actions in the slash menu: they open the reference picker instead of adding a block.
const INLINE: &[Item] = &[
    Item { label: "Reference", make: Vec::new, place: crate::inserts::Place::AfterCaret },
    Item { label: "Cite", make: Vec::new, place: crate::inserts::Place::AfterCaret },
];

/// Every insertable block, filtered by the query (label words starting with it, then anywhere).
pub fn matches(query: &str) -> Vec<(&'static str, &'static Item)> {
    let q = query.trim().to_lowercase();
    let all = GROUPS.iter().chain(std::iter::once(&("Inline", INLINE))).flat_map(|(group, items)| items.iter().map(move |item| (*group, item)));
    if q.is_empty() {
        return all.collect();
    }
    let (mut first, mut rest): (Vec<_>, Vec<_>) = all.filter(|(_, item)| item.label.to_lowercase().contains(&q)).partition(|(_, item)| item.label.to_lowercase().split_whitespace().any(|w| w.starts_with(&q)));
    first.append(&mut rest);
    first
}

impl Viewer {
    /// After typing: opens the menu on a "/" at a word's start, closes it when the caret leaves.
    pub(super) fn follow_slash(&mut self, typed: &str) {
        let Some(caret) = self.editor.caret.clone() else {
            self.slash = None;
            return;
        };
        let Some(document) = &self.document else { return };
        let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
        if typed == "/" && editing::is_text_block(&document.value, &caret.block) && caret.offset >= 1 {
            let before: Vec<u16> = text.encode_utf16().take(caret.offset - 1).collect();
            let at_word_start = before.last().is_none_or(|&c| c == u16::from(b' ') || c == 0x00a0);
            if at_word_start {
                self.slash = Some(Slash { block: caret.block.clone(), start: caret.offset - 1, chosen: 0 });
                return;
            }
        }
        if let Some(slash) = &self.slash {
            let still = caret.block == slash.block && caret.offset > slash.start && text.encode_utf16().nth(slash.start) == Some(u16::from(b'/'));
            if !still || self.slash_query().is_some_and(|q| q.ends_with("  ") || matches(&q).is_empty() && q.contains(' ')) {
                self.slash = None;
            }
        }
    }

    /// The text typed after the "/".
    fn slash_query(&self) -> Option<String> {
        let slash = self.slash.as_ref()?;
        let caret = self.editor.caret.as_ref()?;
        let text = editing::block_text(&self.document.as_ref()?.value, &slash.block)?;
        let units: Vec<u16> = text.encode_utf16().collect();
        Some(String::from_utf16_lossy(units.get(slash.start + 1..caret.offset.min(units.len()))?))
    }

    /// Up and Down move the choice while the menu is open. False when it is closed.
    pub(super) fn slash_step(&mut self, down: bool, cx: &mut Context<Self>) -> bool {
        let count = self.slash_query().map_or(0, |q| matches(&q).len());
        let Some(slash) = self.slash.as_mut() else { return false };
        if count > 0 {
            slash.chosen = if down { (slash.chosen + 1) % count } else { (slash.chosen + count - 1) % count };
        }
        cx.notify();
        true
    }

    /// Return while the menu is open: puts the chosen block in. False when it is closed.
    pub(super) fn slash_enter(&mut self, window: &mut gpui::Window, cx: &mut Context<Self>) -> bool {
        let Some(slash) = self.slash.clone() else { return false };
        let rows = matches(&self.slash_query().unwrap_or_default());
        match rows.get(slash.chosen) {
            Some(&(_, item)) => self.slash_pick(item, window, cx),
            None => self.slash = None,
        }
        true
    }

    pub(super) fn slash_close(&mut self, cx: &mut Context<Self>) -> bool {
        if self.slash.take().is_some() {
            cx.notify();
            return true;
        }
        false
    }

    fn slash_pick(&mut self, item: &'static Item, window: &mut gpui::Window, cx: &mut Context<Self>) {
        let Some(slash) = self.slash.take() else { return };
        let end = self.editor.caret.as_ref().map_or(slash.start + 1, |c| c.offset);
        // Take the "/query" out first, as its own step.
        self.editor.select_range(&slash.block, slash.start..end);
        let at = self.editor.caret_pos().map_or(0, |p| p.offset);
        self.edit(cx, |editor, document| {
            editor.replace(document, at..at, "", false);
        });
        match item.label {
            "Reference" => return self.open_refs(super::refs::Mode::Ref, 0, window, cx),
            "Cite" => return self.open_refs(super::refs::Mode::Cite, 0, window, cx),
            _ => {}
        }
        let Some(top) = self.document.as_ref().and_then(|d| editing::top_level(&d.value, &slash.block)) else { return };
        let empty = self.document.as_ref().and_then(|d| editing::block_text(&d.value, &slash.block)).is_some_and(|t| t.trim().is_empty()) && top == slash.block;
        if let Some(kind) = turns(item.label) {
            self.change_top(&top, cx, |content, i| content[i] = super::block_menu::turn_into(&content[i], kind));
            if let Some(document) = &self.document {
                // The caret goes into the turned block's text (a quote keeps it in a paragraph inside).
                self.editor.enter_first(document, std::slice::from_ref(&top));
                self.editor.refresh(document);
            }
        } else if empty {
            let blocks = crate::inserts::blocks(item);
            self.edit(cx, move |editor, document| editor.replace_top(document, &top, blocks));
        } else {
            self.insert_item(item, cx);
        }
        self.reveal_caret();
        cx.notify();
    }

    /// The menu under the caret, in the window's coordinates.
    pub(super) fn slash_menu(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let slash = self.slash.as_ref()?;
        let caret = self.caret_bounds()?;
        let rows = matches(&self.slash_query()?);
        let chosen = slash.chosen.min(rows.len().saturating_sub(1));
        let mut list = div().id("slash-list").max_h(px(320.0)).overflow_y_scroll().p_1().flex().flex_col();
        let mut last_group = "";
        if rows.is_empty() {
            list = list.child(div().px_2().py(px(6.0)).text_size(px(13.0)).text_color(crate::theme::ink_muted()).child("No blocks match"));
        }
        for (i, (group, item)) in rows.into_iter().enumerate() {
            if group != last_group {
                last_group = group;
                list = list.child(div().px_2().pt(px(6.0)).pb(px(2.0)).text_size(px(11.0)).text_color(crate::theme::ink_muted()).child(group));
            }
            list = list.child(
                div()
                    .id(("slash", i))
                    .h(px(30.0))
                    .px_2()
                    .flex()
                    .items_center()
                    .gap_2()
                    .rounded(px(6.0))
                    .text_size(px(13.0))
                    .when(i == chosen, |r| r.bg(crate::theme::hover()))
                    .hover(|s| s.bg(crate::theme::hover()))
                    .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
                    .on_click(cx.listener(move |this, _, window, cx| this.slash_pick(item, window, cx)))
                    .child(crate::icons::icon(crate::inserts::icon_for(item.label), crate::theme::ink_soft()).size(px(16.0)))
                    .child(item.label),
            );
        }
        let (x, y): (Pixels, Pixels) = (caret.left(), caret.bottom() + px(6.0));
        Some(gpui::deferred(
            gpui::anchored().position(gpui::point(x, y)).snap_to_window_with_margin(px(8.0)).child(
                div()
                    .w(px(240.0))
                    .rounded(px(10.0))
                    .bg(crate::theme::surface_raised())
                    .border_1()
                    .border_color(crate::theme::line())
                    .shadow_lg()
                    .occlude()
                    .child(list),
            ),
        )
        .with_priority(2))
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn filters_by_word_start_first() {
        let rows = super::matches("he");
        assert_eq!(rows[0].1.label, "Heading 1");
        assert!(super::matches("").len() > 20);
        assert!(super::matches("zzz").is_empty());
    }
}

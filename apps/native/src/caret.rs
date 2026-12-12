//! The caret, the selection, edits at them, and undo. A position is an element
//! id and a UTF-16 offset in its text. Where the caret and the selection are
//! drawn, where a click lands and where up and down go all come from the
//! laid-out Typst pages (`inspect::caret_rect`, `caret_lines`, `hit_test`), so
//! they sit exactly where the PDF puts the characters.

use std::cmp::Ordering;
use std::ops::Range;

use rustc_hash::FxHashSet;
use serde_json::Value;
use underleaf_typst::inspect::LinePos;

use crate::document::Document;
use crate::editing;

#[derive(Clone, Debug, PartialEq)]
pub struct Caret {
    pub block: String,
    /// UTF-16 offset in the block's text.
    pub offset: usize,
    /// Text the input method is still composing, as a UTF-16 range of the block.
    pub marked: Option<Range<usize>>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum TableEdit {
    RowBelow,
    ColumnRight,
    RemoveRow,
    RemoveColumn,
}

/// A place in the text.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pos {
    pub block: String,
    pub offset: usize,
}

enum Saved {
    /// One top-level block, for edits inside it.
    Block { id: String, value: Value },
    /// The whole content, for edits that add, remove or join blocks.
    Content(Value),
    /// The publishing settings, for a change to the document's look or layout.
    Publishing(Value),
}

struct Step {
    saved: Saved,
    caret: Pos,
}

/// Where the caret is drawn: 0-based page, x, and the line's top and bottom, in points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CaretRect {
    pub page: usize,
    pub x: f32,
    pub top: f32,
    pub bottom: f32,
}

/// One line's part of the selection, in points on a 0-based page.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SelectionRect {
    pub page: usize,
    pub left: f32,
    pub right: f32,
    pub top: f32,
    pub bottom: f32,
}

#[derive(Default)]
pub struct Editor {
    pub caret: Option<Caret>,
    /// The fixed end of the selection; none, or equal to the caret, means no selection.
    pub anchor: Option<Pos>,
    undo: Vec<Step>,
    redo: Vec<Step>,
    /// Typing continues the last undo step until the caret moves or a space is typed.
    coalesce: bool,
    /// Where the caret is drawn, refreshed after every edit or move.
    pub rect: Option<CaretRect>,
    pub selection_rects: Vec<SelectionRect>,
    /// The x that up and down keep to across short lines.
    goal_x: Option<f64>,
    /// Marks switched on or off with no selection, for the next text typed at the caret.
    pending: Vec<(String, bool)>,
    /// A whole block that has no text to put a caret in (an equation, figure or code block), selected.
    pub block: Option<String>,
    /// The selected block's outline: 0-based page and its box in points.
    pub block_rect: Option<SelectionRect>,
    /// The block whose source the last undo step edits, so typing in the source field coalesces.
    source_step: Option<String>,
}

impl Editor {
    pub fn caret_pos(&self) -> Option<Pos> {
        self.caret.as_ref().map(|c| Pos { block: c.block.clone(), offset: c.offset })
    }

    /// Selects a whole block (no caret).
    pub fn select_block_whole(&mut self, id: &str) {
        self.caret = None;
        self.anchor = None;
        self.block = Some(id.to_string());
        self.pending.clear();
        self.coalesce = false;
    }

    fn set_caret(&mut self, pos: Pos, extend: bool) {
        self.block = None;
        if extend {
            if self.anchor.is_none() {
                self.anchor = self.caret_pos();
            }
        } else {
            self.anchor = None;
        }
        self.caret = Some(Caret { block: pos.block, offset: pos.offset, marked: None });
        self.coalesce = false;
        self.pending.clear();
    }

    /// The selection split by element: each element's id and its selected range.
    fn segments(&self, document: &Document) -> Vec<(String, Range<usize>)> {
        let Some((start, end)) = self.selection(document) else { return Vec::new() };
        let Some(map) = &document.map else { return Vec::new() };
        let ids: Vec<&str> = map.blocks.iter().filter(|b| !b.lines.is_empty()).map(|b| b.id.as_str()).collect();
        let (Some(a), Some(b)) = (ids.iter().position(|id| *id == start.block), ids.iter().position(|id| *id == end.block)) else { return Vec::new() };
        ids[a..=b]
            .iter()
            .enumerate()
            .map(|(index, id)| {
                let length = editing::utf16_len(&editing::block_text(&document.value, id).unwrap_or_default());
                let from = if index == 0 { start.offset } else { 0 };
                let to = if a + index == b { end.offset } else { length };
                (id.to_string(), from..to)
            })
            .filter(|(_, range)| !range.is_empty())
            .collect()
    }

    /// Whether a mark is on where the caret is: over the whole selection, or for the next text typed.
    pub fn mark_active(&self, document: &Document, mark: &str) -> bool {
        let segments = self.segments(document);
        if !segments.is_empty() {
            return segments.iter().all(|(id, range)| editing::has_mark(&document.value, id, range.clone(), mark));
        }
        if let Some((_, on)) = self.pending.iter().find(|(m, _)| m == mark) {
            return *on;
        }
        let Some(caret) = &self.caret else { return false };
        // The character before the caret (or after it, at the start) gives the marks.
        let range = if caret.offset > 0 { caret.offset - 1..caret.offset } else { 0..1 };
        editing::has_mark(&document.value, &caret.block, range, mark)
    }

    /// Bold, italic and the other marks: on the selection, or for the next text typed.
    pub fn toggle_mark(&mut self, document: &mut Document, mark: &str) {
        let on = !self.mark_active(document, mark);
        let segments = self.segments(document);
        if segments.is_empty() {
            self.pending.retain(|(m, _)| m != mark);
            self.pending.push((mark.to_string(), on));
            return;
        }
        let pending = std::mem::take(&mut self.pending);
        self.begin(document, segments.len() > 1, false);
        let mut dirty = FxHashSet::default();
        for (id, range) in segments {
            editing::set_mark(&mut document.value, &id, range, mark, on);
            dirty.insert(editing::top_level(&document.value, &id).unwrap_or(id));
        }
        self.pending = pending;
        relayout(document, Some(dirty));
    }

    /// The link at the caret: its address and range.
    pub fn link(&self, document: &Document) -> Option<(String, Range<usize>)> {
        let caret = self.caret.as_ref()?;
        editing::link_at(&document.value, &caret.block, caret.offset)
    }

    /// Selects from `start` to `end` (a selection saved earlier, such as the one inline AI answers).
    pub fn select_between(&mut self, start: Pos, end: Pos) {
        self.set_caret(start, false);
        self.set_caret(end, true);
    }

    /// Turns the selection (in one block) into inline math whose TeX is the selected text.
    pub fn inline_math(&mut self, document: &mut Document) -> bool {
        let Some(caret) = self.caret.clone() else { return false };
        let Some((range, _)) = self.selection_in_block(document).filter(|(r, _)| !r.is_empty()) else { return false };
        self.begin(document, false, false);
        if !editing::set_inline_math(&mut document.value, &caret.block, range.clone()) {
            self.undo.pop();
            return false;
        }
        self.set_caret(Pos { block: caret.block.clone(), offset: range.start }, false);
        let top = editing::top_level(&document.value, &caret.block).unwrap_or(caret.block);
        relayout(document, Some(FxHashSet::from_iter([top])));
        true
    }

    /// Links the selection (in one block) to `url`, or the link at the caret; `None` takes the link off.
    pub fn set_link(&mut self, document: &mut Document, url: Option<&str>) -> bool {
        let Some(caret) = self.caret.clone() else { return false };
        let range = match self.selection_in_block(document) {
            Some((range, _)) if !range.is_empty() => range,
            _ => match self.link(document) {
                Some((_, range)) => range,
                None => return false,
            },
        };
        self.begin(document, false, false);
        if !editing::set_link(&mut document.value, &caret.block, range, url) {
            self.undo.pop();
            return false;
        }
        let top = editing::top_level(&document.value, &caret.block).unwrap_or(caret.block);
        relayout(document, Some(FxHashSet::from_iter([top])));
        true
    }

    /// Tab and Shift+Tab in a table: to the next or previous cell; Tab in the last cell adds a row.
    /// False when the caret isn't in a table.
    pub fn tab(&mut self, document: &mut Document, back: bool) -> bool {
        let Some(caret) = self.caret.clone() else { return false };
        let Some((table, row, column)) = crate::tables::cell_of(&document.value, &caret.block) else { return false };
        let (rows, columns) = crate::tables::size(&document.value, &table);
        let next = if back {
            if column > 0 { Some((row, column - 1)) } else if row > 0 { Some((row - 1, columns - 1)) } else { None }
        } else if column + 1 < columns {
            Some((row, column + 1))
        } else if row + 1 < rows {
            Some((row + 1, 0))
        } else {
            None
        };
        let target = match next {
            Some((r, c)) => crate::tables::cell_paragraph(&document.value, &table, r, c),
            None if back => return true,
            None => {
                self.begin(document, true, false);
                let first = crate::tables::add_row(&mut document.value, &table, row);
                relayout(document, Some(FxHashSet::from_iter([table.clone()])));
                first
            }
        };
        if let Some(block) = target {
            let end = editing::utf16_len(&editing::block_text(&document.value, &block).unwrap_or_default());
            self.anchor = None;
            self.set_caret(Pos { block, offset: end }, false);
        }
        true
    }

    /// Adds or removes a row or column of the table the caret is in, as one undo step.
    pub fn table_edit(&mut self, document: &mut Document, change: TableEdit) {
        let Some(caret) = self.caret.clone() else { return };
        let Some((table, row, column)) = crate::tables::cell_of(&document.value, &caret.block) else { return };
        self.begin(document, true, false);
        let v = &mut document.value;
        let (changed, target) = match change {
            TableEdit::RowBelow => {
                let first = crate::tables::add_row(v, &table, row);
                (first.is_some(), first.map(|b| (b, 0)))
            }
            TableEdit::ColumnRight => (crate::tables::add_column(v, &table, column), None),
            TableEdit::RemoveRow => (crate::tables::remove_row(v, &table, row), None),
            TableEdit::RemoveColumn => (crate::tables::remove_column(v, &table, column), None),
        };
        if !changed {
            self.undo.pop();
            return;
        }
        if editing::block(&document.value, &caret.block).is_none() {
            // Its cell went: the caret goes to the nearest cell left.
            let (rows, columns) = crate::tables::size(&document.value, &table);
            let fallback = crate::tables::cell_paragraph(&document.value, &table, row.min(rows.saturating_sub(1)), column.min(columns.saturating_sub(1)));
            self.caret = fallback.map(|block| Caret { block, offset: 0, marked: None });
            self.anchor = None;
        }
        if let Some((block, offset)) = target {
            self.caret = Some(Caret { block, offset, marked: None });
        }
        relayout(document, Some(FxHashSet::from_iter([table])));
    }

    /// Colors the selected cells (or the caret's cell); `None` clears the color.
    pub fn cell_background(&mut self, document: &mut Document, color: Option<&str>) {
        let Some(caret) = self.caret.clone() else { return };
        let Some((table, row, column)) = crate::tables::cell_of(&document.value, &caret.block) else { return };
        // A selection from one cell to another of the same table covers the rectangle between them.
        let other = self.anchor.as_ref().and_then(|a| crate::tables::cell_of(&document.value, &a.block)).filter(|(t, _, _)| *t == table);
        let (r2, c2) = other.map_or((row, column), |(_, r, c)| (r, c));
        self.begin(document, false, false);
        if !crate::tables::set_background(&mut document.value, &table, row.min(r2)..=row.max(r2), column.min(c2)..=column.max(c2), color) {
            self.undo.pop();
            return;
        }
        relayout(document, Some(FxHashSet::from_iter([table])));
    }

    /// Puts an inline element at the caret, first taking out `before` characters typed just
    /// before it (the "[@" that opened the citation picker).
    pub fn insert_inline(&mut self, document: &mut Document, before: usize, inline: Value) -> bool {
        let Some(caret) = self.caret.clone() else { return false };
        self.begin(document, true, false);
        let start = caret.offset.saturating_sub(before);
        if before > 0 {
            editing::replace(&mut document.value, &caret.block, start..caret.offset, "");
        }
        if !editing::insert_inline(&mut document.value, &caret.block, start, inline) {
            self.undo.pop();
            return false;
        }
        self.anchor = None;
        self.caret = Some(Caret { block: caret.block.clone(), offset: start, marked: None });
        let top = editing::top_level(&document.value, &caret.block).unwrap_or(caret.block);
        relayout(document, Some(FxHashSet::from_iter([top])));
        true
    }

    /// Cmd/Ctrl+Enter: starts a new page at the caret (the block splits there, with a page break between).
    pub fn page_break(&mut self, document: &mut Document) {
        let Some(caret) = self.caret.clone() else { return };
        if !editing::is_text_block(&document.value, &caret.block) {
            return;
        }
        self.newline(document);
        if self.caret.as_ref().is_none_or(|c| c.block == caret.block) {
            return;
        }
        // `newline` recorded the undo step (the whole content): the break goes in with the split.
        editing::insert_after(&mut document.value, &caret.block, vec![editing::page_break()]);
        relayout(document, None);
    }

    /// Changes the document's publishing settings (look and layout) as one undo step.
    pub fn set_publishing(&mut self, document: &mut Document, change: impl FnOnce(&serde_json::Map<String, Value>) -> serde_json::Map<String, Value>) {
        let before = document.value.get("publishing").cloned().unwrap_or_else(|| Value::Object(Default::default()));
        let next = Value::Object(change(before.as_object().unwrap_or(&Default::default())));
        if next == before {
            return;
        }
        self.pending.clear();
        let caret = self.caret_pos().unwrap_or(Pos { block: String::new(), offset: 0 });
        self.undo.push(Step { saved: Saved::Publishing(before), caret });
        self.redo.clear();
        self.coalesce = false;
        document.value["publishing"] = next;
        relayout(document, None);
    }

    /// Text blocks the caret or the selection covers.
    fn covered(&self, document: &Document) -> Vec<String> {
        let mut ids: Vec<String> = self.segments(document).into_iter().map(|(id, _)| id).collect();
        if ids.is_empty() {
            ids.extend(self.caret.as_ref().map(|c| c.block.clone()));
        }
        ids.retain(|id| editing::is_text_block(&document.value, id));
        ids
    }

    fn change_blocks(&mut self, document: &mut Document, change: impl Fn(&mut Value, &str) -> bool) {
        let ids = self.covered(document);
        if ids.is_empty() {
            return;
        }
        self.begin(document, ids.len() > 1, false);
        let changed: Vec<String> = ids.into_iter().filter(|id| change(&mut document.value, id)).collect();
        if changed.is_empty() {
            self.undo.pop();
            return;
        }
        relayout(document, Some(changed.into_iter().collect()));
    }

    /// The caret block's list kind, when it is a list item.
    pub fn list(&self, document: &Document) -> Option<String> {
        editing::list_of(&document.value, &self.caret.as_ref()?.block)
    }

    /// Turns the covered blocks into a list of this kind, or back into paragraphs when they already are one.
    pub fn toggle_list(&mut self, document: &mut Document, kind: &str) {
        let off = self.list(document).as_deref() == Some(kind);
        self.change_blocks(document, |value, id| editing::set_list(value, id, if off { None } else { Some(kind) }));
    }

    /// Tab and Shift+Tab on list items.
    pub fn indent(&mut self, document: &mut Document, delta: i64) {
        self.change_blocks(document, |value, id| editing::shift_indent(value, id, delta));
    }

    pub fn toggle_checked(&mut self, document: &mut Document) {
        self.change_blocks(document, editing::toggle_checked);
    }

    /// Moves to the previous or next word edge.
    pub fn word(&mut self, document: &Document, forward: bool, extend: bool) {
        let Some(caret) = self.caret_pos() else { return };
        let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
        let length = editing::utf16_len(&text);
        if (forward && caret.offset >= length) || (!forward && caret.offset == 0) {
            self.horizontal(document, forward, extend);
            return;
        }
        let offset = word_edge(&text, caret.offset, forward);
        self.goal_x = None;
        self.set_caret(Pos { block: caret.block, offset }, extend);
    }

    /// The text style of the caret's block (p, h1, h2, h3, blockquote), when it has one.
    pub fn style(&self, document: &Document) -> Option<String> {
        editing::style_of(&document.value, &self.caret.as_ref()?.block)
    }

    /// Turns the caret's block, or every text block in the selection, into a text style.
    pub fn set_style(&mut self, document: &mut Document, kind: &str) {
        let mut ids: Vec<String> = self.segments(document).into_iter().map(|(id, _)| id).collect();
        if ids.is_empty() {
            ids.extend(self.caret.as_ref().map(|c| c.block.clone()));
        }
        ids.retain(|id| editing::is_text_block(&document.value, id));
        if ids.is_empty() {
            return;
        }
        let pending = std::mem::take(&mut self.pending);
        self.begin(document, ids.len() > 1, false);
        for id in &ids {
            editing::set_style(&mut document.value, id, kind);
        }
        self.pending = pending;
        relayout(document, Some(ids.into_iter().collect()));
    }

    /// The selection, start first, when it is not empty.
    pub fn selection(&self, document: &Document) -> Option<(Pos, Pos)> {
        let (anchor, caret) = (self.anchor.clone()?, self.caret_pos()?);
        match order(document, &anchor, &caret) {
            Ordering::Equal => None,
            Ordering::Less => Some((anchor, caret)),
            Ordering::Greater => Some((caret, anchor)),
        }
    }

    /// The selection as a range of the caret's block, when it lies in that block.
    pub fn selection_in_block(&self, document: &Document) -> Option<(Range<usize>, bool)> {
        let (start, end) = self.selection(document)?;
        let caret = self.caret.as_ref()?;
        (start.block == end.block && start.block == caret.block).then(|| (start.offset..end.offset, caret.offset == start.offset))
    }

    /// Recomputes `rect` and `selection_rects` from the last layout. Call after the caret or the document changed.
    pub fn refresh(&mut self, document: &Document) {
        self.rect = self.caret.as_ref().and_then(|caret| {
            let exact = document.geometry.caret_rect(&caret.block, caret.offset);
            let (page, x, top, bottom) = match exact {
                Some(rect) => rect,
                // Blocks the engine has no stops for (code, bibliography) fall back to the line start.
                None => {
                    let line = line_for(document, &caret.block, caret.offset)?;
                    (line.page, line.left, line.top, line.bottom)
                }
            };
            Some(CaretRect { page: page.saturating_sub(1), x: x as f32, top: top as f32, bottom: bottom as f32 })
        });
        self.selection_rects = self.selection(document).map(|(s, e)| selection_rects(document, &s, &e)).unwrap_or_default();
        if self.block.as_ref().is_some_and(|id| editing::block(&document.value, id).is_none()) {
            self.block = None;
        }
        self.block_rect = self.block.as_ref().and_then(|id| {
            let pos = document.map.as_ref()?.blocks.iter().find(|b| &b.id == id)?;
            let bottom = if pos.end_page == pos.page { pos.bottom } else { pos.top + 40.0 };
            Some(SelectionRect { page: pos.page.saturating_sub(1), left: 0.0, right: 0.0, top: pos.top as f32, bottom: bottom as f32 })
        });
    }

    /// The block under a point when it has no text lines (figures, equations, code), on a 0-based page.
    fn block_at(document: &Document, page: usize, y: f32) -> Option<String> {
        let map = document.map.as_ref()?;
        let y = y as f64;
        map.blocks
            .iter()
            .filter(|b| b.lines.is_empty() && b.page == page + 1 && (b.end_page > b.page || (y >= b.top && y <= b.bottom)) && y >= b.top)
            .min_by(|a, b| (a.bottom - a.top).total_cmp(&(b.bottom - b.top)))
            .map(|b| b.id.clone())
            .filter(|id| editing::block(&document.value, id).is_some())
    }

    // Moving.

    /// Puts the caret at the character nearest a point (in points) on a 0-based page.
    pub fn place(&mut self, document: &Document, page: usize, x: f32, y: f32, extend: bool) {
        self.goal_x = None;
        // A click on a line of text goes to that text, even inside a quote, table or theorem; the
        // block itself is selected only where there is no text (a figure, a divider).
        if !extend && !document.geometry.line_at(page + 1, y as f64) && let Some(id) = Self::block_at(document, page, y) {
            self.select_block_whole(&id);
            return;
        }
        if let Some((block, offset)) = document.geometry.hit_test(page + 1, x as f64, y as f64) {
            // An empty line's caret place is a no-break space the text doesn't have: keep to the text.
            let len = editing::block_text(&document.value, &block).map_or(offset, |t| editing::utf16_len(&t));
            self.set_caret(Pos { block, offset: offset.min(len) }, extend);
            return;
        }
        // Nothing mapped near the point: the start of the nearest line.
        let Some(map) = &document.map else { return };
        let mut best: Option<(f64, &str, usize)> = None;
        for block in &map.blocks {
            for line in block.lines.iter().filter(|l| l.page == page + 1) {
                let y = y as f64;
                let distance = if y < line.top { line.top - y } else if y > line.bottom { y - line.bottom } else { 0.0 };
                if best.is_none_or(|(d, _, _)| distance < d) {
                    best = Some((distance, &block.id, line.start));
                }
            }
        }
        if let Some((_, block, offset)) = best {
            self.set_caret(Pos { block: block.to_string(), offset }, extend);
        }
    }

    /// Moves by one character, to the neighboring text block at either end.
    /// Without `extend`, a selection collapses to its start or end instead.
    pub fn horizontal(&mut self, document: &Document, forward: bool, extend: bool) {
        self.goal_x = None;
        if !extend && let Some((start, end)) = self.selection(document) {
            self.set_caret(if forward { end } else { start }, false);
            return;
        }
        let Some(caret) = self.caret_pos() else { return };
        let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
        let target = if forward && caret.offset < editing::utf16_len(&text) {
            Some(Pos { block: caret.block, offset: next_boundary(&text, caret.offset) })
        } else if !forward && caret.offset > 0 {
            Some(Pos { block: caret.block, offset: previous_boundary(&text, caret.offset) })
        } else {
            neighbor_block(document, &caret.block, forward).map(|next| {
                let offset = if forward { 0 } else { editing::utf16_len(&editing::block_text(&document.value, &next).unwrap_or_default()) };
                Pos { block: next, offset }
            })
        };
        if let Some(target) = target {
            self.set_caret(target, extend);
        }
    }

    /// Moves to the previous or next line, across blocks, keeping to the same x.
    pub fn vertical(&mut self, document: &Document, down: bool, extend: bool) {
        let Some(caret) = self.caret_pos() else { return };
        let Some(map) = &document.map else { return };
        let lines: Vec<(&str, &LinePos)> = map.blocks.iter().flat_map(|b| b.lines.iter().map(move |l| (b.id.as_str(), l))).collect();
        let Some(current) = lines.iter().rposition(|(id, l)| *id == caret.block && l.start <= caret.offset) else { return };
        let target = if down { current + 1 } else { current.wrapping_sub(1) };
        let Some((id, line)) = lines.get(target) else {
            // Past the first or last line: to the start or end of the text.
            let edge = if down { lines.last() } else { lines.first() };
            if let Some((id, _)) = edge {
                let offset = if down { editing::utf16_len(&editing::block_text(&document.value, id).unwrap_or_default()) } else { 0 };
                self.set_caret(Pos { block: id.to_string(), offset }, extend);
            }
            return;
        };
        let x = self.goal_x.or(self.rect.map(|r| r.x as f64)).unwrap_or(line.left);
        let middle = (line.top + line.bottom) / 2.0;
        let hit = document.geometry.hit_test(line.page, x, middle).filter(|(block, _)| block == id);
        let (block, offset) = hit.unwrap_or_else(|| (id.to_string(), line.start));
        self.set_caret(Pos { block, offset }, extend);
        self.goal_x = Some(x);
    }

    /// To the start or end of the caret's line.
    pub fn line_edge(&mut self, document: &Document, end: bool, extend: bool) {
        let Some(caret) = self.caret_pos() else { return };
        let lines = document.geometry.caret_lines(&caret.block);
        let line = lines
            .iter()
            .find(|l| l.stops.first().is_some_and(|s| s.0 == caret.offset))
            .or_else(|| lines.iter().find(|l| l.stops.iter().any(|s| s.0 == caret.offset)))
            .or_else(|| lines.iter().rev().find(|l| l.stops.first().is_some_and(|s| s.0 <= caret.offset)));
        let Some(line) = line else { return };
        let stop = if end { line.stops.last() } else { line.stops.first() };
        if let Some(&(offset, _)) = stop {
            self.goal_x = None;
            self.set_caret(Pos { block: caret.block, offset }, extend);
        }
    }

    /// Selects the word (or run of spaces or punctuation) at the caret.
    pub fn select_word(&mut self, document: &Document) {
        let Some(caret) = self.caret_pos() else { return };
        let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
        let range = word_at(&text, caret.offset);
        self.anchor = Some(Pos { block: caret.block.clone(), offset: range.start });
        self.caret = Some(Caret { block: caret.block, offset: range.end, marked: None });
    }

    /// Selects a range of one element's text (a find result), or puts the caret there when it is empty.
    pub fn select_range(&mut self, block: &str, range: Range<usize>) {
        self.set_caret(Pos { block: block.to_string(), offset: range.start }, false);
        if !range.is_empty() {
            self.set_caret(Pos { block: block.to_string(), offset: range.end }, true);
        }
    }

    /// Selects all of the caret's block.
    pub fn select_block(&mut self, document: &Document) {
        let Some(caret) = self.caret_pos() else { return };
        let length = editing::utf16_len(&editing::block_text(&document.value, &caret.block).unwrap_or_default());
        self.anchor = Some(Pos { block: caret.block.clone(), offset: 0 });
        self.caret = Some(Caret { block: caret.block, offset: length, marked: None });
    }

    pub fn select_all(&mut self, document: &Document) {
        let Some(map) = &document.map else { return };
        let mut blocks = map.blocks.iter().filter(|b| !b.lines.is_empty());
        let (Some(first), Some(last)) = (blocks.next(), map.blocks.iter().rfind(|b| !b.lines.is_empty())) else { return };
        let length = editing::utf16_len(&editing::block_text(&document.value, &last.id).unwrap_or_default());
        self.anchor = Some(Pos { block: first.id.clone(), offset: 0 });
        self.caret = Some(Caret { block: last.id.clone(), offset: length, marked: None });
        self.coalesce = false;
    }

    // Editing.

    /// Records an undo step before an edit. Typing coalesces into the last step.
    /// Marks waiting for the next text stay only while typing.
    fn begin(&mut self, document: &Document, structural: bool, typing: bool) {
        self.source_step = None;
        if !typing {
            self.pending.clear();
        }
        let Some(caret) = self.caret_pos() else { return };
        if !(self.coalesce && typing && !structural) {
            let saved = if structural {
                Saved::Content(document.value["content"].clone())
            } else {
                let id = editing::top_level(&document.value, &caret.block).unwrap_or(caret.block.clone());
                let Some(value) = editing::block(&document.value, &id).cloned() else { return };
                Saved::Block { id, value }
            };
            self.undo.push(Step { saved, caret });
        }
        self.coalesce = typing;
        self.goal_x = None;
        self.redo.clear();
    }

    /// Deletes the selection without recording a step. Returns the top-level blocks it changed.
    fn delete_selection_inner(&mut self, document: &mut Document) -> Option<FxHashSet<String>> {
        let (start, end) = self.selection(document)?;
        let mut dirty = FxHashSet::default();
        if start.block == end.block {
            editing::replace(&mut document.value, &start.block, start.offset..end.offset, "");
        } else {
            let value = &mut document.value;
            let start_top = editing::top_level(value, &start.block)?;
            let end_top = editing::top_level(value, &end.block)?;
            let middle: Vec<String> = editing::top_range(value, &start_top, &end_top).into_iter().filter(|id| *id != start_top && *id != end_top).collect();
            let start_len = editing::utf16_len(&editing::block_text(value, &start.block).unwrap_or_default());
            editing::replace(value, &start.block, start.offset..start_len, "");
            editing::replace(value, &end.block, 0..end.offset, "");
            editing::remove(value, &middle);
            if start.block == start_top && end.block == end_top {
                editing::join(value, &start_top, &end_top);
            }
            dirty.insert(end_top);
            dirty.insert(start_top.clone());
        }
        dirty.insert(editing::top_level(&document.value, &start.block).unwrap_or(start.block.clone()));
        self.anchor = None;
        self.caret = Some(Caret { block: start.block, offset: start.offset, marked: None });
        Some(dirty)
    }

    /// Deletes the selection as its own undo step. Returns false without one.
    pub fn delete_selection(&mut self, document: &mut Document) -> bool {
        if self.selection(document).is_none() {
            return false;
        }
        self.begin(document, true, false);
        let dirty = self.delete_selection_inner(document);
        relayout(document, dirty);
        true
    }

    /// Replaces a UTF-16 range of the caret's block (or the selection, when there is one
    /// and the range is just the caret), lays the document out again and leaves the
    /// caret after the new text.
    pub fn replace(&mut self, document: &mut Document, range: Range<usize>, text: &str, mark: bool) -> bool {
        let Some(caret) = self.caret.clone() else { return false };
        let at_caret = range.is_empty() && range.start == caret.offset;
        let selected = self.selection(document).is_some() && at_caret && caret.marked.is_none();
        let typing = range.is_empty() && !text.is_empty() && !text.contains(' ') && !selected;
        self.begin(document, selected, typing);
        let mut dirty = FxHashSet::default();
        let range = if selected {
            dirty = self.delete_selection_inner(document).unwrap_or_default();
            let offset = self.caret.as_ref().map_or(0, |c| c.offset);
            offset..offset
        } else {
            self.anchor = None;
            range
        };
        let block = self.caret.as_ref().map(|c| c.block.clone()).unwrap_or(caret.block);
        if !editing::replace(&mut document.value, &block, range.clone(), text) {
            return false;
        }
        let start = range.start.min(range.end);
        let end = start + editing::utf16_len(text);
        if !mark && !text.is_empty() {
            for (name, on) in &self.pending {
                editing::set_mark(&mut document.value, &block, start..end, name, *on);
            }
        }
        let marked = (mark && !text.is_empty()).then(|| start..end);
        self.caret = Some(Caret { block: block.clone(), offset: end, marked });
        // Markdown shortcuts: "- ", "1. ", "# ", "> " at the start of a paragraph.
        if text == " " && !mark && editing::is_text_block(&document.value, &block) && editing::list_of(&document.value, &block).is_none() {
            let typed = editing::block_text(&document.value, &block).unwrap_or_default();
            let prefix = &typed[..editing::byte_offset(&typed, end)];
            if let Some((kind, list)) = editing::input_rule(prefix.trim_end())
                && editing::style_of(&document.value, &block).as_deref() == Some("p")
            {
                editing::replace(&mut document.value, &block, 0..end, "");
                editing::set_style(&mut document.value, &block, kind);
                if list.is_some() {
                    editing::set_list(&mut document.value, &block, list);
                }
                self.caret = Some(Caret { block: block.clone(), offset: 0, marked: None });
                self.coalesce = false;
            }
        }
        // Main's typing shortcuts: substitutions, Markdown marks and `$x$` math.
        if !mark
            && range.is_empty()
            && self.caret.as_ref().is_some_and(|c| c.block == block && c.offset == end)
            && let Some(applied) = crate::autoformat::apply(&mut document.value, &block, end, text)
        {
            self.caret = Some(Caret { block: applied.block.unwrap_or_else(|| block.clone()), offset: applied.caret, marked: None });
            self.coalesce = false;
            if let Some(mark) = applied.mark_off {
                self.pending = vec![(mark.to_string(), false)];
            }
        }
        dirty.insert(editing::top_level(&document.value, &block).unwrap_or(block));
        relayout(document, Some(dirty));
        true
    }

    /// Deletes the selected block. False when no block is selected.
    fn delete_block(&mut self, document: &mut Document) -> bool {
        let Some(id) = self.block.clone() else { return false };
        let Some(top) = editing::top_level(&document.value, &id) else { return false };
        let previous = neighbor_any(&document.value, &top, false);
        let pos = Pos { block: id.clone(), offset: 0 };
        self.undo.push(Step { saved: Saved::Content(document.value["content"].clone()), caret: pos });
        self.redo.clear();
        editing::remove(&mut document.value, &[top]);
        self.block = None;
        self.caret = previous.map(|block| {
            let offset = editing::utf16_len(&editing::block_text(&document.value, &block).unwrap_or_default());
            Caret { block, offset, marked: None }
        });
        relayout(document, None);
        true
    }

    /// Adds blocks after the caret's or the selected block's top-level block, then puts the
    /// caret in the first new text, or selects the first new block when it has no text.
    pub fn insert_blocks(&mut self, document: &mut Document, blocks: Vec<Value>) {
        self.insert_blocks_at(document, blocks, false);
    }

    /// As `insert_blocks`; with `first`, at the very start of the document (a cover page).
    pub fn insert_blocks_at(&mut self, document: &mut Document, blocks: Vec<Value>, first: bool) {
        let at = self.block.clone().or_else(|| self.caret.as_ref().map(|c| c.block.clone()));
        let top = at.and_then(|id| editing::top_level(&document.value, &id)).or_else(|| {
            document.value["content"].as_array()?.last()?.get("id")?.as_str().map(str::to_string)
        });
        if top.is_none() && !first {
            return;
        }
        let pos = self.caret_pos().unwrap_or(Pos { block: String::new(), offset: 0 });
        self.undo.push(Step { saved: Saved::Content(document.value["content"].clone()), caret: pos });
        self.redo.clear();
        self.coalesce = false;
        let ids = if first {
            let ids: Vec<String> = blocks.iter().filter_map(|b| b.get("id").and_then(Value::as_str).map(str::to_string)).collect();
            if let Some(content) = document.value["content"].as_array_mut() {
                for (index, block) in blocks.into_iter().enumerate() {
                    content.insert(index, block);
                }
            }
            ids
        } else {
            editing::insert_after(&mut document.value, top.as_deref().unwrap_or_default(), blocks)
        };
        relayout(document, None);
        self.enter_first(document, &ids);
    }

    /// Replaces the top-level block `top` with `blocks` as one undo step (a slash menu pick on an
    /// empty line), then puts the caret in the first new text.
    pub fn replace_top(&mut self, document: &mut Document, top: &str, blocks: Vec<Value>) {
        let Some(index) = document.value["content"].as_array().and_then(|c| c.iter().position(|b| b.get("id").and_then(Value::as_str) == Some(top))) else { return };
        let pos = self.caret_pos().unwrap_or(Pos { block: String::new(), offset: 0 });
        self.undo.push(Step { saved: Saved::Content(document.value["content"].clone()), caret: pos });
        self.redo.clear();
        self.coalesce = false;
        let ids: Vec<String> = blocks.iter().filter_map(|b| b.get("id").and_then(Value::as_str).map(str::to_string)).collect();
        if let Some(content) = document.value["content"].as_array_mut() {
            content.splice(index..=index, blocks);
        }
        self.block = None;
        self.anchor = None;
        relayout(document, None);
        self.enter_first(document, &ids);
    }

    /// Puts the caret in the first text inside the first of `ids`, or selects that block whole.
    pub fn enter_first(&mut self, document: &Document, ids: &[String]) {
        // A page block starts with a page break: the block that matters is the one after it.
        let kind = |id: &String| editing::block(&document.value, id).and_then(|b| b.get("type")).and_then(Value::as_str).map(str::to_string);
        let Some(first) = ids.iter().find(|id| kind(id).as_deref() != Some("pagebreak")).or(ids.first()) else { return };
        // The first node that holds text, from the document itself: the layout may not have caught up.
        // (A divider comes with an empty line after it, where the caret goes.)
        let text = ids.iter().find_map(|top| {
            let node = editing::block(&document.value, top)?;
            let mut nested = vec![top.clone()];
            collect_ids(node, &mut nested);
            nested.into_iter().find(|id| editing::block(&document.value, id).is_some_and(editing::holds_text))
        });
        match text {
            Some(block) => {
                self.block = None;
                self.anchor = None;
                self.set_caret(Pos { block, offset: 0 }, false);
            }
            None => self.select_block_whole(first),
        }
    }

    /// Replaces every top-level block as one undo step (undoing an agent turn).
    pub fn replace_content(&mut self, document: &mut Document, content: Vec<Value>) {
        let pos = self.caret_pos().unwrap_or(Pos { block: String::new(), offset: 0 });
        let before = std::mem::replace(&mut document.value["content"], Value::Array(content));
        self.undo.push(Step { saved: Saved::Content(before), caret: pos });
        self.redo.clear();
        self.coalesce = false;
        self.source_step = None;
        let gone = |id: &str| editing::block(&document.value, id).is_none();
        if self.caret.as_ref().is_some_and(|c| gone(&c.block)) {
            self.caret = None;
        }
        if self.anchor.as_ref().is_some_and(|a| gone(&a.block)) {
            self.anchor = None;
        }
        if self.block.as_deref().is_some_and(gone) {
            self.block = None;
        }
        relayout(document, None);
        self.refresh(document);
    }

    /// Changes the selected block's source (TeX, Mermaid, code). Typing coalesces into one undo step.
    /// Changes several top-level blocks at once (a list's marker on every item) as one undo step.
    pub fn change_content(&mut self, document: &mut Document, change: impl FnOnce(&mut Vec<Value>)) {
        let before = document.value["content"].clone();
        let Some(content) = document.value["content"].as_array_mut() else { return };
        change(content);
        if document.value["content"] == before {
            return;
        }
        let pos = self.caret_pos().unwrap_or(Pos { block: String::new(), offset: 0 });
        self.undo.push(Step { saved: Saved::Content(before), caret: pos });
        self.redo.clear();
        self.coalesce = false;
        self.source_step = None;
        relayout(document, None);
    }

    /// Changes one block's own data (a setting in the Block tab) as one undo step.
    pub fn change_block(&mut self, document: &mut Document, id: &str, change: impl FnOnce(&mut Value)) {
        let Some(top) = editing::top_level(&document.value, id) else { return };
        let Some(before) = editing::block(&document.value, &top).cloned() else { return };
        let Some(node) = editing::block_mut(&mut document.value, id) else { return };
        change(node);
        if editing::block(&document.value, &top) == Some(&before) {
            return;
        }
        let pos = self.caret_pos().unwrap_or(Pos { block: id.to_string(), offset: 0 });
        self.undo.push(Step { saved: Saved::Block { id: top.clone(), value: before }, caret: pos });
        self.redo.clear();
        self.coalesce = false;
        self.source_step = None;
        relayout(document, Some(FxHashSet::from_iter([top])));
    }

    pub fn set_source(&mut self, document: &mut Document, id: &str, text: &str) {
        if editing::source_of(&document.value, id).as_deref() == Some(text) {
            return;
        }
        let Some(top) = editing::top_level(&document.value, id) else { return };
        if self.source_step.as_deref() != Some(id) {
            let Some(value) = editing::block(&document.value, &top).cloned() else { return };
            let pos = Pos { block: id.to_string(), offset: 0 };
            self.undo.push(Step { saved: Saved::Block { id: top.clone(), value }, caret: pos });
            self.redo.clear();
            self.source_step = Some(id.to_string());
        }
        editing::set_source(&mut document.value, id, text);
        relayout(document, Some(FxHashSet::from_iter([top])));
    }

    pub fn backspace(&mut self, document: &mut Document) {
        if self.delete_block(document) || self.delete_selection(document) {
            return;
        }
        let Some(caret) = self.caret.clone() else { return };
        if caret.offset > 0 {
            let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
            let start = previous_boundary(&text, caret.offset);
            self.coalesce = false;
            self.replace(document, start..caret.offset, "", false);
            return;
        }
        // At the start of a list item, the item leaves the list first.
        if clear_list(document, self, &caret.block) {
            return;
        }
        let Some(previous) = neighbor_top(&document.value, &caret.block, false) else { return };
        self.begin(document, true, false);
        if let Some(offset) = editing::join(&mut document.value, &previous, &caret.block) {
            self.caret = Some(Caret { block: previous.clone(), offset, marked: None });
            relayout(document, Some(FxHashSet::from_iter([previous])));
        } else {
            self.undo.pop();
        }
    }

    pub fn delete(&mut self, document: &mut Document) {
        if self.delete_block(document) || self.delete_selection(document) {
            return;
        }
        let Some(caret) = self.caret.clone() else { return };
        let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
        if caret.offset < editing::utf16_len(&text) {
            let end = next_boundary(&text, caret.offset);
            self.coalesce = false;
            self.replace(document, caret.offset..end, "", false);
            return;
        }
        let Some(next) = neighbor_top(&document.value, &caret.block, true) else { return };
        self.begin(document, true, false);
        if editing::join(&mut document.value, &caret.block, &next).is_some() {
            relayout(document, Some(FxHashSet::from_iter([caret.block])));
        } else {
            self.undo.pop();
        }
    }

    /// Enter: splits the block at the caret. An empty list item leaves the list instead.
    pub fn newline(&mut self, document: &mut Document) {
        if self.block.is_some() {
            // Enter on a selected block starts a paragraph after it.
            self.insert_blocks(document, vec![editing::paragraph()]);
            return;
        }
        let Some(caret) = self.caret.clone() else { return };
        let empty = editing::block_text(&document.value, &caret.block).is_none_or(|t| t.is_empty());
        if empty && self.selection(document).is_none() && clear_list(document, self, &caret.block) {
            return;
        }
        if !editing::is_text_block(&document.value, &caret.block) {
            // Paragraphs inside tables and callouts take a line break.
            self.replace(document, caret.offset..caret.offset, "\n", false);
            return;
        }
        self.begin(document, true, false);
        let mut dirty = self.delete_selection_inner(document).unwrap_or_default();
        let caret = self.caret.clone().unwrap_or(caret);
        let id = editing::new_id();
        if editing::split(&mut document.value, &caret.block, caret.offset, &id) {
            dirty.insert(caret.block);
            self.caret = Some(Caret { block: id, offset: 0, marked: None });
            relayout(document, Some(dirty));
        }
    }

    /// The selected text, blocks separated by newlines.
    pub fn selected_text(&self, document: &Document) -> Option<String> {
        let (start, end) = self.selection(document)?;
        let map = document.map.as_ref()?;
        let ids: Vec<&str> = map.blocks.iter().filter(|b| !b.lines.is_empty()).map(|b| b.id.as_str()).collect();
        let (a, b) = (ids.iter().position(|id| *id == start.block)?, ids.iter().position(|id| *id == end.block)?);
        let mut parts = Vec::new();
        for (index, id) in ids[a..=b].iter().enumerate() {
            let text = editing::block_text(&document.value, id).unwrap_or_default();
            let from = if index == 0 { start.offset } else { 0 };
            let to = if a + index == b { end.offset } else { editing::utf16_len(&text) };
            parts.push(text[editing::byte_offset(&text, from)..editing::byte_offset(&text, to)].to_string());
        }
        Some(parts.join("\n"))
    }

    /// Pastes text. Several lines are read as Underleaf Markdown (headings, lists, tables, math)
    /// and land as blocks after the caret's paragraph, split at the caret; one line is typed in.
    pub fn paste(&mut self, document: &mut Document, text: &str) {
        let text = text.replace("\r\n", "\n").replace('\r', "\n");
        if self.caret.is_none() || text.is_empty() {
            return;
        }
        self.begin(document, true, false);
        let mut dirty = self.delete_selection_inner(document).unwrap_or_default();
        if let Some(caret) = self.caret.clone()
            && text.trim().contains('\n')
            && editing::is_text_block(&document.value, &caret.block)
        {
            let blocks = editing::parse_markdown(&document.value, text.trim());
            if !blocks.is_empty() {
                let tail = editing::new_id();
                editing::split(&mut document.value, &caret.block, caret.offset, &tail);
                let ids = editing::insert_after(&mut document.value, &caret.block, blocks);
                // Empty halves left by the split go.
                let empty = |id: &str, value: &Value| editing::block_text(value, id).is_some_and(|t| t.is_empty());
                let mut gone = Vec::new();
                if empty(&tail, &document.value) {
                    gone.push(tail.clone());
                }
                if empty(&caret.block, &document.value) {
                    gone.push(caret.block.clone());
                }
                editing::remove(&mut document.value, &gone);
                let last = ids.last().cloned().unwrap_or(caret.block.clone());
                let offset = editing::utf16_len(&editing::block_text(&document.value, &last).unwrap_or_default());
                self.caret = Some(Caret { block: last, offset, marked: None });
                self.coalesce = false;
                relayout(document, None);
                return;
            }
        }
        for (index, line) in text.split('\n').enumerate() {
            let Some(caret) = self.caret.clone() else { break };
            if index > 0 {
                let id = editing::new_id();
                if editing::split(&mut document.value, &caret.block, caret.offset, &id) {
                    dirty.insert(caret.block.clone());
                    self.caret = Some(Caret { block: id, offset: 0, marked: None });
                } else {
                    editing::replace(&mut document.value, &caret.block, caret.offset..caret.offset, "\n");
                    self.caret = Some(Caret { block: caret.block, offset: caret.offset + 1, marked: None });
                }
            }
            let caret = self.caret.clone().unwrap();
            if !line.is_empty() && editing::replace(&mut document.value, &caret.block, caret.offset..caret.offset, line) {
                self.caret = Some(Caret { block: caret.block.clone(), offset: caret.offset + editing::utf16_len(line), marked: None });
            }
            dirty.insert(editing::top_level(&document.value, &caret.block).unwrap_or(caret.block));
        }
        self.coalesce = false;
        relayout(document, Some(dirty));
    }

    pub fn undo(&mut self, document: &mut Document) {
        self.swap(document, true);
    }

    pub fn redo(&mut self, document: &mut Document) {
        self.swap(document, false);
    }

    fn swap(&mut self, document: &mut Document, undo: bool) {
        self.source_step = None;
        let step = if undo { self.undo.pop() } else { self.redo.pop() };
        let Some(step) = step else { return };
        let caret_now = self.caret_pos().unwrap_or(step.caret.clone());
        let (back, dirty) = match step.saved {
            Saved::Content(before) => {
                let current = std::mem::replace(&mut document.value["content"], before);
                (Saved::Content(current), None)
            }
            Saved::Publishing(before) => {
                let current = std::mem::replace(&mut document.value["publishing"], before);
                (Saved::Publishing(current), None)
            }
            Saved::Block { id, value } => {
                let Some(slot) = editing::block_mut(&mut document.value, &id) else { return };
                let current = std::mem::replace(slot, value);
                (Saved::Block { id: id.clone(), value: current }, Some(FxHashSet::from_iter([id])))
            }
        };
        // Where the step's caret was, by top-level index, in case its block is gone (redoing an insert
        // that replaced the line the caret was on): the caret goes into the block now at that index.
        let gone_index = match &back {
            Saved::Content(previous) if !step.caret.block.is_empty() && editing::block(&document.value, &step.caret.block).is_none() => {
                let wrapper = serde_json::json!({ "content": previous });
                editing::top_level(&wrapper, &step.caret.block).and_then(|top| previous.as_array()?.iter().position(|b| b.get("id").and_then(Value::as_str) == Some(top.as_str())))
            }
            _ => None,
        };
        let back = Step { saved: back, caret: caret_now };
        if undo { self.redo.push(back) } else { self.undo.push(back) }
        if let Some(index) = gone_index {
            let content = document.value["content"].as_array().cloned().unwrap_or_default();
            let at = index.min(content.len().saturating_sub(1));
            // Two blocks, so a page block's leading page break is stepped over.
            let ids: Vec<String> = content.iter().skip(at).take(2).filter_map(|b| b.get("id").and_then(Value::as_str).map(str::to_string)).collect();
            relayout(document, dirty);
            if ids.is_empty() {
                self.caret = None;
            } else {
                self.enter_first(document, &ids);
            }
            self.goal_x = None;
            return;
        }
        if step.caret.block.is_empty() {
            self.caret = None;
        } else if editing::source_of(&document.value, &step.caret.block).is_some() {
            self.select_block_whole(&step.caret.block);
        } else {
            self.set_caret(step.caret, false);
        }
        self.goal_x = None;
        relayout(document, dirty);
    }
}

/// Takes a block out of its list (Backspace at its start, Enter when empty). False when it isn't in one.
fn clear_list(document: &mut Document, editor: &mut Editor, id: &str) -> bool {
    let in_list = editing::block(&document.value, id).is_some_and(|b| b.get("listStyleType").is_some());
    if !in_list {
        return false;
    }
    editor.begin(document, false, false);
    if let Some(object) = editing::block_mut(&mut document.value, id).and_then(Value::as_object_mut) {
        for key in ["listStyleType", "indent", "listStart", "checked"] {
            object.remove(key);
        }
    }
    relayout(document, Some(FxHashSet::from_iter([editing::top_level(&document.value, id).unwrap_or(id.to_string())])));
    true
}

fn relayout(document: &mut Document, dirty: Option<FxHashSet<String>>) {
    if let Err(e) = document.relayout(dirty.as_ref()) {
        log::warn!("layout failed: {e:#}");
    }
}

/// Document order of two positions, by the page map's element order.
fn order(document: &Document, a: &Pos, b: &Pos) -> Ordering {
    let rank = |id: &str| document.map.as_ref().and_then(|m| m.blocks.iter().position(|b| b.id == id)).unwrap_or(usize::MAX);
    if a.block == b.block {
        a.offset.cmp(&b.offset)
    } else {
        rank(&a.block).cmp(&rank(&b.block))
    }
}

pub fn selection_rects(document: &Document, start: &Pos, end: &Pos) -> Vec<SelectionRect> {
    let Some(map) = document.map.as_ref() else { return Vec::new() };
    let blocks: Vec<_> = map.blocks.iter().filter(|b| !b.lines.is_empty()).collect();
    let (Some(a), Some(b)) = (blocks.iter().position(|x| x.id == start.block), blocks.iter().position(|x| x.id == end.block)) else { return Vec::new() };
    let mut rects = Vec::new();
    let mut column_right: f64 = 0.0;
    // The two end blocks are measured glyph by glyph (each lookup walks the pages once).
    let mut exact = |id: &str, from: usize, to: usize, rects: &mut Vec<SelectionRect>| {
        for line in document.geometry.caret_lines(id) {
            let inside: Vec<f64> = line.stops.iter().filter(|s| s.0 >= from && s.0 <= to).map(|s| s.1).collect();
            column_right = column_right.max(line.stops.last().map_or(0.0, |s| s.1));
            let (Some(left), Some(right)) = (inside.iter().copied().reduce(f64::min), inside.iter().copied().reduce(f64::max)) else { continue };
            // A selection that runs on past the line covers the space at its end too.
            let runs_on = line.stops.last().is_some_and(|s| s.0 < to);
            let right = if runs_on { right + 4.0 } else { right };
            if right > left {
                rects.push(SelectionRect { page: line.page.saturating_sub(1), left: left as f32, right: right as f32, top: line.top as f32, bottom: line.bottom as f32 });
            }
        }
    };
    exact(&start.block, start.offset, if a == b { end.offset } else { usize::MAX }, &mut rects);
    if b > a {
        exact(&end.block, 0, end.offset, &mut rects);
    }
    // Blocks in between are wholly selected: their lines from the first glyph to the text column's edge.
    for block in &blocks[(a + 1).min(b)..b] {
        for line in &block.lines {
            let right = column_right.max(line.left + 1.0);
            rects.push(SelectionRect { page: line.page.saturating_sub(1), left: line.left as f32, right: right as f32, top: line.top as f32, bottom: line.bottom as f32 });
        }
    }
    rects
}

/// The line of `block` that holds `offset`.
pub fn line_for<'a>(document: &'a Document, block: &str, offset: usize) -> Option<&'a LinePos> {
    let block = document.map.as_ref()?.blocks.iter().find(|b| b.id == block)?;
    block.lines.iter().rev().find(|l| l.start <= offset).or(block.lines.first())
}

fn neighbor_block(document: &Document, block: &str, forward: bool) -> Option<String> {
    let map = document.map.as_ref()?;
    let with_lines: Vec<&str> = map.blocks.iter().filter(|b| !b.lines.is_empty()).map(|b| b.id.as_str()).collect();
    let index = with_lines.iter().position(|id| *id == block)?;
    let next = if forward { index + 1 } else { index.checked_sub(1)? };
    with_lines.get(next).map(|id| id.to_string())
}

/// The top-level block before or after a top-level text block, when both are text blocks.
fn neighbor_top(document: &Value, block: &str, forward: bool) -> Option<String> {
    let content = document.get("content")?.as_array()?;
    let index = content.iter().position(|b| b.get("id").and_then(Value::as_str) == Some(block))?;
    let other = if forward { index + 1 } else { index.checked_sub(1)? };
    let id = content.get(other)?.get("id")?.as_str()?.to_string();
    (editing::is_text_block(document, block) && editing::is_text_block(document, &id)).then_some(id)
}

/// The top-level block before or after another, whatever it holds.
fn neighbor_any(document: &Value, block: &str, forward: bool) -> Option<String> {
    let content = document.get("content")?.as_array()?;
    let index = content.iter().position(|b| b.get("id").and_then(Value::as_str) == Some(block))?;
    let other = if forward { index + 1 } else { index.checked_sub(1)? };
    content.get(other)?.get("id")?.as_str().map(str::to_string)
}

fn collect_ids(node: &Value, out: &mut Vec<String>) {
    for child in node.get("children").and_then(Value::as_array).into_iter().flatten() {
        if let Some(id) = child.get("id").and_then(Value::as_str) {
            out.push(id.to_string());
        }
        collect_ids(child, out);
    }
}

/// UTF-16 offsets of character starts, so the caret never splits a surrogate pair.
fn boundaries(text: &str) -> Vec<usize> {
    let mut out = Vec::with_capacity(text.len() + 1);
    let mut units = 0;
    for ch in text.chars() {
        out.push(units);
        units += ch.len_utf16();
    }
    out.push(units);
    out
}

fn previous_boundary(text: &str, offset: usize) -> usize {
    boundaries(text).into_iter().rev().find(|&b| b < offset).unwrap_or(0)
}

fn next_boundary(text: &str, offset: usize) -> usize {
    let all = boundaries(text);
    let last = *all.last().unwrap_or(&0);
    all.into_iter().find(|&b| b > offset).unwrap_or(last)
}

/// The next word end (forward) or the previous word start, skipping spaces, as Option/Ctrl+arrows move.
fn word_edge(text: &str, offset: usize, forward: bool) -> usize {
    let chars: Vec<(usize, char)> = {
        let mut units = 0;
        text.chars().map(|c| { let at = units; units += c.len_utf16(); (at, c) }).collect()
    };
    let length = editing::utf16_len(text);
    let word = |c: char| c.is_alphanumeric() || c == '_' || c == '\'';
    if forward {
        let mut i = chars.iter().position(|(at, _)| *at >= offset).unwrap_or(chars.len());
        while i < chars.len() && !word(chars[i].1) {
            i += 1;
        }
        while i < chars.len() && word(chars[i].1) {
            i += 1;
        }
        chars.get(i).map_or(length, |(at, _)| *at)
    } else {
        let mut i = chars.iter().rposition(|(at, _)| *at < offset).map_or(0, |i| i + 1);
        while i > 0 && !word(chars[i - 1].1) {
            i -= 1;
        }
        while i > 0 && word(chars[i - 1].1) {
            i -= 1;
        }
        chars.get(i).map_or(length, |(at, _)| *at)
    }
}

/// The UTF-16 range of the word, space run or punctuation run at an offset.
fn word_at(text: &str, offset: usize) -> Range<usize> {
    let chars: Vec<(usize, char)> = {
        let mut units = 0;
        text.chars().map(|c| { let at = units; units += c.len_utf16(); (at, c) }).collect()
    };
    let class = |c: char| if c.is_alphanumeric() || c == '_' || c == '\'' { 0 } else if c.is_whitespace() { 1 } else { 2 };
    let Some(mut index) = chars.iter().rposition(|(at, _)| *at <= offset) else { return 0..0 };
    // Prefer the word to the left when the caret sits just after it.
    if index > 0 && chars[index].0 == offset && class(chars[index].1) != 0 && class(chars[index - 1].1) == 0 {
        index -= 1;
    }
    let kind = class(chars[index].1);
    let mut first = index;
    while first > 0 && class(chars[first - 1].1) == kind {
        first -= 1;
    }
    let mut last = index;
    while last + 1 < chars.len() && class(chars[last + 1].1) == kind {
        last += 1;
    }
    chars[first].0..chars[last].0 + chars[last].1.len_utf16()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steps_over_surrogate_pairs() {
        let text = "a𝒳b";
        assert_eq!(next_boundary(text, 1), 3);
        assert_eq!(previous_boundary(text, 3), 1);
        assert_eq!(next_boundary(text, 4), 4);
        assert_eq!(previous_boundary(text, 0), 0);
    }

    #[test]
    fn finds_words() {
        assert_eq!(word_at("hello big world", 7), 6..9);
        assert_eq!(word_at("hello big world", 9), 6..9);
        assert_eq!(word_at("hello big world", 0), 0..5);
        assert_eq!(word_at("a, b", 1), 0..1);
        assert_eq!(word_at("a, b", 2), 2..3);
        assert_eq!(word_edge("hello big world", 0, true), 5);
        assert_eq!(word_edge("hello big world", 5, true), 9);
        assert_eq!(word_edge("hello big world", 9, false), 6);
        assert_eq!(word_edge("hello big world", 6, false), 0);
    }

    #[test]
    fn markdown_shortcuts_and_lists() {
        let (mut document, original) = paper();
        let block = long_paragraph(&document);
        let mut editor = Editor::default();
        editor.caret = Some(Caret { block: block.clone(), offset: 0, marked: None });
        editor.replace(&mut document, 0..0, "-", false);
        editor.replace(&mut document, 1..1, " ", false);
        assert_eq!(editor.list(&document).as_deref(), Some("disc"));
        assert_eq!(editing::block_text(&document.value, &block), editing::block_text(&original, &block), "the prefix is removed");
        editor.indent(&mut document, 1);
        assert_eq!(editing::block(&document.value, &block).unwrap()["indent"], 2);
        editor.toggle_list(&mut document, "disc");
        assert_eq!(editor.list(&document), None);

        // Pasting Markdown lands as blocks.
        let count = document.value["content"].as_array().unwrap().len();
        editor.paste(&mut document, "## Pasted\n\n1. first\n2. second\n");
        let content = document.value["content"].as_array().unwrap();
        assert_eq!(content.len(), count + 3, "a heading and two items; the empty half of the split goes");
        assert!(content.iter().any(|b| b["type"] == "h2"));
        assert_eq!(editor.list(&document).as_deref(), Some("decimal"));
    }

    fn paper() -> (Document, Value) {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../crates/underleaf-typst/samples/paper.underleaf");
        let document = Document::open(&path).unwrap();
        let original = document.value.clone();
        (document, original)
    }

    /// The first top-level paragraph with at least three lines.
    fn long_paragraph(document: &Document) -> String {
        document
            .map
            .as_ref()
            .unwrap()
            .blocks
            .iter()
            .find(|b| b.lines.len() > 2 && editing::is_text_block(&document.value, &b.id))
            .unwrap()
            .id
            .clone()
    }

    #[test]
    fn clicks_type_and_move_at_glyph_positions() {
        let (mut document, original) = paper();
        let block = long_paragraph(&document);
        let lines = document.geometry.caret_lines(&block).to_vec();
        let line = &lines[0];
        let (offset, x) = line.stops[3];

        // A click just right of a stop lands on it, and the caret is drawn there.
        let mut editor = Editor::default();
        editor.place(&document, line.page - 1, x as f32 + 0.01, line.baseline as f32 - 1.0, false);
        editor.refresh(&document);
        assert_eq!(editor.caret_pos(), Some(Pos { block: block.clone(), offset }));
        assert!((editor.rect.unwrap().x - x as f32).abs() < 0.01);

        // Typing moves the caret right by the new glyph.
        editor.replace(&mut document, offset..offset, "W", false);
        editor.refresh(&document);
        assert_eq!(editor.caret.as_ref().unwrap().offset, offset + 1);
        assert!(editor.rect.unwrap().x > x as f32);

        // Down then up returns to the same line, near the same x.
        let before = editor.rect.unwrap();
        editor.vertical(&document, true, false);
        editor.refresh(&document);
        assert!(editor.rect.unwrap().top > before.top);
        editor.vertical(&document, false, false);
        editor.refresh(&document);
        assert_eq!(editor.rect.unwrap().top, before.top);
        assert!((editor.rect.unwrap().x - before.x).abs() < 8.0);

        // Undo restores the text.
        editor.undo(&mut document);
        assert_eq!(editing::block_text(&document.value, &block), editing::block_text(&original, &block));
    }

    #[test]
    fn bolds_selections_and_typing_and_restyles() {
        let (mut document, original) = paper();
        let block = long_paragraph(&document);
        let mut editor = Editor::default();
        editor.caret = Some(Caret { block: block.clone(), offset: 0, marked: None });
        editor.select_word(&document);
        assert!(!editor.mark_active(&document, "bold"));
        editor.toggle_mark(&mut document, "bold");
        assert!(editor.mark_active(&document, "bold"));
        assert_eq!(document.value["content"].as_array().unwrap().iter().find(|b| b["id"] == block.as_str()).unwrap()["children"][0]["bold"], true);

        // With no selection, bold applies to what is typed next.
        editor.horizontal(&document, true, false);
        editor.toggle_mark(&mut document, "italic");
        let at = editor.caret.as_ref().unwrap().offset;
        editor.replace(&mut document, at..at, "Q", false);
        assert!(editing::has_mark(&document.value, &block, at..at + 1, "italic"));
        assert!(!editing::has_mark(&document.value, &block, at + 1..at + 2, "italic"));

        editor.set_style(&mut document, "h2");
        assert_eq!(editor.style(&document).as_deref(), Some("h2"));
        for _ in 0..3 {
            editor.undo(&mut document);
        }
        assert_eq!(document.value, original);
    }

    #[test]
    fn tabs_through_table_cells_and_adds_rows() {
        let (mut document, _) = paper();
        let table = document.value["content"].as_array().unwrap().iter().find(|b| b["type"] == "table").unwrap()["id"].as_str().unwrap().to_string();
        let (rows, columns) = crate::tables::size(&document.value, &table);
        let first = crate::tables::cell_paragraph(&document.value, &table, 0, 0).unwrap();
        let mut editor = Editor::default();
        editor.caret = Some(Caret { block: first.clone(), offset: 0, marked: None });
        assert!(editor.tab(&mut document, false));
        assert_eq!(editor.caret.as_ref().unwrap().block, crate::tables::cell_paragraph(&document.value, &table, 0, 1).unwrap());
        assert!(editor.tab(&mut document, true));
        assert_eq!(editor.caret.as_ref().unwrap().block, first);
        // Tab in the last cell adds a row.
        editor.caret = Some(Caret { block: crate::tables::cell_paragraph(&document.value, &table, rows - 1, columns - 1).unwrap(), offset: 0, marked: None });
        assert!(editor.tab(&mut document, false));
        assert_eq!(crate::tables::size(&document.value, &table), (rows + 1, columns));
        editor.replace(&mut document, 0..0, "new", false);
        editor.table_edit(&mut document, TableEdit::ColumnRight);
        assert_eq!(crate::tables::size(&document.value, &table), (rows + 1, columns + 1));
        editor.table_edit(&mut document, TableEdit::RemoveRow);
        assert_eq!(crate::tables::size(&document.value, &table).0, rows);
        assert!(editor.caret.is_some());
        editor.undo(&mut document);
        assert_eq!(crate::tables::size(&document.value, &table).0, rows + 1);
        // Outside a table, Tab is not taken.
        let paragraph = document.value["content"].as_array().unwrap().iter().find(|b| b["type"] == "p").unwrap()["id"].as_str().unwrap().to_string();
        editor.caret = Some(Caret { block: paragraph, offset: 0, marked: None });
        assert!(!editor.tab(&mut document, false));
    }

    #[test]
    fn selects_inserts_and_deletes_whole_blocks() {
        let (mut document, original) = paper();
        let mut editor = Editor::default();
        // Clicking an equation selects it as a block.
        let eq = document.map.as_ref().unwrap().blocks.iter().find(|b| b.id == "eq-cost").unwrap().clone();
        editor.place(&document, eq.page - 1, 200.0, ((eq.top + eq.bottom) / 2.0) as f32, false);
        assert_eq!(editor.block.as_deref(), Some("eq-cost"));
        editor.set_source(&mut document, "eq-cost", "x");
        editor.set_source(&mut document, "eq-cost", "x^2");
        assert_eq!(editing::source_of(&document.value, "eq-cost").as_deref(), Some("x^2"));
        // Insert a table after it: the caret lands in its first cell.
        let table = crate::inserts::blocks(&crate::inserts::GROUPS[0].1[4]);
        editor.insert_blocks(&mut document, table);
        let cell = editor.caret.as_ref().unwrap().block.clone();
        assert_eq!(editing::top_level(&document.value, &cell).map(|t| editing::block(&document.value, &t).unwrap()["type"].clone()), Some(serde_json::json!("table")));
        editor.replace(&mut document, 0..0, "Hi", false);
        assert!(editing::block_text(&document.value, &cell).unwrap().starts_with("Hi"));
        // Select the equation again and delete it.
        editor.select_block_whole("eq-cost");
        editor.backspace(&mut document);
        assert!(editing::block(&document.value, "eq-cost").is_none());
        for _ in 0..4 {
            editor.undo(&mut document);
        }
        assert_eq!(document.value, original);
    }

    #[test]
    fn selects_splits_joins_and_pastes() {
        let (mut document, original) = paper();
        let block = long_paragraph(&document);
        let text = editing::block_text(&document.value, &block).unwrap();
        let mut editor = Editor::default();
        editor.caret = Some(Caret { block: block.clone(), offset: 0, marked: None });

        // Shift+right five times selects five characters, drawn on the first line.
        for _ in 0..5 {
            editor.horizontal(&document, true, true);
        }
        editor.refresh(&document);
        assert_eq!(editor.selected_text(&document).unwrap(), text.chars().take(5).collect::<String>());
        assert_eq!(editor.selection_rects.len(), 1);
        // Typing replaces it.
        editor.replace(&mut document, 5..5, "Z", false);
        assert!(editing::block_text(&document.value, &block).unwrap().starts_with('Z'));
        assert!(editor.selection(&document).is_none());

        // Enter splits the block; Backspace at the start of the new one joins them again.
        let count = document.value["content"].as_array().unwrap().len();
        editor.newline(&mut document);
        assert_eq!(document.value["content"].as_array().unwrap().len(), count + 1);
        let new_block = editor.caret.as_ref().unwrap().block.clone();
        assert_ne!(new_block, block);
        assert_eq!(editing::block_text(&document.value, &block).as_deref(), Some("Z"));
        editor.refresh(&document);
        assert!(editor.rect.is_some(), "the new block is laid out and has a caret position");
        editor.backspace(&mut document);
        assert_eq!(document.value["content"].as_array().unwrap().len(), count);
        assert_eq!(editor.caret_pos(), Some(Pos { block: block.clone(), offset: 1 }));

        // Pasting two paragraphs at the caret splits the block around them.
        editor.paste(&mut document, "one\n\ntwo");
        assert_eq!(document.value["content"].as_array().unwrap().len(), count + 3);
        assert_eq!(editing::block_text(&document.value, &block).as_deref(), Some("Z"));
        assert_eq!(editing::block_text(&document.value, &editor.caret.as_ref().unwrap().block).as_deref(), Some("two"));

        // Select all, then copy, covers more than one block.
        editor.select_all(&document);
        assert!(editor.selected_text(&document).unwrap().contains('\n'));

        // Undo all the way restores the document.
        for _ in 0..10 {
            editor.undo(&mut document);
        }
        assert_eq!(document.value, original);
    }
}

#[cfg(test)]
mod timing {
    use super::*;

    /// `cargo test --release timing -- --ignored --nocapture`: a keystroke's cost on a long document.
    #[test]
    #[ignore]
    fn keystroke_on_a_long_document() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../crates/underleaf-typst/samples/paper.underleaf");
        let mut value: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let blocks = value["content"].as_array().unwrap().clone();
        let mut content = Vec::new();
        for copy in 0..18 {
            for block in &blocks {
                let mut block = block.clone();
                fn rename(node: &mut Value, copy: usize) {
                    if let Some(id) = node.get("id").and_then(Value::as_str) {
                        node["id"] = Value::String(format!("{id}-{copy}"));
                    }
                    if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) {
                        children.iter_mut().for_each(|c| rename(c, copy));
                    }
                }
                rename(&mut block, copy);
                content.push(block);
            }
        }
        value["content"] = Value::Array(content);
        let long = std::env::temp_dir().join("long.underleaf");
        std::fs::write(&long, serde_json::to_string(&value).unwrap()).unwrap();
        let mut document = Document::open(&long).unwrap();
        println!("{} pages", document.pages.len());
        // A long paragraph of plain text late in the document (one with citations takes the full layout).
        let plain = |id: &str| editing::block(&document.value, id).is_some_and(|b| b["type"] == "p" && b["children"].as_array().is_some_and(|k| k.iter().all(|c| c.get("text").is_some() || c["type"] == "inline_equation" || c["type"] == "a")));
        let block = document.map.as_ref().unwrap().blocks.iter().rev().find(|b| !b.lines.is_empty() && plain(&b.id) && editing::top_level(&document.value, &b.id).as_deref() == Some(b.id.as_str())).unwrap().id.clone();
        let mut editor = Editor::default();
        editor.caret = Some(Caret { block, offset: 3, marked: None });
        // As in the app: the window's thread waits only briefly for the fast page.
        document.sync = false;
        let (mut fast, mut total) = (0, std::time::Duration::ZERO);
        for round in 0..30 {
            let bands = document.bands.len();
            let t = std::time::Instant::now();
            let at = editor.caret.as_ref().unwrap().offset;
            editor.replace(&mut document, at..at, if round % 6 == 5 { " " } else { "x" }, false);
            let edit = t.elapsed();
            editor.refresh(&document);
            let took = t.elapsed();
            total += took;
            let drawn = document.bands.len() > bands || document.laid_revision == document.revision;
            fast += drawn as usize;
            println!("key {round}: window thread {:?} (refresh {:?}), drawn in frame: {drawn}", took, took - edit);
            // Typing at about 10 keys a second.
            std::thread::sleep(std::time::Duration::from_millis(100));
            document.poll();
            document.bands.clear();
        }
        println!("{fast}/30 drawn in the keystroke's frame, mean window time {:?}, last full layout {:.1} ms", total / 30, document.layout_ms);
    }
}

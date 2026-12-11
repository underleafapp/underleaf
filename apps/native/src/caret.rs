//! The caret, edits at it, and undo. Positions come from the Typst page map:
//! a caret is a block and a UTF-16 offset, shown on the line that holds it.
//! Until the engine reports glyph x positions, the caret marks its line with a
//! bar in the left margin, clicks land at the start of the clicked line, and
//! left and right move by characters within the block.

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

struct Step {
    block: String,
    before: Value,
    caret: usize,
}

#[derive(Default)]
pub struct Editor {
    pub caret: Option<Caret>,
    undo: Vec<Step>,
    redo: Vec<Step>,
    /// Typing continues the last undo step until the caret moves or a space is typed.
    coalesce: bool,
}

/// Where a line sits: 0-based page and its top and bottom in points.
pub struct LineBox {
    pub page: usize,
    pub top: f32,
    pub bottom: f32,
}

impl Editor {
    /// The line that holds the caret.
    pub fn caret_line(&self, document: &Document) -> Option<LineBox> {
        let caret = self.caret.as_ref()?;
        let line = line_for(document, &caret.block, caret.offset)?;
        Some(LineBox { page: line.page.saturating_sub(1), top: line.top as f32, bottom: line.bottom as f32 })
    }

    /// Puts the caret at the start of the line nearest `y` (points) on a 0-based page.
    pub fn place(&mut self, document: &Document, page: usize, y: f32) {
        let Some(map) = &document.map else { return };
        let mut best: Option<(f32, &str, usize)> = None;
        for block in &map.blocks {
            for line in &block.lines {
                if line.page != page + 1 {
                    continue;
                }
                let distance = if (y as f64) < line.top {
                    (line.top - y as f64) as f32
                } else if (y as f64) > line.bottom {
                    (y as f64 - line.bottom) as f32
                } else {
                    0.0
                };
                if best.is_none_or(|(d, _, _)| distance < d) {
                    best = Some((distance, &block.id, line.start));
                }
            }
        }
        if let Some((_, block, offset)) = best {
            self.caret = Some(Caret { block: block.to_string(), offset, marked: None });
            self.coalesce = false;
        }
    }

    /// Replaces a UTF-16 range of the caret's block, lays the document out again and
    /// leaves the caret after the new text. Returns false without a caret.
    pub fn replace(&mut self, document: &mut Document, range: Range<usize>, text: &str, mark: bool) -> bool {
        let Some(caret) = self.caret.clone() else { return false };
        let Some(before) = editing::block(&document.value, &caret.block).cloned() else { return false };
        let typing = range.is_empty() && !text.is_empty() && !text.contains(' ');
        if !(self.coalesce && typing) {
            self.undo.push(Step { block: caret.block.clone(), before, caret: caret.offset });
        }
        self.coalesce = typing;
        self.redo.clear();
        if !editing::replace(&mut document.value, &caret.block, range.clone(), text) {
            return false;
        }
        let end = range.start.min(range.end) + editing::utf16_len(text);
        let marked = (mark && !text.is_empty()).then(|| range.start.min(range.end)..end);
        self.caret = Some(Caret { block: caret.block.clone(), offset: end, marked });
        relayout(document, &caret.block);
        true
    }

    pub fn backspace(&mut self, document: &mut Document) {
        let Some(caret) = self.caret.clone() else { return };
        if caret.offset == 0 {
            return; // Joining blocks comes with structural edits.
        }
        let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
        let start = previous_boundary(&text, caret.offset);
        self.coalesce = false;
        self.replace(document, start..caret.offset, "", false);
    }

    pub fn delete(&mut self, document: &mut Document) {
        let Some(caret) = self.caret.clone() else { return };
        let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
        if caret.offset >= editing::utf16_len(&text) {
            return;
        }
        let end = next_boundary(&text, caret.offset);
        self.coalesce = false;
        self.replace(document, caret.offset..end, "", false);
    }

    /// Moves by one character, to the neighboring text block at either end.
    pub fn horizontal(&mut self, document: &Document, forward: bool) {
        let Some(caret) = self.caret.as_mut() else { return };
        self.coalesce = false;
        caret.marked = None;
        let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
        if forward && caret.offset < editing::utf16_len(&text) {
            caret.offset = next_boundary(&text, caret.offset);
        } else if !forward && caret.offset > 0 {
            caret.offset = previous_boundary(&text, caret.offset);
        } else if let Some(next) = neighbor_block(document, &caret.block, forward) {
            caret.offset = if forward { 0 } else { editing::utf16_len(&editing::block_text(&document.value, &next).unwrap_or_default()) };
            caret.block = next;
        }
    }

    /// Moves to the start of the previous or next line, across blocks.
    pub fn vertical(&mut self, document: &Document, down: bool) {
        let Some(caret) = self.caret.as_ref() else { return };
        let Some(map) = &document.map else { return };
        let lines: Vec<(&str, &LinePos)> = map.blocks.iter().flat_map(|b| b.lines.iter().map(move |l| (b.id.as_str(), l))).collect();
        let Some(current) = lines.iter().rposition(|(id, l)| *id == caret.block && l.start <= caret.offset) else { return };
        let target = if down { current + 1 } else { current.wrapping_sub(1) };
        if let Some((id, line)) = lines.get(target) {
            self.caret = Some(Caret { block: id.to_string(), offset: line.start, marked: None });
            self.coalesce = false;
        }
    }

    pub fn undo(&mut self, document: &mut Document) {
        self.swap(document, true);
    }

    pub fn redo(&mut self, document: &mut Document) {
        self.swap(document, false);
    }

    fn swap(&mut self, document: &mut Document, undo: bool) {
        let step = if undo { self.undo.pop() } else { self.redo.pop() };
        let Some(step) = step else { return };
        let Some(slot) = block_slot(&mut document.value, &step.block) else { return };
        let current = std::mem::replace(slot, step.before);
        let caret_now = self.caret.as_ref().map_or(0, |c| c.offset);
        let back = Step { block: step.block.clone(), before: current, caret: caret_now };
        if undo { self.redo.push(back) } else { self.undo.push(back) }
        self.caret = Some(Caret { block: step.block.clone(), offset: step.caret, marked: None });
        self.coalesce = false;
        relayout(document, &step.block);
    }
}

fn block_slot<'a>(document: &'a mut Value, id: &str) -> Option<&'a mut Value> {
    document.get_mut("content")?.as_array_mut()?.iter_mut().find(|b| b.get("id").and_then(Value::as_str) == Some(id))
}

fn relayout(document: &mut Document, block: &str) {
    let mut dirty = FxHashSet::default();
    dirty.insert(block.to_string());
    if let Err(e) = document.relayout(Some(&dirty)) {
        log::warn!("layout failed: {e:#}");
    }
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
}

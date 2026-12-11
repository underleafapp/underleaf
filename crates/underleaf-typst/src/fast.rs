//! The keystroke fast path. Typing in a paragraph usually changes only that
//! paragraph's lines: when Typst sets the edited paragraph on its own to the
//! same line boxes it had (same count, same heights), nothing else on any page
//! moves, so the page it is on is the old page with the paragraph's text
//! swapped. Typst lays the paragraph out (with the document's own rules, at
//! the column's width), and the page is drawn from that at once. The full
//! layout still follows and is the record; the fast page equals the page it
//! gives (`tests/editor_layout.rs` checks this edit by edit).

use rustc_hash::FxHashSet;
use serde_json::Value;
use typst::diag::FileResult;
use typst::foundations::{Bytes, Datetime, Duration, Label};
use typst::introspection::Tag;
use typst::layout::{Frame, FrameItem, Point, Transform};
use typst_layout::PagedDocument;
use typst::syntax::{FileId, Source};
use typst::text::{Font, FontBook};
use typst_utils::LazyHash;
use typst::{Library, World};

use crate::convert::{self, TextSpan};
use crate::inspect::{self, CaretLine, SpanIndex};
use crate::world::{DocumentWorld, file_id};
use crate::{Rendered, Session};

/// The page an edit landed on, drawn at once.
pub struct FastPage {
    /// 1-based.
    pub page: usize,
    pub svg: String,
    /// `inspect::page_carets` for the drawn page.
    pub carets: Vec<(String, Vec<CaretLine>)>,
    /// The page itself (tests compare it with the full layout's).
    pub drawn: typst_layout::Page,
}

/// The document's world with another main file: the edited paragraph alone, under the preamble.
struct Alone<'a> {
    base: &'a DocumentWorld,
    main: Source,
}

impl World for Alone<'_> {
    fn library(&self) -> &LazyHash<Library> {
        World::library(self.base)
    }
    fn book(&self) -> &LazyHash<FontBook> {
        World::book(self.base)
    }
    fn main(&self) -> FileId {
        self.main.id()
    }
    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main.id() { Ok(self.main.clone()) } else { World::source(self.base, id) }
    }
    fn file(&self, id: FileId) -> FileResult<Bytes> {
        World::file(self.base, id)
    }
    fn font(&self, index: usize) -> Option<Font> {
        World::font(self.base, index)
    }
    fn today(&self, offset: Option<Duration>) -> Option<Datetime> {
        World::today(self.base, offset)
    }
}

/// Plain text with bold and italic only: no inline element, no mark drawn as a shape.
fn plain_paragraph(node: &Value) -> bool {
    node.get("type").and_then(Value::as_str) == Some("p")
        && node.get("fontSize").is_none()
        && node.get("listStyleType").is_none()
        && node.get("indent").is_none()
        && node.get("fontFamily").is_none()
        && node.get("children").and_then(Value::as_array).is_some_and(|kids| {
            !kids.is_empty()
                && kids.iter().all(|kid| {
                    kid.get("text").and_then(Value::as_str).is_some_and(|t| !t.is_empty() && !t.contains('\n'))
                        && kid.as_object().is_some_and(|o| o.keys().all(|k| matches!(k.as_str(), "text" | "bold" | "italic")))
                })
        })
}

/// Where the element labelled `label` starts in a frame.
fn label_at(frame: &Frame, label: Label) -> Option<Point> {
    fn find(frame: &Frame, offset: Point, label: Label) -> Option<Point> {
        for (pos, item) in frame.items() {
            match item {
                FrameItem::Tag(Tag::Start(content, _)) if content.label() == Some(label) => return Some(offset + *pos),
                FrameItem::Group(group) if group.transform == Transform::identity() => {
                    if let Some(found) = find(&group.frame, offset + *pos, label) {
                        return Some(found);
                    }
                }
                _ => {}
            }
        }
        None
    }
    find(frame, Point::zero(), label)
}

/// Each line's top, baseline and bottom, from the element's start.
fn shape(lines: &[CaretLine], origin: Point) -> Vec<[f64; 3]> {
    let y = origin.y.to_pt();
    lines.iter().map(|l| [l.top - y, l.baseline - y, l.bottom - y]).collect()
}

fn same_shape(a: &[[f64; 3]], b: &[[f64; 3]]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.iter().zip(y).all(|(p, q)| (p - q).abs() < 1e-6))
}

impl Session {
    /// The page `id` is on, with the edit in `document` applied to it, when the edit leaves every
    /// line box of that paragraph where it was. None when the full layout is needed to know.
    pub fn fast_edit(&mut self, document: &Value, id: &str) -> Option<FastPage> {
        let content = document.get("content").and_then(Value::as_array)?;
        let position = content.iter().position(|n| n.get("id").and_then(Value::as_str) == Some(id))?;
        if !plain_paragraph(&content[position]) {
            return None;
        }
        let label = Label::new(typst_utils::PicoStr::intern(&convert::label_name(id)))?;
        let last = self.last.as_mut()?;

        // The paragraph as it is on the page now, and the page without its text.
        let (page, old_origin, old_shape, mut frame) = {
            let index = SpanIndex::from_spans(last.spans(), last.world(), Some(last));
            let lines = inspect::caret_lines_with(&index, last, id);
            let page = lines.first()?.page;
            if lines.iter().any(|l| l.page != page) {
                return None;
            }
            let old = &last.document.pages()[page - 1];
            let origin = label_at(&old.frame, label)?;
            let mut frame = old.frame.clone();
            if inspect::strip_block_text(&index, &mut frame, id)? == 0 {
                return None;
            }
            (page, origin, shape(&lines, origin), frame)
        };

        // The paragraph on its own, set by Typst under the document's rules at the column's width.
        let mut dirty = FxHashSet::default();
        dirty.insert(id.to_string());
        let chunked = convert::convert_chunked(document, &self.resources, &mut self.cache, Some(&dirty));
        let chunk = chunked.chunks.iter().find(|c| c.text.iter().any(|t| t.block == id))?;
        last.world_mut().set_chunk(chunk.file_id, &chunk.source);
        let previous_is_paragraph = position > 0 && content[position - 1].get("type").and_then(Value::as_str) == Some("p");
        let preamble = &chunked.main_source[..chunked.preamble_len];
        // A paragraph after a paragraph may indent its first line: an empty hidden one goes first then.
        let lead = if previous_is_paragraph && preamble.contains("first-line-indent") { "#hide[x]\n\n" } else { "" };
        let source = format!(
            "{preamble}\n#set page(height: auto, header: none, footer: none, background: none, foreground: none)\n{lead}#include {}\n",
            convert::lit(chunk.file_id.vpath().get_with_slash())
        );
        let alone = Alone { base: last.world(), main: Source::new(file_id("/fast.typ"), source) };
        let laid: PagedDocument = typst::compile(&alone).output.ok()?;
        let [single] = laid.pages() else { return None };

        let spans: Vec<&TextSpan> = last.chunks.iter().filter(|c| c.file_id != chunk.file_id).flat_map(|c| c.text.iter()).chain(chunk.text.iter()).collect();
        let index = SpanIndex::from_spans(spans, last.world(), None);
        let new_origin = label_at(&single.frame, label)?;
        let new_lines = inspect::frame_carets(&index, &single.frame, 1).into_iter().find(|(block, _)| block == id)?.1;
        if !same_shape(&old_shape, &shape(&new_lines, new_origin)) {
            return None;
        }
        let items = inspect::block_text_items(&index, &single.frame, id)?;
        let delta = old_origin - new_origin;
        frame.push_multiple(items.into_iter().map(|(pos, item)| (pos + delta, item)));

        let mut drawn = last.document.pages()[page - 1].clone();
        drawn.frame = frame;
        let svg = typst_svg::svg(&drawn, &typst_svg::SvgOptions::default());
        let carets = inspect::frame_carets(&index, &drawn.frame, page);
        Some(FastPage { page, svg, carets, drawn })
    }
}

impl Rendered {
    /// Every text span of this layout.
    pub(crate) fn spans(&self) -> Vec<&TextSpan> {
        if self.chunks.is_empty() { self.text.iter().collect() } else { self.chunks.iter().flat_map(|c| c.text.iter()).collect() }
    }
}

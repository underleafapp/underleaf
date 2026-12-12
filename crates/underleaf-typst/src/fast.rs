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
use typst::introspection::Introspector;
use typst::layout::{Abs, Frame, FrameItem, Point};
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
    /// The only part of the page that changed: a band across the page around the paragraph.
    pub band: Band,
    /// `inspect::page_carets` for the drawn page.
    pub carets: Vec<(String, Vec<CaretLine>)>,
    /// The page itself (tests compare it with the full layout's).
    pub drawn: typst_layout::Page,
}

/// A full-width band of a page, drawn as SVG: laid over the page's old drawing, the two are the new page.
pub struct Band {
    /// Points from the page's top edge.
    pub top: f64,
    pub height: f64,
    pub svg: String,
    /// The band as a page of its own (tests draw it).
    pub page: typst_layout::Page,
}

/// The band `[top, top + height)` of a page as SVG: every item of the page that reaches into it, in a
/// page as tall as the band, so the drawing is the page's own pixels there.
fn band(page: &typst_layout::Page, top: f64, height: f64) -> Band {
    fn reaches(pos: Point, item: &FrameItem, top: f64, bottom: f64) -> bool {
        let (a, b) = match item {
            FrameItem::Text(text) => {
                let size = text.size.to_pt();
                (pos.y.to_pt() - size, pos.y.to_pt() + size * 0.5)
            }
            _ => extent(pos, item),
        };
        a <= bottom && b >= top
    }
    // The page's own groups are kept, only emptied of what lies outside the band, so every item is
    // placed by the same sums as on the page and draws the same pixels.
    fn prune(frame: &Frame, offset: Point, top: f64, bottom: f64) -> Frame {
        let mut out = Frame::new(frame.size(), frame.kind());
        for (pos, item) in frame.items() {
            let at = offset + *pos;
            match item {
                FrameItem::Tag(_) | FrameItem::Link(..) => {}
                // Ink may overflow a group's frame (a line's ascenders): look inside every group.
                FrameItem::Group(group) if group.transform.is_identity() && group.clip.is_none() => {
                    let inner = prune(&group.frame, at, top, bottom);
                    if inner.items().next().is_some() {
                        out.push(*pos, FrameItem::Group(typst::layout::GroupItem { frame: inner, ..group.clone() }));
                    }
                }
                // Turned or clipped: the whole group.
                FrameItem::Group(_) => out.push(*pos, item.clone()),
                _ if reaches(at, item, top, bottom) => out.push(*pos, item.clone()),
                _ => {}
            }
        }
        out
    }
    let mut frame = Frame::hard(typst::layout::Size::new(page.frame.width(), Abs::pt(height)));
    frame.push_frame(Point::with_y(Abs::pt(-top)), prune(&page.frame, Point::zero(), top, top + height));
    let mut strip = page.clone();
    strip.frame = frame;
    Band { top, height, svg: typst_svg::svg(&strip, &typst_svg::SvgOptions::default()), page: strip }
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

/// Elements whose drawing depends on nothing outside themselves.
const SELF_CONTAINED_INLINES: [&str; 2] = ["inline_equation", "a"];

/// A paragraph whose look depends on nothing but itself and the document's rules: text with any
/// marks, inline math and links, but no citation, cross-reference, footnote or other element that
/// reads the rest of the document.
fn plain_paragraph(node: &Value) -> bool {
    fn leaf(kid: &Value) -> bool {
        kid.get("text").and_then(Value::as_str).is_some_and(|t| !t.contains('\n'))
    }
    fn inline(kid: &Value) -> bool {
        leaf(kid)
            || kid.get("type").and_then(Value::as_str).is_some_and(|t| SELF_CONTAINED_INLINES.contains(&t))
                && kid.get("children").and_then(Value::as_array).is_some_and(|kids| kids.iter().all(leaf))
    }
    node.get("type").and_then(Value::as_str) == Some("p")
        && node.get("fontSize").is_none()
        // A list item is set with the whole list it belongs to (one chunk), so its number and marker are its own.
        && (node.get("listStyleType").is_some() || node.get("indent").is_none())
        && node.get("fontFamily").is_none()
        // Lines that start where the column starts: the paragraph can be moved by its left edge.
        && node.get("align").and_then(Value::as_str).is_none_or(|a| matches!(a, "left" | "start" | "justify"))
        && node.get("children").and_then(Value::as_array).is_some_and(|kids| {
            kids.iter().all(inline) && kids.iter().any(|kid| kid.get("text").and_then(Value::as_str).is_none_or(|t| !t.is_empty()))
        })
}

/// A paragraph's run in a page's own item list: from its first to its last text item, widened over
/// the items beside them that sit on its lines (inline math, marks drawn as shapes, links, tags), up
/// to any other element's text.
struct Run {
    /// The groups down to the frame that holds the run, and that frame's offset on the page.
    path: Vec<usize>,
    offset: Point,
    start: usize,
    end: usize,
    /// The leftmost item's x, the run's top and bottom.
    left: f64,
    top: f64,
    bottom: f64,
}

/// An item's vertical extent on its frame: text sits on its baseline.
fn extent(pos: Point, item: &FrameItem) -> (f64, f64) {
    let y = pos.y.to_pt();
    match item {
        FrameItem::Group(group) => (y, y + group.frame.height().to_pt()),
        FrameItem::Shape(shape, _) => {
            let bbox = shape.geometry.bbox(shape.stroke.as_ref());
            (y + bbox.min.y.to_pt(), y + bbox.max.y.to_pt())
        }
        FrameItem::Image(_, size, _) | FrameItem::Link(_, size) => (y, y + size.y.to_pt()),
        _ => (y, y),
    }
}

/// The frame (down untransformed groups) whose own items hold element `id`'s text.
fn holder<'f>(index: &SpanIndex<'_>, frame: &'f Frame, id: &str, path: &mut Vec<usize>, offset: Point) -> Option<(&'f Frame, Point)> {
    if !inspect::block_text_indices(index, frame, id).is_empty() {
        return Some((frame, offset));
    }
    for (i, (pos, item)) in frame.items().enumerate() {
        if let FrameItem::Group(group) = item
            && group.transform.is_identity()
        {
            path.push(i);
            if let Some(found) = holder(index, &group.frame, id, path, offset + *pos) {
                return Some(found);
            }
            path.pop();
        }
    }
    None
}

fn run(index: &SpanIndex<'_>, page: &Frame, id: &str, lines: &[CaretLine]) -> Option<Run> {
    let mut path = Vec::new();
    let (frame, offset) = holder(index, page, id, &mut path, Point::zero())?;
    let ours = inspect::block_text_indices(index, frame, id);
    let (&first, &last) = (ours.first()?, ours.last()?);
    let items: Vec<&(Point, FrameItem)> = frame.items().collect();
    let on_lines = |(pos, item): &(Point, FrameItem)| {
        let (a, b) = extent(*pos + offset, item);
        lines.iter().any(|l| a <= l.bottom + 0.01 && b >= l.top - 0.01)
    };
    // Between its first and last text, every item but a tag is the paragraph's.
    if (first..=last).any(|i| matches!(items[i].1, FrameItem::Text(_)) && ours.binary_search(&i).is_err()) {
        return None;
    }
    let (mut start, mut end) = (first, last);
    let mut j = first;
    while j > 0 {
        j -= 1;
        match &items[j].1 {
            FrameItem::Tag(_) => {}
            FrameItem::Text(_) => break,
            _ if on_lines(items[j]) => start = j,
            _ => break,
        }
    }
    let mut j = last + 1;
    while j < items.len() {
        match &items[j].1 {
            FrameItem::Tag(_) => {}
            FrameItem::Text(_) => break,
            _ if on_lines(items[j]) => end = j,
            _ => break,
        }
        j += 1;
    }
    let drawn = || items[start..=end].iter().filter(|e| !matches!(e.1, FrameItem::Tag(_)));
    let left = drawn().map(|e| (e.0 + offset).x.to_pt()).fold(f64::INFINITY, f64::min);
    let top = drawn().map(|e| extent(e.0 + offset, &e.1).0).fold(f64::INFINITY, f64::min);
    let bottom = drawn().map(|e| extent(e.0 + offset, &e.1).1).fold(f64::NEG_INFINITY, f64::max);
    Some(Run { path, offset, start, end, left, top, bottom })
}

/// The items of a run that draw something (not its tags), at their positions on the page.
fn drawn_items(page: &Frame, run: &Run) -> Vec<(Point, FrameItem)> {
    let mut frame = page;
    for &i in &run.path {
        let Some((_, FrameItem::Group(group))) = frame.items().nth(i) else { return Vec::new() };
        frame = &group.frame;
    }
    frame
        .items()
        .skip(run.start)
        .take(run.end + 1 - run.start)
        .filter(|e| !matches!(e.1, FrameItem::Tag(_)))
        .map(|(pos, item)| (*pos + run.offset, item.clone()))
        .collect()
}

/// Replaces the drawn items of a run (its tags stay) with `items`, given at their page positions.
fn splice(frame: &mut Frame, run: &Run, path: &[usize], items: Vec<(Point, FrameItem)>) {
    match path.split_first() {
        None => {
            let mut i = 0;
            frame.retain(|item| {
                let keep = i < run.start || i > run.end || matches!(item, FrameItem::Tag(_));
                i += 1;
                keep
            });
            for (k, (pos, item)) in items.into_iter().enumerate() {
                frame.insert(run.start + k, pos - run.offset, item);
            }
        }
        Some((&first, rest)) => {
            let (mut i, mut items) = (0, Some(items));
            frame.retain(|item| {
                if i == first
                    && let FrameItem::Group(group) = item
                    && let Some(items) = items.take()
                {
                    splice(&mut group.frame, run, rest, items);
                }
                i += 1;
                true
            });
        }
    }
}

/// Each line's top, baseline and bottom, from the first baseline.
fn shape(lines: &[CaretLine], y: f64) -> Vec<[f64; 3]> {
    lines.iter().map(|l| [l.top - y, l.baseline - y, l.bottom - y]).collect()
}

fn same_shape(a: &[[f64; 3]], b: &[[f64; 3]]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.iter().zip(y).all(|(p, q)| (p - q).abs() < 1e-6))
}

impl Session {
    /// The page `id` is on, with the edit in `document` applied to it, when the edit leaves every
    /// line box of that paragraph where it was. None when the full layout is needed to know.
    pub fn fast_edit(&mut self, document: &Value, id: &str) -> Option<FastPage> {
        let mut dirty = FxHashSet::default();
        dirty.insert(id.to_string());
        let chunked = convert::convert_chunked(document, &self.resources, &mut self.cache, Some(&dirty));
        self.fast_page(document, id, &chunked)
    }

    /// `update_delta`, handing the edited paragraph's page to `on_fast` first when one paragraph
    /// changed and the fast path can draw it: the editor shows it before the full layout is done.
    pub fn update_delta_fast(&mut self, document: &Value, dirty_ids: Option<&FxHashSet<String>>, on_fast: impl FnOnce(FastPage)) -> Result<&Rendered, String> {
        self.update_delta_try_fast(document, dirty_ids, |page| {
            if let Some(page) = page {
                on_fast(page);
            }
        })
    }

    /// `update_delta_fast`, telling `on_fast` also when there is no fast page (None), before the full
    /// layout starts: the native editor stops waiting for one then.
    pub fn update_delta_try_fast(&mut self, document: &Value, dirty_ids: Option<&FxHashSet<String>>, on_fast: impl FnOnce(Option<FastPage>)) -> Result<&Rendered, String> {
        let chunked = convert::convert_chunked(document, &self.resources, &mut self.cache, dirty_ids);
        let page = match dirty_ids {
            Some(dirty) if dirty.len() == 1 => dirty.iter().next().and_then(|id| self.fast_page(document, id, &chunked)),
            _ => None,
        };
        on_fast(page);
        self.update_converted(chunked)
    }

    fn fast_page(&mut self, document: &Value, id: &str, chunked: &convert::ChunkedConverted) -> Option<FastPage> {
        let content = document.get("content").and_then(Value::as_array)?;
        let position = content.iter().position(|n| n.get("id").and_then(Value::as_str) == Some(id))?;
        if !plain_paragraph(&content[position]) {
            return None;
        }
        let last = self.last.as_mut()?;

        // The paragraph as it is on the page now: the page its label is on, and only that page.
        let (page, old_lines, old_run) = {
            let introspector = last.document.introspector();
            let label_page = |id: &str| {
                let label = Label::new(typst_utils::PicoStr::intern(&convert::label_name(id)))?;
                let location = introspector.query_label(label).ok()?.location()?;
                Some(introspector.page(location)?.get())
            };
            let index = SpanIndex::from_spans(last.spans(), last.world(), Some(last));
            let pages = last.document.pages();
            // List items carry no label of their own: the page map (cached per page) finds them.
            let page = match label_page(id) {
                Some(page) => page,
                None => inspect::page_map_cached(last, &mut self.inspect_cache).blocks.iter().find(|b| b.id == id).map(|b| b.page)?,
            };
            let frame = &pages.get(page - 1)?.frame;
            let lines = inspect::frame_carets(&index, frame, page).into_iter().find(|(block, _)| block == id)?.1;
            let elsewhere = |n: usize| n >= 1 && n <= pages.len() && holder(&index, &pages[n - 1].frame, id, &mut Vec::new(), Point::zero()).is_some();
            if elsewhere(page - 1) || elsewhere(page + 1) {
                return None;
            }
            let run = run(&index, frame, id, &lines)?;
            (page, lines, run)
        };

        // The paragraph on its own, set by Typst under the document's rules at the column's width.
        let chunk = chunked.chunks.iter().find(|c| c.text.iter().any(|t| t.block == id))?;
        last.world_mut().set_chunk(chunk.file_id, &chunk.source);
        // A list item is stored as a paragraph but set as a list.
        let previous_is_paragraph = position > 0
            && content[position - 1].get("type").and_then(Value::as_str) == Some("p")
            && content[position - 1].get("listStyleType").is_none();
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
        let new_lines = inspect::frame_carets(&index, &single.frame, 1).into_iter().find(|(block, _)| block == id)?.1;
        let new_run = run(&index, &single.frame, id, &new_lines)?;
        // Same lines and the same extent: nothing after the paragraph moves.
        let (old_base, new_base) = (old_lines.first()?.baseline, new_lines.first()?.baseline);
        let near = |a: f64, b: f64| (a - b).abs() < 1e-6;
        // Where each line starts, from the run's left edge (a first-line indent shows here).
        let starts = |lines: &[CaretLine], left: f64| lines.iter().map(|l| l.stops.first().map_or(0.0, |s| s.1 - left)).collect::<Vec<_>>();
        let (old_starts, new_starts) = (starts(&old_lines, old_run.left), starts(&new_lines, new_run.left));
        if !same_shape(&shape(&old_lines, old_base), &shape(&new_lines, new_base))
            || old_starts.iter().zip(&new_starts).any(|(a, b)| !near(*a, *b))
            || !near(old_run.top - old_base, new_run.top - new_base)
            || !near(old_run.bottom - old_base, new_run.bottom - new_base)
        {
            return None;
        }
        let shift = Point::new(Abs::pt(old_run.left - new_run.left), Abs::pt(old_base - new_base));
        let items = drawn_items(&single.frame, &new_run).into_iter().map(|(pos, item)| (pos + shift, item)).collect();
        let mut drawn = last.document.pages()[page - 1].clone();
        splice(&mut drawn.frame, &old_run, &old_run.path.clone(), items);
        if !drawn.bleed.is_zero() {
            return None;
        }
        // The paragraph's lines, ink and all (accents above the line, a little room below).
        let top = (old_lines.first()?.top.min(old_run.top) - 3.0).max(0.0).floor();
        let bottom = (old_lines.last()?.bottom.max(old_run.bottom) + 3.0).min(drawn.frame.height().to_pt()).ceil();
        let band = band(&drawn, top, bottom - top);
        let carets = inspect::frame_carets(&index, &drawn.frame, page);
        Some(FastPage { page, band, carets, drawn })
    }
}

impl Rendered {
    /// Every text span of this layout.
    pub(crate) fn spans(&self) -> Vec<&TextSpan> {
        if self.chunks.is_empty() { self.text.iter().collect() } else { self.chunks.iter().flat_map(|c| c.text.iter()).collect() }
    }
}

/// Whether two pages draw the same: the same items in the same order, tags aside, at the same
/// places to a millionth of a point (the fast page's places are sums taken in another order).
pub fn same_drawing(a: &typst_layout::Page, b: &typst_layout::Page) -> bool {
    fn close(a: Point, b: Point) -> bool {
        (a.x - b.x).to_pt().abs() < 1e-6 && (a.y - b.y).to_pt().abs() < 1e-6
    }
    fn same(a: &Frame, b: &Frame) -> bool {
        fn drawn(f: &Frame) -> Vec<&(Point, FrameItem)> {
            f.items().filter(|e| !matches!(e.1, FrameItem::Tag(_))).collect()
        }
        let (xs, ys) = (drawn(a), drawn(b));
        (a.size() - b.size()).to_point().hypot().to_pt() < 1e-6
            && xs.len() == ys.len()
            && xs.iter().zip(&ys).all(|((pa, ia), (pb, ib))| {
                close(*pa, *pb)
                    && match (ia, ib) {
                        (FrameItem::Group(ga), FrameItem::Group(gb)) => ga.transform == gb.transform && ga.clip == gb.clip && same(&ga.frame, &gb.frame),
                        (FrameItem::Text(ta), FrameItem::Text(tb)) => {
                            ta.font == tb.font
                                && ta.size == tb.size
                                && ta.fill == tb.fill
                                && ta.stroke == tb.stroke
                                && ta.text == tb.text
                                && ta.glyphs.len() == tb.glyphs.len()
                                && ta.glyphs.iter().zip(&tb.glyphs).all(|(x, y)| x.id == y.id && x.x_advance == y.x_advance && x.x_offset == y.x_offset && x.y_advance == y.y_advance && x.y_offset == y.y_offset)
                        }
                        _ => typst_utils::hash128(ia) == typst_utils::hash128(ib),
                    }
            })
    }
    a.fill == b.fill && same(&a.frame, &b.frame)
}

//! Reading the laid-out pages: blocks wider than the text column, and page
//! images. This is what the Chromium print path measured in the DOM.

use rayon::prelude::*;
use rustc_hash::{FxHashMap, FxHashSet};
use serde_json::Value;
use typst::foundations::Repr;
use typst::introspection::{Location, Tag};
use typst::layout::{Abs, Frame, FrameItem, Point, Ratio, Transform};
use typst::syntax::Span;

use crate::Rendered;
use crate::convert::{Diagnostic, page_margin_mm};

/// How far past the text column something may reach before it counts (a
/// rounding allowance, about a third of a millimetre).
const TOLERANCE_PT: f64 = 1.0;

struct Walk {
    /// The top-level block whose content is being read, by label, and what it is.
    current: Option<(String, &'static str)>,
    limit: Abs,
    /// Block id → (kind, widest overflow).
    found: FxHashMap<String, (&'static str, Abs)>,
    order: Vec<String>,
}

fn kind_of(element: &str) -> &'static str {
    match element {
        "table" | "grid" => "table",
        "raw" => "code",
        "equation" => "equation",
        "image" | "figure" => "figure",
        _ => "block",
    }
}

impl Walk {
    fn note(&mut self, right: Abs) {
        if right <= self.limit + Abs::pt(TOLERANCE_PT) {
            return;
        }
        let Some((id, kind)) = self.current.clone() else { return };
        let over = right - self.limit;
        let entry = self.found.entry(id.clone()).or_insert_with(|| {
            self.order.push(id);
            (kind, Abs::zero())
        });
        if over > entry.1 {
            entry.1 = over;
        }
        // A table holding a wide figure is still the table.
        if entry.0 == "block" {
            entry.0 = kind;
        }
    }

    fn frame(&mut self, frame: &Frame, ts: Transform) {
        for (pos, item) in frame.items() {
            let at = |p: Point| (p + *pos).transform(ts);
            match item {
                FrameItem::Group(group) => {
                    let inner = ts.pre_concat(Transform::translate(pos.x, pos.y)).pre_concat(group.transform);
                    self.frame(&group.frame, inner);
                }
                FrameItem::Tag(Tag::Start(content, _)) => {
                    if let Some(label) = content.label() {
                        let resolved = label.resolve();
                        if let Some(id) = resolved.strip_prefix("b-") {
                            let element = content.elem().name();
                            // A figure's kind says what it holds.
                            let kind = if element == "figure" {
                                match content.get_by_name("kind").ok().map(|k| k.repr().to_string()).as_deref() {
                                    Some("table") => "table",
                                    Some("raw") => "code",
                                    _ => "figure",
                                }
                            } else {
                                kind_of(element)
                            };
                            self.current = Some((id.to_string(), kind));
                        }
                    }
                }
                FrameItem::Tag(Tag::End(..)) | FrameItem::Link(..) => {}
                FrameItem::Text(text) => {
                    let right = at(Point::with_x(text.width()));
                    self.note(right.x);
                }
                FrameItem::Shape(shape, _) => {
                    let bbox = shape.bbox(true);
                    self.note(at(Point::new(bbox.max.x, Abs::zero())).x);
                }
                FrameItem::Image(_, size, _) => {
                    self.note(at(Point::new(size.x, Abs::zero())).x);
                }
            }
        }
    }
}

/// `layout-overflow-*` warnings for blocks that reach into the right margin.
pub fn overflow(rendered: &Rendered, publishing: &Value) -> Vec<Diagnostic> {
    let margin = Abs::mm(page_margin_mm(publishing));
    let mut walk = Walk { current: None, limit: Abs::zero(), found: FxHashMap::default(), order: vec![] };
    for page in rendered.document.pages() {
        // A page starts with its background (the watermark), which no block owns.
        walk.current = None;
        walk.limit = page.frame.width() - margin;
        walk.frame(&page.frame, Transform::identity());
    }
    walk.order
        .iter()
        .map(|id| {
            let (kind, over) = walk.found[id];
            let what = match kind {
                "table" => "This table is wider than the text column",
                "code" => "A line in this code block is wider than the text column",
                "equation" => "This equation is wider than the text column",
                _ => "This block is wider than the text column",
            };
            Diagnostic {
                code: format!("layout-overflow-{kind}"),
                severity: "warning".into(),
                message: format!("{what} by about {} mm; it runs into the margin. Shorten it, or narrow its columns.", over.to_mm().round().max(1.0)),
                node_id: Some(id.clone()),
            }
        })
        .collect()
}

/// One page as a PNG at `ppi` pixels per inch.
pub fn png(rendered: &Rendered, page: usize, ppi: f64) -> Result<(Vec<u8>, u32, u32), String> {
    let page = rendered.document.pages().get(page).ok_or("no such page")?;
    let pixmap = typst_render::render(page, &typst_render::RenderOptions { pixel_per_pt: typst_utils::Scalar::new(ppi / 72.0), ..Default::default() });
    let (w, h) = (pixmap.width(), pixmap.height());
    pixmap.encode_png().map(|bytes| (bytes, w, h)).map_err(|e| e.to_string())
}

// ---- Page map: where every block and line sits, for the editor's page view ----

/// A line of a top-level text block, in points from the page's top-left corner.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinePos {
    /// Offset of the line's first character in the block's text (UTF-16 units).
    pub start: usize,
    /// 1-based page.
    pub page: usize,
    pub top: f64,
    pub baseline: f64,
    pub bottom: f64,
    /// Typst hyphenated the word at the end of this line.
    pub hyphen: bool,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockPos {
    pub id: String,
    pub page: usize,
    pub top: f64,
    pub end_page: usize,
    pub bottom: f64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub lines: Vec<LinePos>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMap {
    pub page_count: usize,
    pub page_width: f64,
    pub page_height: f64,
    /// Blocks in the order Typst placed them.
    pub blocks: Vec<BlockPos>,
}

/// UTF-16 offset of a byte offset into a literal's value (glyph spans count bytes of the string).
/// Plain ASCII text (the common case) needs no counting.
#[inline]
fn value_offset(value: &str, byte: usize) -> usize {
    let mut byte = byte.min(value.len());
    if value.is_ascii() {
        return byte;
    }
    while !value.is_char_boundary(byte) {
        byte -= 1;
    }
    crate::convert::utf16_len(&value[..byte])
}

#[derive(Clone, Copy)]
struct LineFrag {
    page: usize,
    x: f64,
    baseline: f64,
    top: f64,
    bottom: f64,
    offset: usize,
    added_hyphen: bool,
}

struct LitRun {
    lit_idx: usize,
    block_idx: usize,
    min_byte: usize,
}

struct BlockRun {
    block_idx: usize,
    max_x: f64,
    max_glyph_idx: usize,
    max_lit_idx: usize,
    max_byte: usize,
}

struct PageWalkOut {
    starts: Vec<(String, f64)>,
    tag_starts: Vec<(Location, String)>,
    tag_ends: Vec<(Location, f64)>,
    frags: Vec<(usize, LineFrag)>,
}

struct PageWalker<'r> {
    rendered: &'r Rendered,
    literals: &'r FxHashMap<usize, usize>,
    span_block: &'r [usize],
    spans: FxHashMap<Span, Option<usize>>,
    page: usize,
    starts: Vec<(String, f64)>,
    seen_starts: FxHashSet<String>,
    tag_starts: Vec<(Location, String)>,
    tag_ends: Vec<(Location, f64)>,
    frags: Vec<(usize, LineFrag)>,
    lit_runs: Vec<LitRun>,
    block_runs: Vec<BlockRun>,
}

impl<'r> PageWalker<'r> {
    #[inline]
    fn resolve_span(&mut self, span: Span, prev: &mut (Span, Option<usize>)) -> Option<usize> {
        if span.is_detached() {
            return None;
        }
        if span == prev.0 {
            return prev.1;
        }
        let rendered = self.rendered;
        let literals = self.literals;
        let found = *self.spans.entry(span).or_insert_with(|| {
            rendered.span_range(span).and_then(|range| literals.get(&range.start).copied())
        });
        *prev = (span, found);
        found
    }

    fn frame(&mut self, frame: &Frame, ts: Transform) {
        for (pos, item) in frame.items() {
            let at = |p: Point| (p + *pos).transform(ts);
            match item {
                FrameItem::Group(group) => {
                    let inner = ts.pre_concat(Transform::translate(pos.x, pos.y)).pre_concat(group.transform);
                    self.frame(&group.frame, inner);
                }
                FrameItem::Tag(Tag::Start(content, _)) => {
                    let Some(label) = content.label() else { continue };
                    let resolved = label.resolve();
                    let Some(id) = resolved.strip_prefix("b-") else { continue };
                    let y = at(Point::zero()).y.to_pt();
                    if self.seen_starts.insert(id.to_string()) {
                        self.starts.push((id.to_string(), y));
                    }
                    if let Some(location) = content.location() {
                        self.tag_starts.push((location, id.to_string()));
                    }
                }
                FrameItem::Tag(Tag::End(location, ..)) => {
                    self.tag_ends.push((*location, at(Point::zero()).y.to_pt()));
                }
                FrameItem::Text(text) => {
                    if text.glyphs.is_empty() {
                        continue;
                    }
                    let metrics = text.font.metrics();
                    let ascent = metrics.ascender.at(text.size).to_pt();
                    let descent = metrics.descender.at(text.size).to_pt();
                    let mut x = Abs::zero();
                    let mut prev_span = (Span::detached(), None);

                    if ts.ky == Ratio::zero() {
                        // Horizontal run: every glyph shares one baseline, top and bottom.
                        let baseline = at(Point::zero()).y.to_pt();
                        let top = baseline - ascent;
                        let bottom = baseline - descent;
                        self.lit_runs.clear();
                        self.block_runs.clear();

                        for (gi, glyph) in text.glyphs.iter().enumerate() {
                            let advance = glyph.x_advance.at(text.size);
                            let (span, offset) = glyph.span;
                            if let Some(lit_idx) = self.resolve_span(span, &mut prev_span) {
                                let block_idx = self.span_block[lit_idx];
                                let byte = offset as usize;
                                if let Some(lr) = self.lit_runs.iter_mut().find(|r| r.lit_idx == lit_idx) {
                                    lr.min_byte = lr.min_byte.min(byte);
                                } else {
                                    self.lit_runs.push(LitRun { lit_idx, block_idx, min_byte: byte });
                                }
                                let point_x = at(Point::with_x(x)).x.to_pt();
                                if let Some(br) = self.block_runs.iter_mut().find(|r| r.block_idx == block_idx) {
                                    if point_x >= br.max_x {
                                        br.max_x = point_x;
                                        br.max_glyph_idx = gi;
                                        br.max_lit_idx = lit_idx;
                                        br.max_byte = byte;
                                    }
                                } else {
                                    self.block_runs.push(BlockRun {
                                        block_idx,
                                        max_x: point_x,
                                        max_glyph_idx: gi,
                                        max_lit_idx: lit_idx,
                                        max_byte: byte,
                                    });
                                }
                            }
                            x += advance;
                        }

                        for br in &self.block_runs {
                            let mut min_start = usize::MAX;
                            for lr in &self.lit_runs {
                                if lr.block_idx == br.block_idx {
                                    let literal = &self.rendered.text[lr.lit_idx];
                                    let utf16 = literal.offset + value_offset(&literal.value, lr.min_byte);
                                    min_start = min_start.min(utf16);
                                }
                            }
                            let max_glyph = &text.glyphs[br.max_glyph_idx];
                            let shown = &text.text[max_glyph.range()];
                            let added_hyphen = if matches!(shown, "-" | "\u{ad}" | "\u{2010}") {
                                let literal = &self.rendered.text[br.max_lit_idx];
                                let source_char = literal.value.get(br.max_byte..).and_then(|rest| rest.chars().next());
                                source_char != Some('-')
                            } else {
                                false
                            };
                            self.frags.push((
                                br.block_idx,
                                LineFrag {
                                    page: self.page,
                                    x: br.max_x,
                                    baseline,
                                    top,
                                    bottom,
                                    offset: min_start,
                                    added_hyphen,
                                },
                            ));
                        }
                    } else {
                        for glyph in &text.glyphs {
                            let advance = glyph.x_advance.at(text.size);
                            let (span, offset) = glyph.span;
                            if let Some(lit_idx) = self.resolve_span(span, &mut prev_span) {
                                let literal = &self.rendered.text[lit_idx];
                                let block_idx = self.span_block[lit_idx];
                                let within = value_offset(&literal.value, offset as usize);
                                let source_char = literal.value.get(offset as usize..).and_then(|rest| rest.chars().next());
                                let shown = &text.text[glyph.range()];
                                let added_hyphen = matches!(shown, "-" | "\u{ad}" | "\u{2010}") && source_char != Some('-');
                                let point = at(Point::with_x(x));
                                let baseline = point.y.to_pt();
                                self.frags.push((
                                    block_idx,
                                    LineFrag {
                                        page: self.page,
                                        x: point.x.to_pt(),
                                        baseline,
                                        top: baseline - ascent,
                                        bottom: baseline - descent,
                                        offset: literal.offset + within,
                                        added_hyphen,
                                    },
                                ));
                            }
                            x += advance;
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

fn lines_of(mut frags: Vec<LineFrag>) -> Vec<LinePos> {
    frags.sort_by(|a, b| (a.page, (a.baseline * 4.0).round() as i64).cmp(&(b.page, (b.baseline * 4.0).round() as i64)).then(a.x.total_cmp(&b.x)));
    let mut lines: Vec<(LinePos, f64)> = Vec::new();
    for g in frags {
        match lines.last_mut() {
            Some((line, right)) if line.page == g.page && (line.baseline - g.baseline).abs() < 0.75 * (g.bottom - g.top).max(1.0) => {
                line.start = line.start.min(g.offset);
                line.top = line.top.min(g.top);
                line.bottom = line.bottom.max(g.bottom);
                if g.x >= *right {
                    *right = g.x;
                    line.hyphen = g.added_hyphen;
                }
            }
            _ => {
                let right = g.x;
                lines.push((LinePos { start: g.offset, page: g.page, top: g.top, baseline: g.baseline, bottom: g.bottom, hyphen: g.added_hyphen }, right));
            }
        }
    }
    lines.into_iter().map(|(line, _)| line).collect()
}

/// Where every block and every line of a top-level text block was placed.
pub fn page_map(rendered: &Rendered) -> PageMap {
    let mut literals = FxHashMap::with_capacity_and_hasher(rendered.text.len(), Default::default());
    let mut block_ids: Vec<&str> = Vec::new();
    let mut block_to_idx: FxHashMap<&str, usize> = FxHashMap::default();
    let mut span_block = Vec::with_capacity(rendered.text.len());
    for (i, t) in rendered.text.iter().enumerate() {
        literals.insert(t.range.start, i);
        let idx = *block_to_idx.entry(t.block.as_str()).or_insert_with(|| {
            let idx = block_ids.len();
            block_ids.push(t.block.as_str());
            idx
        });
        span_block.push(idx);
    }

    let pages = rendered.document.pages();
    let walk_page = |(i, page): (usize, &typst_layout::Page)| -> PageWalkOut {
        let mut walker = PageWalker {
            rendered,
            literals: &literals,
            span_block: &span_block,
            spans: FxHashMap::default(),
            page: i + 1,
            starts: Vec::new(),
            seen_starts: FxHashSet::default(),
            tag_starts: Vec::new(),
            tag_ends: Vec::new(),
            frags: Vec::new(),
            lit_runs: Vec::with_capacity(4),
            block_runs: Vec::with_capacity(4),
        };
        walker.frame(&page.frame, Transform::identity());
        PageWalkOut {
            starts: walker.starts,
            tag_starts: walker.tag_starts,
            tag_ends: walker.tag_ends,
            frags: walker.frags,
        }
    };

    let page_outs: Vec<PageWalkOut> = if pages.len() >= 4 {
        pages.par_iter().enumerate().map(walk_page).collect()
    } else {
        pages.iter().enumerate().map(walk_page).collect()
    };

    let mut starts: FxHashMap<String, (usize, f64)> = FxHashMap::default();
    let mut ends: FxHashMap<String, (usize, f64)> = FxHashMap::default();
    let mut locations: FxHashMap<Location, String> = FxHashMap::default();
    let mut order: Vec<String> = Vec::new();
    let mut per_block: Vec<Vec<LineFrag>> = vec![Vec::new(); block_ids.len()];

    for (i, out) in page_outs.into_iter().enumerate() {
        let page_num = i + 1;
        for (id, y) in out.starts {
            if !starts.contains_key(&id) {
                starts.insert(id.clone(), (page_num, y));
                order.push(id);
            }
        }
        for (loc, id) in out.tag_starts {
            locations.insert(loc, id);
        }
        for (loc, y) in out.tag_ends {
            if let Some(id) = locations.get(&loc) {
                ends.insert(id.clone(), (page_num, y));
            }
        }
        for (block_idx, frag) in out.frags {
            per_block[block_idx].push(frag);
        }
    }

    let mut block_lines: Vec<Option<Vec<LinePos>>> = if per_block.len() >= 32 {
        per_block
            .into_par_iter()
            .map(|frags| if frags.is_empty() { None } else { Some(lines_of(frags)) })
            .collect()
    } else {
        per_block
            .into_iter()
            .map(|frags| if frags.is_empty() { None } else { Some(lines_of(frags)) })
            .collect()
    };

    let mut blocks: Vec<BlockPos> = Vec::with_capacity(order.len() + block_ids.len());
    let mut seen: FxHashSet<String> = FxHashSet::default();
    for id in order {
        if !seen.insert(id.clone()) {
            continue;
        }
        let lines = block_to_idx
            .get(id.as_str())
            .and_then(|&idx| block_lines[idx].take())
            .unwrap_or_default();
        let (page, top) = match lines.first() {
            Some(first) => (first.page, first.top),
            None => starts.get(&id).copied().unwrap_or((1, 0.0)),
        };
        let (end_page, bottom) = match lines.last() {
            Some(last) => (last.page, last.bottom),
            None => ends.get(&id).copied().unwrap_or((page, top)),
        };
        blocks.push(BlockPos { id, page, top, end_page, bottom, lines });
    }
    for (idx, id) in block_ids.iter().enumerate() {
        let Some(lines) = block_lines[idx].take() else { continue };
        let id = (*id).to_string();
        if !seen.insert(id.clone()) {
            continue;
        }
        let (page, top) = match lines.first() {
            Some(first) => (first.page, first.top),
            None => starts.get(&id).copied().unwrap_or((1, 0.0)),
        };
        let (end_page, bottom) = match lines.last() {
            Some(last) => (last.page, last.bottom),
            None => ends.get(&id).copied().unwrap_or((page, top)),
        };
        blocks.push(BlockPos { id, page, top, end_page, bottom, lines });
    }

    blocks.sort_by(|a, b| (a.page, a.top).partial_cmp(&(b.page, b.top)).unwrap_or(std::cmp::Ordering::Equal));
    let (page_width, page_height) = pages.first().map(|p| (p.frame.width().to_pt(), p.frame.height().to_pt())).unwrap_or((595.0, 842.0));
    PageMap { page_count: pages.len(), page_width, page_height, blocks }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Fonts, Resources, layout};
    use serde_json::json;

    fn fonts() -> Fonts {
        Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap()
    }

    fn cell(text: &str) -> Value {
        json!({"type": "td", "children": [{"type": "p", "children": [{"text": text}]}]})
    }

    #[test]
    fn finds_a_table_wider_than_the_column() {
        let wide: Vec<Value> = (0..14).map(|i| cell(&format!("Averyveryverywidecellnumber{i}"))).collect();
        let narrow: Vec<Value> = (0..3).map(|i| cell(&format!("cell {i}"))).collect();
        let document = json!({
            "title": "T", "variables": [], "publishing": {},
            "content": [
                {"id": "ok", "type": "table", "children": [{"type": "tr", "children": narrow}]},
                {"id": "wide", "type": "table", "children": [{"type": "tr", "children": wide}]},
            ],
        });
        let rendered = layout(&document, &Resources::default(), &fonts()).unwrap();
        let found = overflow(&rendered, &document["publishing"]);
        assert_eq!(found.len(), 1, "{found:?}");
        assert_eq!(found[0].code, "layout-overflow-table");
        assert_eq!(found[0].node_id.as_deref(), Some("wide"));
    }

    #[test]
    fn renders_a_page_image() {
        let document = json!({"title": "T", "variables": [], "publishing": {}, "content": [{"id": "p", "type": "p", "children": [{"text": "Hello"}]}]});
        let rendered = layout(&document, &Resources::default(), &fonts()).unwrap();
        let (png, w, h) = png(&rendered, 0, 72.0).unwrap();
        assert_eq!(&png[1..4], b"PNG");
        // A4 at 72 ppi.
        assert_eq!((w, h), (595, 842));
    }
}

#[cfg(test)]
mod map_tests {
    use super::*;
    use crate::{Fonts, Resources, layout};
    use serde_json::json;

    fn fonts() -> Fonts {
        Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap()
    }

    #[test]
    fn maps_lines_back_to_text_offsets() {
        let long = "Typst lays this paragraph out over several lines so the editor can force the same breaks. ".repeat(6);
        let quoted = "A \"quoted\" word, a back\\slash and ünïcödé 😀 text, repeated to wrap. ".repeat(6);
        let document = json!({
            "title": "T", "variables": [], "publishing": {},
            "content": [
                {"id": "h", "type": "h1", "children": [{"text": "A \"quoted\" heading"}]},
                {"id": "p", "type": "p", "children": [{"text": "Bold start ", "bold": true}, {"text": long}]},
                {"id": "q", "type": "p", "children": [{"text": quoted.clone()}]},
                {"id": "t", "type": "table", "children": [{"type": "tr", "children": [{"type": "td", "children": [{"type": "p", "children": [{"text": "cell"}]}]}]}]},
            ],
        });
        let rendered = layout(&document, &Resources::default(), &fonts()).unwrap();
        let map = page_map(&rendered);
        let ids: Vec<&str> = map.blocks.iter().map(|b| b.id.as_str()).collect();
        assert_eq!(ids, ["h", "p", "q", "t"], "{map:?}");
        let h = &map.blocks[0];
        assert_eq!(h.lines.len(), 1);
        assert_eq!(h.lines[0].start, 0);
        let p = &map.blocks[1];
        assert!(p.lines.len() >= 4, "{:?}", p.lines);
        assert_eq!(p.lines[0].start, 0);
        // Every later line starts at the start of a word in the block's text.
        let text: Vec<u16> = format!("Bold start {long}").encode_utf16().collect();
        for line in &p.lines[1..] {
            assert!(line.start > 0 && line.start < text.len(), "{line:?}");
            let before = text[line.start - 1];
            assert!(before == ' ' as u16 || line.hyphen || p.lines.iter().any(|l| l.hyphen), "line {} starts mid-word: {:?}", line.start, String::from_utf16_lossy(&text[line.start.saturating_sub(5)..line.start + 5]));
        }
        assert!(p.lines.windows(2).all(|w| w[0].baseline < w[1].baseline));
        let q = &map.blocks[2];
        let qtext: Vec<u16> = quoted.encode_utf16().collect();
        assert!(q.lines.len() >= 3);
        for line in &q.lines[1..] {
            assert_eq!(qtext[line.start - 1], ' ' as u16, "{:?}", String::from_utf16_lossy(&qtext[line.start - 3..line.start + 3]));
        }
        assert!(map.blocks[3].lines.is_empty());
        assert!(map.blocks[3].bottom > map.blocks[3].top);
    }

    /// A numbered heading is one line: its number sits on the title's line, never on a line of its own,
    /// at every level, in every numbering pattern and with every heading decoration.
    #[test]
    fn a_heading_number_stays_on_the_title_line() {
        for pattern in ["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"] {
            for style in ["plain", "rule", "bar"] {
                let heading = |id: &str, level: u8, text: &str| json!({"id": id, "type": format!("h{level}"), "children": [{"text": text}]});
                let document = json!({
                    "title": "T", "variables": [],
                    "publishing": {"headingNumbering": pattern, "style": {"headingStyle": style, "headingColor": "accent"}},
                    "content": [
                        heading("a", 1, "Asymptotic Complexity & Recurrences"),
                        heading("b", 2, "Sub heading"),
                        heading("c", 3, "Third level"),
                        {"id": "p", "type": "p", "children": [{"text": "Body."}]},
                    ],
                });
                let map = page_map(&layout(&document, &Resources::default(), &fonts()).unwrap());
                for block in map.blocks.iter().filter(|b| b.id != "p") {
                    assert_eq!(block.lines.len(), 1, "{pattern} {style} {}: {:?}", block.id, block.lines);
                    assert_eq!(block.lines[0].start, 0, "{pattern} {style} {}", block.id);
                }
            }
        }
    }
}

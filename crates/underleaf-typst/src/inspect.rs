//! Reading the laid-out pages: blocks wider than the text column, and page
//! images. This is what the Chromium print path measured in the DOM.

use std::hash::{Hash, Hasher};
use std::sync::Arc;

use rayon::prelude::*;
use rustc_hash::{FxHashMap, FxHashSet};
use serde_json::Value;
use typst::foundations::Repr;
use typst::introspection::{Location, Tag};
use typst::layout::{Abs, Frame, FrameItem, Point, Ratio, Transform};
use typst::syntax::{FileId, Span};

use crate::Rendered;
use crate::convert::{Diagnostic, TextSpan, page_margin_mm};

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
    page_png(rendered.document.pages().get(page).ok_or("no such page")?, ppi)
}

/// Any page as PNG.
pub fn page_png(page: &typst_layout::Page, ppi: f64) -> Result<(Vec<u8>, u32, u32), String> {
    let pixmap = typst_render::render(page, &typst_render::RenderOptions { pixel_per_pt: typst_utils::Scalar::new(ppi / 72.0), ..Default::default() });
    let (w, h) = (pixmap.width(), pixmap.height());
    pixmap.encode_png().map(|bytes| (bytes, w, h)).map_err(|e| e.to_string())
}

/// A hash of each laid-out page. Frames hash lazily, so this is cheap; a page whose hash is unchanged looks the same.
pub fn page_hashes(rendered: &Rendered) -> Vec<String> {
    rendered.document.pages().iter().map(|page| format!("{:032x}", typst_utils::hash128(&(&page.frame, &page.fill)))).collect()
}

/// One page (0-based) as SVG, exactly as the PDF draws it: the editor shows these pages.
pub fn svg(rendered: &Rendered, page: usize) -> Result<String, String> {
    let page = rendered.document.pages().get(page).ok_or("no such page")?;
    Ok(typst_svg::svg(page, &typst_svg::SvgOptions::default()))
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
    /// Left edge of the line's first glyph, in points from the page's left edge.
    pub left: f64,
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
    /// A hash of each page as laid out: the editor fetches a page's drawing (`svg`) again only when it changes.
    pub pages: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMapDelta {
    pub reset: bool,
    pub page_count: usize,
    pub page_width: f64,
    pub page_height: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order: Option<Vec<String>>,
    pub updated: Vec<BlockPos>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub removed: Vec<String>,
    /// Every page's hash (see `PageMap::pages`).
    pub pages: Vec<String>,
}

/// Per-session cache for `page_map`: reuses unchanged pages, subframes, and block lines.
#[derive(Default)]
pub struct InspectCache {
    pages: FxHashMap<u128, Arc<CachedFrameWalk>>,
    frames: FxHashMap<u128, Arc<CachedFrameWalk>>,
    block_lines: FxHashMap<String, (u64, Arc<Vec<LinePos>>)>,
    last_map: Option<PageMap>,
}

impl InspectCache {
    pub fn reset_diff(&mut self) {
        self.last_map = None;
    }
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
    left: f64,
    baseline: f64,
    top: f64,
    bottom: f64,
    offset: usize,
    added_hyphen: bool,
}

#[derive(Clone)]
struct CachedFrag {
    block_id: Arc<str>,
    x: Abs,
    left: Abs,
    baseline: Abs,
    top: Abs,
    bottom: Abs,
    offset: usize,
    added_hyphen: bool,
}

#[derive(Clone)]
struct CachedFrameWalk {
    starts: Vec<(String, Abs)>,
    tag_starts: Vec<(Location, String)>,
    tag_ends: Vec<(Location, Abs)>,
    frags: Vec<CachedFrag>,
    file_deps: Vec<(FileId, u64)>,
}

struct LitRun {
    lit_idx: usize,
    block_idx: usize,
    min_byte: usize,
}

struct BlockRun {
    block_idx: usize,
    max_x: f64,
    min_x: f64,
    max_glyph_idx: usize,
    max_lit_idx: usize,
    max_byte: usize,
}

struct PageWalkOut {
    starts: Vec<(String, f64)>,
    tag_starts: Vec<(Location, String)>,
    tag_ends: Vec<(Location, f64)>,
    frags: Vec<(usize, LineFrag)>,
    used_page: Option<(u128, Arc<CachedFrameWalk>)>,
    new_frames: Vec<(u128, Arc<CachedFrameWalk>)>,
}

pub(crate) struct SpanIndex<'r> {
    /// The layout the spans belong to (the page map's frame cache checks its sources' generations).
    rendered: Option<&'r Rendered>,
    /// Resolves a glyph's span to its file and byte range.
    world: &'r dyn typst::World,
    spans: Vec<&'r TextSpan>,
    by_file: FxHashMap<FileId, FxHashMap<usize, usize>>,
    span_block: Vec<usize>,
    block_ids: Vec<&'r str>,
    block_arcs: Vec<Arc<str>>,
    block_to_idx: FxHashMap<&'r str, usize>,
    /// The first text span of each element (a code line has exactly one).
    first_span: Vec<usize>,
}

impl<'r> SpanIndex<'r> {
    fn build(rendered: &'r Rendered) -> Self {
        let total = if rendered.chunks.is_empty() {
            rendered.text.len()
        } else {
            rendered.chunks.iter().map(|c| c.text.len()).sum()
        };
        let mut spans: Vec<&'r TextSpan> = Vec::with_capacity(total);
        if rendered.chunks.is_empty() {
            spans.extend(rendered.text.iter());
        } else {
            for chunk in &rendered.chunks {
                spans.extend(chunk.text.iter());
            }
        }
        Self::from_spans(spans, rendered.world(), Some(rendered))
    }

    /// An index over any set of text spans, resolved through `world`.
    pub(crate) fn from_spans(spans: Vec<&'r TextSpan>, world: &'r dyn typst::World, rendered: Option<&'r Rendered>) -> Self {
        let mut by_file: FxHashMap<FileId, FxHashMap<usize, usize>> = FxHashMap::default();
        let mut block_ids: Vec<&'r str> = Vec::new();
        let mut block_arcs: Vec<Arc<str>> = Vec::new();
        let mut block_to_idx: FxHashMap<&'r str, usize> = FxHashMap::default();
        let mut span_block = Vec::with_capacity(spans.len());
        let mut first_span = Vec::new();
        for (i, t) in spans.iter().enumerate() {
            by_file.entry(t.file_id).or_default().insert(t.range.start, i);
            let idx = *block_to_idx.entry(t.block.as_str()).or_insert_with(|| {
                let idx = block_ids.len();
                first_span.push(i);
                block_ids.push(t.block.as_str());
                block_arcs.push(Arc::from(t.block.as_str()));
                idx
            });
            span_block.push(idx);
        }
        Self {
            rendered,
            world,
            spans,
            by_file,
            span_block,
            block_ids,
            block_arcs,
            block_to_idx,
            first_span,
        }
    }
}

struct FrameWalker<'r, 'c> {
    index: &'r SpanIndex<'r>,
    spans: FxHashMap<Span, Option<usize>>,
    seen_files: FxHashSet<FileId>,
    prev_frames: Option<&'c FxHashMap<u128, Arc<CachedFrameWalk>>>,
    new_frames: &'c mut Vec<(u128, Arc<CachedFrameWalk>)>,
    starts: Vec<(String, Abs)>,
    seen_starts: FxHashSet<String>,
    tag_starts: Vec<(Location, String)>,
    tag_ends: Vec<(Location, Abs)>,
    frags: Vec<CachedFrag>,
    lit_runs: Vec<LitRun>,
    block_runs: Vec<BlockRun>,
}

#[inline]
fn resolve_span_with<'r>(
    index: &'r SpanIndex<'r>,
    spans: &mut FxHashMap<Span, Option<usize>>,
    seen_files: &mut FxHashSet<FileId>,
    span: Span,
    prev: &mut (Span, Option<usize>),
) -> Option<usize> {
    if span.is_detached() {
        return None;
    }
    if span == prev.0 {
        return prev.1;
    }
    let found = *spans.entry(span).or_insert_with(|| {
        let fid = span.id()?;
        seen_files.insert(fid);
        let file_lits = index.by_file.get(&fid)?;
        let range = typst::WorldExt::range(index.world, span)?;
        file_lits.get(&range.start).copied()
    });
    *prev = (span, found);
    found
}

fn deps_current(rendered: &Rendered, deps: &[(FileId, u64)]) -> bool {
    deps.iter().all(|(fid, generation)| rendered.source_generation(*fid) == *generation)
}

#[inline]
fn is_pure_translation(ts: Transform) -> bool {
    ts.kx == Ratio::zero() && ts.ky == Ratio::zero() && ts.sx == Ratio::one() && ts.sy == Ratio::one()
}

impl<'r, 'c> FrameWalker<'r, 'c> {
    fn new(
        index: &'r SpanIndex<'r>,
        prev_frames: Option<&'c FxHashMap<u128, Arc<CachedFrameWalk>>>,
        new_frames: &'c mut Vec<(u128, Arc<CachedFrameWalk>)>,
    ) -> Self {
        Self {
            index,
            spans: FxHashMap::default(),
            seen_files: FxHashSet::default(),
            prev_frames,
            new_frames,
            starts: Vec::new(),
            seen_starts: FxHashSet::default(),
            tag_starts: Vec::new(),
            tag_ends: Vec::new(),
            frags: Vec::new(),
            lit_runs: Vec::with_capacity(4),
            block_runs: Vec::with_capacity(4),
        }
    }

    fn replay_cached(&mut self, cached: &CachedFrameWalk, tx: Abs, ty: Abs) {
        for (id, y) in &cached.starts {
            if self.seen_starts.insert(id.clone()) {
                self.starts.push((id.clone(), *y + ty));
            }
        }
        self.tag_starts.extend(cached.tag_starts.iter().cloned());
        for (loc, y) in &cached.tag_ends {
            self.tag_ends.push((*loc, *y + ty));
        }
        for f in &cached.frags {
            self.frags.push(CachedFrag {
                block_id: Arc::clone(&f.block_id),
                x: f.x + tx,
                left: f.left + tx,
                baseline: f.baseline + ty,
                top: f.top + ty,
                bottom: f.bottom + ty,
                offset: f.offset,
                added_hyphen: f.added_hyphen,
            });
        }
        for (fid, _) in &cached.file_deps {
            self.seen_files.insert(*fid);
        }
    }

    fn frame(&mut self, frame: &Frame, ts: Transform) {
        for (pos, item) in frame.items() {
            let at = |p: Point| (p + *pos).transform(ts);
            match item {
                FrameItem::Group(group) => {
                    let inner = ts.pre_concat(Transform::translate(pos.x, pos.y)).pre_concat(group.transform);
                    if let Some(prev_frames) = self.prev_frames
                        && is_pure_translation(inner)
                        && group.frame.items().len() >= 2
                    {
                        let frame_hash = typst_utils::hash128(&group.frame);
                        let origin = Point::zero().transform(inner);
                        if let Some(cached) = prev_frames.get(&frame_hash).filter(|c| self.index.rendered.is_some_and(|r| deps_current(r, &c.file_deps))) {
                            self.replay_cached(cached, origin.x, origin.y);
                            self.new_frames.push((frame_hash, Arc::clone(cached)));
                            continue;
                        }
                        let mut child = FrameWalker::new(self.index, self.prev_frames, self.new_frames);
                        child.frame(&group.frame, Transform::identity());
                        let cached = Arc::new(child.into_cached(self.index.rendered.expect("the page map walks a layout")));
                        self.replay_cached(&cached, origin.x, origin.y);
                        self.new_frames.push((frame_hash, cached));
                        continue;
                    }
                    self.frame(&group.frame, inner);
                }
                FrameItem::Tag(Tag::Start(content, _)) => {
                    let Some(label) = content.label() else { continue };
                    let resolved = label.resolve();
                    let Some(id) = resolved.strip_prefix("b-") else { continue };
                    let y = at(Point::zero()).y;
                    if self.seen_starts.insert(id.to_string()) {
                        self.starts.push((id.to_string(), y));
                    }
                    if let Some(location) = content.location() {
                        self.tag_starts.push((location, id.to_string()));
                    }
                }
                FrameItem::Tag(Tag::End(location, ..)) => {
                    self.tag_ends.push((*location, at(Point::zero()).y));
                }
                FrameItem::Text(text) => {
                    if text.glyphs.is_empty() {
                        continue;
                    }
                    let metrics = text.font.metrics();
                    let ascent = metrics.ascender.at(text.size);
                    let descent = metrics.descender.at(text.size);
                    let mut x = Abs::zero();
                    let mut prev_span = (Span::detached(), None);

                    if ts.ky == Ratio::zero() {
                        // Horizontal run: every glyph shares one baseline, top and bottom.
                        let baseline = at(Point::zero()).y;
                        let top = baseline - ascent;
                        let bottom = baseline - descent;
                        self.lit_runs.clear();
                        self.block_runs.clear();

                        for (gi, glyph) in text.glyphs.iter().enumerate() {
                            let advance = glyph.x_advance.at(text.size);
                            let (span, offset) = glyph.span;
                            if let Some(lit_idx) = resolve_span_with(self.index, &mut self.spans, &mut self.seen_files, span, &mut prev_span) {
                                let block_idx = self.index.span_block[lit_idx];
                                let byte = offset as usize;
                                if let Some(lr) = self.lit_runs.iter_mut().find(|r| r.lit_idx == lit_idx) {
                                    lr.min_byte = lr.min_byte.min(byte);
                                } else {
                                    self.lit_runs.push(LitRun { lit_idx, block_idx, min_byte: byte });
                                }
                                let point_x = at(Point::with_x(x)).x;
                                let point_x_pt = point_x.to_pt();
                                if let Some(br) = self.block_runs.iter_mut().find(|r| r.block_idx == block_idx) {
                                    br.min_x = br.min_x.min(point_x_pt);
                                    if point_x_pt >= br.max_x {
                                        br.max_x = point_x_pt;
                                        br.max_glyph_idx = gi;
                                        br.max_lit_idx = lit_idx;
                                        br.max_byte = byte;
                                    }
                                } else {
                                    self.block_runs.push(BlockRun {
                                        block_idx,
                                        max_x: point_x_pt,
                                        min_x: point_x_pt,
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
                                    let literal = self.index.spans[lr.lit_idx];
                                    let utf16 = literal.offset + value_offset(&literal.value, lr.min_byte);
                                    min_start = min_start.min(utf16);
                                }
                            }
                            let max_glyph = &text.glyphs[br.max_glyph_idx];
                            let shown = &text.text[max_glyph.range()];
                            let added_hyphen = if matches!(shown, "-" | "\u{ad}" | "\u{2010}") {
                                let literal = self.index.spans[br.max_lit_idx];
                                let source_char = literal.value.get(br.max_byte..).and_then(|rest| rest.chars().next());
                                source_char != Some('-')
                            } else {
                                false
                            };
                            self.frags.push(CachedFrag {
                                block_id: Arc::clone(&self.index.block_arcs[br.block_idx]),
                                x: Abs::pt(br.max_x),
                                left: Abs::pt(br.min_x),
                                baseline,
                                top,
                                bottom,
                                offset: min_start,
                                added_hyphen,
                            });
                        }
                    } else {
                        for glyph in &text.glyphs {
                            let advance = glyph.x_advance.at(text.size);
                            let (span, offset) = glyph.span;
                            if let Some(lit_idx) = resolve_span_with(self.index, &mut self.spans, &mut self.seen_files, span, &mut prev_span) {
                                let literal = self.index.spans[lit_idx];
                                let block_idx = self.index.span_block[lit_idx];
                                let within = value_offset(&literal.value, offset as usize);
                                let source_char = literal.value.get(offset as usize..).and_then(|rest| rest.chars().next());
                                let shown = &text.text[glyph.range()];
                                let added_hyphen = matches!(shown, "-" | "\u{ad}" | "\u{2010}") && source_char != Some('-');
                                let point = at(Point::with_x(x));
                                let baseline = point.y;
                                self.frags.push(CachedFrag {
                                    block_id: Arc::clone(&self.index.block_arcs[block_idx]),
                                    x: point.x,
                                    left: point.x,
                                    baseline,
                                    top: baseline - ascent,
                                    bottom: baseline - descent,
                                    offset: literal.offset + within,
                                    added_hyphen,
                                });
                            }
                            x += advance;
                        }
                    }
                }
                _ => {}
            }
        }
    }

    fn into_cached(self, rendered: &Rendered) -> CachedFrameWalk {
        let file_deps = self
            .seen_files
            .into_iter()
            .map(|fid| (fid, rendered.source_generation(fid)))
            .collect();
        CachedFrameWalk {
            starts: self.starts,
            tag_starts: self.tag_starts,
            tag_ends: self.tag_ends,
            frags: self.frags,
            file_deps,
        }
    }
}

fn cached_to_page_out(cached: &CachedFrameWalk, index: &SpanIndex<'_>, page_num: usize) -> (Vec<(String, f64)>, Vec<(Location, String)>, Vec<(Location, f64)>, Vec<(usize, LineFrag)>) {
    let starts = cached.starts.iter().map(|(id, y)| (id.clone(), y.to_pt())).collect();
    let tag_starts = cached.tag_starts.clone();
    let tag_ends = cached.tag_ends.iter().map(|(loc, y)| (*loc, y.to_pt())).collect();
    let mut frags = Vec::with_capacity(cached.frags.len());
    for f in &cached.frags {
        if let Some(&block_idx) = index.block_to_idx.get(f.block_id.as_ref()) {
            frags.push((
                block_idx,
                LineFrag {
                    page: page_num,
                    x: f.x.to_pt(),
                    left: f.left.to_pt(),
                    baseline: f.baseline.to_pt(),
                    top: f.top.to_pt(),
                    bottom: f.bottom.to_pt(),
                    offset: f.offset,
                    added_hyphen: f.added_hyphen,
                },
            ));
        }
    }
    (starts, tag_starts, tag_ends, frags)
}

fn hash_frags(frags: &[LineFrag]) -> u64 {
    let mut h = rustc_hash::FxHasher::default();
    frags.len().hash(&mut h);
    for f in frags {
        f.page.hash(&mut h);
        f.x.to_bits().hash(&mut h);
        f.left.to_bits().hash(&mut h);
        f.baseline.to_bits().hash(&mut h);
        f.top.to_bits().hash(&mut h);
        f.bottom.to_bits().hash(&mut h);
        f.offset.hash(&mut h);
        f.added_hyphen.hash(&mut h);
    }
    h.finish()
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
                line.left = line.left.min(g.left);
                if g.x >= *right {
                    *right = g.x;
                    line.hyphen = g.added_hyphen;
                }
            }
            _ => {
                let right = g.x;
                lines.push((LinePos { start: g.offset, page: g.page, top: g.top, baseline: g.baseline, bottom: g.bottom, hyphen: g.added_hyphen, left: g.left }, right));
            }
        }
    }
    lines.into_iter().map(|(line, _)| line).collect()
}

/// Where every block and every line of a top-level text block was placed.
pub fn page_map(rendered: &Rendered) -> PageMap {
    page_map_inner(rendered, None)
}

/// Incremental version of `page_map`: skips glyph walking for unchanged pages, unchanged subframes, and unchanged block lines.
pub fn page_map_cached(rendered: &Rendered, cache: &mut InspectCache) -> PageMap {
    page_map_inner(rendered, Some(cache))
}

/// Incremental `PageMapDelta` relative to the previous layout in `cache`.
pub fn page_map_delta(rendered: &Rendered, cache: &mut InspectCache) -> PageMapDelta {
    let map = page_map_cached(rendered, cache);
    let Some(prev) = cache.last_map.as_ref() else {
        let order = map.blocks.iter().map(|b| b.id.clone()).collect();
        cache.last_map = Some(map.clone());
        return PageMapDelta {
            reset: true,
            page_count: map.page_count,
            page_width: map.page_width,
            page_height: map.page_height,
            order: Some(order),
            updated: map.blocks,
            removed: Vec::new(),
            pages: map.pages,
        };
    };

    let prev_by_id: FxHashMap<&str, &BlockPos> = prev.blocks.iter().map(|b| (b.id.as_str(), b)).collect();
    let same_order = prev.blocks.len() == map.blocks.len()
        && prev.blocks.iter().zip(map.blocks.iter()).all(|(a, b)| a.id == b.id);
    let order = if same_order {
        None
    } else {
        Some(map.blocks.iter().map(|b| b.id.clone()).collect())
    };
    let mut next_ids: FxHashSet<&str> = FxHashSet::with_capacity_and_hasher(map.blocks.len(), Default::default());
    let mut updated = Vec::new();
    for block in &map.blocks {
        next_ids.insert(block.id.as_str());
        if prev_by_id.get(block.id.as_str()).copied() != Some(block) {
            updated.push(block.clone());
        }
    }
    let removed = prev
        .blocks
        .iter()
        .filter(|b| !next_ids.contains(b.id.as_str()))
        .map(|b| b.id.clone())
        .collect();
    let delta = PageMapDelta {
        reset: false,
        page_count: map.page_count,
        page_width: map.page_width,
        page_height: map.page_height,
        order,
        updated,
        removed,
        pages: map.pages.clone(),
    };
    cache.last_map = Some(map);
    delta
}

fn page_map_inner(rendered: &Rendered, mut cache: Option<&mut InspectCache>) -> PageMap {
    let index = SpanIndex::build(rendered);
    let pages = rendered.document.pages();
    let (prev_pages, prev_frames) = match cache.as_deref_mut() {
        Some(c) => (Some(std::mem::take(&mut c.pages)), Some(std::mem::take(&mut c.frames))),
        None => (None, None),
    };

    let walk_page = |(i, page): (usize, &typst_layout::Page)| -> PageWalkOut {
        let page_num = i + 1;
        if let Some(prev_pages) = prev_pages.as_ref() {
            let page_hash = typst_utils::hash128(&page.frame);
            if let Some(cached) = prev_pages.get(&page_hash).filter(|c| deps_current(rendered, &c.file_deps)) {
                let (starts, tag_starts, tag_ends, frags) = cached_to_page_out(cached, &index, page_num);
                return PageWalkOut {
                    starts,
                    tag_starts,
                    tag_ends,
                    frags,
                    used_page: Some((page_hash, Arc::clone(cached))),
                    new_frames: Vec::new(),
                };
            }
            let mut new_frames = Vec::new();
            let mut walker = FrameWalker::new(&index, prev_frames.as_ref(), &mut new_frames);
            walker.frame(&page.frame, Transform::identity());
            let cached_page = Arc::new(walker.into_cached(rendered));
            let (starts, tag_starts, tag_ends, frags) = cached_to_page_out(&cached_page, &index, page_num);
            return PageWalkOut {
                starts,
                tag_starts,
                tag_ends,
                frags,
                used_page: Some((page_hash, cached_page)),
                new_frames,
            };
        }

        let mut new_frames = Vec::new();
        let mut walker = FrameWalker::new(&index, None, &mut new_frames);
        walker.frame(&page.frame, Transform::identity());
        let cached_page = walker.into_cached(rendered);
        let (starts, tag_starts, tag_ends, frags) = cached_to_page_out(&cached_page, &index, page_num);
        PageWalkOut {
            starts,
            tag_starts,
            tag_ends,
            frags,
            used_page: None,
            new_frames: Vec::new(),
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
    let mut per_block: Vec<Vec<LineFrag>> = vec![Vec::new(); index.block_ids.len()];
    let mut next_pages = FxHashMap::default();
    let mut next_frames = FxHashMap::default();

    for (i, out) in page_outs.into_iter().enumerate() {
        let page_num = i + 1;
        if let Some((h, p)) = out.used_page {
            next_pages.insert(h, p);
        }
        for (h, f) in out.new_frames {
            next_frames.insert(h, f);
        }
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

    let prev_block_lines = cache.as_deref_mut().map(|c| std::mem::take(&mut c.block_lines));
    let mut next_block_lines: FxHashMap<String, (u64, Arc<Vec<LinePos>>)> = FxHashMap::default();

    let mut block_lines: Vec<Option<Arc<Vec<LinePos>>>> = if let Some(prev_lines) = prev_block_lines.as_ref() {
        let items: Vec<(usize, u64, Option<Arc<Vec<LinePos>>>)> = per_block
            .into_iter()
            .enumerate()
            .map(|(idx, frags)| {
                if frags.is_empty() {
                    return (idx, 0, None);
                }
                let fh = hash_frags(&frags);
                let id = index.block_ids[idx];
                if let Some((prev_h, prev_v)) = prev_lines.get(id)
                    && *prev_h == fh
                {
                    return (idx, fh, Some(Arc::clone(prev_v)));
                }
                (idx, fh, Some(Arc::new(lines_of(frags))))
            })
            .collect();
        let mut out = vec![None; index.block_ids.len()];
        for (idx, fh, lines) in items {
            if let Some(lines) = lines {
                next_block_lines.insert(index.block_ids[idx].to_string(), (fh, Arc::clone(&lines)));
                out[idx] = Some(lines);
            }
        }
        out
    } else if per_block.len() >= 32 {
        per_block
            .into_par_iter()
            .map(|frags| if frags.is_empty() { None } else { Some(Arc::new(lines_of(frags))) })
            .collect()
    } else {
        per_block
            .into_iter()
            .map(|frags| if frags.is_empty() { None } else { Some(Arc::new(lines_of(frags))) })
            .collect()
    };

    if let Some(c) = cache {
        c.pages = next_pages;
        c.frames = next_frames;
        c.block_lines = next_block_lines;
    }

    let mut blocks: Vec<BlockPos> = Vec::with_capacity(order.len() + index.block_ids.len());
    let mut seen: FxHashSet<String> = FxHashSet::default();
    for id in order {
        if !seen.insert(id.clone()) {
            continue;
        }
        let lines = index
            .block_to_idx
            .get(id.as_str())
            .and_then(|&idx| block_lines[idx].take())
            .map(|arc| (*arc).clone())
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
    for (idx, id) in index.block_ids.iter().enumerate() {
        let Some(lines) = block_lines[idx].take() else { continue };
        let id = (*id).to_string();
        if !seen.insert(id.clone()) {
            continue;
        }
        let lines = (*lines).clone();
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
    PageMap { page_count: pages.len(), page_width, page_height, blocks, pages: page_hashes(rendered) }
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

    fn apply_delta(prev: &PageMap, delta: &PageMapDelta) -> PageMap {
        if delta.reset {
            return PageMap {
                page_count: delta.page_count,
                page_width: delta.page_width,
                page_height: delta.page_height,
                blocks: delta.updated.clone(),
                pages: delta.pages.clone(),
            };
        }
        let mut by_id: FxHashMap<String, BlockPos> =
            prev.blocks.iter().map(|b| (b.id.clone(), b.clone())).collect();
        for id in &delta.removed {
            by_id.remove(id);
        }
        for block in &delta.updated {
            by_id.insert(block.id.clone(), block.clone());
        }
        let order: Vec<String> = match &delta.order {
            Some(order) => order.clone(),
            None => prev.blocks.iter().map(|b| b.id.clone()).collect(),
        };
        PageMap {
            page_count: delta.page_count,
            page_width: delta.page_width,
            page_height: delta.page_height,
            blocks: order.into_iter().filter_map(|id| by_id.remove(&id)).collect(),
            pages: delta.pages.clone(),
        }
    }

    #[test]
    fn cached_page_map_and_delta_match_full_page_map() {
        let long = "Incremental layout keeps untouched Typst chunks and PDF page frames cached across edits. ".repeat(4);
        let content: Vec<Value> = (0..60)
            .map(|i| json!({"id": format!("b{i}"), "type": "p", "children": [{"text": format!("Block {i}: {long}")}]}))
            .collect();
        let mut doc = json!({"title": "Multi", "variables": [], "publishing": {}, "content": content});

        let mut session = crate::Session::new(fonts());
        session.update(&doc).unwrap();
        let first_delta = session.page_map_delta().unwrap();
        assert!(first_delta.reset);
        let mut current = apply_delta(
            &PageMap { page_count: 0, page_width: 0.0, page_height: 0.0, blocks: vec![], pages: vec![] },
            &first_delta,
        );
        let full = page_map(session.last().unwrap());
        assert_eq!(current, full);
        assert!(full.page_count >= 3, "expected >=3 pages, got {}", full.page_count);

        // Edit block 20 cleanly without refilling earlier blocks.
        doc["content"][20]["children"][0]["text"] = json!(format!("Block 20: EDITED {long}"));
        let mut dirty = FxHashSet::default();
        dirty.insert("b20".to_string());
        session.update_delta(&doc, Some(&dirty)).unwrap();
        let delta = session.page_map_delta().unwrap();
        assert!(!delta.reset);
        assert!(delta.order.is_none());
        assert!(delta.removed.is_empty());
        assert!(
            delta.updated.len() < 60,
            "expected incremental delta < 60 blocks, got {}",
            delta.updated.len()
        );
        current = apply_delta(&current, &delta);
        let full_after_edit = page_map(session.last().unwrap());
        assert_eq!(session.page_map().unwrap(), full_after_edit);
        assert_eq!(current, full_after_edit);

        // Remove block 5 and insert a new block at position 10.
        doc["content"].as_array_mut().unwrap().remove(5);
        doc["content"].as_array_mut().unwrap().insert(
            10,
            json!({"id": "b_new", "type": "p", "children": [{"text": "Newly inserted paragraph."}]}),
        );
        session.update(&doc).unwrap();
        let structural_delta = session.page_map_delta().unwrap();
        assert!(!structural_delta.reset);
        assert!(structural_delta.order.is_some());
        assert_eq!(structural_delta.removed, vec!["b5".to_string()]);
        current = apply_delta(&current, &structural_delta);
        let full_after_struct = page_map(session.last().unwrap());
        assert_eq!(session.page_map().unwrap(), full_after_struct);
        assert_eq!(current, full_after_struct);
    }
}

// ---- Caret stops: where each character of a text element was set ----

/// One line of a text element, with a caret stop before each character Typst set and after the last.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaretLine {
    /// 1-based page.
    pub page: usize,
    pub top: f64,
    pub baseline: f64,
    pub bottom: f64,
    /// `(UTF-16 offset in the element's text, x in points from the page's left edge)`, left to right.
    /// Offsets Typst did not set (a space at a line break, text hidden by a fallback) have no stop.
    pub stops: Vec<(usize, f64)>,
}

struct Glyph {
    block: usize,
    page: usize,
    x: f64,
    right: f64,
    baseline: f64,
    top: f64,
    bottom: f64,
    start: usize,
    end: usize,
}

/// The code line a raw block's marker names (`convert::CODE_LINE_MARK`), as the index of its text span.
fn code_line_mark(index: &SpanIndex<'_>, content: &typst::foundations::Content) -> Option<usize> {
    let meta = content.to_packed::<typst::introspection::MetadataElem>()?;
    let typst::foundations::Value::Str(value) = &meta.value else { return None };
    let id = value.as_str().strip_prefix(crate::convert::CODE_LINE_MARK)?;
    index.block_to_idx.get(id).map(|&block| index.first_span[block])
}

fn walk_glyphs(index: &SpanIndex<'_>, frame: &Frame, ts: Transform, page: usize, spans: &mut FxHashMap<Span, Option<usize>>, seen: &mut FxHashSet<FileId>, code: &mut Option<(usize, Option<Span>)>, out: &mut Vec<Glyph>) {
    for (pos, item) in frame.items() {
        let at = |p: Point| (p + *pos).transform(ts);
        match item {
            FrameItem::Group(group) => {
                let inner = ts.pre_concat(Transform::translate(pos.x, pos.y)).pre_concat(group.transform);
                walk_glyphs(index, &group.frame, inner, page, spans, seen, code, out);
            }
            FrameItem::Tag(Tag::Start(content, _)) => {
                if let Some(line) = code_line_mark(index, content) {
                    // The block's span carries over from line to line.
                    *code = Some((line, code.and_then(|c| c.1)));
                }
            }
            FrameItem::Text(text) => {
                let metrics = text.font.metrics();
                let ascent = metrics.ascender.at(text.size).to_pt();
                let descent = metrics.descender.at(text.size).to_pt();
                let mut x = Abs::zero();
                let mut prev = (Span::detached(), None);
                for glyph in &text.glyphs {
                    let advance = glyph.x_advance.at(text.size);
                    let (span, offset) = glyph.span;
                    // A glyph of a code block carries the block's span and its byte offset within its line.
                    let resolved = resolve_span_with(index, spans, seen, span, &mut prev);
                    if resolved.is_some() {
                        *code = None;
                    }
                    let raw = match code {
                        Some((line, raw_span)) if resolved.is_none() && !span.is_detached() && raw_span.is_none_or(|s| s == span) => {
                            *raw_span = Some(span);
                            Some(*line)
                        }
                        _ => None,
                    };
                    if let Some(lit_idx) = resolved.or(raw) {
                        let literal = index.spans[lit_idx];
                        let byte = offset as usize;
                        let shown = &text.text[glyph.range()];
                        let start = literal.offset + value_offset(&literal.value, byte);
                        // A glyph stands for the source characters it was shaped from (ligatures cover several).
                        let end = start + crate::convert::utf16_len(shown).max(1);
                        let left = at(Point::with_x(x));
                        let right = at(Point::with_x(x + advance));
                        let baseline = left.y.to_pt();
                        out.push(Glyph { block: index.span_block[lit_idx], page, x: left.x.to_pt(), right: right.x.to_pt(), baseline, top: baseline - ascent, bottom: baseline - descent, start, end });
                    }
                    x += advance;
                }
            }
            _ => {}
        }
    }
}

fn glyphs_of(rendered: &Rendered, index: &SpanIndex<'_>, block: Option<usize>, page: Option<usize>) -> Vec<Glyph> {
    let mut out = Vec::new();
    let mut spans = FxHashMap::default();
    let mut seen = FxHashSet::default();
    for (i, p) in rendered.document.pages().iter().enumerate() {
        if page.is_some_and(|want| want != i + 1) {
            continue;
        }
        let mut code = None;
        walk_glyphs(index, &p.frame, Transform::identity(), i + 1, &mut spans, &mut seen, &mut code, &mut out);
    }
    if let Some(block) = block {
        out.retain(|g| g.block == block);
    }
    out
}

fn caret_lines_of(mut glyphs: Vec<Glyph>) -> Vec<CaretLine> {
    glyphs.sort_by(|a, b| (a.page, (a.baseline * 4.0).round() as i64).cmp(&(b.page, (b.baseline * 4.0).round() as i64)).then(a.x.total_cmp(&b.x)));
    let mut lines: Vec<CaretLine> = Vec::new();
    for g in glyphs {
        let same = lines.last().is_some_and(|l| l.page == g.page && (l.baseline - g.baseline).abs() < 0.75 * (g.bottom - g.top).max(1.0));
        if !same {
            lines.push(CaretLine { page: g.page, top: g.top, baseline: g.baseline, bottom: g.bottom, stops: Vec::new() });
        }
        let line = lines.last_mut().expect("a line");
        line.top = line.top.min(g.top);
        line.bottom = line.bottom.max(g.bottom);
        // Before this glyph's first character, unless the previous glyph already ended there.
        if line.stops.last().is_none_or(|&(offset, _)| offset != g.start) {
            line.stops.push((g.start, g.x));
        } else if let Some(last) = line.stops.last_mut() {
            last.1 = g.x;
        }
        line.stops.push((g.end, g.right));
    }
    lines
}

/// Every line of a text element (a top-level block, or a paragraph in a table cell, callout or column)
/// with a caret stop at each character, as Typst set them. Empty when the element has no text on the pages.
pub(crate) fn caret_lines_with(index: &SpanIndex<'_>, rendered: &Rendered, block_id: &str) -> Vec<CaretLine> {
    let Some(&block) = index.block_to_idx.get(block_id) else { return Vec::new() };
    caret_lines_of(glyphs_of(rendered, index, Some(block), None))
}

pub fn caret_lines(rendered: &Rendered, block_id: &str) -> Vec<CaretLine> {
    let index = SpanIndex::build(rendered);
    let Some(&block) = index.block_to_idx.get(block_id) else { return Vec::new() };
    caret_lines_of(glyphs_of(rendered, &index, Some(block), None))
}

/// Where the caret goes for a character offset in a text element: `(page, x, top, bottom)` in points.
/// An offset Typst did not set (a space swallowed by a line break) takes the nearest stop before it.
pub fn caret_rect(rendered: &Rendered, block_id: &str, offset: usize) -> Option<(usize, f64, f64, f64)> {
    let lines = caret_lines(rendered, block_id);
    let rect = |line: &CaretLine, x: f64| (line.page, x, line.top, line.bottom);
    // At a line break the same offset ends one line and starts the next: the start of the next wins.
    if let Some(line) = lines.iter().find(|line| line.stops.first().is_some_and(|s| s.0 == offset)) {
        return Some(rect(line, line.stops[0].1));
    }
    if let Some((line, x)) = lines.iter().find_map(|line| line.stops.iter().find(|s| s.0 == offset).map(|s| (line, s.1))) {
        return Some(rect(line, x));
    }
    lines.iter().flat_map(|line| line.stops.iter().filter(|s| s.0 <= offset).map(move |s| (s.0, rect(line, s.1)))).max_by_key(|(stop, _)| *stop).map(|(_, r)| r)
}

/// Every text element's lines on one page (1-based), with their caret stops: what the editor draws its
/// caret and selection from, and hit-tests clicks against. Elements come in the order of their first line.
pub fn page_carets(rendered: &Rendered, page: usize) -> Vec<(String, Vec<CaretLine>)> {
    let index = SpanIndex::build(rendered);
    let Some(p) = rendered.document.pages().get(page.wrapping_sub(1)) else { return Vec::new() };
    frame_carets(&index, &p.frame, page)
}

/// `page_carets` for any frame standing in for page `page`.
pub(crate) fn frame_carets(index: &SpanIndex<'_>, frame: &Frame, page: usize) -> Vec<(String, Vec<CaretLine>)> {
    let mut glyphs = Vec::new();
    let mut spans = FxHashMap::default();
    let mut seen = FxHashSet::default();
    walk_glyphs(index, frame, Transform::identity(), page, &mut spans, &mut seen, &mut None, &mut glyphs);
    let mut by_block: FxHashMap<usize, Vec<Glyph>> = FxHashMap::default();
    for g in glyphs {
        by_block.entry(g.block).or_default().push(g);
    }
    let mut out: Vec<(String, Vec<CaretLine>)> = by_block.into_iter().map(|(block, glyphs)| (index.block_ids[block].to_string(), caret_lines_of(glyphs))).collect();
    out.sort_by(|a, b| {
        let key = |lines: &[CaretLine]| lines.first().map_or((f64::MAX, f64::MAX), |l| (l.top, l.stops.first().map_or(0.0, |s| s.1)));
        let (a, b) = (key(&a.1), key(&b.1));
        a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1))
    });
    out
}

/// Whether every glyph of a text item belongs to text element `block` (by its literal spans).
fn text_of_block(index: &SpanIndex<'_>, text: &typst::text::TextItem, block: usize, spans: &mut FxHashMap<Span, Option<usize>>, seen: &mut FxHashSet<FileId>) -> bool {
    let mut prev = (Span::detached(), None);
    !text.glyphs.is_empty() && text.glyphs.iter().all(|g| resolve_span_with(index, spans, seen, g.span.0, &mut prev).is_some_and(|lit| index.span_block[lit] == block))
}

/// Removes the text items of element `block` from a frame, at any depth of plain groups. Returns
/// how many were removed, or None when one sits in a transformed group (not plainly placed).
pub(crate) fn strip_block_text(index: &SpanIndex<'_>, frame: &mut Frame, block: &str) -> Option<usize> {
    let &block = index.block_to_idx.get(block)?;
    let mut spans = FxHashMap::default();
    let mut seen = FxHashSet::default();
    fn strip(index: &SpanIndex<'_>, frame: &mut Frame, block: usize, plain: bool, spans: &mut FxHashMap<Span, Option<usize>>, seen: &mut FxHashSet<FileId>, removed: &mut usize, bad: &mut bool) {
        frame.retain(|item| match item {
            FrameItem::Group(group) => {
                let inner_plain = plain && is_pure_translation(group.transform);
                strip(index, &mut group.frame, block, inner_plain, spans, seen, removed, bad);
                true
            }
            FrameItem::Text(text) if text_of_block(index, text, block, spans, seen) => {
                if !plain {
                    *bad = true;
                }
                *removed += 1;
                false
            }
            _ => true,
        });
    }
    let (mut removed, mut bad) = (0, false);
    strip(index, frame, block, true, &mut spans, &mut seen, &mut removed, &mut bad);
    (!bad).then_some(removed)
}

/// The text items of element `block` in a frame, at their positions in the frame; None when one sits
/// in a transformed group or the element has anything but text (a shape, an image, a box of math).
pub(crate) fn block_text_items(index: &SpanIndex<'_>, frame: &Frame, block: &str) -> Option<Vec<(Point, FrameItem)>> {
    let &block = index.block_to_idx.get(block)?;
    let mut spans = FxHashMap::default();
    let mut seen = FxHashSet::default();
    let mut out = Vec::new();
    fn collect(index: &SpanIndex<'_>, frame: &Frame, offset: Point, plain: bool, block: usize, spans: &mut FxHashMap<Span, Option<usize>>, seen: &mut FxHashSet<FileId>, out: &mut Vec<(Point, FrameItem)>) -> bool {
        for (pos, item) in frame.items() {
            match item {
                FrameItem::Group(group) => {
                    if !collect(index, &group.frame, offset + *pos, plain && is_pure_translation(group.transform), block, spans, seen, out) {
                        return false;
                    }
                }
                FrameItem::Text(text) if text_of_block(index, text, block, spans, seen) => {
                    if !plain {
                        return false;
                    }
                    out.push((offset + *pos, item.clone()));
                }
                _ => {}
            }
        }
        true
    }
    collect(index, frame, Point::zero(), true, block, &mut spans, &mut seen, &mut out).then_some(out)
}

/// The text element and character offset under a point on a page (1-based page, points from the
/// top-left corner): the nearest line on that page, then the nearest stop on it.
pub fn hit_test(rendered: &Rendered, page: usize, x: f64, y: f64) -> Option<(String, usize)> {
    let index = SpanIndex::build(rendered);
    let glyphs = glyphs_of(rendered, &index, None, Some(page));
    let mut by_block: FxHashMap<usize, Vec<Glyph>> = FxHashMap::default();
    for g in glyphs {
        by_block.entry(g.block).or_default().push(g);
    }
    let mut best: Option<(f64, String, usize)> = None;
    for (block, glyphs) in by_block {
        for line in caret_lines_of(glyphs) {
            let dy = if y < line.top { line.top - y } else if y > line.bottom { y - line.bottom } else { 0.0 };
            let Some(&(offset, _)) = line.stops.iter().min_by(|a, b| (a.1 - x).abs().total_cmp(&(b.1 - x).abs())) else { continue };
            let first = line.stops.first().map_or(x, |s| s.1);
            let last = line.stops.last().map_or(x, |s| s.1);
            let dx = if x < first { first - x } else if x > last { x - last } else { 0.0 };
            // Distance to the line's box, rows first: a click beside a line belongs to that line.
            let distance = dy * 1000.0 + dx;
            if best.as_ref().is_none_or(|(d, ..)| distance < *d) {
                best = Some((distance, index.block_ids[block].to_string(), offset));
            }
        }
    }
    best.map(|(_, id, offset)| (id, offset))
}

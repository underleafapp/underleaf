//! Reading the laid-out pages: blocks wider than the text column, and page
//! images. This is what the Chromium print path measured in the DOM.

use std::collections::HashMap;

use serde_json::Value;
use typst::layout::{Abs, Frame, FrameItem, Point, Transform};
use typst::foundations::Repr;
use typst::introspection::Tag;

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
    found: HashMap<String, (&'static str, Abs)>,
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
                FrameItem::Tag(Tag::Start(content, _)) => {
                    if let Some(label) = content.label() {
                        let name = label.resolve().to_string();
                        if let Some(id) = name.strip_prefix("b-") {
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
                FrameItem::Group(group) => {
                    let inner = ts.pre_concat(Transform::translate(pos.x, pos.y)).pre_concat(group.transform);
                    self.frame(&group.frame, inner);
                }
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
    let mut walk = Walk { current: None, limit: Abs::zero(), found: HashMap::new(), order: vec![] };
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

// ---- Page map: where every block and line sits, for the editor's page view ----

/// A line of a top-level text block, in points from the page's top-left corner.
#[derive(Debug, Clone, serde::Serialize)]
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

#[derive(Debug, Clone, serde::Serialize)]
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

#[derive(Debug, Clone, serde::Serialize)]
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

struct Glyphed {
    page: usize,
    x: f64,
    baseline: f64,
    top: f64,
    bottom: f64,
    offset: usize,
    /// The glyph's text is a hyphen while its source character is not.
    added_hyphen: bool,
}

struct MapWalk<'r> {
    rendered: &'r Rendered,
    /// Literal start → index into `rendered.text`.
    literals: HashMap<usize, usize>,
    /// A span's literal, found once: every glyph of a string shares its span, and looking one up walks the syntax tree.
    spans: HashMap<typst::syntax::Span, Option<usize>>,
    page: usize,
    starts: HashMap<String, (usize, f64)>,
    ends: HashMap<String, (usize, f64)>,
    locations: HashMap<typst::introspection::Location, String>,
    order: Vec<String>,
    glyphs: HashMap<String, Vec<Glyphed>>,
}

impl MapWalk<'_> {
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
                    let name = label.resolve().to_string();
                    let Some(id) = name.strip_prefix("b-") else { continue };
                    let y = at(Point::zero()).y.to_pt();
                    if !self.starts.contains_key(id) {
                        self.starts.insert(id.to_string(), (self.page, y));
                        self.order.push(id.to_string());
                    }
                    if let Some(location) = content.location() {
                        self.locations.insert(location, id.to_string());
                    }
                }
                FrameItem::Tag(Tag::End(location, ..)) => {
                    if let Some(id) = self.locations.get(location) {
                        self.ends.insert(id.clone(), (self.page, at(Point::zero()).y.to_pt()));
                    }
                }
                FrameItem::Text(text) => {
                    let metrics = text.font.metrics();
                    let ascent = metrics.ascender.at(text.size).to_pt();
                    let descent = metrics.descender.at(text.size).to_pt();
                    let mut x = Abs::zero();
                    for glyph in &text.glyphs {
                        let advance = glyph.x_advance.at(text.size);
                        let (span, offset) = glyph.span;
                        let found = if span.is_detached() {
                            None
                        } else {
                            let (rendered, literals) = (self.rendered, &self.literals);
                            *self.spans.entry(span).or_insert_with(|| rendered.span_range(span).and_then(|range| literals.get(&range.start).copied()))
                        };
                        let mapped = found.map(|i| &self.rendered.text[i]);
                        if let Some(literal) = mapped {
                            let within = value_offset(&literal.value, offset as usize);
                            let source_char = literal.value.get(offset as usize..).and_then(|rest| rest.chars().next());
                            let shown = &text.text[glyph.range()];
                            let added_hyphen = matches!(shown, "-" | "\u{ad}" | "\u{2010}") && source_char != Some('-');
                            let point = at(Point::with_x(x));
                            self.glyphs.entry(literal.block.clone()).or_default().push(Glyphed {
                                page: self.page,
                                x: point.x.to_pt(),
                                baseline: point.y.to_pt(),
                                top: point.y.to_pt() - ascent,
                                bottom: point.y.to_pt() - descent,
                                offset: literal.offset + within,
                                added_hyphen,
                            });
                        }
                        x += advance;
                    }
                }
                _ => {}
            }
        }
    }
}

fn lines_of(mut glyphs: Vec<Glyphed>) -> Vec<LinePos> {
    glyphs.sort_by(|a, b| (a.page, (a.baseline * 4.0).round() as i64).cmp(&(b.page, (b.baseline * 4.0).round() as i64)).then(a.x.total_cmp(&b.x)));
    let mut lines: Vec<(LinePos, f64)> = vec![];
    for g in glyphs {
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
    let literals = rendered.text.iter().enumerate().map(|(i, t)| (t.range.start, i)).collect();
    let mut walk = MapWalk {
        rendered,
        literals,
        spans: HashMap::new(),
        page: 0,
        starts: HashMap::new(),
        ends: HashMap::new(),
        locations: HashMap::new(),
        order: vec![],
        glyphs: HashMap::new(),
    };
    let pages = rendered.document.pages();
    for (i, page) in pages.iter().enumerate() {
        walk.page = i + 1;
        walk.frame(&page.frame, Transform::identity());
    }
    // Text blocks whose label sits on their last run: their lines say where they start.
    let mut blocks: Vec<BlockPos> = vec![];
    let mut seen = std::collections::HashSet::new();
    let mut ids: Vec<String> = walk.order.clone();
    for id in walk.glyphs.keys() {
        if !walk.starts.contains_key(id) {
            ids.push(id.clone());
        }
    }
    for id in ids {
        if !seen.insert(id.clone()) {
            continue;
        }
        let lines = walk.glyphs.remove(&id).map(lines_of).unwrap_or_default();
        let (page, top) = match lines.first() {
            Some(first) => (first.page, first.top),
            None => walk.starts.get(&id).copied().unwrap_or((1, 0.0)),
        };
        let (end_page, bottom) = match lines.last() {
            Some(last) => (last.page, last.bottom),
            None => walk.ends.get(&id).copied().unwrap_or((page, top)),
        };
        blocks.push(BlockPos { id, page, top, end_page, bottom, lines });
    }
    blocks.sort_by(|a, b| (a.page, a.top).partial_cmp(&(b.page, b.top)).unwrap_or(std::cmp::Ordering::Equal));
    let (page_width, page_height) = pages.first().map(|p| (p.frame.width().to_pt(), p.frame.height().to_pt())).unwrap_or((595.0, 842.0));
    PageMap { page_count: pages.len(), page_width, page_height, blocks }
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

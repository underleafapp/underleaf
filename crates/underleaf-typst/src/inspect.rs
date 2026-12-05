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

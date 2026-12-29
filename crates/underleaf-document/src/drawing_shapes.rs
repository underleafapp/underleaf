//! Agent-native drawing: shapes on a 100-wide grid compiled into the freehand strokes the editor
//! and the print path draw (port of `packages/document-core/src/drawing-shapes.ts`). The shapes
//! stay on the node as the source of truth; recompiling replaces only the strokes they produced.

use crate::drawing_glyphs::glyph;
use serde_json::{json, Map, Value};

/// Board units per grid unit; the drawing board defaults to 800 × 600.
const SCALE: f64 = 8.0;

fn board_height(node: &Value) -> f64 {
    node["boardHeight"].as_f64().unwrap_or(600.0).round().clamp(80.0, 2400.0)
}
const DEFAULT_COLOR: &str = "#1f2937";
const DEFAULT_WEIGHT: f64 = 3.0;
/// Board units between samples.
const STEP: f64 = 4.0;
const SPACE: f64 = 2.6;
const GAP: f64 = 1.4;

type Vec2 = (f64, f64);

fn num(v: Option<&Value>) -> Option<f64> {
    v.and_then(Value::as_f64).filter(|n| n.is_finite())
}

fn point(v: Option<&Value>) -> Option<Vec2> {
    let a = v?.as_array()?;
    if a.len() != 2 {
        return None;
    }
    Some((num(a.first())?, num(a.get(1))?))
}

fn points(v: Option<&Value>, min: usize) -> Option<Vec<Vec2>> {
    let a = v?.as_array()?;
    if a.len() < min || a.len() > 500 {
        return None;
    }
    a.iter().map(|p| point(Some(p))).collect()
}

/// True for strokes that a shape produced (and a recompile may replace).
pub fn is_shape_stroke(stroke: &Value) -> bool {
    stroke.get("shapeId").is_some_and(Value::is_string)
}

fn sample_segment(a: Vec2, b: Vec2, out: &mut Vec<Vec2>, include_start: bool) {
    let length = (b.0 - a.0).hypot(b.1 - a.1);
    let count = ((length / STEP).ceil() as usize).max(1);
    for i in (if include_start { 0 } else { 1 })..=count {
        let t = i as f64 / count as f64;
        out.push((a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t));
    }
}

fn sample_path(pts: &[Vec2], closed: bool) -> Vec<Vec2> {
    let mut out = Vec::new();
    let mut all = pts.to_vec();
    if closed && pts.len() > 2 {
        all.push(pts[0]);
    }
    for i in 1..all.len() {
        sample_segment(all[i - 1], all[i], &mut out, i == 1);
    }
    if all.len() == 1 {
        out.push(all[0]);
    }
    out
}

fn dashes(path: &[Vec2], weight: f64) -> Vec<Vec<Vec2>> {
    let on = (weight * 4.0).max(10.0);
    let off = (weight * 3.0).max(7.0);
    let mut result = Vec::new();
    let mut current: Vec<Vec2> = Vec::new();
    let mut travelled = 0.0;
    let mut drawing = true;
    for (i, &p) in path.iter().enumerate() {
        if i > 0 {
            travelled += (p.0 - path[i - 1].0).hypot(p.1 - path[i - 1].1);
        }
        if drawing {
            current.push(p);
        }
        if drawing && travelled >= on {
            result.push(std::mem::take(&mut current));
            drawing = false;
            travelled = 0.0;
        } else if !drawing && travelled >= off {
            drawing = true;
            travelled = 0.0;
            current = vec![p];
        }
    }
    if current.len() > 1 {
        result.push(current);
    }
    result
}

fn catmull_rom(pts: &[Vec2], closed: bool) -> Vec<Vec2> {
    if pts.len() < 3 {
        return pts.to_vec();
    }
    let count = pts.len() as i64;
    let at = |i: i64| -> Vec2 {
        if closed {
            pts[((i % count) + count) as usize % pts.len()]
        } else {
            pts[i.clamp(0, count - 1) as usize]
        }
    };
    let segments = if closed { count } else { count - 1 };
    let mut result = Vec::new();
    for i in 0..segments {
        let (p0, p1, p2, p3) = (at(i - 1), at(i), at(i + 1), at(i + 2));
        let steps = (((p2.0 - p1.0).hypot(p2.1 - p1.1) / STEP).ceil() as usize).max(4);
        for s in (if i == 0 { 0 } else { 1 })..=steps {
            let t = s as f64 / steps as f64;
            let (t2, t3) = (t * t, t * t * t);
            let f = |a: f64, b: f64, c: f64, d: f64| 0.5 * (2.0 * b + (-a + c) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t2 + (-a + 3.0 * b - 3.0 * c + d) * t3);
            result.push((f(p0.0, p1.0, p2.0, p3.0), f(p0.1, p1.1, p2.1, p3.1)));
        }
    }
    result
}

fn ellipse_points(center: Vec2, rx: f64, ry: f64) -> Vec<Vec2> {
    let circumference = std::f64::consts::PI * (3.0 * (rx + ry) - ((3.0 * rx + ry) * (rx + 3.0 * ry)).sqrt());
    let count = ((circumference / STEP).ceil() as usize).clamp(24, 360);
    (0..count)
        .map(|i| {
            let angle = i as f64 / count as f64 * std::f64::consts::PI * 2.0;
            (center.0 + rx * angle.cos(), center.1 + ry * angle.sin())
        })
        .collect()
}

fn rounded_rect_points(x: f64, y: f64, w: f64, h: f64, radius: f64) -> Vec<Vec2> {
    let r = radius.min(w / 2.0).min(h / 2.0).max(0.0);
    if r == 0.0 {
        return vec![(x, y), (x + w, y), (x + w, y + h), (x, y + h)];
    }
    let corner = |cx: f64, cy: f64, start: f64| -> Vec<Vec2> {
        (0..7)
            .map(|i| {
                let angle = start + i as f64 / 6.0 * (std::f64::consts::PI / 2.0);
                (cx + r * angle.cos(), cy + r * angle.sin())
            })
            .collect()
    };
    let pi = std::f64::consts::PI;
    let mut out = corner(x + w - r, y + r, -pi / 2.0);
    out.extend(corner(x + w - r, y + h - r, 0.0));
    out.extend(corner(x + r, y + h - r, pi / 2.0));
    out.extend(corner(x + r, y + r, pi));
    out
}

fn scanline_fill(polygon: &[Vec2], spacing: f64) -> Vec<Vec<Vec2>> {
    let top = polygon.iter().map(|p| p.1).fold(f64::INFINITY, f64::min);
    let bottom = polygon.iter().map(|p| p.1).fold(f64::NEG_INFINITY, f64::max);
    let mut lines = Vec::new();
    let mut y = top + spacing / 2.0;
    while y < bottom {
        let mut crossings = Vec::new();
        for i in 0..polygon.len() {
            let a = polygon[i];
            let b = polygon[(i + 1) % polygon.len()];
            if (a.1 <= y && b.1 > y) || (b.1 <= y && a.1 > y) {
                crossings.push(a.0 + (y - a.1) / (b.1 - a.1) * (b.0 - a.0));
            }
        }
        crossings.sort_by(|l, r| l.partial_cmp(r).unwrap_or(std::cmp::Ordering::Equal));
        let mut i = 0;
        while i + 1 < crossings.len() {
            let inset = spacing * 0.62;
            let (start, end) = (crossings[i] + inset, crossings[i + 1] - inset);
            if end > start {
                let mut line = Vec::new();
                sample_segment((start, y), (end, y), &mut line, true);
                lines.push(line);
            }
            i += 2;
        }
        y += spacing;
    }
    lines
}

struct Lettering {
    glyph: (f64, &'static [crate::drawing_glyphs::Path]),
    small: bool,
}

fn glyph_for(c: char) -> Option<Lettering> {
    if c == ' ' {
        return None;
    }
    let upper = c.to_uppercase().next().unwrap_or(c);
    let found = glyph(c).or_else(|| glyph(upper)).or_else(|| glyph('?'))?;
    Some(Lettering { glyph: found, small: c != upper && c.is_lowercase() })
}

/// Width of a line of lettering, in grid units, for a given cap height.
pub fn text_width(text: &str, size: f64) -> f64 {
    let unit = size / 6.0;
    let mut width = 0.0;
    for c in text.chars() {
        width += match glyph_for(c) {
            Some(e) => (e.glyph.0 * if e.small { 0.78 } else { 1.0 } + GAP) * unit,
            None => SPACE * unit,
        };
    }
    (width - GAP * unit).max(0.0)
}

fn text_polylines(text: &str, x: f64, y: f64, size: f64, align: &str) -> Vec<Vec<Vec2>> {
    let unit = size / 6.0;
    let total = text_width(text, size);
    let mut cursor = match align {
        "center" => x - total / 2.0,
        "right" => x - total,
        _ => x,
    };
    let mut lines = Vec::new();
    for c in text.chars() {
        let Some(e) = glyph_for(c) else {
            cursor += SPACE * unit;
            continue;
        };
        let scale = if e.small { 0.78 } else { 1.0 };
        let top = y + if e.small { 6.0 * unit * (1.0 - scale) } else { 0.0 };
        for path in e.glyph.1 {
            lines.push(path.iter().map(|&(gx, gy)| (cursor + gx * unit * scale, top + gy * unit * scale)).collect());
        }
        cursor += (e.glyph.0 * scale + GAP) * unit;
    }
    lines
}

fn multiline_text(text: &str, cx: f64, cy: f64, size: f64, align: &str, anchor_top: bool) -> Vec<Vec<Vec2>> {
    let rows: Vec<&str> = text.split('\n').collect();
    let leading = size * 1.6;
    let top = if anchor_top { cy } else { cy - ((rows.len() as f64 - 1.0) * leading + size) / 2.0 };
    rows.iter().enumerate().flat_map(|(i, row)| text_polylines(row, cx, top + i as f64 * leading, size, align)).collect()
}

struct Outline {
    paths: Vec<Vec<Vec2>>,
    closed: bool,
    area: Option<Vec<Vec2>>,
    center: Vec2,
}

fn bbox_center(pts: &[Vec2]) -> Vec2 {
    let (mut x0, mut x1, mut y0, mut y1) = (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY);
    for p in pts {
        x0 = x0.min(p.0);
        x1 = x1.max(p.0);
        y0 = y0.min(p.1);
        y1 = y1.max(p.1);
    }
    ((x0 + x1) / 2.0, (y0 + y1) / 2.0)
}

type BBox = (f64, f64, f64, f64); // (x0, y0, x1, y1)

fn bbox_of_points(pts: &[Vec2]) -> Option<BBox> {
    if pts.is_empty() {
        return None;
    }
    let (mut x0, mut x1, mut y0, mut y1) = (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY);
    for &(x, y) in pts {
        x0 = x0.min(x);
        x1 = x1.max(x);
        y0 = y0.min(y);
        y1 = y1.max(y);
    }
    Some((x0, y0, x1, y1))
}

fn anchor_point(b: BBox, anchor: &str) -> Option<Vec2> {
    let (cx, cy) = ((b.0 + b.2) / 2.0, (b.1 + b.3) / 2.0);
    Some(match anchor.trim().to_lowercase().as_str() {
        "" | "center" | "c" => (cx, cy),
        "top" | "n" => (cx, b.1),
        "bottom" | "s" => (cx, b.3),
        "left" | "w" => (b.0, cy),
        "right" | "e" => (b.2, cy),
        "top-left" | "topleft" | "nw" => (b.0, b.1),
        "top-right" | "topright" | "ne" => (b.2, b.1),
        "bottom-left" | "bottomleft" | "sw" => (b.0, b.3),
        "bottom-right" | "bottomright" | "se" => (b.2, b.3),
        _ => return None,
    })
}

type Boxes = std::collections::HashMap<String, BBox>;

fn shape_bbox(shape: &Map<String, Value>, kind: &str, boxes: &Boxes) -> Option<BBox> {
    match kind {
        "line" | "arrow" => bbox_of_points(&[resolve_point(shape.get("from"), boxes)?, resolve_point(shape.get("to"), boxes)?]),
        "rect" => {
            let (x, y) = resolve_point(shape.get("at"), boxes)?;
            let (w, h) = point(shape.get("size"))?;
            Some((x.min(x + w), y.min(y + h), x.max(x + w), y.max(y + h)))
        }
        "ellipse" => {
            let (cx, cy) = resolve_point(shape.get("center"), boxes)?;
            let (rx, ry) = match shape.get("radius")? {
                Value::Array(_) => point(shape.get("radius"))?,
                other => {
                    let r = other.as_f64().filter(|n| n.is_finite())?;
                    (r, r)
                }
            };
            Some((cx - rx.abs(), cy - ry.abs(), cx + rx.abs(), cy + ry.abs()))
        }
        "polygon" => bbox_of_points(&points(shape.get("points"), 3)?),
        "polyline" | "curve" => bbox_of_points(&points(shape.get("points"), 2)?),
        "text" => {
            let (x, y) = resolve_point(shape.get("at"), boxes)?;
            let text = shape.get("text").and_then(Value::as_str).unwrap_or("");
            let size = num(shape.get("size")).unwrap_or(3.0);
            let align = shape.get("align").and_then(Value::as_str).unwrap_or("left");
            let rows: Vec<&str> = text.split('\n').collect();
            let width = rows.iter().map(|r| text_width(r, size)).fold(0.0, f64::max);
            let height = (rows.len().saturating_sub(1) as f64) * (size * 1.6) + size;
            let x0 = match align {
                "center" => x - width / 2.0,
                "right" => x - width,
                _ => x,
            };
            Some((x0, y, x0 + width, y + height))
        }
        _ => None,
    }
}

fn collect_bboxes(shapes: &[Value]) -> Boxes {
    let mut map = Boxes::new();
    // Resolve chains independent of declaration order. A cycle makes no progress
    // and will be reported by the same check as a missing reference.
    let mut pending: Vec<_> = shapes.iter().filter_map(|shape| {
        let id = shape.get("id")?.as_str()?.trim();
        Some((id, shape.as_object()?, shape.get("kind")?.as_str()?))
    }).collect();
    while !pending.is_empty() {
        let before = map.len();
        pending.retain(|&(id, obj, kind)| {
            if id.is_empty() || map.contains_key(id) { return false; }
            let Some(b) = shape_bbox(obj, kind, &map) else { return true };
            map.insert(id.to_owned(), b);
            false
        });
        if map.len() == before { break; }
    }
    map
}

/// Resolves a point from `[x, y]`, `"shapeId.anchor"` (or `"shapeId"`), or `{"ref":"shapeId","anchor":"right","dx"?:0,"dy"?:0}`.
fn resolve_point(v: Option<&Value>, bboxes: &std::collections::HashMap<String, BBox>) -> Option<Vec2> {
    if let Some(p) = point(v) {
        return Some(p);
    }
    match v? {
        Value::String(spec) => {
            let (id, anchor) = spec.split_once('.').unwrap_or((spec.as_str(), "center"));
            let b = bboxes.get(id.trim())?;
            anchor_point(*b, anchor)
        }
        Value::Object(map) => {
            let id = map.get("ref").and_then(Value::as_str)?;
            let anchor = map.get("anchor").and_then(Value::as_str).unwrap_or("center");
            let b = bboxes.get(id.trim())?;
            let (x, y) = anchor_point(*b, anchor)?;
            let dx = num(map.get("dx")).unwrap_or(0.0);
            let dy = num(map.get("dy")).unwrap_or(0.0);
            Some((x + dx, y + dy))
        }
        _ => None,
    }
}

/// Checks if a point value is a string/object anchor reference whose shape ID doesn't exist.
fn dangling_ref_in(v: Option<&Value>, bboxes: &std::collections::HashMap<String, BBox>) -> Option<String> {
    match v? {
        Value::String(spec) => {
            let (id, anchor) = spec.split_once('.').unwrap_or((spec.as_str(), "center"));
            let Some(b) = bboxes.get(id.trim()) else { return Some(spec.clone()) };
            anchor_point(*b, anchor).is_none().then(|| spec.clone())
        }
        Value::Object(map) => {
            let id = map.get("ref").and_then(Value::as_str)?;
            let anchor = map.get("anchor").and_then(Value::as_str).unwrap_or("center");
            let Some(b) = bboxes.get(id.trim()) else { return Some(id.to_string()) };
            anchor_point(*b, anchor).is_none().then(|| format!("{id}.{anchor}"))
        }
        _ => None,
    }
}

fn shape_outline(shape: &Map<String, Value>, kind: &str, bboxes: &std::collections::HashMap<String, BBox>) -> Option<Outline> {
    Some(match kind {
        "line" | "arrow" => {
            let from = resolve_point(shape.get("from"), bboxes)?;
            let to = resolve_point(shape.get("to"), bboxes)?;
            let mut paths = vec![vec![from, to]];
            if kind == "arrow" {
                let head = shape.get("head").and_then(Value::as_str).unwrap_or("end");
                let length = (to.0 - from.0).hypot(to.1 - from.1);
                let size = (length * 0.25).clamp(1.6, 4.0);
                let wing = |tip: Vec2, tail: Vec2| -> Vec<Vec2> {
                    let angle = (tip.1 - tail.1).atan2(tip.0 - tail.0);
                    vec![
                        (tip.0 - size * (angle - 0.45).cos(), tip.1 - size * (angle - 0.45).sin()),
                        tip,
                        (tip.0 - size * (angle + 0.45).cos(), tip.1 - size * (angle + 0.45).sin()),
                    ]
                };
                if head == "end" || head == "both" {
                    paths.push(wing(to, from));
                }
                if head == "start" || head == "both" {
                    paths.push(wing(from, to));
                }
            }
            Outline { paths, closed: false, area: None, center: ((from.0 + to.0) / 2.0, (from.1 + to.1) / 2.0) }
        }
        "rect" => {
            let (x, y) = resolve_point(shape.get("at"), bboxes)?;
            let (w, h) = point(shape.get("size"))?;
            let outline = rounded_rect_points(x, y, w, h, num(shape.get("radius")).unwrap_or(0.0));
            Outline { paths: vec![outline.clone()], closed: true, area: Some(outline), center: (x + w / 2.0, y + h / 2.0) }
        }
        "ellipse" => {
            let center = resolve_point(shape.get("center"), bboxes)?;
            let (rx, ry) = match shape.get("radius")? {
                Value::Array(_) => point(shape.get("radius"))?,
                other => {
                    let r = other.as_f64()?;
                    (r, r)
                }
            };
            let outline = ellipse_points(center, rx, ry);
            Outline { paths: vec![outline.clone()], closed: true, area: Some(outline), center }
        }
        "polygon" => {
            let pts = points(shape.get("points"), 3)?;
            let center = bbox_center(&pts);
            Outline { paths: vec![pts.clone()], closed: true, area: Some(pts), center }
        }
        "polyline" => {
            let pts = points(shape.get("points"), 2)?;
            let middle = pts[pts.len() / 2];
            Outline { paths: vec![pts], closed: false, area: None, center: middle }
        }
        "curve" => {
            let pts = points(shape.get("points"), 2)?;
            let closed = shape.get("closed").and_then(Value::as_bool) == Some(true);
            let smooth = catmull_rom(&pts, closed);
            let center = bbox_center(&pts);
            Outline { paths: vec![smooth.clone()], closed, area: closed.then_some(smooth), center }
        }
        "text" => Outline { paths: vec![], closed: false, area: None, center: resolve_point(shape.get("at"), bboxes)? },
        _ => return None,
    })
}

fn to_board(path: &[Vec2]) -> Vec<Value> {
    path.iter().map(|&(x, y)| json!([(x * SCALE * 10.0).round() / 10.0, (y * SCALE * 10.0).round() / 10.0])).collect()
}

fn shape_key(shape: &Map<String, Value>, index: usize) -> String {
    shape.get("id").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| format!("shape-{}", index + 1))
}

fn fit_label(label: &str, size: f64, room: Option<f64>) -> (String, f64) {
    let Some(room) = room.filter(|r| *r > 0.0) else { return (label.to_string(), size) };
    if label.contains('\n') || text_width(label, size) <= room {
        return (label.to_string(), size);
    }
    let chars: Vec<char> = label.chars().collect();
    let spaces: Vec<usize> = chars.iter().enumerate().filter(|(_, c)| **c == ' ').map(|(i, _)| i).collect();
    let mut text = label.to_string();
    if !spaces.is_empty() {
        let middle = chars.len() as f64 / 2.0;
        let cut = *spaces.iter().min_by(|a, b| ((**a as f64 - middle).abs()).partial_cmp(&(**b as f64 - middle).abs()).unwrap()).unwrap();
        text = format!("{}\n{}", chars[..cut].iter().collect::<String>(), chars[cut + 1..].iter().collect::<String>());
    }
    let width = text.split('\n').map(|r| text_width(r, size)).fold(0.0, f64::max);
    if width <= room {
        (text, size)
    } else {
        (text, (size * room / width).max(1.6))
    }
}

fn label_room(shape: &Map<String, Value>, kind: &str) -> Option<f64> {
    match kind {
        "rect" => point(shape.get("size")).map(|s| s.0 - 2.0),
        "ellipse" => {
            let rx = match shape.get("radius")? {
                Value::Array(a) => a.first()?.as_f64()?,
                other => other.as_f64()?,
            };
            Some(rx * 2.0 * 0.8 - 1.0)
        }
        _ => None,
    }
}

/// Static geometry issue in a drawing's `shapes`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShapeIssue {
    pub code: &'static str,
    pub severity: &'static str,
    pub message: String,
}

/// Checks a drawing's `shapes` array for dangling anchor refs, out-of-bounds shapes, clipped labels, and overlapping text.
pub fn check_drawing_shapes(node: &Value) -> Vec<ShapeIssue> {
    let Some(shapes) = node["shapes"].as_array() else { return vec![] };
    let height = board_height(node) / SCALE;
    let bboxes = collect_bboxes(shapes);
    let mut issues = Vec::new();
    let mut text_boxes: Vec<(String, BBox)> = Vec::new();
    let mut ids = std::collections::HashSet::new();
    for (index, shape) in shapes.iter().enumerate() {
        let Some(obj) = shape.as_object() else { continue };
        let kind = obj.get("kind").and_then(Value::as_str).unwrap_or("");
        let key = shape_key(obj, index);
        if let Some(id) = obj.get("id").and_then(Value::as_str) && !ids.insert(id.trim()) {
            issues.push(ShapeIssue { code: "drawing-duplicate-id", severity: "error",
                message: format!("Drawing shape id \"{id}\" is repeated. Give each shape a unique id and update its anchors.") });
        }
        for field in ["from", "to", "at", "center"] {
            if let Some(bad) = dangling_ref_in(obj.get(field), &bboxes) {
                issues.push(ShapeIssue {
                    code: "drawing-dangling-ref",
                    severity: "error",
                    message: format!("Drawing shape \"{key}\" field \"{field}\" cannot resolve \"{bad}\". Check for missing ids or cycles. Use center/top/bottom/left/right/top-left/top-right/bottom-left/bottom-right."),
                });
            }
        }
        let Some(outline) = shape_outline(obj, kind, &bboxes) else { continue };
        let mut pts: Vec<Vec2> = outline.paths.iter().flatten().copied().collect();
        if pts.is_empty() && kind == "text" {
            if let Some(b) = shape_bbox(obj, kind, &bboxes) {
                pts.push((b.0, b.1));
                pts.push((b.2, b.3));
            }
        }
        if let Some((x0, y0, x1, y1)) = bbox_of_points(&pts) {
            if x0 < -0.5 || y0 < -0.5 || x1 > 100.5 || y1 > height + 0.5 {
                issues.push(ShapeIssue {
                    code: "drawing-out-of-bounds",
                    severity: "warning",
                    message: format!("Drawing shape \"{key}\" ({kind}) extends outside the 100x{height} canvas ([{x0:.1}, {y0:.1}] to [{x1:.1}, {y1:.1}]). Keep shapes inside [0, 100] x [0, {height}]."),
                });
            }
        }
        if kind == "text" {
            let text = obj.get("text").and_then(Value::as_str).unwrap_or("");
            if !text.trim().is_empty() {
                if let Some(b) = shape_bbox(obj, kind, &bboxes) {
                    text_boxes.push((text.to_string(), b));
                }
            }
        } else if let Some(label) = obj.get("label").and_then(Value::as_str).filter(|l| !l.trim().is_empty()) {
            let room = label_room(obj, kind);
            let (wrapped, fitted) = fit_label(label, num(obj.get("labelSize")).unwrap_or(2.6), room);
            let width = wrapped.split('\n').map(|r| text_width(r, fitted)).fold(0.0, f64::max);
            let height = fitted * (1.0 + 1.6 * wrapped.matches('\n').count() as f64);
            let (cx, mut cy) = outline.center;
            if matches!(kind, "line" | "arrow") { cy -= fitted * 1.3; }
            text_boxes.push((label.to_string(), (cx - width / 2.0, cy - height / 2.0, cx + width / 2.0, cy + height / 2.0)));
            if let Some(room) = room && let Some((_, top, _, bottom)) = shape_bbox(obj, kind, &bboxes) {
                if width > room + 0.5 || height > bottom - top + 0.5 {
                    issues.push(ShapeIssue {
                        code: "drawing-label-overflow",
                        severity: "warning",
                        message: format!("Drawing shape \"{key}\" label \"{label}\" needs {width:.1} × {height:.1} grid units. Enlarge the shape or shorten the label."),
                    });
                }
            }
        }
    }
    // A dense drawing can otherwise produce over 100,000 pairwise warnings.
    let mut overlaps = 0;
    for i in 0..text_boxes.len() {
        for j in (i + 1)..text_boxes.len() {
            let (ta, a) = &text_boxes[i];
            let (tb, b) = &text_boxes[j];
            let overlap_x = a.0.max(b.0) < a.2.min(b.2) - 0.5;
            let overlap_y = a.1.max(b.1) < a.3.min(b.3) - 0.5;
            if overlap_x && overlap_y {
                if overlaps == 20 {
                    issues.push(ShapeIssue { code: "drawing-label-overlap", severity: "warning", message: "More labels overlap. Showing the first 20 pairs.".into() });
                    return issues;
                }
                overlaps += 1;
                issues.push(ShapeIssue {
                    code: "drawing-label-overlap",
                    severity: "warning",
                    message: format!("Drawing text labels \"{ta}\" and \"{tb}\" overlap. Move one of them to avoid colliding text."),
                });
            }
        }
    }
    issues
}

fn xml_escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Instant pure-Rust SVG rendering of a drawing node on its shape grid.
pub fn render_drawing_svg(node: &Value) -> String {
    let board = board_height(node);
    let height = board / SCALE;
    let mut out = format!(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 {height}" width="800" height="{board}" style="background:#ffffff;font-family:sans-serif">"#);
    out.push_str(&format!(r##"<rect x="0" y="0" width="100" height="{height}" fill="#ffffff" stroke="#e5e7eb" stroke-width="0.3"/>"##));
    let shapes = node.get("shapes").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    let bboxes = collect_bboxes(shapes);
    for shape in shapes {
        let Some(obj) = shape.as_object() else { continue };
        let kind = obj.get("kind").and_then(Value::as_str).unwrap_or("");
        let Some(outline) = shape_outline(obj, kind, &bboxes) else { continue };
        let color = obj.get("color").and_then(Value::as_str).unwrap_or(DEFAULT_COLOR);
        let weight = num(obj.get("weight")).unwrap_or(DEFAULT_WEIGHT);
        let stroke_w = (weight * 0.16).max(0.2);
        let fill = obj.get("fill").and_then(Value::as_str).unwrap_or("none");
        let dash = if obj.get("dashed").and_then(Value::as_bool) == Some(true) { r#" stroke-dasharray="1.5,1""# } else { "" };
        match kind {
            "rect" => {
                if let (Some((x, y)), Some((w, h))) = (resolve_point(obj.get("at"), &bboxes), point(obj.get("size"))) {
                    let r = num(obj.get("radius")).unwrap_or(0.0);
                    out.push_str(&format!(r#"<rect x="{x:.2}" y="{y:.2}" width="{w:.2}" height="{h:.2}" rx="{r:.2}" fill="{}" stroke="{}" stroke-width="{stroke_w:.2}"{dash}/>"#, xml_escape(fill), xml_escape(color)));
                }
            }
            "ellipse" => {
                if let Some((cx, cy)) = resolve_point(obj.get("center"), &bboxes) {
                    let (rx, ry) = match obj.get("radius") {
                        Some(Value::Array(_)) => point(obj.get("radius")).unwrap_or((1.0, 1.0)),
                        Some(other) => {
                            let r = other.as_f64().unwrap_or(1.0);
                            (r, r)
                        }
                        None => (1.0, 1.0),
                    };
                    out.push_str(&format!(r#"<ellipse cx="{cx:.2}" cy="{cy:.2}" rx="{rx:.2}" ry="{ry:.2}" fill="{}" stroke="{}" stroke-width="{stroke_w:.2}"{dash}/>"#, xml_escape(fill), xml_escape(color)));
                }
            }
            "text" => {
                let text = obj.get("text").and_then(Value::as_str).unwrap_or("");
                let (x, y) = resolve_point(obj.get("at"), &bboxes).unwrap_or((0.0, 0.0));
                let size = num(obj.get("size")).unwrap_or(3.0);
                let anchor = match obj.get("align").and_then(Value::as_str).unwrap_or("left") {
                    "center" => "middle",
                    "right" => "end",
                    _ => "start",
                };
                for (i, row) in text.split('\n').enumerate() {
                    let baseline = y + size + i as f64 * size * 1.6;
                    out.push_str(&format!(r#"<text x="{x:.2}" y="{baseline:.2}" font-size="{size:.2}" text-anchor="{anchor}" fill="{}">{}</text>"#, xml_escape(color), xml_escape(row)));
                }
                continue;
            }
            _ => {
                for (pi, path) in outline.paths.iter().enumerate() {
                    if path.is_empty() {
                        continue;
                    }
                    let pts: String = path.iter().map(|(x, y)| format!("{x:.2},{y:.2}")).collect::<Vec<_>>().join(" ");
                    if outline.closed && pi == 0 {
                        out.push_str(&format!(r#"<polygon points="{pts}" fill="{}" stroke="{}" stroke-width="{stroke_w:.2}"{dash}/>"#, xml_escape(fill), xml_escape(color)));
                    } else {
                        out.push_str(&format!(r#"<polyline points="{pts}" fill="none" stroke="{}" stroke-width="{stroke_w:.2}"{}/>"#, xml_escape(color), if pi == 0 { dash } else { "" }));
                    }
                }
            }
        }
        if let Some(label) = obj.get("label").and_then(Value::as_str).filter(|l| !l.is_empty()) {
            let size = num(obj.get("labelSize")).unwrap_or(2.6);
            let (wrapped, fitted) = fit_label(label, size, label_room(obj, kind));
            let cy = if matches!(kind, "line" | "arrow") { outline.center.1 - fitted * 1.3 } else { outline.center.1 };
            let first = cy + fitted * (0.35 - wrapped.matches('\n').count() as f64 * 0.8);
            for (i, row) in wrapped.split('\n').enumerate() {
                let ly = first + i as f64 * fitted * 1.6;
                out.push_str(&format!(r#"<text x="{:.2}" y="{ly:.2}" font-size="{fitted:.2}" text-anchor="middle" fill="{}">{}</text>"#, outline.center.0, xml_escape(color), xml_escape(row)));
            }
        }
    }
    // Include freehand strokes not generated from shapes.
    if let Some(strokes) = node.get("strokes").and_then(Value::as_array) {
        for stroke in strokes.iter().filter(|s| !is_shape_stroke(s)) {
            let Some(pts_arr) = stroke.get("points").and_then(Value::as_array) else { continue };
            let pts: String = pts_arr
                .iter()
                .filter_map(|p| {
                    let a = p.as_array()?;
                    Some(format!("{:.2},{:.2}", a.first()?.as_f64()? / SCALE, a.get(1)?.as_f64()? / SCALE))
                })
                .collect::<Vec<_>>()
                .join(" ");
            if !pts.is_empty() {
                let color = stroke.get("color").and_then(Value::as_str).unwrap_or(DEFAULT_COLOR);
                out.push_str(&format!(r#"<polyline points="{pts}" fill="none" stroke="{}" stroke-width="0.4"/>"#, xml_escape(color)));
            }
        }
    }
    out.push_str("</svg>");
    out
}

/// Compile shapes into strokes. Ids are half-integers so they never collide with integer ids.
pub fn compile_drawing_shapes(shapes: &[Value]) -> Vec<Value> {
    let bboxes = collect_bboxes(shapes);
    let mut strokes: Vec<Value> = Vec::new();
    let mut push = |key: &str, color: &str, size: f64, pen: &str, path: &[Vec2]| {
        if path.is_empty() {
            return;
        }
        let id = strokes.len() as f64 + 0.5;
        strokes.push(json!({
            "id": id, "pen": pen, "color": color, "size": size, "opacity": 1, "points": to_board(path),
            "shape": { "simulatePressure": false, "taper": 0 }, "shapeId": key
        }));
    };
    for (index, shape) in shapes.iter().enumerate() {
        let Some(shape) = shape.as_object() else { continue };
        let kind = shape.get("kind").and_then(Value::as_str).unwrap_or("");
        let Some(outline) = shape_outline(shape, kind, &bboxes) else { continue };
        let key = shape_key(shape, index);
        let color = shape.get("color").and_then(Value::as_str).unwrap_or(DEFAULT_COLOR);
        let weight = num(shape.get("weight")).unwrap_or(DEFAULT_WEIGHT);
        let size = weight * 0.8;
        if let (Some(fill), Some(area)) = (shape.get("fill").and_then(Value::as_str), &outline.area) {
            let spacing = 1.5;
            let scaled: Vec<Vec2> = area.iter().map(|&(x, y)| (x * SCALE, y * SCALE)).collect();
            for line in scanline_fill(&scaled, spacing * SCALE) {
                let back: Vec<Vec2> = line.iter().map(|&(x, y)| (x / SCALE, y / SCALE)).collect();
                push(&key, fill, spacing * SCALE * 1.25, "fineliner", &back);
            }
        }
        let dashed = shape.get("dashed").and_then(Value::as_bool) == Some(true);
        for (path_index, path) in outline.paths.iter().enumerate() {
            let scaled: Vec<Vec2> = path.iter().map(|&(x, y)| (x * SCALE, y * SCALE)).collect();
            let sampled = sample_path(&scaled, outline.closed && path_index == 0);
            let pieces = if dashed && path_index == 0 { dashes(&sampled, size) } else { vec![sampled] };
            for piece in pieces {
                let back: Vec<Vec2> = piece.iter().map(|&(x, y)| (x / SCALE, y / SCALE)).collect();
                push(&key, color, size, "fineliner", &back);
            }
        }
        let is_text = kind == "text";
        let text_size = if is_text { num(shape.get("size")).unwrap_or(3.0) } else { num(shape.get("labelSize")).unwrap_or(2.6) };
        let text_weight = (text_size * 0.55).min(size).max(0.9);
        let lettering: Vec<Vec<Vec2>> = if is_text {
            let text = shape.get("text").and_then(Value::as_str).unwrap_or("");
            let at = resolve_point(shape.get("at"), &bboxes).unwrap_or((0.0, 0.0));
            multiline_text(text, at.0, at.1, text_size, shape.get("align").and_then(Value::as_str).unwrap_or("left"), true)
        } else if let Some(label) = shape.get("label").and_then(Value::as_str).filter(|l| !l.is_empty()) {
            if kind == "line" || kind == "arrow" {
                multiline_text(label, outline.center.0, outline.center.1 - text_size * 1.3, text_size, "center", false)
            } else {
                let (text, fitted) = fit_label(label, text_size, label_room(shape, kind));
                multiline_text(&text, outline.center.0, outline.center.1, fitted, "center", false)
            }
        } else {
            vec![]
        };
        for path in lettering {
            let scaled: Vec<Vec2> = path.iter().map(|&(x, y)| (x * SCALE, y * SCALE)).collect();
            let sampled = sample_path(&scaled, false);
            let back: Vec<Vec2> = sampled.iter().map(|&(x, y)| (x / SCALE, y / SCALE)).collect();
            push(&key, color, text_weight, "fineliner", &back);
        }
    }
    strokes
}

/// `document_compile_drawing_shapes`: `{ shapes }` to compiled stroke array.
pub fn compile_drawing_shapes_request(request: &Value) -> Value {
    let shapes = request.get("shapes").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    Value::Array(compile_drawing_shapes(shapes))
}

/// The drawing node with its shape strokes rebuilt from `shapes`; hand-drawn strokes stay on top.
/// Nodes without a shapes array pass through unchanged.
pub fn with_compiled_shapes(node: &mut Value) {
    let Some(map) = node.as_object_mut() else { return };
    if map.get("type").and_then(Value::as_str) != Some("drawing") {
        return;
    }
    let Some(shapes) = map.get("shapes").and_then(Value::as_array).cloned() else { return };
    let mut strokes = compile_drawing_shapes(&shapes);
    if let Some(hand) = map.get("strokes").and_then(Value::as_array) {
        strokes.extend(hand.iter().filter(|s| !is_shape_stroke(s)).cloned());
    }
    map.insert("strokes".into(), Value::Array(strokes));
}

/// Compile every drawing at any depth under `node` (a drawing inside a column, callout, ...).
pub fn compile_nested_drawings(node: &mut Value) {
    if node.get("type").and_then(Value::as_str) == Some("drawing") {
        with_compiled_shapes(node);
        return;
    }
    if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) {
        for child in children {
            compile_nested_drawings(child);
        }
    }
}

/// Documents written before shapes were compiled hold drawings with shapes and no strokes; rebuild
/// those (and only those) in a document value's top-level content and everything nested in it.
pub fn compile_missing_drawings(document: &mut Value) {
    fn walk(node: &mut Value) {
        if node.get("type").and_then(Value::as_str) == Some("drawing") {
            let has_shapes = node.get("shapes").and_then(Value::as_array).is_some_and(|s| !s.is_empty());
            let compiled = node.get("strokes").and_then(Value::as_array).is_some_and(|s| s.iter().any(is_shape_stroke));
            if has_shapes && !compiled {
                with_compiled_shapes(node);
            }
            return;
        }
        if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) {
            children.iter_mut().for_each(walk);
        }
    }
    if let Some(content) = document.get_mut("content").and_then(Value::as_array_mut) {
        content.iter_mut().for_each(walk);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rect_with_label_compiles() {
        let mut node = json!({"type":"drawing","strokes":[],"shapes":[
            {"kind":"rect","at":[8,25],"size":[24,14],"radius":2,"label":"Client","fill":"#bfdbfe"},
            {"kind":"arrow","from":[32,32],"to":[68,32],"dashed":true,"label":"HTTPS"},
            {"kind":"curve","points":[[1,1],[5,9],[9,3]],"closed":true},
            {"kind":"text","at":[5,5],"text":"Hello, world"}
        ]});
        with_compiled_shapes(&mut node);
        let strokes = node["strokes"].as_array().unwrap();
        assert!(strokes.len() > 20);
        assert!(strokes.iter().all(is_shape_stroke));
        assert_eq!(strokes[0]["id"], json!(0.5));
    }

    #[test]
    fn hand_strokes_stay_after_shapes() {
        let mut node = json!({"type":"drawing","strokes":[{"id":1,"points":[[1,1,0.5]]}],"shapes":[{"kind":"line","from":[0,0],"to":[10,10]}]});
        with_compiled_shapes(&mut node);
        let strokes = node["strokes"].as_array().unwrap();
        assert!(!is_shape_stroke(strokes.last().unwrap()));
    }

    #[test]
    fn anchors_compile_and_render_svg() {
        let mut node = json!({"type":"drawing","strokes":[],"shapes":[
            {"kind":"rect","id":"a","at":[10,20],"size":[20,10],"label":"Client"},
            {"kind":"rect","id":"b","at":[60,20],"size":[20,10],"label":"Server"},
            {"kind":"arrow","from":"a.right","to":"b.left","label":"HTTPS"}
        ]});
        assert!(check_drawing_shapes(&node).is_empty());
        with_compiled_shapes(&mut node);
        let strokes = node["strokes"].as_array().unwrap();
        assert!(strokes.iter().any(|s| s["shapeId"] == "shape-3"));
        let svg = render_drawing_svg(&node);
        assert!(svg.starts_with("<svg") && svg.contains("HTTPS") && svg.contains(r#"x="10.00""#));
    }

    #[test]
    fn anchor_chains_resolve_in_any_order_and_cycles_stop() {
        let node = json!({"shapes":[
            {"kind":"arrow","from":"a.right","to":"b.left"},
            {"kind":"ellipse","id":"b","center":{"ref":"a","anchor":"right","dx":30},"radius":5},
            {"kind":"rect","id":"a","at":[10,10],"size":[20,10],"label":"One\nTwo"},
            {"kind":"text","at":"a.center","text":"overlap"},
            {"kind":"text","at":"loop","id":"loop","text":"hidden"}
        ]});
        let svg = render_drawing_svg(&node);
        assert!(svg.contains("30.00,15.00 55.00,15.00") && !svg.contains("hidden"));
        assert!(svg.contains(">One</text>") && svg.contains(">Two</text>"));
        let issues = check_drawing_shapes(&node);
        assert_eq!(issues.iter().filter(|i| i.code == "drawing-dangling-ref").count(), 1);
        assert!(issues.iter().any(|i| i.code == "drawing-label-overlap"));
    }

    #[test]
    fn geometry_checks_flag_dangling_oob_and_overlap() {
        let shapes = json!([
            {"kind":"rect","id":"a","at":[95,10],"size":[20,10],"label":"Very long overflowing label"},
            {"kind":"arrow","from":"a.right","to":"missing.left"},
            {"kind":"text","at":[10,10],"text":"Hello"},
            {"kind":"text","at":[11,10],"text":"World"}
        ]);
        let codes: Vec<&str> = check_drawing_shapes(&json!({"shapes":shapes})).iter().map(|i| i.code).collect();
        assert!(codes.contains(&"drawing-dangling-ref"), "{codes:?}");
        assert!(codes.contains(&"drawing-out-of-bounds"), "{codes:?}");
        assert!(codes.contains(&"drawing-label-overflow"), "{codes:?}");
        assert!(codes.contains(&"drawing-label-overlap"), "{codes:?}");
    }
}

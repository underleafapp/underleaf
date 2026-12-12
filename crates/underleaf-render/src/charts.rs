//! Bar, line, area, scatter, pie and donut charts as SVG in the document's look: the same drawing as
//! `packages/document-export/src/chart-svg.ts`, checked against its output (`tests/charts.json`).

use serde_json::{Map, Value};

use crate::color::normalize_color;
use crate::jsnum::{group_integer, js_num, n, number_of, round, slice_units, utf16_len};

pub const WIDTH: f64 = 640.0;
pub const HEIGHT: f64 = 380.0;
const PAD: f64 = 10.0;
pub const CHART_TYPES: [&str; 9] = ["bar", "horizontalBar", "stackedBar", "stackedHorizontalBar", "line", "area", "scatter", "pie", "donut"];
pub const DEFAULT_PALETTE: [&str; 8] = ["#4f5bd5", "#14a38b", "#e8a23a", "#e0566f", "#8f6bd8", "#3ea5d4", "#8aaa3a", "#64748b"];

/// The colors a chart draws with.
#[derive(Clone)]
pub struct ChartTheme {
    pub ink: String,
    pub muted: String,
    pub grid: String,
    pub axis: String,
    pub surface: String,
    pub palette: Vec<String>,
    pub radius: f64,
}

impl Default for ChartTheme {
    fn default() -> Self {
        ChartTheme { ink: "#1f2937".into(), muted: "#6b7280".into(), grid: "#e5e7eb".into(), axis: "#9ca3af".into(), surface: "#ffffff".into(), palette: DEFAULT_PALETTE.iter().map(|s| s.to_string()).collect(), radius: 5.0 }
    }
}

pub struct Rendered {
    pub svg: String,
    pub description: String,
}

pub fn escape_xml(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for c in value.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            '\u{0}'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}' => {}
            c => out.push(c),
        }
    }
    out
}

fn trim(value: f64) -> String {
    js_num(round(value * 100.0) / 100.0)
}

/// Short tick labels: 1200 → 1,200; 25000 → 25k; 0.125 → 0.13.
pub fn format_number(value: f64) -> String {
    let abs = value.abs();
    if abs >= 1e9 {
        return format!("{}B", trim(value / 1e9));
    }
    if abs >= 1e6 {
        return format!("{}M", trim(value / 1e6));
    }
    if abs >= 1e4 {
        return format!("{}k", trim(value / 1e3));
    }
    if value.fract() == 0.0 {
        return group_integer(value);
    }
    trim(value)
}

pub struct Scale {
    pub min: f64,
    pub max: f64,
    pub ticks: Vec<f64>,
}

pub fn nice_scale(minimum: f64, maximum: f64, include_zero: bool, target_ticks: f64) -> Scale {
    let mut low = if include_zero { minimum.min(0.0) } else { minimum };
    let mut high = if include_zero { maximum.max(0.0) } else { maximum };
    if !low.is_finite() || !high.is_finite() {
        low = 0.0;
        high = 1.0;
    }
    if low == high {
        high = low + if low == 0.0 { 1.0 } else { low.abs() * 0.5 };
        if !include_zero {
            low -= high - low;
        }
    }
    let rough = (high - low) / target_ticks.max(1.0);
    let magnitude = 10f64.powf(rough.log10().floor());
    let residual = rough / magnitude;
    let step = (if residual > 5.0 { 10.0 } else if residual > 2.0 { 5.0 } else if residual > 1.0 { 2.0 } else { 1.0 }) * magnitude;
    let min = (low / step).floor() * step;
    let max = (high / step).ceil() * step;
    let mut ticks = vec![];
    let mut tick = min;
    while tick <= max + step / 2.0 && ticks.len() < 50 {
        ticks.push(round(tick / step) * step);
        tick += step;
    }
    Scale { min, max, ticks }
}

fn smooth_path(points: &[(f64, f64)]) -> String {
    if points.len() < 3 {
        return points.iter().enumerate().map(|(i, (px, py))| format!("{}{} {}", if i > 0 { "L" } else { "M" }, n(*px), n(*py))).collect::<Vec<_>>().join(" ");
    }
    let dx: Vec<f64> = (1..points.len()).map(|i| points[i].0 - points[i - 1].0).collect();
    let slope: Vec<f64> = (1..points.len()).map(|i| if dx[i - 1] == 0.0 { 0.0 } else { (points[i].1 - points[i - 1].1) / dx[i - 1] }).collect();
    let last = points.len() - 1;
    let mut tangent: Vec<f64> = (0..points.len())
        .map(|i| if i == 0 { slope[0] } else if i == last { slope[i - 1] } else if slope[i - 1] * slope[i] <= 0.0 { 0.0 } else { (slope[i - 1] + slope[i]) / 2.0 })
        .collect();
    for i in 0..slope.len() {
        if slope[i] == 0.0 {
            tangent[i] = 0.0;
            tangent[i + 1] = 0.0;
            continue;
        }
        let a = tangent[i] / slope[i];
        let b = tangent[i + 1] / slope[i];
        let h = a.hypot(b);
        if h > 3.0 {
            tangent[i] = (3.0 * a / h) * slope[i];
            tangent[i + 1] = (3.0 * b / h) * slope[i];
        }
    }
    let mut d = format!("M{} {}", n(points[0].0), n(points[0].1));
    for i in 0..points.len() - 1 {
        let (x0, y0) = points[i];
        let (x1, y1) = points[i + 1];
        let step = (x1 - x0) / 3.0;
        d += &format!(" C{} {} {} {} {} {}", n(x0 + step), n(y0 + tangent[i] * step), n(x1 - step), n(y1 - tangent[i + 1] * step), n(x1), n(y1));
    }
    d
}

pub(crate) fn hash_i32(value: &str) -> i32 {
    let mut h: i32 = 5381;
    for u in value.encode_utf16() {
        h = h.wrapping_shl(5).wrapping_add(h).wrapping_add(i32::from(u));
    }
    h
}

fn hash_id(value: &str) -> String {
    to_base36(hash_i32(value) as u32)
}

fn to_base36(mut v: u32) -> String {
    if v == 0 {
        return "0".into();
    }
    let mut out = vec![];
    while v > 0 {
        out.push(std::char::from_digit(v % 36, 36).unwrap());
        v /= 36;
    }
    out.iter().rev().collect()
}

#[derive(Default, Clone, Copy)]
pub(crate) struct Text<'a> {
    pub size: Option<f64>,
    pub anchor: Option<&'a str>,
    pub fill: Option<&'a str>,
    pub weight: Option<&'a str>,
    pub rotate: Option<f64>,
}

pub(crate) struct Svg<'a> {
    pub parts: Vec<String>,
    pub defs: Vec<String>,
    pub font: String,
    pub t: &'a ChartTheme,
}

impl Svg<'_> {
    fn rect(&mut self, x: f64, y: f64, w: f64, h: f64, fill: &str, radius: f64) {
        if w <= 0.0 || h <= 0.0 {
            return;
        }
        self.parts.push(format!("<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" rx=\"{}\" fill=\"{fill}\"/>", n(x), n(y), n(w), n(h), n(radius)));
    }

    pub(crate) fn line(&mut self, x1: f64, y1: f64, x2: f64, y2: f64, stroke: &str, width: f64) {
        self.parts.push(format!("<line x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\" stroke=\"{stroke}\" stroke-width=\"{}\"/>", n(x1), n(y1), n(x2), n(y2), n(width)));
    }

    fn bar(&mut self, x: f64, y: f64, w: f64, h: f64, fill: &str, radius: f64, end: &str) {
        if w <= 0.0 || h <= 0.0 {
            return;
        }
        let r = 0f64.max(radius.min(w / 2.0).min(h / 2.0));
        if r == 0.0 || end == "none" {
            self.rect(x, y, w, h, fill, r);
            return;
        }
        let (x2, y2) = (x + w, y + h);
        let d = match end {
            "top" => format!("M{} {} V{} Q{} {} {} {} H{} Q{} {} {} {} V{} Z", n(x), n(y2), n(y + r), n(x), n(y), n(x + r), n(y), n(x2 - r), n(x2), n(y), n(x2), n(y + r), n(y2)),
            "bottom" => format!("M{} {} V{} Q{} {} {} {} H{} Q{} {} {} {} V{} Z", n(x), n(y), n(y2 - r), n(x), n(y2), n(x + r), n(y2), n(x2 - r), n(x2), n(y2), n(x2), n(y2 - r), n(y)),
            "right" => format!("M{} {} H{} Q{} {} {} {} V{} Q{} {} {} {} H{} Z", n(x), n(y), n(x2 - r), n(x2), n(y), n(x2), n(y + r), n(y2 - r), n(x2), n(y2), n(x2 - r), n(y2), n(x)),
            _ => format!("M{} {} H{} Q{} {} {} {} V{} Q{} {} {} {} H{} Z", n(x2), n(y), n(x + r), n(x), n(y), n(x), n(y + r), n(y2 - r), n(x), n(y2), n(x + r), n(y2), n(x2)),
        };
        self.path(&d, &format!("fill=\"{fill}\""));
    }

    fn path(&mut self, d: &str, attributes: &str) {
        self.parts.push(format!("<path d=\"{d}\" {attributes}/>"));
    }

    fn circle(&mut self, cx: f64, cy: f64, r: f64, fill: &str, stroke: &str, stroke_width: f64) {
        self.parts.push(format!("<circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"{fill}\" stroke=\"{stroke}\" stroke-width=\"{}\"/>", n(cx), n(cy), n(r), js_num(stroke_width)));
    }

    fn dot(&mut self, cx: f64, cy: f64, r: f64, fill: &str) {
        self.circle(cx, cy, r, fill, "none", 1.5);
    }

    pub(crate) fn text(&mut self, x: f64, y: f64, value: &str, o: Text) {
        let size = o.size.unwrap_or(11.0);
        let transform = match o.rotate {
            Some(r) if r != 0.0 => format!(" transform=\"rotate({} {} {})\"", js_num(r), n(x), n(y)),
            _ => String::new(),
        };
        let weight = o.weight.map(|w| format!(" font-weight=\"{w}\"")).unwrap_or_default();
        self.parts.push(format!(
            "<text x=\"{}\" y=\"{}\" font-family=\"{}\" font-size=\"{}\" fill=\"{}\" text-anchor=\"{}\"{weight}{transform}>{}</text>",
            n(x),
            n(y),
            escape_xml(&self.font),
            js_num(size),
            o.fill.unwrap_or(&self.t.muted),
            o.anchor.unwrap_or("start"),
            escape_xml(value)
        ));
    }
}

pub(crate) fn truncate(label: &str, max: f64) -> String {
    let len = utf16_len(label);
    if len as f64 > max { format!("{}…", slice_units(label, 1f64.max(max - 1.0) as usize)) } else { label.to_string() }
}

pub struct Dataset {
    label: String,
    data: Vec<f64>,
    color: Option<String>,
    points: Vec<(f64, f64)>,
    /// The record's own `colors` (pie slices).
    slice_colors: Option<Vec<Value>>,
}

pub struct Model {
    title: String,
    chart_type: String,
    labels: Vec<String>,
    datasets: Vec<Dataset>,
    x_axis_label: String,
    y_axis_label: String,
    show_values: bool,
    show_legend: bool,
    show_grid: bool,
    begin_at_zero: bool,
    bar_radius: f64,
}

fn string_of(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Number(x) => js_num(x.as_f64().unwrap_or(f64::NAN)),
        Value::Bool(b) => b.to_string(),
        other => other.to_string(),
    }
}

fn read_points(value: Option<&Value>) -> Vec<(f64, f64)> {
    let Some(items) = value.and_then(Value::as_array) else { return vec![] };
    let mut points = vec![];
    for entry in items {
        let (a, b) = match entry {
            Value::Array(pair) => (number_of(pair.first()), number_of(pair.get(1))),
            Value::Object(o) => (number_of(o.get("x")), number_of(o.get("y"))),
            _ => continue,
        };
        if a.is_finite() && b.is_finite() {
            points.push((a, b));
        }
    }
    points
}

fn flag(value: Option<&Value>, fallback: bool) -> bool {
    value.and_then(Value::as_bool).unwrap_or(fallback)
}

fn first_present<'a>(map: &'a Map<String, Value>, keys: &[&str]) -> Option<&'a Value> {
    keys.iter().find_map(|k| map.get(*k).filter(|v| !v.is_null()))
}

fn normalize(element: &Map<String, Value>) -> Model {
    let labels: Vec<String> = element.get("labels").and_then(Value::as_array).map(|a| a.iter().map(string_of).collect()).unwrap_or_default();
    let empty = Map::new();
    let mut datasets: Vec<Dataset> = element
        .get("datasets")
        .and_then(Value::as_array)
        .map(|a| a.as_slice())
        .unwrap_or(&[])
        .iter()
        .map(|value| {
            let record = value.as_object().unwrap_or(&empty);
            let raw = record.get("data").and_then(Value::as_array);
            let color = normalize_color(record.get("color").and_then(Value::as_str));
            let data = (0..labels.len())
                .map(|i| {
                    let v = match raw.and_then(|r| r.get(i)) {
                        None | Some(Value::Null) => 0.0,
                        other => number_of(other),
                    };
                    if v.is_finite() { v } else { 0.0 }
                })
                .collect();
            Dataset {
                label: record.get("label").and_then(Value::as_str).unwrap_or("Series").to_string(),
                data,
                color,
                points: read_points(record.get("points")),
                slice_colors: record.get("colors").and_then(Value::as_array).cloned(),
            }
        })
        .collect();
    let chart_type = match element.get("chartType").and_then(Value::as_str) {
        Some(t) if CHART_TYPES.contains(&t) => t.to_string(),
        _ => "bar".to_string(),
    };
    if chart_type == "scatter" {
        for d in &mut datasets {
            if d.points.is_empty() {
                d.points = d.data.iter().enumerate().map(|(i, v)| {
                    let x = number_of(labels.get(i).map(|l| Value::String(l.clone())).as_ref());
                    (if x.is_nan() || x == 0.0 { (i + 1) as f64 } else { x }, *v)
                }).collect();
            }
        }
    }
    let pie = chart_type == "pie" || chart_type == "donut";
    let bar_radius = match first_present(element, &["barRadius", "barRoundness"]).and_then(Value::as_f64) {
        Some(r) if r.is_finite() => r.min(20.0).max(0.0),
        _ => 2.0,
    };
    let show_values = flag(first_present(element, &["showValues", "showValueLabels"]), pie);
    let show_legend = flag(element.get("showLegend"), datasets.len() > 1);
    Model {
        title: element.get("title").and_then(Value::as_str).unwrap_or("").into(),
        chart_type,
        labels,
        datasets,
        x_axis_label: element.get("xAxisLabel").and_then(Value::as_str).unwrap_or("").into(),
        y_axis_label: element.get("yAxisLabel").and_then(Value::as_str).unwrap_or("").into(),
        show_values,
        show_legend,
        show_grid: flag(element.get("showGrid"), true),
        begin_at_zero: flag(element.get("beginAtZero"), false),
        bar_radius,
    }
}

pub(crate) fn chart_color(color: Option<&str>, index: usize, palette: &[String]) -> String {
    normalize_color(color).unwrap_or_else(|| palette[index % palette.len()].clone())
}

#[derive(Clone, Copy)]
struct Frame {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

fn plot_frame(model: &Model, legend_rows: f64, horizontal: bool, longest: f64) -> Frame {
    let top = (if model.title.is_empty() { 22.0 } else { 52.0 }) + legend_rows * 20.0 + 6.0;
    let y_room = if model.y_axis_label.is_empty() { 0.0 } else { 18.0 };
    let left = PAD + (if horizontal { 140f64.min(12.0 + longest * 5.8) } else { 34.0 }) + y_room;
    let right = WIDTH - PAD - 6.0;
    let bar = matches!(model.chart_type.as_str(), "bar" | "stackedBar");
    let slant = if bar && !horizontal && labels_collide(&model.labels, right - left) { SLANT_ROOM } else { 0.0 };
    let bottom = HEIGHT - PAD - 22.0 - slant - if model.x_axis_label.is_empty() { 0.0 } else { 18.0 };
    Frame { left, top, right, bottom }
}

struct Entry {
    label: String,
    color: String,
}

fn draw_legend(svg: &mut Svg, entries: &[Entry], top: f64) {
    if entries.is_empty() {
        return;
    }
    let mut rows: Vec<Vec<(String, String, f64)>> = vec![vec![]];
    let mut row_width = 0.0;
    for entry in entries {
        let label = truncate(&entry.label, 28.0);
        let width = 14.0 + utf16_len(&label) as f64 * 5.8 + 16.0;
        if row_width + width > WIDTH - PAD * 2.0 && !rows.last().unwrap().is_empty() {
            rows.push(vec![]);
            row_width = 0.0;
        }
        rows.last_mut().unwrap().push((label, entry.color.clone(), width));
        row_width += width;
    }
    for (index, row) in rows.iter().enumerate() {
        let mut x = PAD;
        let y = top + index as f64 * 20.0;
        for (label, color, width) in row {
            svg.dot(x + 3.5, y - 3.5, 3.5, color);
            svg.text(x + 11.0, y, label, Text { size: Some(10.5), ..Default::default() });
            x += width;
        }
    }
}

fn legend_row_count(entries: usize, labels: &[String]) -> f64 {
    if entries == 0 {
        return 0.0;
    }
    let mut rows = 1.0;
    let mut width = 0.0;
    for label in labels {
        let w = 14.0 + (utf16_len(label).min(28)) as f64 * 5.8 + 16.0;
        if width + w > WIDTH - PAD * 2.0 && width > 0.0 {
            rows += 1.0;
            width = 0.0;
        }
        width += w;
    }
    rows
}

fn axis_titles(svg: &mut Svg, model: &Model, frame: Frame) {
    if !model.x_axis_label.is_empty() {
        svg.text((frame.left + frame.right) / 2.0, HEIGHT - PAD, &truncate(&model.x_axis_label, 80.0), Text { size: Some(10.5), anchor: Some("middle"), ..Default::default() });
    }
    if !model.y_axis_label.is_empty() {
        svg.text(PAD + 8.0, (frame.top + frame.bottom) / 2.0, &truncate(&model.y_axis_label, 50.0), Text { size: Some(10.5), anchor: Some("middle"), rotate: Some(-90.0), ..Default::default() });
    }
}

fn value_axis(svg: &mut Svg, scale: &Scale, frame: Frame, horizontal: bool, show_grid: bool) -> Box<dyn Fn(f64) -> f64> {
    let span = if scale.max - scale.min == 0.0 { 1.0 } else { scale.max - scale.min };
    let (smin, f) = (scale.min, frame);
    if horizontal {
        let x = move |v: f64| f.left + ((v - smin) / span) * (f.right - f.left);
        for tick in &scale.ticks {
            if show_grid {
                let g = svg.t.grid.clone();
                svg.line(x(*tick), frame.top, x(*tick), frame.bottom, &g, 0.75);
            }
            svg.text(x(*tick), frame.bottom + 16.0, &format_number(*tick), Text { size: Some(10.0), anchor: Some("middle"), ..Default::default() });
        }
        return Box::new(x);
    }
    let y = move |v: f64| f.bottom - ((v - smin) / span) * (f.bottom - f.top);
    for tick in &scale.ticks {
        if show_grid {
            let g = svg.t.grid.clone();
            svg.line(frame.left, y(*tick), frame.right, y(*tick), &g, 0.75);
        }
        svg.text(frame.left - 8.0, y(*tick) + 3.5, &format_number(*tick), Text { size: Some(10.0), anchor: Some("end"), ..Default::default() });
    }
    Box::new(y)
}

/// Room under a bar chart for category names written on a slant.
const SLANT_ROOM: f64 = 52.0;

/// Many names too long for their own bar would all be cut to a few letters.
fn labels_collide(labels: &[String], width: f64) -> bool {
    let fits = 3f64.max((width / labels.len() as f64 / 6.0).floor());
    labels.len() >= 8 && labels.iter().any(|l| utf16_len(l) as f64 > fits)
}

fn category_labels(svg: &mut Svg, labels: &[String], frame: Frame, horizontal: bool) {
    let count = labels.len() as f64;
    if horizontal {
        let band = (frame.bottom - frame.top) / count;
        let max = 4f64.max(((frame.left - 12.0) / 6.2).floor());
        for (index, label) in labels.iter().enumerate() {
            svg.text(frame.left - 8.0, frame.top + band * (index as f64 + 0.5) + 3.5, &truncate(label, max), Text { size: Some(10.5), anchor: Some("end"), ..Default::default() });
        }
        return;
    }
    let band = (frame.right - frame.left) / count;
    if labels_collide(labels, frame.right - frame.left) && count <= 24.0 {
        for (index, label) in labels.iter().enumerate() {
            let x = frame.left + band * (index as f64 + 0.5) + 4.0;
            svg.text(x, frame.bottom + 14.0, &truncate(label, 16.0), Text { size: Some(10.0), anchor: Some("end"), rotate: Some(-35.0), ..Default::default() });
        }
        return;
    }
    let max = 3f64.max((band / 6.0).floor());
    let step = 1f64.max((count / 24.0).ceil()) as usize;
    for (index, label) in labels.iter().enumerate() {
        if index % step != 0 {
            continue;
        }
        svg.text(frame.left + band * (index as f64 + 0.5), frame.bottom + 17.0, &truncate(label, max), Text { size: Some(10.5), anchor: Some("middle"), ..Default::default() });
    }
}

fn last_where(datasets: &[Dataset], index: usize, positive: bool) -> isize {
    for i in (0..datasets.len()).rev() {
        let v = datasets[i].data.get(index).copied().unwrap_or(0.0);
        if (positive && v > 0.0) || (!positive && v < 0.0) {
            return i as isize;
        }
    }
    -1
}

fn bar_chart(svg: &mut Svg, model: &Model, frame: Frame, colors: &[String], horizontal: bool, stacked: bool, explicit_radius: Option<f64>) {
    let datasets = &model.datasets;
    let (mut minimum, mut maximum) = (0f64, 0f64);
    if stacked {
        for index in 0..model.labels.len() {
            let (mut positive, mut negative) = (0.0, 0.0);
            for d in datasets {
                let v = d.data.get(index).copied().unwrap_or(0.0);
                if v >= 0.0 { positive += v } else { negative += v }
            }
            maximum = maximum.max(positive);
            minimum = minimum.min(negative);
        }
    } else {
        for d in datasets {
            for v in &d.data {
                maximum = maximum.max(*v);
                minimum = minimum.min(*v);
            }
        }
    }
    let scale = nice_scale(minimum, maximum, true, 5.0);
    let position = value_axis(svg, &scale, frame, horizontal, model.show_grid);
    let zero = position(0.0);
    let length = if horizontal { frame.bottom - frame.top } else { frame.right - frame.left };
    let count = datasets.len() as f64;
    let band = length / model.labels.len() as f64;
    let inner = (band * if count > 1.0 && !stacked { 0.7 } else { 0.5 }).min(52.0 * if stacked { 1.0 } else { count });
    let gap = if stacked || count < 2.0 { 0.0 } else { 3f64.min(inner * 0.04) };
    let slot = if stacked { inner } else { (inner - gap * (count - 1.0)) / count };
    let corner_scale = svg.t.radius / ChartTheme::default().radius;
    let radius = explicit_radius.unwrap_or(3.0 * corner_scale).min(slot / 2.0);
    let seam = if stacked && count > 1.0 { 1.0 } else { 0.0 };
    for index in 0..model.labels.len() {
        let band_start = (if horizontal { frame.top } else { frame.left }) + band * index as f64 + (band - inner) / 2.0;
        let (mut positive, mut negative) = (0.0, 0.0);
        for (series, dataset) in datasets.iter().enumerate() {
            let value = dataset.data.get(index).copied().unwrap_or(0.0);
            let base = if stacked { if value >= 0.0 { positive } else { negative } } else { 0.0 };
            let end = base + value;
            if stacked {
                if value >= 0.0 { positive = end } else { negative = end }
            }
            let direction = if horizontal { if value >= 0.0 { 1.0 } else { -1.0 } } else if value >= 0.0 { -1.0 } else { 1.0 };
            let a = position(base) + if base != 0.0 { direction * seam } else { 0.0 };
            let b = position(end);
            let offset = if stacked { 0.0 } else { series as f64 * (slot + gap) };
            let thickness = slot;
            let outer = !stacked || (series as isize == last_where(datasets, index, value >= 0.0));
            let color = &colors[series];
            if horizontal {
                svg.bar(a.min(b), band_start + offset, (b - a).abs(), thickness, color, radius, if !outer { "none" } else if value >= 0.0 { "right" } else { "left" });
            } else {
                svg.bar(band_start + offset, a.min(b), thickness, (b - a).abs(), color, radius, if !outer { "none" } else if value >= 0.0 { "top" } else { "bottom" });
            }
            if model.show_values && value != 0.0 {
                let ink = svg.t.ink.clone();
                if horizontal {
                    svg.text(a.max(b) + 5.0, band_start + offset + thickness / 2.0 + 3.5, &format_number(value), Text { size: Some(10.0), fill: Some(&ink), weight: Some("500"), ..Default::default() });
                } else {
                    svg.text(band_start + offset + thickness / 2.0, if value >= 0.0 { a.min(b) - 5.0 } else { a.max(b) + 12.0 }, &format_number(value), Text { size: Some(10.0), anchor: Some("middle"), fill: Some(&ink), weight: Some("500"), ..Default::default() });
                }
            }
        }
    }
    let axis = svg.t.axis.clone();
    if horizontal {
        svg.line(zero, frame.top, zero, frame.bottom, &axis, 1.0);
    } else {
        svg.line(frame.left, zero, frame.right, zero, &axis, 1.0);
    }
    category_labels(svg, &model.labels, frame, horizontal);
}

fn line_chart(svg: &mut Svg, model: &Model, frame: Frame, colors: &[String], area: bool) {
    let values: Vec<f64> = model.datasets.iter().flat_map(|d| d.data.iter().copied()).collect();
    let min = values.iter().copied().fold(f64::INFINITY, f64::min);
    let max = values.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let scale = nice_scale(min, max, area || model.begin_at_zero, 5.0);
    let y = value_axis(svg, &scale, frame, false, model.show_grid);
    let count = model.labels.len();
    let x = |index: usize| if count == 1 { (frame.left + frame.right) / 2.0 } else { frame.left + 8.0 + (index as f64 / (count as f64 - 1.0)) * (frame.right - frame.left - 16.0) };
    let baseline = y(scale.min.max(0f64.min(scale.max)));
    let ink = svg.t.ink.clone();
    let surface = svg.t.surface.clone();
    for (series, dataset) in model.datasets.iter().enumerate() {
        let points: Vec<(f64, f64)> = dataset.data.iter().enumerate().map(|(i, v)| (x(i), y(*v))).collect();
        let d = smooth_path(&points);
        let color = &colors[series];
        if area && !points.is_empty() {
            let id = format!("ul-area-{}-{series}", hash_id(&format!("{color}{series}{}{}", model.title, model.datasets.len())));
            svg.defs.push(format!("<linearGradient id=\"{id}\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"{color}\" stop-opacity=\"0.18\"/><stop offset=\"1\" stop-color=\"{color}\" stop-opacity=\"0\"/></linearGradient>"));
            let (l, f) = (points[points.len() - 1], points[0]);
            svg.path(&format!("{d} L{} {} L{} {} Z", n(l.0), n(baseline), n(f.0), n(baseline)), &format!("fill=\"url(#{id})\" stroke=\"none\""));
        }
        svg.path(&d, &format!("fill=\"none\" stroke=\"{color}\" stroke-width=\"2\" stroke-linejoin=\"round\" stroke-linecap=\"round\""));
        if model.show_values {
            for (px, py) in &points {
                svg.dot(*px, *py, 2.5, color);
            }
        } else if let Some(last) = points.last() {
            svg.circle(last.0, last.1, 3.0, color, &surface, 1.5);
        }
        if model.show_values {
            for (index, value) in dataset.data.iter().enumerate() {
                svg.text(x(index), y(*value) - 9.0, &format_number(*value), Text { size: Some(10.0), anchor: Some("middle"), fill: Some(&ink), weight: Some("500"), ..Default::default() });
            }
        }
    }
    let axis = svg.t.axis.clone();
    svg.line(frame.left, frame.bottom, frame.right, frame.bottom, &axis, 1.0);
    let band = (frame.right - frame.left - 16.0) / 1f64.max(count as f64 - 1.0);
    let max = 3f64.max((band / 6.0).floor());
    let step = 1f64.max((count as f64 / 24.0).ceil()) as usize;
    for (index, label) in model.labels.iter().enumerate() {
        if index % step == 0 {
            svg.text(x(index), frame.bottom + 17.0, &truncate(label, max), Text { size: Some(10.5), anchor: Some("middle"), ..Default::default() });
        }
    }
}

fn scatter_chart(svg: &mut Svg, model: &Model, frame: Frame, colors: &[String]) {
    let xs: Vec<f64> = model.datasets.iter().flat_map(|d| d.points.iter().map(|p| p.0)).collect();
    let ys: Vec<f64> = model.datasets.iter().flat_map(|d| d.points.iter().map(|p| p.1)).collect();
    if xs.is_empty() {
        return;
    }
    let padded = |values: &[f64]| {
        let low = values.iter().copied().fold(f64::INFINITY, f64::min);
        let high = values.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let span = if high - low == 0.0 { if high.abs() == 0.0 { 1.0 } else { high.abs() } } else { high - low };
        let pad = span * 0.06;
        (low - pad, high + pad)
    };
    let (x_low, x_high) = padded(&xs);
    let (y_low, y_high) = padded(&ys);
    let zero = model.begin_at_zero;
    let x_scale = nice_scale(if zero { x_low.min(0.0) } else { x_low }, x_high, zero, 5.0);
    let y_scale = nice_scale(if zero { y_low.min(0.0) } else { y_low }, y_high, zero, 5.0);
    let y = value_axis(svg, &y_scale, frame, false, model.show_grid);
    let x_span = if x_scale.max - x_scale.min == 0.0 { 1.0 } else { x_scale.max - x_scale.min };
    let x = |v: f64| frame.left + ((v - x_scale.min) / x_span) * (frame.right - frame.left);
    let (grid, axis, ink, surface) = (svg.t.grid.clone(), svg.t.axis.clone(), svg.t.ink.clone(), svg.t.surface.clone());
    for tick in &x_scale.ticks {
        if model.show_grid {
            svg.line(x(*tick), frame.top, x(*tick), frame.bottom, &grid, 0.75);
        }
        svg.text(x(*tick), frame.bottom + 16.0, &format_number(*tick), Text { size: Some(10.0), anchor: Some("middle"), ..Default::default() });
    }
    svg.line(frame.left, frame.bottom, frame.right, frame.bottom, &axis, 1.0);
    for (index, dataset) in model.datasets.iter().enumerate() {
        for (px, py) in &dataset.points {
            svg.circle(x(*px), y(*py), 4.0, &colors[index], &surface, 1.0);
        }
        if model.show_values {
            for (px, py) in &dataset.points {
                svg.text(x(*px) + 5.0, y(*py) - 5.0, &format!("({}, {})", format_number(*px), format_number(*py)), Text { size: Some(9.0), fill: Some(&ink), ..Default::default() });
            }
        }
    }
}

fn pie_color(model: &Model, theme: &ChartTheme, index: usize) -> String {
    let own = model.datasets.first().and_then(|d| d.slice_colors.as_ref()).and_then(|c| c.get(index)).and_then(Value::as_str);
    chart_color(own, index, &theme.palette)
}

fn pie_chart(svg: &mut Svg, model: &Model, top: f64, donut: bool) {
    let Some(dataset) = model.datasets.first() else { return };
    let values: Vec<f64> = dataset.data.iter().map(|v| v.max(0.0)).collect();
    let total: f64 = values.iter().sum();
    let cx = WIDTH / 2.0;
    let available = HEIGHT - top - PAD - 8.0;
    let cy = top + available / 2.0;
    let r = 30f64.max(available / 2.0 - 4.0);
    let inner = if donut { r * 0.72 } else { 0.0 };
    let theme = svg.t.clone();
    if total <= 0.0 {
        svg.circle(cx, cy, r, &theme.grid, "none", 1.5);
        return;
    }
    let mut angle = -std::f64::consts::FRAC_PI_2;
    for (index, value) in values.iter().enumerate() {
        if *value <= 0.0 {
            continue;
        }
        let sweep = (value / total) * std::f64::consts::PI * 2.0;
        let color = pie_color(model, &theme, index);
        if sweep >= std::f64::consts::PI * 2.0 - 1e-9 {
            svg.circle(cx, cy, r, &color, "none", 1.5);
        } else {
            let end = angle + sweep;
            let large = if sweep > std::f64::consts::PI { 1 } else { 0 };
            let (x1, y1, x2, y2) = (cx + r * angle.cos(), cy + r * angle.sin(), cx + r * end.cos(), cy + r * end.sin());
            svg.path(&format!("M{} {} L{} {} A{} {} 0 {large} 1 {} {} Z", n(cx), n(cy), n(x1), n(y1), n(r), n(r), n(x2), n(y2)), &format!("fill=\"{color}\" stroke=\"{}\" stroke-width=\"2\" stroke-linejoin=\"round\"", theme.surface));
        }
        if model.show_values && sweep > 0.3 {
            let mid = angle + sweep / 2.0;
            let label_radius = if donut { (r + inner) / 2.0 } else { r * 0.64 };
            svg.text(cx + label_radius * mid.cos(), cy + label_radius * mid.sin() + 3.5, &format!("{}%", js_num(round((value / total) * 100.0))), Text { size: Some(10.5), anchor: Some("middle"), fill: Some("#ffffff"), weight: Some("500"), ..Default::default() });
        }
        angle += sweep;
    }
    if donut {
        svg.circle(cx, cy, inner, &theme.surface, "none", 1.5);
        svg.text(cx, cy + 4.0, &format_number(total), Text { size: Some(20.0), anchor: Some("middle"), fill: Some(&theme.ink), weight: Some("600"), ..Default::default() });
        svg.text(cx, cy + 20.0, "Total", Text { size: Some(10.0), anchor: Some("middle"), ..Default::default() });
    }
}

fn description(model: &Model) -> String {
    let kind = if model.chart_type == "bar" { "Bar chart".to_string() } else { format!("{} chart", model.chart_type) };
    let series: Vec<String> = if model.chart_type == "scatter" {
        model.datasets.iter().map(|d| format!("{}: {}", d.label, d.points.iter().map(|(x, y)| format!("({}, {})", js_num(*x), js_num(*y))).collect::<Vec<_>>().join(", "))).collect()
    } else {
        model.datasets.iter().map(|d| format!("{}: {}", d.label, d.data.iter().enumerate().map(|(i, v)| format!("{} {}", model.labels.get(i).map(String::as_str).unwrap_or(""), js_num(*v))).collect::<Vec<_>>().join(", "))).collect()
    };
    let mut parts = vec![if model.title.is_empty() { kind } else { format!("{kind}, {}", model.title) }];
    parts.extend(series);
    parts.join("; ")
}

fn has_data(model: &Model) -> bool {
    if model.chart_type == "scatter" {
        return model.datasets.iter().any(|d| !d.points.is_empty());
    }
    !model.labels.is_empty() && !model.datasets.is_empty()
}

/// Whether the node has something to draw.
pub fn chart_has_data(element: &Map<String, Value>) -> bool {
    has_data(&normalize(element))
}

pub fn render_chart_svg(element: &Map<String, Value>, theme: &ChartTheme, font_family: &str) -> Rendered {
    let mut model = normalize(element);
    let clamp = |v: f64| v.min(1e300).max(-1e300);
    for d in &mut model.datasets {
        d.data = d.data.iter().map(|v| clamp(*v)).collect();
        d.points = d.points.iter().map(|(x, y)| (clamp(*x), clamp(*y))).collect();
    }
    let mut theme = theme.clone();
    if theme.palette.is_empty() {
        theme.palette = DEFAULT_PALETTE.iter().map(|s| s.to_string()).collect();
    }
    let mut svg = Svg { parts: vec![], defs: vec![], font: font_family.to_string(), t: &theme };
    let kind = model.chart_type.clone();
    let pie = kind == "pie" || kind == "donut";
    let colors: Vec<String> = model.datasets.iter().enumerate().map(|(i, d)| chart_color(d.color.as_deref(), i, &theme.palette)).collect();
    if !model.title.is_empty() {
        let ink = theme.ink.clone();
        svg.text(PAD, PAD + 18.0, &truncate(&model.title, 80.0), Text { size: Some(14.0), fill: Some(&ink), weight: Some("600"), ..Default::default() });
    }
    if !has_data(&model) {
        svg.text(WIDTH / 2.0, HEIGHT / 2.0, "Add categories and a series to display this chart.", Text { size: Some(12.0), anchor: Some("middle"), ..Default::default() });
    } else {
        let legend: Vec<Entry> = if pie {
            model.labels.iter().enumerate().map(|(i, l)| Entry { label: l.clone(), color: pie_color(&model, &theme, i) }).collect()
        } else if model.show_legend {
            model.datasets.iter().enumerate().map(|(i, d)| Entry { label: d.label.clone(), color: colors[i].clone() }).collect()
        } else {
            vec![]
        };
        let legend_top = if model.title.is_empty() { 20.0 } else { 50.0 };
        draw_legend(&mut svg, &legend, legend_top);
        let rows = legend_row_count(legend.len(), &legend.iter().map(|e| e.label.clone()).collect::<Vec<_>>());
        if pie {
            pie_chart(&mut svg, &model, legend_top + if rows > 0.0 { rows * 20.0 - 4.0 } else { -10.0 }, kind == "donut");
        } else {
            let horizontal = kind == "horizontalBar" || kind == "stackedHorizontalBar";
            let longest = model.labels.iter().map(|l| utf16_len(l)).max().unwrap_or(0) as f64;
            let frame = plot_frame(&model, rows, horizontal, longest);
            if kind == "line" || kind == "area" {
                line_chart(&mut svg, &model, frame, &colors, kind == "area");
            } else if kind == "scatter" {
                scatter_chart(&mut svg, &model, frame, &colors);
            } else {
                let explicit = first_present(element, &["barRadius", "barRoundness"]).filter(|v| v.is_number()).map(|_| model.bar_radius);
                bar_chart(&mut svg, &model, frame, &colors, horizontal, kind == "stackedBar" || kind == "stackedHorizontalBar", explicit);
            }
            axis_titles(&mut svg, &model, frame);
        }
    }
    let desc = description(&model);
    let body = format!("{}{}", if svg.defs.is_empty() { String::new() } else { format!("<defs>{}</defs>", svg.defs.join("")) }, svg.parts.join(""));
    Rendered {
        svg: format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {} {}\" width=\"{}\" height=\"{}\" role=\"img\"><title>{}</title>{body}</svg>",
            js_num(WIDTH),
            js_num(HEIGHT),
            js_num(WIDTH),
            js_num(HEIGHT),
            escape_xml(&slice_units(&desc, 2000))
        ),
        description: desc,
    }
}

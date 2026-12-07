//! Graphs of functions of x as SVG: the same drawing as
//! `packages/document-export/src/function-plot-svg.ts`, checked against its output (`tests/plots.json`).

use regex::Regex;
use serde_json::{Map, Value};

use crate::charts::{chart_color, escape_xml, format_number, hash_i32, nice_scale, truncate, ChartTheme, Rendered, Svg, Text, DEFAULT_PALETTE, HEIGHT, WIDTH};
use crate::expression::{compile, strip_function_prefix};
use crate::jsnum::{js_num, n, round, slice_units, utf16_len};

const SAMPLES: usize = 480;
const PAD: f64 = 10.0;
const MAX_FUNCTIONS: usize = 8;

struct Function {
    expression: String,
    label: Option<String>,
    color: Option<String>,
}

struct Model {
    functions: Vec<Function>,
    x_min: f64,
    x_max: f64,
    y_min: Option<f64>,
    y_max: Option<f64>,
    title: String,
    x_axis_label: String,
    y_axis_label: String,
    show_grid: bool,
    show_legend: bool,
}

fn finite(v: Option<&Value>) -> Option<f64> {
    v.and_then(Value::as_f64).filter(|f| f.is_finite())
}

fn string(v: Option<&Value>) -> String {
    v.and_then(Value::as_str).unwrap_or("").to_string()
}

fn normalize(element: &Map<String, Value>) -> Model {
    let functions: Vec<Function> = element
        .get("functions")
        .and_then(Value::as_array)
        .map(|a| a.as_slice())
        .unwrap_or(&[])
        .iter()
        .filter_map(Value::as_object)
        .map(|item| Function {
            expression: string(item.get("expression")),
            label: item.get("label").and_then(Value::as_str).filter(|l| !l.trim().is_empty()).map(String::from),
            color: item.get("color").and_then(Value::as_str).map(String::from),
        })
        .take(MAX_FUNCTIONS)
        .collect();
    let mut x_min = finite(element.get("xMin")).unwrap_or(-10.0);
    let mut x_max = finite(element.get("xMax")).unwrap_or(10.0);
    if x_min > x_max {
        std::mem::swap(&mut x_min, &mut x_max);
    }
    if x_min == x_max {
        x_min -= 1.0;
        x_max += 1.0;
    }
    let mut y_min = finite(element.get("yMin"));
    let mut y_max = finite(element.get("yMax"));
    if let (Some(lo), Some(hi)) = (y_min, y_max) {
        let (mut lo, mut hi) = (lo, hi);
        if lo > hi {
            std::mem::swap(&mut lo, &mut hi);
        }
        if lo == hi {
            lo -= 1.0;
            hi += 1.0;
        }
        y_min = Some(lo);
        y_max = Some(hi);
    }
    let named = functions.iter().filter(|f| !f.expression.trim().is_empty()).count();
    Model {
        functions,
        x_min,
        x_max,
        y_min,
        y_max,
        title: string(element.get("title")),
        x_axis_label: string(element.get("xAxisLabel")),
        y_axis_label: string(element.get("yAxisLabel")),
        show_grid: element.get("showGrid") != Some(&Value::Bool(false)),
        show_legend: element.get("showLegend").and_then(Value::as_bool).unwrap_or(named > 1),
    }
}

fn superscript(c: char) -> char {
    match c {
        '0' => '⁰',
        '1' => '¹',
        '2' => '²',
        '3' => '³',
        '4' => '⁴',
        '5' => '⁵',
        '6' => '⁶',
        '7' => '⁷',
        '8' => '⁸',
        '9' => '⁹',
        '-' => '⁻',
        c => c,
    }
}

/// `/\^\(?(-?\d+)\)?(?![\d.])/g` replaced by the digits as superscripts (no lookahead in `regex`).
fn superscript_powers(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < c.len() {
        if c[i] == '^' {
            let mut j = i + 1;
            let paren = c.get(j) == Some(&'(');
            if paren {
                j += 1;
            }
            let start = j;
            if c.get(j) == Some(&'-') {
                j += 1;
            }
            let digits = j;
            while j < c.len() && c[j].is_ascii_digit() {
                j += 1;
            }
            if j > digits {
                let ok = |at: usize| !c.get(at).is_some_and(|ch| ch.is_ascii_digit() || *ch == '.');
                let end = if c.get(j) == Some(&')') {
                    if ok(j + 1) { Some(j + 1) } else if ok(j) { Some(j) } else { None }
                } else if ok(j) {
                    Some(j)
                } else {
                    None
                };
                if let Some(end) = end {
                    out.extend(c[start..j].iter().map(|ch| superscript(*ch)));
                    i = end;
                    continue;
                }
            }
        }
        out.push(c[i]);
        i += 1;
    }
    out
}

/// x^2 → x², 2*x → 2·x, pi → π, a spaced minus as −.
pub fn pretty_expression(expression: &str) -> String {
    let s = strip_function_prefix(expression).replace("**", "^");
    let s = superscript_powers(&s);
    let s = Regex::new(r"\s*\*\s*").unwrap().replace_all(&s, "·").into_owned();
    let s = Regex::new(r"(?i)\bpi\b").unwrap().replace_all(&s, "π").into_owned();
    s.replace(" - ", " − ")
}

fn function_label(f: &Function) -> String {
    match f.label.as_deref().map(str::trim).filter(|l| !l.is_empty()) {
        Some(l) => l.to_string(),
        None => format!("y = {}", pretty_expression(&f.expression)),
    }
}

fn description(model: &Model) -> String {
    let curves: Vec<String> = model.functions.iter().filter(|f| !f.expression.trim().is_empty()).map(function_label).collect();
    let range = format!("for x from {} to {}", format_number(model.x_min), format_number(model.x_max));
    let head = if model.title.is_empty() { "Graph".to_string() } else { format!("Graph, {}", model.title) };
    if curves.is_empty() { format!("{head} with no functions") } else { format!("{head}: {} {range}", curves.join("; ")) }
}

struct Curve {
    color: String,
    samples: Vec<(f64, f64)>,
    label: String,
}

fn sample(expression: &str, x_min: f64, x_max: f64) -> Option<Vec<(f64, f64)>> {
    let compiled = compile(expression).ok()?;
    Some(
        (0..=SAMPLES)
            .map(|i| {
                let x = x_min + ((x_max - x_min) * i as f64) / SAMPLES as f64;
                (x, compiled.evaluate(x))
            })
            .collect(),
    )
}

/// The y range that shows the curves, ignoring the tails of asymptotes (2nd–98th percentile).
fn fit_y(curves: &[Curve]) -> (f64, f64) {
    let mut values: Vec<f64> = curves.iter().flat_map(|c| c.samples.iter().map(|s| s.1)).filter(|y| y.is_finite()).collect();
    values.sort_by(|a, b| a.partial_cmp(b).unwrap());
    if values.is_empty() {
        return (-1.0, 1.0);
    }
    let last = (values.len() - 1) as f64;
    let at = |q: f64| values[round(q * last).max(0.0).min(last) as usize];
    let (mut low, mut high) = (at(0.02), at(0.98));
    if high - low < 1e-9 {
        low = values[0];
        high = values[values.len() - 1];
    }
    if high - low < 1e-9 {
        low -= 1.0;
        high += 1.0;
    }
    let pad = (high - low) * 0.06;
    (low - pad, high + pad)
}

fn curve_path(samples: &[(f64, f64)], px: &dyn Fn(f64) -> f64, py: &dyn Fn(f64) -> f64, y_min: f64, y_max: f64) -> String {
    let span = y_max - y_min;
    let limit = |y: f64| (y_max + span * 2.0).min(y).max(y_min - span * 2.0);
    let outside = |v: f64| v < y_min - span || v > y_max + span;
    let mut d = String::new();
    let mut pen = false;
    let mut prev: Option<(f64, f64)> = None;
    for &(x, y) in samples {
        if !y.is_finite() {
            pen = false;
            prev = None;
            continue;
        }
        let jump = prev.is_some_and(|p| (y - p.1).abs() > span * 1.5 && (outside(y) || outside(p.1)));
        d.push_str(&format!("{}{} {}", if !pen || jump { "M" } else { "L" }, n(px(x)), n(py(limit(y)))));
        pen = true;
        prev = Some((x, y));
    }
    d
}

fn json_number(v: f64) -> String {
    if v.is_finite() { js_num(v) } else { "null".into() }
}

pub fn plot_has_functions(element: &Map<String, Value>) -> bool {
    !normalize(element).functions.is_empty()
}

pub fn render_plot_svg(element: &Map<String, Value>, theme: &ChartTheme, font_family: &str) -> Rendered {
    let model = normalize(element);
    let mut theme = theme.clone();
    if theme.palette.is_empty() {
        theme.palette = DEFAULT_PALETTE.iter().map(|s| s.to_string()).collect();
    }
    let mut svg = Svg { parts: vec![], defs: vec![], font: font_family.to_string(), t: &theme };
    let (ink, muted) = (theme.ink.clone(), theme.muted.clone());
    let _ = muted;
    if !model.title.is_empty() {
        svg.text(PAD, PAD + 18.0, &truncate(&model.title, 80.0), Text { size: Some(14.0), fill: Some(&ink), weight: Some("600"), ..Default::default() });
    }
    let drawn: Vec<(&Function, String)> = model
        .functions
        .iter()
        .enumerate()
        .map(|(i, f)| (f, chart_color(f.color.as_deref(), i, &theme.palette)))
        .filter(|(f, _)| !f.expression.trim().is_empty())
        .collect();
    let mut curves: Vec<Curve> = vec![];
    let mut errors: Vec<String> = vec![];
    for (f, color) in &drawn {
        match sample(&f.expression, model.x_min, model.x_max) {
            Some(samples) => curves.push(Curve { color: color.clone(), samples, label: function_label(f) }),
            None => errors.push(strip_function_prefix(&f.expression)),
        }
    }

    let legend: &[Curve] = if model.show_legend { &curves } else { &[] };
    let legend_top = if model.title.is_empty() { 20.0 } else { 50.0 };
    let mut legend_rows = 0.0;
    if !legend.is_empty() {
        legend_rows = 1.0;
        let mut x = PAD;
        for curve in legend {
            let label = truncate(&curve.label, 32.0);
            let item_width = 20.0 + utf16_len(&label) as f64 * 5.8 + 16.0;
            if x + item_width > WIDTH - PAD && x > PAD {
                legend_rows += 1.0;
                x = PAD;
            }
            let y = legend_top + (legend_rows - 1.0) * 20.0;
            svg.parts.push(format!(
                "<line x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\" stroke=\"{}\" stroke-width=\"2\" stroke-linecap=\"round\"/>",
                n(x),
                n(y - 3.5),
                n(x + 12.0),
                n(y - 3.5),
                curve.color
            ));
            svg.text(x + 17.0, y, &label, Text { size: Some(10.5), ..Default::default() });
            x += item_width;
        }
    }

    let left = PAD + 34.0 + if model.y_axis_label.is_empty() { 0.0 } else { 18.0 };
    let top = (if model.title.is_empty() { 22.0 } else { 52.0 }) + legend_rows * 20.0 + 6.0;
    let right = WIDTH - PAD - 6.0;
    let bottom = HEIGHT - PAD - 22.0 - if model.x_axis_label.is_empty() { 0.0 } else { 18.0 };

    let x_scale = nice_scale(model.x_min, model.x_max, false, 8.0);
    let (fit_low, fit_high) = fit_y(&curves);
    let y_low = model.y_min.unwrap_or(fit_low);
    let y_high = model.y_max.unwrap_or(fit_high);
    let (y_min, y_max, y_ticks) = if let (Some(_), Some(_)) = (model.y_min, model.y_max) {
        let ticks = nice_scale(y_low, y_high, false, 6.0).ticks.into_iter().filter(|t| *t >= y_low - 1e-9 && *t <= y_high + 1e-9).collect::<Vec<_>>();
        (y_low, y_high, ticks)
    } else {
        let s = nice_scale(y_low.min(y_high), y_low.max(y_high), false, 6.0);
        (s.min, s.max, s.ticks)
    };
    let x_ticks: Vec<f64> = x_scale.ticks.iter().copied().filter(|t| *t >= model.x_min - 1e-9 && *t <= model.x_max + 1e-9).collect();
    let px = |x: f64| left + ((x - model.x_min) / (model.x_max - model.x_min)) * (right - left);
    let py = |y: f64| bottom - ((y - y_min) / (y_max - y_min)) * (bottom - top);

    if model.show_grid {
        for t in &x_ticks {
            svg.line(px(*t), top, px(*t), bottom, &theme.grid, 0.75);
        }
        for t in &y_ticks {
            svg.line(left, py(*t), right, py(*t), &theme.grid, 0.75);
        }
    }
    if model.x_min < 0.0 && model.x_max > 0.0 {
        svg.line(px(0.0), top, px(0.0), bottom, &theme.axis, 1.0);
    }
    let y_zero = if y_min < 0.0 && y_max > 0.0 { py(0.0) } else { bottom };
    svg.line(left, y_zero, right, y_zero, &theme.axis, 1.0);
    for t in &x_ticks {
        svg.text(px(*t), bottom + 16.0, &format_number(*t), Text { size: Some(10.0), anchor: Some("middle"), ..Default::default() });
    }
    for t in &y_ticks {
        svg.text(left - 8.0, py(*t) + 3.5, &format_number(*t), Text { size: Some(10.0), anchor: Some("end"), ..Default::default() });
    }
    if !model.x_axis_label.is_empty() {
        svg.text((left + right) / 2.0, HEIGHT - PAD, &truncate(&model.x_axis_label, 70.0), Text { size: Some(10.5), anchor: Some("middle"), ..Default::default() });
    }
    if !model.y_axis_label.is_empty() {
        svg.text(PAD + 8.0, (top + bottom) / 2.0, &truncate(&model.y_axis_label, 50.0), Text { size: Some(10.5), anchor: Some("middle"), rotate: Some(-90.0), ..Default::default() });
    }

    let functions_json = format!(
        "[{}]",
        model
            .functions
            .iter()
            .map(|f| {
                let mut s = format!("{{\"expression\":{}", serde_json::to_string(&f.expression).unwrap());
                if let Some(l) = &f.label {
                    s.push_str(&format!(",\"label\":{}", serde_json::to_string(l).unwrap()));
                }
                if let Some(c) = &f.color {
                    s.push_str(&format!(",\"color\":{}", serde_json::to_string(c).unwrap()));
                }
                s.push('}');
                s
            })
            .collect::<Vec<_>>()
            .join(",")
    );
    let key = format!("[{functions_json},{},{},{},{}]", json_number(model.x_min), json_number(model.x_max), json_number(y_min), json_number(y_max));
    let clip_id = format!("ul-plot-{}", (hash_i32(&key) as i64).abs());
    let paths: String = curves
        .iter()
        .map(|c| {
            let d = curve_path(&c.samples, &px, &py, y_min, y_max);
            if d.is_empty() { String::new() } else { format!("<path d=\"{d}\" fill=\"none\" stroke=\"{}\" stroke-width=\"2\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/>", c.color) }
        })
        .collect();
    let defs = format!(
        "<defs><clipPath id=\"{clip_id}\"><rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\"/></clipPath></defs>",
        n(left),
        n(top),
        n(right - left),
        n(bottom - top)
    );
    svg.parts.push(format!("<g clip-path=\"url(#{clip_id})\">{paths}</g>"));

    let (mid_x, mid_y) = ((left + right) / 2.0, (top + bottom) / 2.0);
    if drawn.is_empty() {
        svg.text(mid_x, mid_y, "Add a function of x, such as sin(x).", Text { size: Some(12.0), anchor: Some("middle"), ..Default::default() });
    } else if !errors.is_empty() {
        let message = format!("Can’t read {}", errors.iter().map(|e| format!("“{e}”")).collect::<Vec<_>>().join(", "));
        svg.text(mid_x, bottom - 12.0, &truncate(&message, 90.0), Text { size: Some(10.5), anchor: Some("middle"), ..Default::default() });
    }

    let desc = description(&model);
    Rendered {
        svg: format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {} {}\" width=\"{}\" height=\"{}\" role=\"img\"><title>{}</title>{defs}{}</svg>",
            js_num(WIDTH),
            js_num(HEIGHT),
            js_num(WIDTH),
            js_num(HEIGHT),
            escape_xml(&slice_units(&desc, 2000)),
            svg.parts.join("")
        ),
        description: desc,
    }
}

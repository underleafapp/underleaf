//! Freehand drawings as SVG: the pens and the stroke outline of the `drawesome` library plus
//! `packages/document-export/src/drawing.ts` (stroke checks and the page's ink), checked against
//! the library's own output (`tests/drawings.json`).

use serde_json::{Map, Value};

use crate::jsnum::{js_num, round};

pub const BOARD_W: f64 = 800.0;
pub const BOARD_H: f64 = 600.0;
/// The pen's default ink; on a dark page it is drawn in the theme's ink.
pub const DEFAULT_INK: &str = "#111111";

const FAST: f64 = 26.0;
const RESPONSE_DISTANCE: f64 = 14.0;
const MIN_RADIUS: f64 = 0.4;
const TAPER_FLOOR: f64 = 0.2;
const TAPER_TIP: f64 = 0.1;
const OVERLAP: f64 = 0.35;

fn contrast(t: f64) -> f64 {
    t * t * (3.0 - 2.0 * t)
}

#[derive(Clone, Copy)]
struct Options {
    size: f64,
    thinning: f64,
    streamline: f64,
    contrast_easing: bool,
    simulate_pressure: bool,
    taper_start: f64,
    taper_end: f64,
    variance: f64,
    nib_angle: f64,
    nib_contrast: f64,
    open_at: f64,
    flat_ends: bool,
}

impl Options {
    fn base(size: f64) -> Self {
        Options {
            size,
            thinning: 0.5,
            streamline: 0.5,
            contrast_easing: false,
            simulate_pressure: true,
            taper_start: 0.0,
            taper_end: 0.0,
            variance: 0.0,
            nib_angle: 0.0,
            nib_contrast: 0.0,
            open_at: 1.0,
            flat_ends: false,
        }
    }

    fn ease(&self, t: f64) -> f64 {
        if self.contrast_easing { contrast(t) } else { t }
    }
}

fn pen_options(pen: &str, size: f64) -> Option<(Options, bool)> {
    let o = Options::base(size);
    Some(match pen {
        "pencil" => (Options { variance: 0.85, ..o }, false),
        "pen" => (Options { contrast_easing: true, variance: 0.3, ..o }, false),
        "fineliner" => (Options { thinning: 0.0, streamline: 0.55, simulate_pressure: false, ..o }, false),
        "marker" => (Options { thinning: 0.12, variance: 0.5, ..o }, false),
        "highlighter" => (Options { thinning: 0.0, streamline: 0.6, simulate_pressure: false, flat_ends: true, ..o }, true),
        "brush" => (
            Options { thinning: 0.42, streamline: 0.55, open_at: 0.5, contrast_easing: true, taper_start: 0.0, taper_end: size * 1.15, variance: 0.9, ..o },
            false,
        ),
        "fountain" => (Options { nib_angle: 45.0, nib_contrast: 0.85, thinning: 0.1, variance: 0.45, ..o }, false),
        _ => return None,
    })
}

type Pt = [f64; 2];

fn dist(a: Pt, b: Pt) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}

fn to_int32(v: f64) -> i32 {
    if !v.is_finite() {
        return 0;
    }
    (v.trunc().rem_euclid(4294967296.0) as u32) as i32
}

fn imul(a: i32, b: i32) -> i32 {
    a.wrapping_mul(b)
}

fn noise(from: [f64; 2]) -> impl FnMut() -> f64 {
    let mut h = to_int32(round(from[0] * 16.0) * 374761393.0 + round(from[1] * 16.0) * 668265263.0);
    h = imul(h ^ ((h as u32) >> 13) as i32, 1274126177);
    move || {
        h = h.wrapping_add(1831565813);
        let mut t = imul(h ^ ((h as u32) >> 15) as i32, 1 | h);
        t = t.wrapping_add(imul(t ^ ((t as u32) >> 7) as i32, 61 | t)) ^ t;
        ((t ^ ((t as u32) >> 14) as i32) as u32) as f64 / 4294967296.0
    }
}

fn add(mut ring: Vec<Pt>, into: &mut Vec<Vec<Pt>>) {
    let mut twice = 0.0;
    for i in 0..ring.len() {
        let a = ring[i];
        let b = ring[(i + 1) % ring.len()];
        twice += a[0] * b[1] - b[0] * a[1];
    }
    if twice < 0.0 {
        ring.reverse();
    }
    into.push(ring);
}

fn disc(cx: f64, cy: f64, r2: f64, into: &mut Vec<Vec<Pt>>) {
    let steps = 10f64.max(40f64.min((std::f64::consts::PI / (-1f64).max(1.0 - 0.12 / r2).acos()).ceil()));
    let rr = r2 / (std::f64::consts::PI / steps).cos();
    let steps = steps as usize;
    let ring = (0..steps)
        .map(|i| {
            let a = i as f64 / steps as f64 * std::f64::consts::PI * 2.0;
            [cx + a.cos() * rr, cy + a.sin() * rr]
        })
        .collect();
    add(ring, into);
}

#[derive(Clone, Copy)]
struct Sample {
    p: Pt,
    pressure: f64,
    speed: f64,
    along: f64,
}

/// A point with an optional pressure, as drawn: `[x, y]` or `[x, y, pressure]`.
type Raw = (f64, f64, Option<f64>);

fn pressure_of(p: Option<f64>) -> f64 {
    match p {
        Some(v) if v >= 0.0 => v,
        _ => 0.5,
    }
}

fn walk(points: &[Raw], streamline: f64, step: f64) -> Vec<Sample> {
    let t = 0.15 + (1.0 - streamline) * 0.85;
    let mut smooth: Vec<Raw> = vec![points[0]];
    for pt in points.iter().skip(1) {
        let p = smooth[smooth.len() - 1];
        smooth.push((p.0 + (pt.0 - p.0) * t, p.1 + (pt.1 - p.1) * t, pt.2));
    }
    let xy = |r: &Raw| [r.0, r.1];
    let mut speed = vec![0.0];
    for i in 1..smooth.len() {
        speed.push(dist(xy(&smooth[i]), xy(&smooth[i - 1])));
    }
    let mut out = vec![Sample { p: xy(&smooth[0]), pressure: pressure_of(smooth[0].2), speed: speed[0], along: 0.0 }];
    let mut along = 0.0;
    let mut carry = 0.0;
    for i in 1..smooth.len() {
        let (a, b) = (smooth[i - 1], smooth[i]);
        let seg = dist(xy(&a), xy(&b));
        if seg == 0.0 {
            continue;
        }
        let mut d = step - carry;
        while d <= seg {
            let f = d / seg;
            along += step;
            out.push(Sample { p: [a.0 + (b.0 - a.0) * f, a.1 + (b.1 - a.1) * f], pressure: pressure_of(b.2), speed: speed[i], along });
            d += step;
        }
        carry = seg - (d - step);
    }
    let last_i = smooth.len() - 1;
    smooth[last_i] = points[points.len() - 1];
    let last = smooth[last_i];
    let tail = out[out.len() - 1];
    if dist(tail.p, xy(&last)) > 0.01 {
        out.push(Sample { p: xy(&last), pressure: pressure_of(last.2), speed: speed[speed.len() - 1], along: tail.along + dist(tail.p, xy(&last)) });
    }
    out
}

fn get_stroke(raw: &[Raw], o: &Options) -> Vec<Vec<Pt>> {
    let mut rings = vec![];
    if o.size <= 0.0 || raw.is_empty() {
        return rings;
    }
    let nib = o.size / 2.0;
    let step = 0.6f64.max(3f64.min(nib / 3.0));
    let pts = walk(raw, o.streamline, step);
    if pts.len() == 1 {
        let open = if o.simulate_pressure { 1.0 - o.thinning + o.thinning * o.ease(0f64.max(1f64.min(o.open_at))) } else { 1.0 };
        let r2 = if o.taper_start > 0.0 { nib * TAPER_FLOOR } else { nib * open };
        disc(pts[0].p[0], pts[0].p[1], MIN_RADIUS.max(r2), &mut rings);
        return rings;
    }
    let total = pts[pts.len() - 1].along;
    let mut scale = 1.0;
    let mut fade_in = o.taper_start;
    let mut fade_out = o.taper_end;
    let mut bite = o.thinning;
    let mut pulse: Box<dyn Fn(f64) -> f64> = Box::new(|_| 1.0);
    if o.variance > 0.0 {
        let mut rnd = noise([raw[0].0, raw[0].1]);
        scale = 1.0 + (rnd() - 0.5) * 0.2 * o.variance;
        fade_in = o.taper_start * (0.55 + rnd() * 0.9);
        fade_out = o.taper_end * (0.55 + rnd() * 0.9);
        bite = 1f64.min(o.thinning * (0.7 + rnd() * 0.62));
        let phase1 = rnd() * std::f64::consts::PI * 2.0;
        let phase2 = rnd() * std::f64::consts::PI * 2.0;
        let phase3 = rnd() * std::f64::consts::PI * 2.0;
        let wave1 = 60.0 + rnd() * 90.0;
        let wave2 = 26.0 + rnd() * 28.0;
        let wave3 = 11.0 + rnd() * 10.0;
        let depth = 0.115 * o.variance;
        pulse = Box::new(move |along| 1.0 + depth * ((along / wave1 + phase1).sin() * 0.5 + (along / wave2 + phase2).sin() * 0.32 + (along / wave3 + phase3).sin() * 0.18));
    }
    let mut radius = vec![0.0; pts.len()];
    let chase = 1.0 - (-step / RESPONSE_DISTANCE).exp();
    let mut pressure = if o.simulate_pressure { o.open_at } else { pts[0].pressure };
    for i in 0..pts.len() {
        if o.simulate_pressure {
            let target = 1.0 - 1f64.min(pts[i].speed / FAST);
            pressure += (target - pressure) * chase;
        } else {
            pressure = pts[i].pressure;
        }
        let shaped = o.ease(0f64.max(1f64.min(pressure)));
        let mut r2 = nib * (1.0 - bite + bite * shaped) * scale * pulse(pts[i].along);
        if o.nib_contrast > 0.0 {
            let span = 2f64.max(round(nib / step)) as usize;
            let prev = pts[i.saturating_sub(span)];
            let next = pts[(i + span).min(pts.len() - 1)];
            let dx = next.p[0] - prev.p[0];
            let dy = next.p[1] - prev.p[1];
            let l = dx.hypot(dy);
            if l > 0.0 {
                let a = dy.atan2(dx) - o.nib_angle * std::f64::consts::PI / 180.0;
                r2 *= 1.0 - o.nib_contrast * (1.0 - a.sin().abs());
            }
        }
        radius[i] = r2;
    }
    let window = 1f64.max(round(nib / step)) as isize;
    for _ in 0..2 {
        let src = radius.clone();
        for i in 0..radius.len() {
            let (mut sum, mut n) = (0.0, 0.0);
            for k in -window..=window {
                let j = i as isize + k;
                if j < 0 || j >= src.len() as isize {
                    continue;
                }
                sum += src[j as usize];
                n += 1.0;
            }
            radius[i] = sum / n;
        }
    }
    let in_len = fade_in.min(total * 0.5);
    let out_len = fade_out.min(total * 0.5);
    if in_len > 0.0 || out_len > 0.0 {
        for i in 0..pts.len() {
            let a = if in_len > 0.0 { 1f64.min(pts[i].along / in_len) } else { 1.0 };
            let b = if out_len > 0.0 { 1f64.min((total - pts[i].along) / out_len) } else { 1.0 };
            let s = a.min(b).powf(0.55);
            radius[i] *= TAPER_TIP + (1.0 - TAPER_TIP) * s;
        }
    }
    for r in radius.iter_mut() {
        *r = MIN_RADIUS.max(*r);
    }
    for i in 0..pts.len() - 1 {
        let [x0, y0] = pts[i].p;
        let [x1, y1] = pts[i + 1].p;
        let dx = x1 - x0;
        let dy = y1 - y0;
        let l = dx.hypot(dy);
        if l == 0.0 {
            continue;
        }
        let (nx, ny) = (-dy / l, dx / l);
        let (ex, ey) = (dx / l * OVERLAP, dy / l * OVERLAP);
        let (ax, ay, bx, by) = (x0 - ex, y0 - ey, x1 + ex, y1 + ey);
        let (r0, r1) = (radius[i], radius[i + 1]);
        add(vec![[ax + nx * r0, ay + ny * r0], [bx + nx * r1, by + ny * r1], [bx - nx * r1, by - ny * r1], [ax - nx * r0, ay - ny * r0]], &mut rings);
        let prev = if i > 0 { Some(pts[i - 1].p) } else { None };
        let dx_prev = x0 - prev.map(|p| p[0]).unwrap_or(x0 - dx);
        let dy_prev = y0 - prev.map(|p| p[1]).unwrap_or(y0 - dy);
        let l_prev = {
            let h = dx_prev.hypot(dy_prev);
            if h == 0.0 { 1.0 } else { h }
        };
        let turn = ((dy / l).atan2(dx / l) - (dy_prev / l_prev).atan2(dx_prev / l_prev)).abs();
        let bend = turn.min(std::f64::consts::PI * 2.0 - turn);
        let cap = i == 0 && !o.flat_ends;
        if cap || (i > 0 && r0.max(r1) * bend > 0.12) || (r1 - r0).abs() > 0.4 {
            disc(x0, y0, r0, &mut rings);
        }
    }
    if !o.flat_ends {
        let end = pts[pts.len() - 1];
        disc(end.p[0], end.p[1], radius[radius.len() - 1], &mut rings);
    }
    rings
}

fn r1(v: f64) -> f64 {
    round(v * 10.0) / 10.0
}

fn svg_path(rings: &[Vec<Pt>]) -> String {
    let mut d = String::new();
    for ring in rings {
        if ring.len() < 3 {
            continue;
        }
        d.push_str(&format!("M{},{}", js_num(r1(ring[0][0])), js_num(r1(ring[0][1]))));
        for p in &ring[1..] {
            d.push_str(&format!("L{},{}", js_num(r1(p[0])), js_num(r1(p[1]))));
        }
        d.push('Z');
    }
    d
}

fn r2(v: f64) -> f64 {
    round(v * 100.0) / 100.0
}

fn polyline_path(points: &[Raw]) -> String {
    if points.is_empty() {
        return String::new();
    }
    if points.len() == 1 {
        return format!("M{} {} l0.01 0.01", js_num(r2(points[0].0)), js_num(r2(points[0].1)));
    }
    let mut d = format!("M{} {}", js_num(r2(points[0].0)), js_num(r2(points[0].1)));
    for i in 1..points.len() - 1 {
        let mx = (points[i].0 + points[i + 1].0) / 2.0;
        let my = (points[i].1 + points[i + 1].1) / 2.0;
        d.push_str(&format!(" Q{} {} {} {}", js_num(r2(points[i].0)), js_num(r2(points[i].1)), js_num(r2(mx)), js_num(r2(my))));
    }
    let last = points[points.len() - 1];
    d.push_str(&format!(" L{} {}", js_num(r2(last.0)), js_num(r2(last.1))));
    d
}

fn esc(value: &str) -> String {
    value.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

struct Stroke {
    pen: String,
    color: String,
    size: f64,
    opacity: f64,
    points: Vec<Raw>,
    erase: bool,
    simulate_pressure: Option<bool>,
    taper: Option<f64>,
    nib_angle: Option<f64>,
}

fn finite(v: Option<&Value>) -> Option<f64> {
    v.and_then(Value::as_f64).filter(|f| f.is_finite())
}

/// A stroke that carries the minimal shape, else `None` (older or damaged strokes are dropped).
fn usable(value: &Value) -> Option<Stroke> {
    let s = value.as_object()?;
    s.get("id")?.as_f64()?;
    let pen = s.get("pen")?.as_str()?.to_string();
    let color = s.get("color")?.as_str()?.to_string();
    let size = finite(s.get("size"))?;
    let opacity = finite(s.get("opacity"))?;
    let raw = s.get("points")?.as_array()?;
    if raw.is_empty() {
        return None;
    }
    let mut points = vec![];
    for pt in raw {
        let pt = pt.as_array()?;
        if pt.len() < 2 {
            return None;
        }
        let (x, y) = (finite(pt.first())?, finite(pt.get(1))?);
        let pressure = if pt.len() > 2 { Some(finite(pt.get(2))?) } else { None };
        points.push((x, y, pressure));
    }
    let shape: Option<&Map<String, Value>> = s.get("shape").and_then(Value::as_object);
    Some(Stroke {
        pen,
        color,
        size,
        opacity,
        points,
        erase: s.get("erase") == Some(&Value::Bool(true)),
        simulate_pressure: shape.and_then(|m| m.get("simulatePressure")).and_then(Value::as_bool),
        taper: shape.and_then(|m| finite(m.get("taper"))),
        nib_angle: shape.and_then(|m| finite(m.get("nibAngle"))),
    })
}

fn stroke_markup(s: &Stroke) -> Result<String, ()> {
    let (mut options, multiply) = pen_options(&s.pen, s.size).ok_or(())?;
    if let Some(v) = s.simulate_pressure {
        options.simulate_pressure = v;
    }
    if let Some(t) = s.taper {
        options.taper_start = t;
        options.taper_end = t;
    }
    if let Some(a) = s.nib_angle {
        options.nib_angle = a;
    }
    let style = if multiply { " style=\"mix-blend-mode:multiply\"" } else { "" };
    let paint = format!("fill=\"{}\" fill-opacity=\"{}\"{style}", esc(&s.color), js_num(s.opacity));
    let d = svg_path(&get_stroke(&s.points, &options));
    if !d.is_empty() {
        return Ok(format!("<path d=\"{d}\" {paint}/>"));
    }
    let (x, y, _) = s.points[0];
    Ok(format!("<circle cx=\"{}\" cy=\"{}\" r=\"{}\" {paint}/>", js_num(x), js_num(y), js_num(0.75f64.max(s.size / 2.0))))
}

/// A drawing's strokes as SVG on the fixed 800 × 600 board, the background left clear. Strokes in
/// the pen's default ink are drawn in `ink` (a `#rrggbb` color) when it is given.
pub fn render_drawing_svg(strokes: &[Value], ink: Option<&str>) -> Result<String, String> {
    let ink = ink.filter(|c| {
        let h = c.strip_prefix('#');
        h.is_some_and(|h| (3..=8).contains(&h.len()) && h.chars().all(|c| c.is_ascii_hexdigit()))
    });
    let mut clean: Vec<Stroke> = strokes.iter().filter_map(usable).collect();
    if let Some(ink) = ink {
        for s in clean.iter_mut().filter(|s| s.color.to_lowercase() == DEFAULT_INK) {
            s.color = ink.to_string();
        }
    }
    let erasers: Vec<usize> = clean.iter().enumerate().filter(|(_, s)| s.erase).map(|(i, _)| i).collect();
    let mut layers: Vec<(Vec<usize>, Vec<usize>)> = vec![];
    let mut inked: Vec<usize> = vec![];
    for (i, s) in clean.iter().enumerate() {
        if s.erase {
            if !inked.is_empty() {
                layers.push((std::mem::take(&mut inked), erasers.iter().copied().filter(|e| *e + 1 > i).collect()));
            }
            continue;
        }
        inked.push(i);
    }
    if !inked.is_empty() {
        layers.push((inked, vec![]));
    }
    let mut body = String::new();
    for (i, (ink_idx, erase_idx)) in layers.iter().enumerate() {
        let mut markup = String::new();
        for n in ink_idx {
            markup.push_str(&stroke_markup(&clean[*n]).map_err(|_| "Unknown pen".to_string())?);
        }
        if markup.is_empty() {
            continue;
        }
        if erase_idx.is_empty() {
            body.push_str(&markup);
            continue;
        }
        let cuts: String = erase_idx
            .iter()
            .map(|n| {
                let s = &clean[*n];
                format!("<path d=\"{}\" stroke=\"#000\" stroke-width=\"{}\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\"/>", polyline_path(&s.points), js_num(s.size))
            })
            .collect();
        let (w, h) = (js_num(BOARD_W), js_num(BOARD_H));
        body.push_str(&format!(
            "<mask id=\"e{i}\" maskUnits=\"userSpaceOnUse\" x=\"0\" y=\"0\" width=\"{w}\" height=\"{h}\"><rect width=\"{w}\" height=\"{h}\" fill=\"#fff\"/>{cuts}</mask><g mask=\"url(#e{i})\">{markup}</g>"
        ));
    }
    let (w, h) = (js_num(BOARD_W), js_num(BOARD_H));
    Ok(format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\">{body}</svg>"))
}

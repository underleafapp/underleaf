//! Figures drawn from a document's own data: diagrams (Mermaid), drawings, charts and function plots.
//! The Typst engine places these as SVG; it does not draw them itself.

use std::collections::HashMap;

use parking_lot::Mutex;
use rayon::prelude::*;
use rustc_hash::FxHashMap;
use serde_json::{Map, Value};
use typst::foundations::Bytes;

/// Thread-safe cache of rendered figure SVGs + Typst `Bytes` + BLAKE3 hash keyed by blake3(node + theme).
#[derive(Default)]
pub struct FigureCache {
    entries: Mutex<FxHashMap<[u8; 32], (String, Bytes, [u8; 32])>>,
}

const MAX_CACHE_ENTRIES: usize = 512;

fn hash_value(value: &Value, hasher: &mut blake3::Hasher) {
    match value {
        Value::Null => {
            hasher.update(&[0]);
        }
        Value::Bool(b) => {
            hasher.update(&[1, u8::from(*b)]);
        }
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                hasher.update(&[2, 0]);
                hasher.update(&i.to_le_bytes());
            } else if let Some(u) = n.as_u64() {
                hasher.update(&[2, 1]);
                hasher.update(&u.to_le_bytes());
            } else {
                hasher.update(&[2, 2]);
                hasher.update(&n.as_f64().unwrap_or(0.0).to_bits().to_le_bytes());
            }
        }
        Value::String(s) => {
            hasher.update(&[3]);
            hasher.update(&(s.len() as u64).to_le_bytes());
            hasher.update(s.as_bytes());
        }
        Value::Array(items) => {
            hasher.update(&[4]);
            hasher.update(&(items.len() as u64).to_le_bytes());
            for item in items {
                hash_value(item, hasher);
            }
        }
        Value::Object(map) => {
            hasher.update(&[5]);
            hasher.update(&(map.len() as u64).to_le_bytes());
            for (k, v) in map {
                hasher.update(&(k.len() as u64).to_le_bytes());
                hasher.update(k.as_bytes());
                hash_value(v, hasher);
            }
        }
    }
}

/// Mermaid theme matching `packages/document-export/src/mermaid-svg.ts`:
/// `"neutral"`, `"forest"`, `"dark"`, or `"default"` (the document's own look).
pub fn mermaid_options(mermaid_theme: Option<&str>, publishing: &Value) -> mermaid_rs_renderer::RenderOptions {
    let mut theme = mermaid_rs_renderer::Theme::modern();
    match mermaid_theme {
        Some("neutral") => {
            theme.background = "#ffffff".into();
            theme.text_color = "#333333".into();
            theme.primary_text_color = "#333333".into();
            theme.line_color = "#666666".into();
            theme.primary_color = "#eeeeee".into();
            theme.secondary_color = "#dddddd".into();
            theme.tertiary_color = "#ffffff".into();
            theme.primary_border_color = "#999999".into();
            theme.cluster_background = "#eeeeee".into();
            theme.cluster_border = "#999999".into();
            theme.edge_label_background = "#ffffff".into();
            theme.sequence_actor_fill = "#eeeeee".into();
            theme.sequence_actor_border = "#999999".into();
            theme.sequence_actor_line = "#666666".into();
            theme.sequence_note_fill = "#dddddd".into();
            theme.sequence_note_border = "#999999".into();
            theme.sequence_activation_fill = "#eeeeee".into();
            theme.sequence_activation_border = "#555555".into();
        }
        Some("forest") => {
            theme.background = "#ffffff".into();
            theme.text_color = "#1b3a1b".into();
            theme.primary_text_color = "#1b3a1b".into();
            theme.line_color = "#2e6b2e".into();
            theme.primary_color = "#cde498".into();
            theme.secondary_color = "#e7f2cf".into();
            theme.tertiary_color = "#ffffff".into();
            theme.primary_border_color = "#13540c".into();
            theme.cluster_background = "#e7f2cf".into();
            theme.cluster_border = "#6eaa49".into();
            theme.edge_label_background = "#ffffff".into();
            theme.sequence_actor_fill = "#cde498".into();
            theme.sequence_actor_border = "#13540c".into();
            theme.sequence_actor_line = "#2e6b2e".into();
            theme.sequence_note_fill = "#e7f2cf".into();
            theme.sequence_note_border = "#13540c".into();
            theme.sequence_activation_fill = "#e7f2cf".into();
            theme.sequence_activation_border = "#6eaa49".into();
        }
        Some("dark") => {
            theme.background = "#1f2020".into();
            theme.text_color = "#e6e6e6".into();
            theme.primary_text_color = "#e6e6e6".into();
            theme.line_color = "#d0d0d0".into();
            theme.primary_color = "#2d3436".into();
            theme.secondary_color = "#3a4245".into();
            theme.tertiary_color = "#1f2020".into();
            theme.primary_border_color = "#81b1db".into();
            theme.cluster_background = "#2d3436".into();
            theme.cluster_border = "#81b1db".into();
            theme.edge_label_background = "#1f2020".into();
            theme.sequence_actor_fill = "#2d3436".into();
            theme.sequence_actor_border = "#81b1db".into();
            theme.sequence_actor_line = "#d0d0d0".into();
            theme.sequence_note_fill = "#3a4245".into();
            theme.sequence_note_border = "#81b1db".into();
            theme.sequence_activation_fill = "#3a4245".into();
            theme.sequence_activation_border = "#81b1db".into();
        }
        _ => {
            let resolved = underleaf_typst::theme::Theme::resolve(publishing);
            theme.font_family = format!("'{}', sans-serif", resolved.body_family);
            theme.background = resolved.surface.bg.into();
            theme.text_color = resolved.surface.ink.into();
            theme.primary_text_color = resolved.surface.ink.into();
            theme.line_color = resolved.surface.muted.into();
            theme.primary_color = resolved.accent_soft.clone();
            theme.secondary_color = resolved.surface.fill.into();
            theme.tertiary_color = resolved.surface.bg.into();
            theme.primary_border_color = resolved.accent.clone();
            theme.edge_label_background = resolved.surface.bg.into();
            theme.cluster_background = resolved.surface.fill.into();
            theme.cluster_border = resolved.surface.rule.into();
            theme.sequence_actor_fill = resolved.accent_soft;
            theme.sequence_actor_border = resolved.accent.clone();
            theme.sequence_actor_line = resolved.surface.muted.into();
            theme.sequence_note_fill = resolved.surface.fill.into();
            theme.sequence_note_border = resolved.surface.rule.into();
            theme.sequence_activation_fill = resolved.surface.fill.into();
            theme.sequence_activation_border = resolved.accent;
            if !resolved.chart.is_empty() {
                for (i, slot) in theme.pie_colors.iter_mut().enumerate() {
                    *slot = resolved.chart[i % resolved.chart.len()].clone();
                }
            }
        }
    }
    mermaid_rs_renderer::RenderOptions {
        theme,
        layout: mermaid_rs_renderer::LayoutConfig::default(),
    }
}

/// Renders one Mermaid diagram with Underleaf's document or named theme.
pub fn render_mermaid_svg(source: &str, theme: Option<&str>, publishing: &Value) -> Result<String, String> {
    let text = source.trim();
    if text.is_empty() {
        return Err("Diagram source is empty".into());
    }
    let opts = mermaid_options(theme, publishing);
    if let Some(gantt) = crate::gantt::prepare(text) {
        let (font, ink) = (opts.theme.font_family.clone(), opts.theme.text_color.clone());
        let svg = mermaid_rs_renderer::render_with_options(&gantt.source, opts).map_err(|e| e.to_string())?;
        return Ok(crate::gantt::finish(&gantt, svg, &font, &ink));
    }
    mermaid_rs_renderer::render_with_options(&plain_annotations(text), opts).map_err(|e| e.to_string())
}

/// The Rust Mermaid renderer fails a whole class diagram on `<<abstract>>` and the other class
/// annotations, which the editor draws. Written as a member in guillemets they print.
fn plain_annotations(source: &str) -> std::borrow::Cow<'_, str> {
    if !source.starts_with("classDiagram") || !source.contains("<<") {
        return source.into();
    }
    let lines = source.lines().map(|line| {
        let trimmed = line.trim();
        let Some((annotation, class)) = trimmed.strip_prefix("<<").and_then(|rest| rest.split_once(">>")) else {
            return line.to_string();
        };
        let indent = &line[..line.len() - line.trim_start().len()];
        match class.trim() {
            // Inside a class body.
            "" => format!("{indent}\u{ab}{annotation}\u{bb}"),
            name => format!("{indent}{name} : \u{ab}{annotation}\u{bb}"),
        }
    });
    lines.collect::<Vec<_>>().join("\n").into()
}

struct FigureJob<'a> {
    id: &'a str,
    kind: &'a str,
    map: &'a Map<String, Value>,
    key: [u8; 32],
}

fn collect_jobs<'a>(content: &'a [Value], theme_hash: &[u8; 32]) -> Vec<FigureJob<'a>> {
    let mut jobs = Vec::new();
    let mut stack: Vec<&'a Value> = content.iter().collect();
    while let Some(node) = stack.pop() {
        let Some(map) = node.as_object() else { continue };
        if let Some(children) = map.get("children").and_then(Value::as_array) {
            stack.extend(children.iter());
        }
        let (Some(id), Some(kind)) = (map.get("id").and_then(Value::as_str), map.get("type").and_then(Value::as_str)) else { continue };
        if !matches!(kind, "barchart" | "drawing" | "plot" | "terminal" | "mermaid") {
            continue;
        }
        let mut h = blake3::Hasher::new();
        h.update(kind.as_bytes());
        if kind != "terminal" {
            h.update(theme_hash);
        }
        for (k, v) in map {
            if k == "children" || k == "id" {
                continue;
            }
            h.update(&(k.len() as u64).to_le_bytes());
            h.update(k.as_bytes());
            hash_value(v, &mut h);
        }
        jobs.push(FigureJob { id, kind, map, key: *h.finalize().as_bytes() });
    }
    jobs
}

fn render_job(
    job: &FigureJob<'_>,
    chart_theme: &crate::charts::ChartTheme,
    resolved: &underleaf_typst::theme::Theme,
    publishing_val: &Value,
) -> Option<String> {
    match job.kind {
        "barchart" if crate::charts::chart_has_data(job.map) => {
            Some(crate::charts::render_chart_svg(job.map, chart_theme, resolved.body_family).svg)
        }
        "drawing" => {
            // A drawing saved with shapes but no compiled strokes (an older engine did not compile them) still draws.
            let mut node = Value::Object(job.map.clone());
            if node.get("shapes").is_some_and(Value::is_array) && !node.get("strokes").and_then(Value::as_array).is_some_and(|s| s.iter().any(underleaf_document::drawing_shapes::is_shape_stroke)) {
                underleaf_document::drawing_shapes::with_compiled_shapes(&mut node);
            }
            let strokes = node.get("strokes").and_then(Value::as_array).filter(|s| !s.is_empty())?;
            let ink = resolved.surface.ink;
            let ink = if ink.len() == 7 && ink.starts_with('#') && ink[1..].chars().all(|c| c.is_ascii_hexdigit()) { ink } else { "#333333" };
            crate::drawing::render_drawing_svg(strokes, Some(ink)).ok()
        }
        "plot" => Some(crate::plot::render_plot_svg(job.map, chart_theme, resolved.body_family).svg),
        "terminal" => Some(crate::terminal::render_terminal_svg(job.map).svg),
        "mermaid" => {
            let source = job.map.get("source").and_then(Value::as_str).filter(|s| !s.trim().is_empty())?;
            let mermaid_theme = job.map.get("theme").and_then(Value::as_str);
            render_mermaid_svg(source, mermaid_theme, publishing_val).ok()
        }
        _ => None,
    }
}

/// Every figure the document needs, by node id, rendered in parallel.
pub fn collect(content: &[Value], publishing: &Map<String, Value>) -> HashMap<String, String> {
    let publishing_val = Value::Object(publishing.clone());
    let resolved = underleaf_typst::theme::Theme::resolve(&publishing_val);
    let chart_theme = crate::charts::ChartTheme {
        ink: resolved.surface.ink.into(),
        muted: resolved.surface.muted.into(),
        grid: resolved.surface.rule.into(),
        axis: resolved.surface.faint.into(),
        surface: resolved.surface.bg.into(),
        palette: resolved.chart.clone(),
        radius: resolved.radius,
    };
    let jobs = collect_jobs(content, &[0u8; 32]);
    let rendered: Vec<(&str, Option<String>)> = if jobs.len() > 1 {
        jobs.par_iter()
            .map(|job| (job.id, render_job(job, &chart_theme, &resolved, &publishing_val)))
            .collect()
    } else {
        jobs.iter()
            .map(|job| (job.id, render_job(job, &chart_theme, &resolved, &publishing_val)))
            .collect()
    };
    rendered
        .into_iter()
        .filter_map(|(id, svg)| svg.map(|s| (id.to_string(), s)))
        .collect()
}

/// Renders figure SVGs in parallel while reusing unchanged figures from `cache`.
pub fn collect_cached(content: &[Value], publishing: &Map<String, Value>, cache: &FigureCache) -> FxHashMap<String, String> {
    collect_cached_hashed(content, publishing, cache)
        .into_iter()
        .map(|(id, (svg, _, _))| (id, svg))
        .collect()
}

/// Renders figures in parallel returning shared Typst `Bytes` and BLAKE3 hashes for zero-copy/zero-rehash reuse.
pub fn collect_cached_hashed(content: &[Value], publishing: &Map<String, Value>, cache: &FigureCache) -> FxHashMap<String, (String, Bytes, [u8; 32])> {
    let publishing_val = Value::Object(publishing.clone());
    let mut th = blake3::Hasher::new();
    hash_value(&publishing_val, &mut th);
    let theme_hash = *th.finalize().as_bytes();

    let jobs = collect_jobs(content, &theme_hash);
    if jobs.is_empty() {
        return FxHashMap::default();
    }

    let mut out = FxHashMap::with_capacity_and_hasher(jobs.len(), Default::default());
    let mut misses: Vec<FigureJob<'_>> = Vec::new();
    {
        let guard = cache.entries.lock();
        for job in jobs {
            if let Some(entry) = guard.get(&job.key) {
                out.insert(job.id.to_string(), entry.clone());
            } else {
                misses.push(job);
            }
        }
    }
    if misses.is_empty() {
        return out;
    }

    let resolved = underleaf_typst::theme::Theme::resolve(&publishing_val);
    let chart_theme = crate::charts::ChartTheme {
        ink: resolved.surface.ink.into(),
        muted: resolved.surface.muted.into(),
        grid: resolved.surface.rule.into(),
        axis: resolved.surface.faint.into(),
        surface: resolved.surface.bg.into(),
        palette: resolved.chart.clone(),
        radius: resolved.radius,
    };
    let rendered: Vec<(String, [u8; 32], Option<(String, Bytes, [u8; 32])>)> = if misses.len() > 1 {
        misses
            .par_iter()
            .map(|job| {
                let built = render_job(job, &chart_theme, &resolved, &publishing_val).map(|svg| {
                    let hash = *blake3::hash(svg.as_bytes()).as_bytes();
                    let bytes = Bytes::new(svg.as_bytes().to_vec());
                    (svg, bytes, hash)
                });
                (job.id.to_string(), job.key, built)
            })
            .collect()
    } else {
        misses
            .iter()
            .map(|job| {
                let built = render_job(job, &chart_theme, &resolved, &publishing_val).map(|svg| {
                    let hash = *blake3::hash(svg.as_bytes()).as_bytes();
                    let bytes = Bytes::new(svg.as_bytes().to_vec());
                    (svg, bytes, hash)
                });
                (job.id.to_string(), job.key, built)
            })
            .collect()
    };

    let mut guard = cache.entries.lock();
    if guard.len() + rendered.len() > MAX_CACHE_ENTRIES {
        guard.clear();
    }
    for (id, key, built) in rendered {
        if let Some(entry) = built {
            guard.insert(key, entry.clone());
            out.insert(id, entry);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn mermaid_applies_document_and_named_themes() {
        let dark = render_mermaid_svg("flowchart LR\n  A-->B", Some("dark"), &json!({})).unwrap();
        assert!(dark.contains("#1f2020"), "{dark}");
        let doc = render_mermaid_svg("flowchart LR\n  A-->B", Some("default"), &json!({"style": {"accent": "#b91c1c"}})).unwrap();
        assert!(doc.contains("#b91c1c"), "{doc}");
    }

    #[test]
    fn a_class_diagram_with_annotations_is_drawn() {
        for source in [
            "classDiagram\n  class A {\n    <<abstract>>\n    +sort() void\n  }\n  A <|-- B",
            "classDiagram\n  class A\n  <<interface>> A\n  A <|-- B",
        ] {
            let svg = render_mermaid_svg(source, None, &json!({})).unwrap();
            assert!(svg.contains('\u{ab}'), "{svg}");
        }
    }
}

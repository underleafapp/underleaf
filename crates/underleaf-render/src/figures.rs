//! Figures drawn from a document's own data: diagrams (Mermaid), drawings, charts and function plots.
//! The Typst engine places these as SVG; it does not draw them itself.

use std::collections::HashMap;

use serde_json::{Map, Value};

/// Every figure the document needs, by node id.
pub fn collect(content: &[Value], publishing: &Map<String, Value>) -> HashMap<String, String> {
    let mut figures = HashMap::new();
    let resolved = underleaf_typst::theme::Theme::resolve(&Value::Object(publishing.clone()));
    let chart_theme = crate::charts::ChartTheme {
        ink: resolved.surface.ink.into(),
        muted: resolved.surface.muted.into(),
        grid: resolved.surface.rule.into(),
        axis: resolved.surface.faint.into(),
        surface: resolved.surface.bg.into(),
        palette: resolved.chart.clone(),
        radius: resolved.radius,
    };
    let mut stack: Vec<&Value> = content.iter().collect();
    while let Some(node) = stack.pop() {
        let Some(map) = node.as_object() else { continue };
        if let Some(children) = map.get("children").and_then(Value::as_array) {
            stack.extend(children.iter());
        }
        let (Some(id), Some(kind)) = (map.get("id").and_then(Value::as_str), map.get("type").and_then(Value::as_str)) else { continue };
        if kind == "barchart" && crate::charts::chart_has_data(map) {
            figures.insert(id.to_string(), crate::charts::render_chart_svg(map, &chart_theme, resolved.body_family).svg);
        }
        if kind == "drawing" {
            if let Some(strokes) = map.get("strokes").and_then(Value::as_array).filter(|s| !s.is_empty()) {
                let ink = resolved.surface.ink;
                let ink = if ink.len() == 7 && ink.starts_with('#') && ink[1..].chars().all(|c| c.is_ascii_hexdigit()) { ink } else { "#333333" };
                if let Ok(svg) = crate::drawing::render_drawing_svg(strokes, Some(ink)) {
                    figures.insert(id.to_string(), svg);
                }
            }
        }
        if kind == "plot" {
            figures.insert(id.to_string(), crate::plot::render_plot_svg(map, &chart_theme, resolved.body_family).svg);
        }
        if kind == "terminal" {
            figures.insert(id.to_string(), crate::terminal::render_terminal_svg(map).svg);
        }
        if kind == "mermaid" {
            if let Some(source) = map.get("source").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                if let Ok(svg) = mermaid_rs_renderer::render_strict(source, mermaid_rs_renderer::RenderOptions::modern()) {
                    figures.insert(id.to_string(), svg);
                }
            }
        }
    }
    figures
}

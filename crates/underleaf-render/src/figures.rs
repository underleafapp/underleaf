//! Figures drawn from a document's own data: diagrams (Mermaid), drawings, charts and function plots.
//! The Typst engine places these as SVG; it does not draw them itself.

use std::collections::HashMap;

use serde_json::{Map, Value};

/// Every figure the document needs, by node id.
pub fn collect(content: &[Value], _publishing: &Map<String, Value>) -> HashMap<String, String> {
    let mut figures = HashMap::new();
    let mut stack: Vec<&Value> = content.iter().collect();
    while let Some(node) = stack.pop() {
        let Some(map) = node.as_object() else { continue };
        if let Some(children) = map.get("children").and_then(Value::as_array) {
            stack.extend(children.iter());
        }
        let (Some(id), Some(kind)) = (map.get("id").and_then(Value::as_str), map.get("type").and_then(Value::as_str)) else { continue };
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

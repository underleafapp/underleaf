//! Readable fences for the visual blocks agents edit most (`underleaf-md-visual.ts`,
//! serializing half): ```chart, ```plot and ```drawing hold the block's fields as
//! JSON (a drawing as its shapes, never its stroke points), ```mermaid holds the
//! diagram source and ```entry a record block's fields with "kind" first.

use serde_json::Value;

use crate::shared::{Json, WRITABLE_ID, stringify};

const STRUCTURAL: [&str; 3] = ["id", "type", "children"];

/// One field per line, arrays of objects one item per line: readable and still plain JSON.
fn pretty_fields(fields: &Json) -> String {
    let lines: Vec<String> = fields
        .iter()
        .map(|(key, value)| {
            let key = stringify(&Value::String(key.clone()));
            match value {
                Value::Array(items) if items.len() > 1 && items.iter().all(Value::is_object) => {
                    let rows: Vec<String> = items.iter().map(|i| format!("    {}", stringify(i))).collect();
                    format!("  {key}: [\n{}\n  ]", rows.join(",\n"))
                }
                _ => format!("  {key}: {}", stringify(value)),
            }
        })
        .collect();
    format!("{{\n{}\n}}", lines.join(",\n"))
}

fn fields_of(node: &Json, omit: &[&str]) -> Json {
    node.iter().filter(|(k, _)| !STRUCTURAL.contains(&k.as_str()) && !omit.contains(&k.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect()
}

fn is_empty_void_children(node: &Json) -> bool {
    node.get("children").and_then(Value::as_array).is_some_and(|c| c.len() == 1 && c[0].as_object().is_some_and(|l| l.len() == 1 && l.get("text") == Some(&Value::String(String::new()))))
}

fn fence(language: &str, id: &str, body: &str, attributes: &str) -> String {
    let marker = if body.contains("```") { "~~~~" } else { "```" };
    format!("{marker}{language} {{#{id}}}{attributes}\n{body}\n{marker}")
}

fn is_shape_stroke(stroke: &Value) -> bool {
    stroke.get("shapeId").is_some_and(Value::is_string)
}

/// The fence spelling of a chart, drawing, entry or mermaid node, or `None` when it has none.
pub fn visual_block_markdown(node: &Json, id: &str) -> Option<String> {
    if !WRITABLE_ID.is_match(id) || !is_empty_void_children(node) {
        return None;
    }
    match node.get("type")?.as_str()? {
        "barchart" => Some(fence("chart", id, &pretty_fields(&fields_of(node, &[])), "")),
        "plot" => Some(fence("plot", id, &pretty_fields(&fields_of(node, &[])), "")),
        "drawing" => {
            let strokes = node.get("strokes")?.as_array()?;
            if !node.get("shapes")?.is_array() || !strokes.iter().all(is_shape_stroke) {
                return None;
            }
            Some(fence("drawing", id, &pretty_fields(&fields_of(node, &["strokes"])), ""))
        }
        "entry" => {
            let mut rest = fields_of(node, &[]);
            let mut ordered = Json::new();
            // `{ kind, ...rest }` puts "kind" first, written as undefined when absent (which JSON drops).
            if let Some(kind) = rest.shift_remove("kind") {
                ordered.insert("kind".into(), kind);
            }
            ordered.extend(rest);
            Some(fence("entry", id, &pretty_fields(&ordered), ""))
        }
        "mermaid" | "terminal" => {
            let kind = node.get("type")?.as_str()?;
            let source = node.get("source")?.as_str()?;
            let attributes: String = fields_of(node, &["source"]).iter().map(|(k, v)| format!(" {k}={}", stringify(v))).collect();
            if attributes.contains(['\n', '\r']) {
                return None;
            }
            Some(fence(kind, id, source, &attributes))
        }
        _ => None,
    }
}

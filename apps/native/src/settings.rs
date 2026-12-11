//! The Document section of the sidebar: the whole-document look and layout
//! settings (typeface, size, line spacing, paper, margins, columns), written
//! to `publishing` the way the web panel's `useDocumentLook` does: look tokens
//! as differences from the preset the document is based on, through the
//! engine's own `apply_style_patch`.

use serde_json::{Map, Value, json};
use underleaf_document::theme::{self, StyleChange, ThemeChange};

/// The typeface pairings the editor offers (`TYPEFACES` in document-core's style.ts).
pub const TYPEFACES: &[(&str, &str, &str, &str)] = &[
    ("Latin Modern", "latin-modern", "latin-modern", "jetbrains-mono"),
    ("Source Serif", "source-serif-4", "source-serif-4", "source-code-pro"),
    ("Garamond", "eb-garamond", "eb-garamond", "source-code-pro"),
    ("Lora", "lora", "lora", "ibm-plex-mono"),
    ("Source Serif and Inter", "source-serif-4", "inter", "jetbrains-mono"),
    ("Source Serif and Playfair", "source-serif-4", "playfair-display", "ibm-plex-mono"),
    ("Inter", "inter", "inter", "jetbrains-mono"),
    ("Source Sans", "source-sans-3", "source-sans-3", "source-code-pro"),
    ("IBM Plex", "ibm-plex-sans", "ibm-plex-sans", "ibm-plex-mono"),
];

pub const LINE_SPACINGS: &[(&str, f64)] = &[("Tight", 0.5), ("Normal", 0.65), ("Relaxed", 0.8), ("Loose", 1.0)];
pub const PAPERS: &[(&str, &str)] = &[("A4", "a4"), ("US Letter", "us-letter"), ("A5", "a5")];
pub const MARGINS: &[(&str, &str)] = &[("Compact", "compact"), ("Normal", "normal"), ("Wide", "wide")];
pub const COLUMNS: &[(&str, u64)] = &[("One", 1), ("Two", 2)];

/// A look token's value: the document's override, else its preset's.
pub fn token(publishing: &Value, name: &str) -> String {
    if let Some(value) = publishing.get("style").and_then(|s| s.get(name)).and_then(Value::as_str) {
        return value.to_string();
    }
    let preset = theme::preset(publishing.get("theme"));
    theme::STYLE_TOKEN_NAMES.iter().position(|n| *n == name).map(|i| preset.tokens[i].to_string()).unwrap_or_default()
}

/// The index of the pairing the document uses, matched on body and heading faces.
pub fn typeface(publishing: &Value) -> Option<usize> {
    let (body, heading) = (token(publishing, "bodyFont"), token(publishing, "headingFont"));
    TYPEFACES.iter().position(|(_, b, h, _)| *b == body && *h == heading)
}

pub fn font_size(publishing: &Value) -> f64 {
    publishing.get("fontSize").and_then(Value::as_f64).unwrap_or_else(|| theme::preset(publishing.get("theme")).font_size)
}

pub fn line_spacing(publishing: &Value) -> f64 {
    publishing.get("lineSpacing").and_then(Value::as_f64).unwrap_or_else(|| theme::preset(publishing.get("theme")).line_spacing)
}

pub fn text(publishing: &Value, key: &str, default: &str) -> String {
    publishing.get(key).and_then(Value::as_str).unwrap_or(default).to_string()
}

pub fn columns(publishing: &Value) -> u64 {
    publishing.get("columns").and_then(Value::as_u64).unwrap_or(1)
}

pub fn set_typeface(publishing: &Map<String, Value>, index: usize) -> Map<String, Value> {
    let (_, body, heading, mono) = TYPEFACES[index];
    let patch: Map<String, Value> = [("bodyFont", body), ("headingFont", heading), ("monoFont", mono)].into_iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    theme::apply_style_patch(publishing, ThemeChange::Keep, StyleChange::Merge(&patch))
}

pub fn set(publishing: &Map<String, Value>, key: &str, value: Value) -> Map<String, Value> {
    let mut next = publishing.clone();
    next.insert(key.to_string(), value);
    next
}

/// Whole and half points read without a trailing ".0".
pub fn number(value: f64) -> Value {
    if value.fract() == 0.0 { json!(value as i64) } else { json!(value) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typeface_is_stored_as_differences_from_the_preset() {
        let publishing = json!({ "theme": "report" });
        assert_eq!(typeface(&publishing), Some(4), "report is Source Serif and Inter");
        let next = Value::Object(set_typeface(publishing.as_object().unwrap(), 6));
        assert_eq!(typeface(&next), Some(6));
        assert_eq!(next["style"], json!({ "bodyFont": "inter" }), "only what differs from the preset is stored");
        let back = Value::Object(set_typeface(next.as_object().unwrap(), 4));
        assert!(back.get("style").is_none());
        assert_eq!(font_size(&json!({ "theme": "memo" })), 10.5);
        assert_eq!(number(11.0), json!(11));
    }
}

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

// The choices below are the web Document tab's (document-tab.tsx, page-section.tsx, look-controls.tsx).
pub const FONT_SIZES: &[f64] = &[9.0, 10.0, 10.5, 11.0, 12.0, 13.0, 14.0];
pub const LINE_SPACINGS: &[(&str, f64)] = &[("Tight", 0.5), ("Normal", 0.65), ("Relaxed", 0.8), ("Double", 1.0)];
pub const PAPERS: &[(&str, &str)] = &[("A4", "a4"), ("US Letter", "us-letter"), ("Legal", "legal"), ("A3", "a3"), ("A5", "a5"), ("B5", "b5")];
pub const MARGINS: &[(&str, &str)] = &[("Narrow", "compact"), ("Normal", "normal"), ("Wide", "wide")];
pub const COLUMNS: &[(&str, u64)] = &[("One", 1), ("Two", 2)];
pub const SPACINGS: &[(&str, &str)] = &[("Less", "tight"), ("Normal", "normal"), ("More", "airy")];
pub const ACCENTS: &[u32] = &[0x1d4ed8, 0x4f46e5, 0x7c3aed, 0x0f766e, 0x059669, 0xbe123c, 0x7f1d1d, 0x9a3412, 0x3f3f46];
/// Light pages: (label, token, color).
pub const SURFACES: &[(&str, &str, u32)] = &[("White", "white", 0xffffff), ("Ivory", "ivory", 0xfbf8f1), ("Mist", "mist", 0xf6f8fa)];
pub const TYPE_SCALES: &[(&str, &str)] = &[("Small", "compact"), ("Medium", "standard"), ("Large", "expressive")];
pub const HEADING_WEIGHTS: &[(&str, &str)] = &[("Regular", "regular"), ("Bold", "bold")];
pub const HEADING_COLORS: &[(&str, &str)] = &[("Text", "ink"), ("Accent", "accent")];
pub const TABLE_STYLES: &[(&str, &str)] = &[("Minimal", "minimal"), ("Lined", "lined"), ("Striped", "striped"), ("Grid", "grid")];
pub const CORNERS: &[(&str, &str)] = &[("Square", "square"), ("Soft", "soft"), ("Round", "round")];
/// Heading numbering patterns ("off" stores nothing).
pub const NUMBERINGS: &[(&str, &str)] = &[("None", "off"), ("1, 2, 3", "1"), ("1.1", "1.1"), ("1.1.1", "1.1.1"), ("I, II, III", "I"), ("I.1", "I.1"), ("a, b, c", "a"), ("a.1", "a.1")];

/// `#1d4ed8` as a number.
pub fn hex(color: &str) -> Option<u32> {
    u32::from_str_radix(color.strip_prefix('#')?, 16).ok()
}

/// Sets one look token, stored as a difference from the preset.
pub fn set_token(publishing: &Map<String, Value>, name: &str, value: &str) -> Map<String, Value> {
    let patch: Map<String, Value> = [(name.to_string(), json!(value))].into_iter().collect();
    theme::apply_style_patch(publishing, ThemeChange::Keep, StyleChange::Merge(&patch))
}

pub fn flag(publishing: &Value, key: &str, default: bool) -> bool {
    publishing.get(key).and_then(Value::as_bool).unwrap_or(default)
}

/// Sets a key, or takes it away for `None` (the web panel's `patch` with undefined).
pub fn set_or_remove(publishing: &Map<String, Value>, key: &str, value: Option<Value>) -> Map<String, Value> {
    let mut next = publishing.clone();
    match value {
        Some(value) => next.insert(key.to_string(), value),
        None => next.remove(key),
    };
    next
}

/// The next size step up or down from the current size (sizes between steps go to the nearest one past them).
pub fn step_font_size(size: f64, up: bool) -> f64 {
    if up {
        FONT_SIZES.iter().copied().find(|s| *s > size + 0.01).unwrap_or(size)
    } else {
        FONT_SIZES.iter().rev().copied().find(|s| *s < size - 0.01).unwrap_or(size)
    }
}

/// The step closest to a stored line spacing (older documents use values between steps).
pub fn nearest_line_spacing(value: f64) -> f64 {
    LINE_SPACINGS.iter().map(|(_, v)| *v).min_by(|a, b| (a - value).abs().total_cmp(&(b - value).abs())).unwrap_or(0.65)
}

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

/// The title block's fields (`publishing.frontMatter`), edited as text in the Document tab.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Front {
    Title,
    Subtitle,
    Date,
    /// Comma separated.
    Keywords,
    /// One per line: `Name | 1, 2 | email` (affiliations counted from 1).
    Authors,
    /// One per line.
    Affiliations,
    Abstract,
}

impl Front {
    pub const ALL: [Front; 7] = [Front::Title, Front::Subtitle, Front::Date, Front::Keywords, Front::Authors, Front::Affiliations, Front::Abstract];
    pub fn multiline(self) -> bool {
        matches!(self, Front::Authors | Front::Affiliations | Front::Abstract)
    }
    pub fn label(self) -> &'static str {
        match self {
            Front::Title => "Title",
            Front::Subtitle => "Subtitle",
            Front::Date => "Date",
            Front::Keywords => "Keywords, comma separated",
            Front::Authors => "Authors: name | affiliations | e-mail",
            Front::Affiliations => "Affiliations, one per line",
            Front::Abstract => "Abstract",
        }
    }
    pub fn placeholder(self) -> &'static str {
        match self {
            Front::Title => "Untitled",
            Front::Subtitle => "None",
            Front::Date => "October 2026",
            Front::Keywords => "attention, sparsity",
            _ => "",
        }
    }
}

pub fn front_text(publishing: &Value, field: Front) -> String {
    let front = publishing.get("frontMatter").cloned().unwrap_or_default();
    let string = |key: &str| front.get(key).and_then(Value::as_str).unwrap_or_default().to_string();
    let list = |key: &str| front.get(key).and_then(Value::as_array).cloned().unwrap_or_default();
    match field {
        Front::Title => string("title"),
        Front::Subtitle => string("subtitle"),
        Front::Date => string("date"),
        Front::Abstract => string("abstract"),
        Front::Keywords => list("keywords").iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", "),
        Front::Affiliations => list("affiliations").iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n"),
        Front::Authors => list("authors")
            .iter()
            .map(|a| {
                let name = a.get("name").and_then(Value::as_str).unwrap_or_default();
                let marks = a.get("affiliations").and_then(Value::as_array).map(|m| m.iter().filter_map(Value::as_u64).map(|i| (i + 1).to_string()).collect::<Vec<_>>().join(", ")).unwrap_or_default();
                let email = a.get("email").and_then(Value::as_str).unwrap_or_default();
                [name, &marks, email].join(" | ").trim_end_matches([' ', '|']).to_string()
            })
            .collect::<Vec<_>>()
            .join("\n"),
    }
}

/// Writes one title block field; other author details (ORCID, corresponding) are kept by position.
pub fn set_front(publishing: &Map<String, Value>, field: Front, text: &str) -> Map<String, Value> {
    let mut next = publishing.clone();
    let mut front = next.get("frontMatter").and_then(Value::as_object).cloned().unwrap_or_default();
    let text = text.trim();
    let put = |front: &mut Map<String, Value>, key: &str, value: Option<Value>| match value {
        Some(v) => {
            front.insert(key.into(), v);
        }
        None => {
            front.remove(key);
        }
    };
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    match field {
        Front::Title => put(&mut front, "title", (!text.is_empty()).then(|| json!(text))),
        Front::Subtitle => put(&mut front, "subtitle", (!text.is_empty()).then(|| json!(text))),
        Front::Date => put(&mut front, "date", (!text.is_empty()).then(|| json!(text))),
        Front::Abstract => put(&mut front, "abstract", (!text.is_empty()).then(|| json!(text))),
        Front::Keywords => {
            let words: Vec<&str> = text.split(',').map(str::trim).filter(|w| !w.is_empty()).collect();
            put(&mut front, "keywords", (!words.is_empty()).then(|| json!(words)));
        }
        Front::Affiliations => put(&mut front, "affiliations", (!lines.is_empty()).then(|| json!(lines))),
        Front::Authors => {
            let old = front.get("authors").and_then(Value::as_array).cloned().unwrap_or_default();
            let authors: Vec<Value> = lines
                .iter()
                .enumerate()
                .filter_map(|(i, line)| {
                    let mut parts = line.split('|').map(str::trim);
                    let name = parts.next().filter(|n| !n.is_empty())?;
                    let marks: Vec<u64> = parts.next().unwrap_or_default().split(',').filter_map(|m| m.trim().parse::<u64>().ok()).filter(|m| *m > 0).map(|m| m - 1).collect();
                    let email = parts.next().unwrap_or_default();
                    let mut author = old.get(i).and_then(Value::as_object).cloned().unwrap_or_default();
                    author.insert("name".into(), json!(name));
                    if marks.is_empty() { author.remove("affiliations"); } else { author.insert("affiliations".into(), json!(marks)); }
                    if email.is_empty() { author.remove("email"); } else { author.insert("email".into(), json!(email)); }
                    Some(Value::Object(author))
                })
                .collect();
            put(&mut front, "authors", (!authors.is_empty()).then(|| json!(authors)));
        }
    }
    if front.is_empty() {
        next.remove("frontMatter");
    } else {
        next.insert("frontMatter".into(), Value::Object(front));
    }
    next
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
        assert_eq!(step_font_size(11.0, true), 12.0);
        assert_eq!(step_font_size(10.75, false), 10.5);
        assert_eq!(nearest_line_spacing(0.55), 0.5);
        let ruled = Value::Object(set_token(json!({ "theme": "classic" }).as_object().unwrap(), "headingStyle", "rule"));
        assert_eq!(token(&ruled, "headingStyle"), "rule");
        assert_eq!(hex("#1d4ed8"), Some(0x1d4ed8));
        let p = json!({ "frontMatter": { "authors": [{ "name": "Ada", "orcid": "0000-0002-1825-0097" }] } });
        let next = Value::Object(set_front(p.as_object().unwrap(), Front::Authors, "Ada Lovelace | 1 | ada@example.org\nAlan | 2"));
        assert_eq!(next["frontMatter"]["authors"][0], json!({ "name": "Ada Lovelace", "orcid": "0000-0002-1825-0097", "affiliations": [0], "email": "ada@example.org" }));
        assert_eq!(front_text(&next, Front::Authors), "Ada Lovelace | 1 | ada@example.org\nAlan | 2");
        let next = Value::Object(set_front(next.as_object().unwrap(), Front::Keywords, "a, b,"));
        assert_eq!(next["frontMatter"]["keywords"], json!(["a", "b"]));
        let cleared = Value::Object(set_front(json!({ "frontMatter": { "title": "X" } }).as_object().unwrap(), Front::Title, " "));
        assert!(cleared.get("frontMatter").is_none());
    }
}

//! Themes and style tokens: what `packages/document-core/src/{theme,style,color}.ts`
//! validate and write into `publishing.theme` / `publishing.style`. The look
//! resolution itself (CSS variables) lives with the renderers; this module owns
//! the rules for what a request may set and how a change is applied.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::schema::{S, check, strict_object};

pub const SURFACE_IDS: &[&str] = &["white", "ivory", "mist", "slate", "midnight", "charcoal"];
pub const THEME_TEXT_FONTS: &[&str] = &["latin-modern", "source-serif-4", "lora", "eb-garamond", "playfair-display", "inter", "source-sans-3", "ibm-plex-sans"];
/// Text faces allowed as the body font: display faces read well large only.
const BODY_FONTS: &[&str] = &["latin-modern", "source-serif-4", "lora", "eb-garamond", "inter", "source-sans-3", "ibm-plex-sans"];
pub const THEME_MONO_FONTS: &[&str] = &["jetbrains-mono", "ibm-plex-mono", "source-code-pro"];
pub const MIN_ACCENT_CONTRAST: f64 = 3.0;
pub const DEFAULT_THEME_ID: &str = "classic";

/// Token names in schema order.
pub const STYLE_TOKEN_NAMES: &[&str] = &[
    "surface", "accent", "bodyFont", "headingFont", "monoFont", "typeScale", "headingWeight", "headingColor", "headingStyle", "spacing", "corners", "tableStyle", "paragraphStyle", "headingCase",
];

/// (id, label, tokens in `STYLE_TOKEN_NAMES` order, font size and line spacing the built-in style sets)
pub struct Preset {
    pub id: &'static str,
    pub label: &'static str,
    pub tokens: [&'static str; 14],
    pub font_size: f64,
    pub line_spacing: f64,
}

pub const PRESETS: &[Preset] = &[
    Preset { id: "classic", label: "Classic", tokens: ["white", "#1d4ed8", "latin-modern", "latin-modern", "jetbrains-mono", "standard", "bold", "ink", "plain", "normal", "soft", "minimal", "spaced", "normal"], font_size: 11.0, line_spacing: 0.65 },
    Preset { id: "humanities", label: "Humanities", tokens: ["white", "#7f1d1d", "eb-garamond", "eb-garamond", "source-code-pro", "standard", "regular", "accent", "plain", "normal", "square", "lined", "indented", "small-caps"], font_size: 12.0, line_spacing: 0.65 },
    Preset { id: "report", label: "Report", tokens: ["white", "#1e40af", "source-serif-4", "inter", "jetbrains-mono", "standard", "bold", "ink", "rule", "normal", "soft", "lined", "spaced", "normal"], font_size: 11.0, line_spacing: 0.65 },
    Preset { id: "memo", label: "Memo", tokens: ["white", "#2563eb", "inter", "inter", "jetbrains-mono", "compact", "bold", "ink", "plain", "normal", "round", "striped", "spaced", "normal"], font_size: 10.5, line_spacing: 0.65 },
    Preset { id: "spec", label: "Spec", tokens: ["white", "#0f766e", "ibm-plex-sans", "ibm-plex-sans", "ibm-plex-mono", "standard", "bold", "ink", "bar", "tight", "soft", "grid", "spaced", "normal"], font_size: 10.5, line_spacing: 0.65 },
    Preset { id: "editorial", label: "Editorial", tokens: ["ivory", "#9a3412", "source-serif-4", "playfair-display", "ibm-plex-mono", "expressive", "bold", "ink", "rule", "airy", "square", "lined", "spaced", "normal"], font_size: 11.0, line_spacing: 0.8 },
];

pub fn theme_ids() -> Vec<&'static str> {
    PRESETS.iter().map(|p| p.id).collect()
}

/// The preset for an id; an unknown or missing id is the default theme.
pub fn preset(id: Option<&Value>) -> &'static Preset {
    id.and_then(Value::as_str).and_then(|id| PRESETS.iter().find(|p| p.id == id)).unwrap_or(&PRESETS[0])
}

fn token_index(name: &str) -> Option<usize> {
    STYLE_TOKEN_NAMES.iter().position(|n| *n == name)
}

// ---------------------------------------------------------------------------
// Color math.

pub fn expand_hex(hex: &str) -> String {
    let value = hex.trim().to_lowercase();
    let chars: Vec<char> = value.chars().collect();
    if chars.len() == 4 {
        format!("#{0}{0}{1}{1}{2}{2}", chars[1], chars[2], chars[3])
    } else {
        value
    }
}

fn channel(value: &str, offset: usize) -> f64 {
    let c = value.get(offset..offset + 2).and_then(|s| u8::from_str_radix(s, 16).ok()).map_or(f64::NAN, f64::from) / 255.0;
    if c <= 0.03928 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

fn luminance(hex: &str) -> f64 {
    let value = expand_hex(hex);
    0.2126 * channel(&value, 1) + 0.7152 * channel(&value, 3) + 0.0722 * channel(&value, 5)
}

/// WCAG contrast ratio between two hex colors (1 to 21).
pub fn contrast_ratio(a: &str, b: &str) -> f64 {
    let (x, y) = (luminance(a), luminance(b));
    let (hi, lo) = if x >= y { (x, y) } else { (y, x) };
    (hi + 0.05) / (lo + 0.05)
}

// ---------------------------------------------------------------------------
// Token schemas.

static HEX: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^#(?:[0-9a-f]{3}|[0-9a-f]{6})$").unwrap());

fn enum_of(options: &'static [&'static str]) -> S {
    S::Enum(options)
}

/// The schema of one style token, or `None` for a name that is not a token.
pub fn token_schema(name: &str) -> Option<S> {
    Some(match name {
        "surface" => enum_of(SURFACE_IDS),
        "accent" => S::Trimmed { min: None, max: None, pattern: Some((&HEX, "accent must be a hex color like #1d4ed8")) },
        "bodyFont" => enum_of(THEME_TEXT_FONTS),
        "headingFont" => enum_of(THEME_TEXT_FONTS),
        "monoFont" => enum_of(THEME_MONO_FONTS),
        "typeScale" => enum_of(&["compact", "standard", "expressive"]),
        "headingWeight" => enum_of(&["regular", "bold"]),
        "headingColor" => enum_of(&["ink", "accent"]),
        "headingStyle" => enum_of(&["plain", "rule", "bar"]),
        "spacing" => enum_of(&["tight", "normal", "airy"]),
        "corners" => enum_of(&["square", "soft", "round"]),
        "tableStyle" => enum_of(&["minimal", "lined", "striped", "grid"]),
        "paragraphStyle" => enum_of(&["spaced", "indented"]),
        "headingCase" => enum_of(&["normal", "small-caps"]),
        _ => return None,
    })
}

/// The first reason `value` is not a valid `token`, worded as Zod words it.
fn token_issue(token: &str, value: &Value) -> Option<String> {
    let schema = token_schema(token)?;
    if let Some(issue) = check(&schema, value) {
        return Some(issue.message);
    }
    if token == "bodyFont" && value.as_str() == Some("playfair-display") {
        return Some("playfair-display is a display face: use it as headingFont only".into());
    }
    None
}

/// The allowed values of an enum token, for error messages.
pub fn token_options(token: &str) -> Option<Vec<&'static str>> {
    match token {
        "bodyFont" => Some(BODY_FONTS.to_vec()),
        "accent" => None,
        _ => match token_schema(token)? {
            S::Enum(options) => Some(options.to_vec()),
            _ => None,
        },
    }
}

/// `STYLE_OVERRIDES_SCHEMA`: any subset of the tokens, each value checked, nothing else.
fn overrides_schema() -> S {
    strict_object(
        STYLE_TOKEN_NAMES
            .iter()
            .map(|name| {
                let schema = match *name {
                    // The refine on bodyFont is checked apart from the enum.
                    "bodyFont" => enum_of(BODY_FONTS),
                    other => token_schema(other).unwrap(),
                };
                (*name, schema, true)
            })
            .collect(),
    )
}

/// The first issue in a `publishing.style` value.
pub fn overrides_issue(style: &Value) -> Option<crate::schema::Issue> {
    check(&overrides_schema(), style)
}

/// The first issue in a `publishing.theme` value.
pub fn theme_issue(theme: &Value) -> Option<crate::schema::Issue> {
    check(&S::Enum(THEME_ID_LIST), theme)
}

const THEME_ID_LIST: &[&str] = &["classic", "humanities", "report", "memo", "spec", "editorial"];

// ---------------------------------------------------------------------------
// Validation of stored and requested values.

#[derive(Debug, PartialEq, Eq)]
pub struct StyleIssue {
    pub token: String,
    pub message: String,
}

/// Every reason a theme/style request is not allowed, phrased for an agent to fix.
pub fn style_issues(theme: Option<&Value>, style: Option<&Value>) -> Vec<StyleIssue> {
    let mut issues = Vec::new();
    let theme = theme.filter(|t| !t.is_null());
    if let Some(theme) = theme {
        let known = theme.as_str().is_some_and(|id| PRESETS.iter().any(|p| p.id == id));
        if !known {
            issues.push(StyleIssue { token: "theme".into(), message: format!("Unknown theme {}. Use one of: {}.", theme, theme_ids().join(", ")) });
        }
    }
    let style = style.filter(|s| !s.is_null());
    let Some(style) = style else { return issues };
    let Some(overrides) = style.as_object() else {
        issues.push(StyleIssue { token: "style".into(), message: "style must be an object of design tokens.".into() });
        return issues;
    };
    for (token, value) in overrides {
        if value.is_null() {
            continue;
        }
        if token_index(token).is_none() {
            issues.push(StyleIssue { token: token.clone(), message: format!("Unknown style token \"{token}\". Allowed: {}. There is no raw CSS.", STYLE_TOKEN_NAMES.join(", ")) });
            continue;
        }
        if let Some(message) = token_issue(token, value) {
            let allowed = token_options(token).map(|o| format!(" (allowed: {})", o.join(", "))).unwrap_or_default();
            issues.push(StyleIssue { token: token.clone(), message: format!("{message}{allowed}.") });
        }
    }
    if !issues.is_empty() {
        return issues;
    }
    // Accent contrast is checked against the surface it will sit on.
    let chosen = preset(theme);
    let surface_id = overrides.get("surface").and_then(Value::as_str).unwrap_or(chosen.tokens[0]);
    let accent_override = overrides.get("accent").and_then(Value::as_str).filter(|a| !a.is_empty());
    if let Some(accent) = accent_override {
        let background = surface_background(surface_id);
        let ratio = contrast_ratio(accent, background);
        if ratio < MIN_ACCENT_CONTRAST {
            let shade = if surface_is_dark(surface_id) { "lighter" } else { "darker" };
            issues.push(StyleIssue {
                token: "accent".into(),
                message: format!("Accent {accent} is too faint on the {surface_id} surface (contrast {ratio:.1}:1, needs {MIN_ACCENT_CONTRAST}:1). Pick a {shade} color."),
            });
        }
    }
    issues
}

fn surface_background(id: &str) -> &'static str {
    match id {
        "ivory" => "#fbf8f1",
        "mist" => "#f6f8fa",
        "slate" => "#1f2530",
        "midnight" => "#0f172a",
        "charcoal" => "#18181b",
        _ => "#ffffff",
    }
}

fn surface_is_dark(id: &str) -> bool {
    matches!(id, "slate" | "midnight" | "charcoal")
}

/// Overrides with invalid entries dropped: what a renderer may trust from stored data.
pub fn sanitize_style_overrides(style: Option<&Value>) -> Map<String, Value> {
    let mut out = Map::new();
    let Some(Value::Object(map)) = style else { return out };
    for (token, value) in map {
        if token_index(token).is_none() || token_issue(token, value).is_some() {
            continue;
        }
        // Zod hands back the parsed value: accents are trimmed.
        let parsed = if token == "accent" { value.as_str().map_or_else(|| value.clone(), |s| json!(s.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}'))) } else { value.clone() };
        out.insert(token.clone(), parsed);
    }
    out
}

// ---------------------------------------------------------------------------
// Applying a change.

/// A theme switch: `Switch(None)` clears to the default theme.
pub enum ThemeChange<'a> {
    Keep,
    Switch(Option<&'a str>),
}

/// A style change: `Clear` drops every override, `Merge` sets or (with null) removes tokens.
pub enum StyleChange<'a> {
    Keep,
    Clear,
    Merge(&'a Map<String, Value>),
}

/// Applies a theme/style change to publishing settings. Switching theme starts
/// from that preset (earlier overrides are dropped); `style` then merges token by token.
pub fn apply_style_patch(publishing: &Map<String, Value>, theme: ThemeChange, style: StyleChange) -> Map<String, Value> {
    let mut next = publishing.clone();
    if let ThemeChange::Switch(id) = theme {
        next.shift_remove("style");
        match id {
            None | Some(DEFAULT_THEME_ID) => {
                next.shift_remove("theme");
            }
            Some(id) => {
                next.insert("theme".into(), json!(id));
            }
        }
    }
    match style {
        StyleChange::Keep => {}
        StyleChange::Clear => {
            next.shift_remove("style");
        }
        StyleChange::Merge(patch) => {
            let mut merged = sanitize_style_overrides(next.get("style"));
            for (token, value) in patch {
                if value.is_null() {
                    merged.shift_remove(token);
                } else {
                    merged.insert(token.clone(), value.clone());
                }
            }
            let mut clean = sanitize_style_overrides(Some(&Value::Object(merged)));
            // Overrides equal to the preset are noise.
            let base = preset(next.get("theme"));
            let equal: Vec<String> = clean.iter().filter(|(token, value)| token_index(token).is_some_and(|i| value.as_str() == Some(base.tokens[i]))).map(|(t, _)| t.clone()).collect();
            for token in equal {
                clean.shift_remove(&token);
            }
            if clean.is_empty() {
                next.shift_remove("style");
            } else {
                next.insert("style".into(), Value::Object(clean));
            }
        }
    }
    next
}

fn number(value: f64) -> Value {
    if value.fract() == 0.0 { json!(value as i64) } else { json!(value) }
}

/// A built-in style written into publishing settings (`applyStyleValues` with that style's own values):
/// the theme and text measures are set, the style overrides cleared and `styleRef` recorded.
pub fn apply_builtin_style(publishing: &Map<String, Value>, theme_id: &str) -> Option<Map<String, Value>> {
    let preset = PRESETS.iter().find(|p| p.id == theme_id)?;
    let mut next = publishing.clone();
    if preset.id == DEFAULT_THEME_ID {
        next.shift_remove("theme");
    } else {
        next.insert("theme".into(), json!(preset.id));
    }
    next.shift_remove("style");
    next.insert("fontSize".into(), number(preset.font_size));
    next.insert("lineSpacing".into(), number(preset.line_spacing));
    next.insert("styleRef".into(), json!({ "id": format!("builtin:{}", preset.id), "name": preset.label }));
    Some(next)
}

/// The id of a built-in style named by a plain id (`report`) or a `builtin:` id.
pub fn builtin_theme_id(id: &str) -> Option<&'static str> {
    let plain = id.strip_prefix("builtin:").unwrap_or(id);
    PRESETS.iter().find(|p| p.id == plain).map(|p| p.id)
}

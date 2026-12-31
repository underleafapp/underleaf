//! Themes and style tokens: what `packages/document-core/src/{theme,style,color}.ts`
//! validate and write into `publishing.theme` / `publishing.style`. The look
//! resolution itself (CSS variables) lives with the renderers; this module owns
//! the rules for what a request may set and how a change is applied.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::constants::{CONSTANTS, PresetSpec, token_enum};
use crate::schema::{S, check, strict_object};

pub fn surface_ids() -> &'static [&'static str] { CONSTANTS.surface_ids }
pub fn text_fonts() -> &'static [&'static str] { CONSTANTS.text_fonts }
pub fn body_fonts() -> &'static [&'static str] { CONSTANTS.body_fonts }
pub fn mono_fonts() -> &'static [&'static str] { CONSTANTS.mono_fonts }
pub fn min_accent_contrast() -> f64 { CONSTANTS.min_accent_contrast }
pub fn default_theme_id() -> &'static str { CONSTANTS.default_theme_id }
pub fn style_token_names() -> &'static [&'static str] { CONSTANTS.style_token_names }
pub fn presets() -> &'static [PresetSpec] { CONSTANTS.presets }

pub fn theme_ids() -> Vec<&'static str> {
    presets().iter().map(|p| p.id).collect()
}

/// The preset for an id; an unknown or missing id is the default theme.
pub fn preset(id: Option<&Value>) -> &'static PresetSpec {
    id.and_then(Value::as_str).and_then(|id| presets().iter().find(|p| p.id == id)).unwrap_or(&presets()[0])
}

fn token_index(name: &str) -> Option<usize> {
    style_token_names().iter().position(|n| *n == name)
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

/// The schema of one style token, or `None` for a name that is not a token.
pub fn token_schema(name: &str) -> Option<S> {
    Some(match name {
        "surface" => S::Enum(surface_ids()),
        "accent" => S::Trimmed { min: None, max: None, pattern: Some((&HEX, "accent must be a hex color like #1d4ed8")) },
        "bodyFont" => S::Enum(text_fonts()),
        "headingFont" => S::Enum(text_fonts()),
        "monoFont" => S::Enum(mono_fonts()),
        other => S::Enum(token_enum(other)?),
    })
}

/// The first reason `value` is not a valid `token`, worded as Zod words it.
fn token_issue(token: &str, value: &Value) -> Option<String> {
    let schema = token_schema(token)?;
    if let Some(issue) = check(&schema, value) {
        return Some(issue.message);
    }
    if token == "bodyFont" && let Some(id) = value.as_str() && !body_fonts().contains(&id) {
        return Some(format!("{id} is a display face: use it as headingFont only"));
    }
    None
}

/// The allowed values of an enum token, for error messages.
pub fn token_options(token: &str) -> Option<Vec<&'static str>> {
    match token {
        "bodyFont" => Some(body_fonts().to_vec()),
        "accent" => None,
        _ => match token_schema(token)? {
            S::Enum(options) => Some(options.to_vec()),
            _ => None,
        },
    }
}

/// `STYLE_OVERRIDES_SCHEMA`: any subset of the tokens, each value checked, nothing else.
pub fn overrides_schema() -> S {
    strict_object(
        style_token_names()
            .iter()
            .map(|name| {
                let schema = match *name {
                    // The refine on bodyFont is checked apart from the enum.
                    "bodyFont" => S::Enum(body_fonts()),
                    other => token_schema(other).expect("style token has schema"),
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
    check(&S::Enum(&THEME_IDS), theme)
}

static THEME_IDS: std::sync::LazyLock<Vec<&str>> = std::sync::LazyLock::new(theme_ids);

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
        let known = theme.as_str().is_some_and(|id| presets().iter().any(|p| p.id == id));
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
            issues.push(StyleIssue { token: token.clone(), message: format!("Unknown style token \"{token}\". Allowed: {}. There is no raw CSS.", style_token_names().join(", ")) });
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
        let surface = crate::constants::surface(surface_id).unwrap_or(&crate::constants::CONSTANTS.surfaces[0]);
        let ratio = contrast_ratio(accent, surface.bg);
        let min_contrast = min_accent_contrast();
        if ratio < min_contrast {
            let shade = if surface.dark { "lighter" } else { "darker" };
            issues.push(StyleIssue {
                token: "accent".into(),
                message: format!("Accent {accent} is too faint on the {surface_id} surface (contrast {ratio:.1}:1, needs {min_contrast}:1). Pick a {shade} color."),
            });
        }
    }
    issues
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
        let parsed = if token == "accent" { value.as_str().map_or_else(|| value.clone(), |s| json!(crate::js::js_trim(s))) } else { value.clone() };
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
            None => {
                next.shift_remove("theme");
            }
            Some(id) if id == default_theme_id() => {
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
    let preset = presets().iter().find(|p| p.id == theme_id)?;
    let mut next = publishing.clone();
    if preset.id == default_theme_id() {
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

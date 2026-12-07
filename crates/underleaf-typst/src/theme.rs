//! The document look: a preset plus token overrides (`publishing.theme`,
//! `publishing.style`), resolved to concrete colors, fonts and sizes. Mirrors
//! `packages/document-core/src/theme.ts` for the current presets; retired
//! presets and the old `fontFamily`/`accentColor` fields are not read.

use serde_json::Value;

pub struct Surface {
    pub bg: &'static str,
    pub ink: &'static str,
    pub muted: &'static str,
    pub faint: &'static str,
    pub rule: &'static str,
    pub fill: &'static str,
    pub mark: &'static str,
    pub dark: bool,
}

fn surface(id: &str) -> Surface {
    let s = |bg, ink, muted, faint, rule, fill, mark, dark| Surface { bg, ink, muted, faint, rule, fill, mark, dark };
    match id {
        "ivory" => s("#fbf8f1", "#24211c", "#6b6457", "#9a9284", "#e2dacb", "#f2ece0", "#f8e7a1", false),
        "mist" => s("#f6f8fa", "#1c2128", "#57606a", "#8c959f", "#d0d7de", "#e9edf1", "#fdf0a6", false),
        "slate" => s("#1f2530", "#e7eaf0", "#a5aebd", "#7b8596", "#3a4253", "#283041", "#5a4d1c", true),
        "midnight" => s("#0f172a", "#e2e8f0", "#94a3b8", "#64748b", "#2c3a52", "#1a2540", "#4f461a", true),
        "charcoal" => s("#18181b", "#ececee", "#a1a1aa", "#71717a", "#3a3a40", "#232327", "#4d4419", true),
        _ => s("#ffffff", "#1b1b1b", "#5c5f66", "#8a8d93", "#d7d8db", "#f4f4f5", "#fff3a3", false),
    }
}

/// Catalog font id → the family name Typst reads from the font files.
pub fn font_family(id: &str) -> Option<&'static str> {
    Some(match id {
        "latin-modern" => "Latin Modern Roman",
        "source-serif-4" => "Source Serif 4",
        "lora" => "Lora",
        "eb-garamond" => "EB Garamond",
        "playfair-display" => "Playfair Display",
        "inter" => "Inter",
        "source-sans-3" => "Source Sans 3",
        "ibm-plex-sans" => "IBM Plex Sans",
        "jetbrains-mono" => "JetBrains Mono",
        "ibm-plex-mono" => "IBM Plex Mono",
        "source-code-pro" => "Source Code Pro",
        "caveat" => "Caveat",
        _ => return None,
    })
}

#[derive(Clone)]
pub struct Tokens {
    pub surface: String,
    pub accent: String,
    pub body_font: String,
    pub heading_font: String,
    pub mono_font: String,
    pub type_scale: String,
    pub heading_weight: String,
    pub heading_color: String,
    pub heading_style: String,
    pub spacing: String,
    pub corners: String,
    pub table_style: String,
    pub paragraph_style: String,
    pub heading_case: String,
}

struct Preset {
    id: &'static str,
    tokens: [&'static str; 14],
    chart: [&'static str; 6],
}

// surface, accent, body, heading, mono, scale, weight, heading color, heading style, spacing, corners, table, paragraph, case
const PRESETS: &[Preset] = &[
    Preset {
        id: "classic",
        tokens: ["white", "#1d4ed8", "latin-modern", "latin-modern", "jetbrains-mono", "standard", "bold", "ink", "plain", "normal", "soft", "minimal", "spaced", "normal"],
        chart: ["#1d4ed8", "#0f766e", "#c2410c", "#7c3aed", "#be123c", "#4d7c0f"],
    },
    Preset {
        id: "humanities",
        tokens: ["white", "#7f1d1d", "eb-garamond", "eb-garamond", "source-code-pro", "standard", "regular", "accent", "plain", "normal", "square", "lined", "indented", "small-caps"],
        chart: ["#7f1d1d", "#1e3a5f", "#4d6b2f", "#a16207", "#5b3a7a", "#6b6157"],
    },
    Preset {
        id: "report",
        tokens: ["white", "#1e40af", "source-serif-4", "inter", "jetbrains-mono", "standard", "bold", "ink", "rule", "normal", "soft", "lined", "spaced", "normal"],
        chart: ["#1e40af", "#0f766e", "#c2410c", "#7c3aed", "#be123c", "#4d7c0f"],
    },
    Preset {
        id: "memo",
        tokens: ["white", "#2563eb", "inter", "inter", "jetbrains-mono", "compact", "bold", "ink", "plain", "normal", "round", "striped", "spaced", "normal"],
        chart: ["#2563eb", "#14b8a6", "#f59e0b", "#8b5cf6", "#ec4899", "#64748b"],
    },
    Preset {
        id: "spec",
        tokens: ["white", "#0f766e", "ibm-plex-sans", "ibm-plex-sans", "ibm-plex-mono", "standard", "bold", "ink", "bar", "tight", "soft", "grid", "spaced", "normal"],
        chart: ["#0f766e", "#2563eb", "#d97706", "#7c3aed", "#dc2626", "#475569"],
    },
    Preset {
        id: "editorial",
        tokens: ["ivory", "#9a3412", "source-serif-4", "playfair-display", "ibm-plex-mono", "expressive", "bold", "ink", "rule", "airy", "square", "lined", "spaced", "normal"],
        chart: ["#9a3412", "#3f6212", "#1e3a8a", "#a16207", "#6b21a8", "#57534e"],
    },
];

const TOKEN_NAMES: [&str; 14] = [
    "surface", "accent", "bodyFont", "headingFont", "monoFont", "typeScale", "headingWeight", "headingColor", "headingStyle", "spacing", "corners",
    "tableStyle", "paragraphStyle", "headingCase",
];

pub struct Theme {
    pub tokens: Tokens,
    pub surface: Surface,
    pub accent: String,
    /// Accent mixed into the page: table stripes and tints.
    pub accent_soft: String,
    pub heading: String,
    pub chart: Vec<String>,
    /// Corner radius in pt.
    pub radius: f64,
    pub body_family: &'static str,
    pub heading_family: &'static str,
    pub mono_family: &'static str,
    /// h1..h6 in em of the body size.
    pub scale: [f64; 6],
    /// Paragraph gap and the space above headings, in em.
    pub paragraph_space: f64,
    pub heading_space: f64,
}

fn hex(value: &str) -> Option<(f64, f64, f64)> {
    let h = value.trim().strip_prefix('#')?;
    let full: String = match h.len() {
        3 => h.chars().flat_map(|c| [c, c]).collect(),
        6 => h.to_string(),
        _ => return None,
    };
    let n = u32::from_str_radix(&full, 16).ok()?;
    Some((((n >> 16) & 255) as f64, ((n >> 8) & 255) as f64, (n & 255) as f64))
}

fn luminance(value: &str) -> f64 {
    let Some((r, g, b)) = hex(value) else { return 0.0 };
    let lin = |c: f64| {
        let c = c / 255.0;
        if c <= 0.03928 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
    };
    0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

pub fn contrast(a: &str, b: &str) -> f64 {
    let (x, y) = (luminance(a), luminance(b));
    (x.max(y) + 0.05) / (x.min(y) + 0.05)
}

/// `a` mixed toward `b` by `t` (0 = a, 1 = b).
pub fn mix(a: &str, b: &str, t: f64) -> String {
    let (Some(x), Some(y)) = (hex(a), hex(b)) else { return a.to_string() };
    let m = |p: f64, q: f64| (p + (q - p) * t).round().clamp(0.0, 255.0) as u8;
    format!("#{:02x}{:02x}{:02x}", m(x.0, y.0), m(x.1, y.1), m(x.2, y.2))
}

const MIN_ACCENT_CONTRAST: f64 = 3.0;

pub fn is_hex(value: &str) -> bool {
    hex(value).is_some()
}

impl Theme {
    pub fn resolve(publishing: &Value) -> Theme {
        let preset = PRESETS.iter().find(|p| publishing.get("theme").and_then(Value::as_str) == Some(p.id)).unwrap_or(&PRESETS[0]);
        let mut values: Vec<String> = preset.tokens.iter().map(|s| s.to_string()).collect();
        if let Some(style) = publishing.get("style").and_then(Value::as_object) {
            for (i, name) in TOKEN_NAMES.iter().enumerate() {
                if let Some(v) = style.get(*name).and_then(Value::as_str) {
                    let ok = match *name {
                        "accent" => is_hex(v),
                        "bodyFont" => font_family(v).is_some() && v != "playfair-display",
                        "headingFont" | "monoFont" => font_family(v).is_some(),
                        _ => true,
                    };
                    if ok {
                        values[i] = v.to_string();
                    }
                }
            }
        }
        let t = Tokens {
            surface: values[0].clone(),
            accent: values[1].clone(),
            body_font: values[2].clone(),
            heading_font: values[3].clone(),
            mono_font: values[4].clone(),
            type_scale: values[5].clone(),
            heading_weight: values[6].clone(),
            heading_color: values[7].clone(),
            heading_style: values[8].clone(),
            spacing: values[9].clone(),
            corners: values[10].clone(),
            table_style: values[11].clone(),
            paragraph_style: values[12].clone(),
            heading_case: values[13].clone(),
        };
        let surface = surface(&t.surface);
        let mut accent = t.accent.to_lowercase();
        if contrast(&accent, surface.bg) < MIN_ACCENT_CONTRAST {
            accent = if contrast(preset.tokens[1], surface.bg) >= MIN_ACCENT_CONTRAST { preset.tokens[1].into() } else { surface.ink.into() };
        }
        const DARK_SURFACE_CHART: [&str; 6] = ["#38bdf8", "#34d399", "#fbbf24", "#a78bfa", "#f472b6", "#94a3b8"];
        let preset_chart: [&str; 6] = if preset.chart.iter().all(|c| contrast(c, surface.bg) >= 1.8) {
            preset.chart
        } else if surface.dark {
            DARK_SURFACE_CHART
        } else {
            PRESETS[0].chart
        };
        let mut chart = vec![accent.clone()];
        chart.extend(preset_chart[1..].iter().chain(preset_chart[..1].iter()).filter(|c| c.to_lowercase() != accent).map(|c| c.to_string()));
        chart.truncate(6);
        let scale = match t.type_scale.as_str() {
            "compact" => [1.4, 1.2, 1.08, 1.0, 1.0, 0.92],
            "expressive" => [2.05, 1.5, 1.2, 1.04, 1.0, 0.92],
            _ => [1.55, 1.28, 1.1, 1.0, 1.0, 0.92],
        };
        let (paragraph_space, heading_space) = match t.spacing.as_str() {
            "tight" => (0.45, 1.1),
            "airy" => (0.85, 1.7),
            _ => (0.62, 1.35),
        };
        let radius = match t.corners.as_str() {
            "square" => 0.0,
            "round" => 7.0,
            _ => 3.0,
        };
        Theme {
            accent_soft: mix(&accent, surface.bg, if surface.dark { 0.82 } else { 0.9 }),
            heading: if t.heading_color == "accent" { accent.clone() } else { surface.ink.to_string() },
            body_family: font_family(&t.body_font).unwrap_or("Latin Modern Roman"),
            heading_family: font_family(&t.heading_font).unwrap_or("Latin Modern Roman"),
            mono_family: font_family(&t.mono_font).unwrap_or("JetBrains Mono"),
            accent,
            chart,
            radius,
            scale,
            paragraph_space,
            heading_space,
            surface,
            tokens: t,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_to_classic_and_applies_overrides() {
        let theme = Theme::resolve(&serde_json::json!({}));
        assert_eq!(theme.body_family, "Latin Modern Roman");
        assert_eq!(theme.accent, "#1d4ed8");
        let theme = Theme::resolve(&serde_json::json!({"theme": "memo", "style": {"accent": "#0f766e", "bodyFont": "playfair-display"}}));
        assert_eq!(theme.body_family, "Inter");
        assert_eq!(theme.accent, "#0f766e");
        assert_eq!(theme.chart[0], "#0f766e");
    }

    #[test]
    fn faint_accent_falls_back() {
        let theme = Theme::resolve(&serde_json::json!({"style": {"accent": "#fafafa"}}));
        assert_eq!(theme.accent, "#1d4ed8");
    }
}

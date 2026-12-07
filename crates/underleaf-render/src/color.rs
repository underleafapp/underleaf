//! `normalizeColor`: a CSS colour (name, hex, rgb or rgba) as lowercase `#rrggbb` or `#rrggbbaa`.

use regex::Regex;
use std::sync::OnceLock;

pub fn normalize_color(c: Option<&str>) -> Option<String> {
    let c = c?;
    if c.is_empty() {
        return None;
    }
    let t = c.trim();
    let named = match t.to_lowercase().as_str() {
        "black" => "#000000",
        "white" => "#ffffff",
        "red" => "#ff0000",
        "green" => "#008000",
        "blue" => "#0000ff",
        "yellow" => "#ffff00",
        "gray" | "grey" => "#808080",
        "silver" => "#c0c0c0",
        "maroon" => "#800000",
        "purple" => "#800080",
        "fuchsia" => "#ff00ff",
        "lime" => "#00ff00",
        "olive" => "#808000",
        "navy" => "#000080",
        "teal" => "#008080",
        "aqua" => "#00ffff",
        "transparent" => "#00000000",
        _ => "",
    };
    if !named.is_empty() {
        return Some(named.into());
    }
    let hex = t.strip_prefix('#').unwrap_or(t);
    if matches!(hex.len(), 3 | 6 | 8) && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return Some(format!("#{}", hex.to_lowercase()));
    }
    static RGBA: OnceLock<Regex> = OnceLock::new();
    let re = RGBA.get_or_init(|| Regex::new(r"(?i)^rgba?\(\s*(-?[\d.]+)(%?)\s*,\s*(-?[\d.]+)(%?)\s*,\s*(-?[\d.]+)(%?)(?:\s*,\s*(-?[\d.]+)(%?))?\s*\)$").unwrap());
    let m = re.captures(t)?;
    let mut bytes = Vec::new();
    for i in [1usize, 3, 5] {
        let v: f64 = m[i].parse().ok()?;
        let scaled = crate::jsnum::round(v * if m[i + 1].is_empty() { 1.0 } else { 2.55 });
        if !scaled.is_finite() || !(0.0..=255.0).contains(&scaled) {
            return None;
        }
        bytes.push(scaled as u8);
    }
    let alpha = match m.get(7) {
        None => 1.0,
        Some(a) => a.as_str().parse::<f64>().ok()? / if m.get(8).is_some_and(|p| !p.as_str().is_empty()) { 100.0 } else { 1.0 },
    };
    if !(0.0..=1.0).contains(&alpha) {
        return None;
    }
    if alpha < 1.0 {
        bytes.push(crate::jsnum::round(alpha * 255.0) as u8);
    }
    Some(format!("#{}", bytes.iter().map(|b| format!("{b:02x}")).collect::<String>()))
}

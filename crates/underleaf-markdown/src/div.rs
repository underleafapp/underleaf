//! Pandoc fenced divs (`underleaf-md-div.ts`):
//!
//! ```text
//! ::: {.theorem #thm-main title="Main result"}
//! Body blocks…
//! :::
//! ```
//!
//! The class names the block: a theorem kind, `.callout`, `.columns` or `.column`.
//! `#id` names it and `key="…"` values are JSON strings. Anything else inside the
//! braces leaves the line as ordinary text.

use std::sync::LazyLock;

use regex::Regex;

pub const THEOREM_KINDS: [&str; 8] = ["theorem", "lemma", "proposition", "corollary", "definition", "remark", "example", "proof"];
pub const CALLOUT_VARIANTS: [&str; 6] = ["info", "warning", "tip", "note", "success", "error"];

/// `::: {attributes}` at the start of a line. Group 1 is the colon run, group 2 the attributes.
pub static DIV_OPENER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(:{3,})[ \t]*\{(.*)\}[ \t]*$").unwrap());
/// A closing `:::` line (any run of three or more colons).
pub static DIV_CLOSER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}:{3,}[ \t]*$").unwrap());
static TOKEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"^[ \t]*(?:\.([a-z]+)|#([^\s{}\\\x{e000}-\x{e00f}]{1,256})|([a-z]+)=("(?:[^"\\]|\\.)*"))"#).unwrap());
static FENCE_OPEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(`{3,}|~{3,})").unwrap());
static FENCE_CLOSE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(`{3,}|~{3,})[ \t]*$").unwrap());

#[derive(Clone, Debug, PartialEq)]
pub struct DivAttributes {
    pub kind: String,
    pub id: Option<String>,
    /// `key="…"` values in the order written.
    pub values: Vec<(String, String)>,
}

fn is_div_class(value: &str) -> bool {
    matches!(value, "callout" | "columns" | "column") || THEOREM_KINDS.contains(&value)
}

pub fn parse_div_attributes(text: &str) -> Option<DivAttributes> {
    let mut kind: Option<String> = None;
    let mut id: Option<String> = None;
    let mut values: Vec<(String, String)> = vec![];
    let mut rest = text;
    while let Some(caps) = TOKEN.captures(rest) {
        let whole = caps.get(0).unwrap();
        if let Some(class) = caps.get(1) {
            if kind.is_some() || !is_div_class(class.as_str()) {
                return None;
            }
            kind = Some(class.as_str().to_string());
        } else if let Some(found) = caps.get(2) {
            if id.is_some() {
                return None;
            }
            id = Some(found.as_str().to_string());
        } else {
            let key = caps.get(3).unwrap().as_str();
            if values.iter().any(|(k, _)| k == key) {
                return None;
            }
            let decoded: String = serde_json::from_str(caps.get(4).unwrap().as_str()).ok()?;
            if decoded.is_empty() {
                return None;
            }
            values.push((key.to_string(), decoded));
        }
        rest = &rest[whole.end()..];
    }
    let kind = kind?;
    if !rest.trim().is_empty() {
        return None;
    }
    let allowed: &[&str] = match kind.as_str() {
        "callout" => &["variant", "icon", "title"],
        "columns" => &[],
        "column" => &["width"],
        _ => &["title"],
    };
    if values.iter().any(|(k, _)| !allowed.contains(&k.as_str())) {
        return None;
    }
    if let Some((_, variant)) = values.iter().find(|(k, _)| k == "variant") {
        if !CALLOUT_VARIANTS.contains(&variant.as_str()) {
            return None;
        }
    }
    Some(DivAttributes { kind, id, values })
}

/// Index of the line that closes the div whose body starts at `from`, or `None`.
/// Code fences are skipped and nested openers must be closed first.
pub fn find_div_close(lines: &[&str], from: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut fence: Option<(char, usize)> = None;
    for (index, line) in lines.iter().enumerate().skip(from) {
        if let Some((ch, length)) = fence {
            if let Some(close) = FENCE_CLOSE.captures(line) {
                let run = &close[1];
                if run.starts_with(ch) && run.len() >= length {
                    fence = None;
                }
            }
            continue;
        }
        if let Some(open) = FENCE_OPEN.captures(line) {
            let run = &open[1];
            fence = Some((run.chars().next().unwrap(), run.len()));
            continue;
        }
        if let Some(opener) = DIV_OPENER.captures(line) {
            if parse_div_attributes(&opener[2]).is_some() {
                depth += 1;
                continue;
            }
        }
        if DIV_CLOSER.is_match(line) {
            if depth == 0 {
                return Some(index);
            }
            depth -= 1;
        }
    }
    None
}

/// For every div opener (outside code fences), the line that closes it, found in one pass by the same rules as
/// [`find_div_close`]: scanning on from each opener took the square of the length when thousands were never closed.
pub fn div_closes(lines: &[&str]) -> std::collections::HashMap<usize, usize> {
    let mut closes = std::collections::HashMap::new();
    let mut open: Vec<usize> = vec![];
    let mut fence: Option<(char, usize)> = None;
    for (index, line) in lines.iter().enumerate() {
        if let Some((ch, length)) = fence {
            if let Some(close) = FENCE_CLOSE.captures(line) {
                let run = &close[1];
                if run.starts_with(ch) && run.len() >= length {
                    fence = None;
                }
            }
            continue;
        }
        if let Some(found) = FENCE_OPEN.captures(line) {
            let run = &found[1];
            fence = Some((run.chars().next().unwrap(), run.len()));
            continue;
        }
        if let Some(opener) = DIV_OPENER.captures(line) {
            if parse_div_attributes(&opener[2]).is_some() {
                open.push(index);
                continue;
            }
        }
        if DIV_CLOSER.is_match(line) {
            if let Some(opener) = open.pop() {
                closes.insert(opener, index);
            }
        }
    }
    closes
}

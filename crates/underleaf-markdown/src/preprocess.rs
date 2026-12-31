//! Turns Underleaf-only syntax (`{#id}`, citations, captured fences) into
//! sentinels so the standard Markdown parser sees ordinary Markdown.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;

use crate::chat::normalize_tex_math_delimiters;
use crate::div::{DIV_OPENER, div_closes, parse_div_attributes};
use crate::shared::{BRACED_KEY, CITE_CLOSE, CITE_OPEN, FENCE_CLOSE, FENCE_OPEN, ID_CLOSE, ID_OPEN, image_attributes, strip_sentinels};
use crate::syntax::opaque_ranges;

#[derive(Clone, Debug, PartialEq)]
pub struct CapturedFence {
    /// `underleaf`, `bibtex`, `div`, `chart`, `plot`, `drawing`, `mermaid`, `terminal` or `entry`.
    pub kind: String,
    /// Text after the language word on the opening fence line.
    pub info: String,
    pub body: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum CitationToken {
    Group { keys: Vec<String>, locator: Option<String>, prose: bool },
    Bare { key: String, number: bool, page: bool },
}

#[derive(Debug)]
pub struct Preprocessed {
    /// Standard Markdown with sentinels in place of Underleaf-only syntax.
    pub source: String,
    pub fences: Vec<CapturedFence>,
    pub citations: Vec<CitationToken>,
    /// Every `{#id}` and fence ID the Markdown declares.
    pub declared_ids: HashSet<String>,
}

const ID: &str = r"[^\s{}\\]{1,256}";

fn re(pattern: String) -> Regex {
    Regex::new(&pattern).unwrap()
}

static STANDALONE_ID: LazyLock<Regex> = LazyLock::new(|| re(format!(r"^ {{0,3}}\{{#({ID})\}}[ \t]*$")));
static MATH_FENCE: LazyLock<Regex> = LazyLock::new(|| re(format!(r"^ {{0,3}}\$\$[ \t]*(?:\{{#({ID})\}}[ \t]*)?$")));
/// A line holding only `{pagebreak}` (or LaTeX's `\newpage` / `\pagebreak`) is a page break.
static PAGE_BREAK_LINE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(?:\{pagebreak\}|\\newpage|\\pagebreak)[ \t]*$").unwrap());
static MATH_ONE_LINE: LazyLock<Regex> = LazyLock::new(|| re(format!(r"^ {{0,3}}\$\$([^$]+)\$\$[ \t]*(?:\{{#({ID})\}}[ \t]*)?$")));
static SOLE_IMAGE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}!\[.*\]\(.*\)$").unwrap());
static FENCE_OPENER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$").unwrap());
static CAPTURED_LANGUAGE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^(underleaf|bibtex|chart|plot|drawing|mermaid|terminal|entry)").unwrap());
pub static FENCE_INFO_ID: LazyLock<Regex> = LazyLock::new(|| re(format!(r"\{{#({ID})\}}")));
/// Pandoc writes attributes inside the braces: `{#fig-a caption="X" width="60%"}`.
pub static PANDOC_INFO_ATTRIBUTES: LazyLock<Regex> = LazyLock::new(|| re(format!(r"\{{#({ID})[ \t]+([^{{}}]*)\}}")));
static MATH_INNER_ID: LazyLock<Regex> = LazyLock::new(|| re(format!(r"(?:\\(?:quad|qquad)[ \t]*)?\{{#({ID})\}}[ \t]*$")));
static PLAIN_ID: LazyLock<Regex> = LazyLock::new(|| re(format!("^{ID}$")));
static LIST_ITEM_LINE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*(?:[-*+]|\d+[.)])\s").unwrap());
static FENCE_CLOSER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(`{3,}|~{3,})[ \t]*(?:\{#([^\s{}\\]{1,256})\}[ \t]*)?$").unwrap());
static JSON_ID_FIELD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""id"\s*:"#).unwrap());

/// A chart or drawing fence may name itself with an "id" field in its JSON.
fn json_body_id(kind: &str, body: &str) -> Option<String> {
    if kind == "mermaid" || kind == "terminal" || !JSON_ID_FIELD.is_match(body) {
        return None;
    }
    let value: Value = serde_json::from_str(body).ok()?;
    let id = value.as_object()?.get("id")?.as_str()?;
    PLAIN_ID.is_match(id).then(|| id.to_string())
}

/// `rest {#id}` at the end of a line.
fn trailing_id(line: &str) -> Option<(String, String)> {
    let trimmed = line.trim_end();
    if !trimmed.ends_with('}') {
        return None;
    }
    let open = trimmed.rfind("{#")?;
    if trimmed[..open].ends_with('\\') {
        return None;
    }
    let id = &trimmed[open + 2..trimmed.len() - 1];
    PLAIN_ID.is_match(id).then(|| (trimmed[..open].trim_end().to_string(), id.to_string()))
}

/// Pandoc's rule for single-dollar math: `$` opens math only before a non-space
/// and closes it only after a non-space and not before a digit. Pairs that
/// break it ("$5 and $10") are prices, so their opener is escaped.
fn protect_currency(line: &str) -> String {
    if !line.contains('$') {
        return line.to_string();
    }
    if line.starts_with('\t') || (line.starts_with("    ") && !LIST_ITEM_LINE.is_match(line)) {
        return line.to_string();
    }
    let chars: Vec<char> = line.chars().collect();
    let at = |i: usize| chars.get(i).copied();
    let mut out = String::new();
    let mut index = 0;
    while index < chars.len() {
        let c = chars[index];
        if c == '\\' {
            out.extend(chars[index..(index + 2).min(chars.len())].iter());
            index += 2;
            continue;
        }
        if c == '`' {
            let mut run = 1;
            while at(index + run) == Some('`') {
                run += 1;
            }
            let needle: String = "`".repeat(run);
            let rest: String = chars[index + run..].iter().collect();
            let end = match rest.find(&needle) {
                Some(byte) => index + run + rest[..byte].chars().count() + run,
                None => index + run,
            };
            out.extend(chars[index..end].iter());
            index = end;
            continue;
        }
        if c == '$' && at(index + 1) == Some('$') {
            out.push_str("$$");
            index += 2;
            continue;
        }
        if c == '$' {
            let mut close = index + 1;
            while close < chars.len() && chars[close] != '$' {
                close += if chars[close] == '\\' { 2 } else { 1 };
            }
            if close >= chars.len() || at(close + 1) == Some('$') {
                out.push(c);
                index += 1;
                continue;
            }
            let opens = !at(index + 1).unwrap_or(' ').is_whitespace();
            let closes = !at(close - 1).unwrap_or(' ').is_whitespace() && !at(close + 1).unwrap_or(' ').is_ascii_digit();
            if opens && closes {
                out.extend(chars[index..=close].iter());
                index = close + 1;
            } else {
                out.push_str("\\$");
                index += 1;
            }
            continue;
        }
        out.push(c);
        index += 1;
    }
    out
}

fn id_line(id: &str) -> Vec<String> {
    vec![String::new(), format!("{ID_OPEN}{id}{ID_CLOSE}"), String::new()]
}

// GFM pads a trailing Pandoc caption with empty cells unless the table ends
// first. Only split after a pipe table, leaving ordinary prose and code intact.
fn follows_table(lines: &[&str]) -> bool {
    lines.iter().rev().take_while(|row| row.contains('|')).any(|row| {
        let cells = row.trim().trim_matches('|');
        !cells.is_empty() && cells.split('|').all(|cell| {
            let rule = cell.trim().trim_matches(':');
            !rule.is_empty() && rule.bytes().all(|b| b == b'-')
        })
    })
}

fn scan_lines(source: &str, fences: &mut Vec<CapturedFence>, declared: &mut HashSet<String>) -> String {
    let lines: Vec<&str> = source.split('\n').collect();
    // Each div opener's closing line, found once (scanning on from every opener took seconds for thousands).
    let closes = div_closes(&lines);
    let mut out: Vec<String> = vec![];
    let mut fence: Option<(char, usize)> = None;
    let mut math = false;
    let mut math_id: Option<String> = None;
    let mut index = 0;
    macro_rules! declare {
        ($id:expr) => {{
            declared.insert($id.to_string());
            $id.to_string()
        }};
    }
    while index < lines.len() {
        let line = lines[index];
        if let Some((ch, length)) = fence {
            if let Some(close) = FENCE_CLOSER.captures(line) {
                let run = &close[1];
                if run.starts_with(ch) && run.len() >= length {
                    fence = None;
                    // "``` {#lst-a}": an ID on the closing line names the block.
                    if let Some(id) = close.get(2) {
                        out.push(run.to_string());
                        out.extend(id_line(&declare!(id.as_str())));
                        index += 1;
                        continue;
                    }
                }
            }
            out.push(line.to_string());
            index += 1;
            continue;
        }
        if math {
            if let Some(close) = MATH_FENCE.captures(line) {
                math = false;
                out.push("$$".into());
                let id = close.get(1).map(|m| m.as_str().to_string()).or(math_id.clone());
                if let Some(c) = close.get(1) {
                    declared.insert(c.as_str().to_string());
                }
                if let Some(id) = id {
                    out.extend(id_line(&id));
                }
                index += 1;
                continue;
            }
            out.push(line.to_string());
            index += 1;
            continue;
        }
        if let Some(div) = DIV_OPENER.captures(line) {
            if parse_div_attributes(&div[2]).is_some() {
                if let Some(&close) = closes.get(&index) {
                    fences.push(CapturedFence { kind: "div".into(), info: div[2].trim().to_string(), body: lines[index + 1..close].join("\n") });
                    out.extend([String::new(), format!("{FENCE_OPEN}{}{FENCE_CLOSE}", fences.len() - 1), String::new()]);
                    index = close + 1;
                    continue;
                }
            }
        }
        if let Some(open) = FENCE_OPENER.captures(line) {
            let marker = open[2].to_string();
            if !(marker.starts_with('`') && open[3].contains('`')) {
                let info = open[3].trim().to_string();
                let captured = if open[1].is_empty() {
                    CAPTURED_LANGUAGE.captures(&info).and_then(|c| {
                        let rest = &info[c.get(0)?.end()..];
                        (rest.is_empty() || rest.starts_with(char::is_whitespace) || rest.starts_with('{')).then(|| (c[1].to_lowercase(), rest.trim_start().to_string()))
                    })
                } else {
                    None
                };
                let marker_char = marker.chars().next().unwrap_or('`');
                let mut end = index + 1;
                let mut closing_id: Option<String> = None;
                while end < lines.len() {
                    if let Some(close) = FENCE_CLOSER.captures(lines[end]) {
                        if close[1].starts_with(marker_char) && close[1].len() >= marker.len() {
                            closing_id = close.get(2).map(|m| m.as_str().to_string());
                            break;
                        }
                    }
                    end += 1;
                }
                if let Some((kind, rest)) = captured {
                    let visual = matches!(kind.as_str(), "chart" | "plot" | "drawing" | "mermaid" | "terminal" | "entry");
                    let written = match &closing_id {
                        Some(id) if !FENCE_INFO_ID.is_match(&rest) => format!("{{#{id}}} {rest}"),
                        _ => rest.clone(),
                    };
                    let info = if visual { PANDOC_INFO_ATTRIBUTES.replace_all(&written, |c: &regex::Captures| format!("{{#{}}} {}", &c[1], c[2].trim())).into_owned() } else { written };
                    let body = lines[index + 1..end.min(lines.len())].join("\n");
                    if visual {
                        let info_id = FENCE_INFO_ID.captures(&info).map(|c| c[1].to_string()).or_else(|| json_body_id(&kind, &body));
                        if let Some(id) = info_id {
                            declared.insert(id);
                        }
                    }
                    fences.push(CapturedFence { kind, info: info.trim().to_string(), body });
                    out.extend([String::new(), format!("{FENCE_OPEN}{}{FENCE_CLOSE}", fences.len() - 1), String::new()]);
                    index = end.min(lines.len() - 1) + 1;
                    continue;
                }
                fence = Some((marker_char, marker.len()));
                out.push(line.to_string());
                index += 1;
                continue;
            }
        }
        if let Some(one) = MATH_ONE_LINE.captures(line) {
            let inner = if one.get(2).is_some() { None } else { MATH_INNER_ID.captures(&one[1]) };
            let body = match &inner {
                Some(m) => m.get(0).map_or(&one[1], |whole| &one[1][..whole.start()]),
                None => &one[1],
            };
            out.extend(["$$".to_string(), body.trim().to_string(), "$$".to_string()]);
            let id = one.get(2).map(|m| m.as_str().to_string()).or_else(|| inner.map(|m| m[1].to_string()));
            if let Some(id) = id {
                out.extend(id_line(&declare!(id)));
            }
            index += 1;
            continue;
        }
        if let Some(open) = MATH_FENCE.captures(line) {
            math = true;
            math_id = open.get(1).map(|m| declare!(m.as_str()));
            out.push("$$".into());
            index += 1;
            continue;
        }
        if PAGE_BREAK_LINE.is_match(line) {
            fences.push(CapturedFence { kind: "underleaf".into(), info: String::new(), body: r#"{"type":"pagebreak","children":[{"text":""}]}"#.to_string() });
            out.extend([String::new(), format!("{FENCE_OPEN}{}{FENCE_CLOSE}", fences.len() - 1), String::new()]);
            index += 1;
            continue;
        }
        if let Some(standalone) = STANDALONE_ID.captures(line) {
            out.extend(id_line(&declare!(&standalone[1])));
            index += 1;
            continue;
        }
        if let Some(attributes) = image_attributes(line) {
            out.push(attributes.image);
            if let Some(id) = attributes.id {
                out.extend(id_line(&declare!(id)));
            }
            index += 1;
            continue;
        }
        if (line.starts_with(": ") || line.starts_with("Table:")) && follows_table(&lines[..index]) {
            out.push(String::new());
        }
        if let Some((rest, id)) = trailing_id(line) {
            declare!(id);
            if rest.trim().is_empty() {
                out.extend(id_line(&id));
            } else if SOLE_IMAGE.is_match(&rest) {
                out.push(rest);
                out.extend(id_line(&id));
            } else {
                out.push(format!("{} {ID_OPEN}{id}{ID_CLOSE}", protect_currency(&rest)));
            }
            index += 1;
            continue;
        }
        out.push(protect_currency(line));
        index += 1;
    }
    out.join("\n")
}

/// A citation key at `start`: `{anything}` or a plain word. In a group (`unicode`) a plain key may hold
/// letters of any script, so `[@müller2020]` is read whole and reported, not cut to `m`; a bare `@müller`
/// is left as text.
fn read_key(chars: &[char], start: usize, unicode: bool) -> Option<(String, usize)> {
    if chars.get(start) == Some(&'{') {
        let close = chars[start..].iter().position(|c| *c == '}')? + start;
        if close - start > 258 {
            return None;
        }
        let key: String = chars[start + 1..close].iter().collect();
        return BRACED_KEY.is_match(&key).then_some((key, close + 1));
    }
    let word = |c: char| if unicode { c.is_alphanumeric() } else { c.is_ascii_alphanumeric() } || c == '_';
    if !chars.get(start).is_some_and(|c| word(*c)) {
        return None;
    }
    let mut end = start + 1;
    while chars.get(end).is_some_and(|c| word(*c) || ":.-".contains(*c)) {
        end += 1;
    }
    // The key may not end on `:.-`.
    while end > start + 1 && !word(chars[end - 1]) {
        end -= 1;
    }
    // An accented letter right after means the key was cut (`@müller`); CJK text runs on without spaces.
    if chars.get(end).is_some_and(|c| c.is_alphanumeric() && (*c as u32) < 0x2E80) {
        return None;
    }
    (end - start <= 256).then(|| (chars[start..end].iter().collect(), end))
}

/// Pandoc's prefix, `[see @k2, ch. 3]`: a few words before the first key. The words stay text before the citation.
fn read_prefixed_group(chars: &[char], start: usize) -> Option<(String, CitationToken, usize)> {
    let mut at = start + 1;
    while at < chars.len() && at - start <= 40 {
        let c = chars[at];
        if (c == '@' || (c == '-' && chars.get(at + 1) == Some(&'@'))) && chars[at - 1] == ' ' {
            let prefix: String = chars[start + 1..at].iter().collect();
            let prefix = crate::shared::js_trim(&prefix).to_string();
            if prefix.is_empty() || !prefix.chars().any(char::is_alphabetic) {
                return None;
            }
            let (token, end) = read_group_from(chars, at)?;
            return Some((prefix, token, end));
        }
        if "[]@;\n\\$`*_<>{}".contains(c) {
            return None;
        }
        at += 1;
    }
    None
}

fn read_group_from(chars: &[char], first: usize) -> Option<(CitationToken, usize)> {
    let mut position = first;
    let mut keys = vec![];
    let mut locator = None;
    loop {
        while chars.get(position) == Some(&' ') {
            position += 1;
        }
        if chars.get(position) == Some(&'-') {
            position += 1;
        }
        if chars.get(position) != Some(&'@') {
            return None;
        }
        let (key, end) = read_key(chars, position + 1, true)?;
        keys.push(key);
        position = end;
        while chars.get(position) == Some(&' ') {
            position += 1;
        }
        if chars.get(position) == Some(&',') {
            let mut stop = position + 1;
            while stop < chars.len() && !"];[\n".contains(chars[stop]) {
                stop += 1;
            }
            let found: String = chars[position + 1..stop].iter().collect();
            let found = crate::shared::js_trim(&found).to_string();
            if found.is_empty() {
                return None;
            }
            locator = Some(found);
            position = stop;
        }
        match chars.get(position) {
            Some(';') => {
                position += 1;
                continue;
            }
            Some(']') => {
                position += 1;
                break;
            }
            _ => return None,
        }
    }
    let suffix: Vec<char> = "{.prose}".chars().collect();
    let prose = chars.len() >= position + suffix.len() && chars[position..position + suffix.len()] == suffix[..];
    if prose {
        position += suffix.len();
    } else if matches!(chars.get(position), Some('(' | '[')) {
        return None;
    }
    Some((CitationToken::Group { keys, locator, prose }, position))
}

fn boundary(chars: &[char], index: usize) -> bool {
    let previous = if index == 0 { None } else { Some(chars[index - 1]) };
    if let Some(p) = previous {
        if p.is_alphanumeric() || "_./:@+%#&=?\\-".contains(p) {
            return false;
        }
    }
    !(previous == Some('(') && index >= 2 && chars[index - 2] == ']')
}

fn scan_citations(text: &str, tokens: &mut Vec<CitationToken>) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::new();
    let mut index = 0;
    while index < chars.len() {
        let c = chars[index];
        let previous = if index == 0 { None } else { Some(chars[index - 1]) };
        if c == '[' && chars.get(index + 1) == Some(&'@') && !previous.is_some_and(|p| matches!(p, '\\' | '!' | ']')) {
            if let Some((token, end)) = read_group_from(&chars, index + 1) {
                tokens.push(token);
                out.push_str(&format!("{CITE_OPEN}{}{CITE_CLOSE}", tokens.len() - 1));
                index = end;
                continue;
            }
        }
        if c == '[' && !previous.is_some_and(|p| matches!(p, '\\' | '!' | ']')) {
            if let Some((prefix, token, end)) = read_prefixed_group(&chars, index) {
                tokens.push(token);
                out.push_str(&format!("{prefix} {CITE_OPEN}{}{CITE_CLOSE}", tokens.len() - 1));
                index = end;
                continue;
            }
        }
        if (c == '@' || (c == '-' && chars.get(index + 1) == Some(&'@'))) && boundary(&chars, index) {
            let number = c == '-';
            if let Some((key, end)) = read_key(&chars, index + if number { 2 } else { 1 }, false) {
                let page_suffix: Vec<char> = "{.page}".chars().collect();
                let page = !number && chars.len() >= end + page_suffix.len() && chars[end..end + page_suffix.len()] == page_suffix[..];
                tokens.push(CitationToken::Bare { key, number, page });
                out.push_str(&format!("{CITE_OPEN}{}{CITE_CLOSE}", tokens.len() - 1));
                index = if page { end + page_suffix.len() } else { end };
                continue;
            }
        }
        out.push(c);
        index += 1;
    }
    out
}

pub fn preprocess_markdown(markdown: &str) -> Preprocessed {
    let unified = markdown.replace("\r\n", "\n").replace('\r', "\n");
    let unified = strip_sentinels(&unified);
    let normalized = normalize_tex_math_delimiters(&unified);
    let mut fences = vec![];
    let mut declared_ids = HashSet::new();
    let scanned = scan_lines(&normalized, &mut fences, &mut declared_ids);
    let mut citations = vec![];
    let mut result = String::new();
    let mut cursor = 0;
    for (start, end) in opaque_ranges(&scanned) {
        if start < cursor || !scanned.is_char_boundary(start) || !scanned.is_char_boundary(end) {
            continue;
        }
        result.push_str(&scan_citations(&scanned[cursor..start], &mut citations));
        result.push_str(&scanned[start..end]);
        cursor = end;
    }
    result.push_str(&scan_citations(&scanned[cursor..], &mut citations));
    for fence in &fences {
        match fence.kind.as_str() {
            "div" => {
                if let Some(id) = parse_div_attributes(&fence.info).and_then(|a| a.id) {
                    declared_ids.insert(id);
                }
                declared_ids.extend(preprocess_markdown(&fence.body).declared_ids);
            }
            "bibtex" => {
                if let Some(c) = FENCE_INFO_ID.captures(&fence.info) {
                    declared_ids.insert(c[1].to_string());
                }
            }
            _ => {
                if let Ok(parsed) = serde_json::from_str::<Value>(&fence.body) {
                    let items = match parsed {
                        Value::Array(items) => items,
                        other => vec![other],
                    };
                    for node in items {
                        if let Some(id) = node.get("id").and_then(Value::as_str) {
                            declared_ids.insert(id.to_string());
                        }
                    }
                }
            }
        }
    }
    Preprocessed { source: result, fences, citations, declared_ids }
}

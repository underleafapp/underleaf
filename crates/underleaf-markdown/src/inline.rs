//! Inline half of the serializer (`underleaf-md-inline.ts`). Every function
//! returns `None` when the content has no faithful Markdown spelling, and the
//! caller then keeps the whole block as an `underleaf` JSON fence.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;

use crate::shared::{BRACED_KEY, Json, PLAIN_KEY, has_only, is_sentinel, js_trim};

const SUPPORTED_MARKS: [&str; 3] = ["bold", "italic", "strikethrough"];

fn delimiter(mark: &str) -> &'static str {
    match mark {
        "bold" => "**",
        "italic" => "*",
        _ => "~~",
    }
}

static ENTITY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);").unwrap());
static KEY_CONTINUES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(?:[\p{L}\p{N}_]|[:.-][\p{L}\p{N}_])").unwrap());
static KEY_BEFORE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\p{L}\p{N}_./:@+%#&=?\\-]$").unwrap());
static CITE_BEFORE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[!\\\]]$").unwrap());
static FOOTNOTE_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[^\s\[\]\\^\x{e000}-\x{e00f}][^\s\[\]\\\x{e000}-\x{e00f}]*$").unwrap());

static WORD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[\p{L}\p{N}]$").unwrap());

fn is_word(c: Option<char>) -> bool {
    c.is_some_and(|c| WORD.is_match(c.encode_utf8(&mut [0; 4])))
}

fn is_void_children(node: &Json) -> bool {
    node.get("children").and_then(Value::as_array).is_some_and(|c| c.len() == 1 && c[0].as_object().is_some_and(|l| l.get("text") == Some(&Value::String(String::new())) && l.len() == 1))
}

/// Backslash-escape text so Markdown reads it back as the same characters.
pub fn escape_text(text: &str, previous: Option<char>) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::new();
    for (i, &c) in chars.iter().enumerate() {
        let before = if i == 0 { previous } else { Some(chars[i - 1]) };
        let after = chars.get(i + 1).copied();
        match c {
            '\\' | '`' | '*' | '[' | '<' | '{' | '}' | '$' | '~' => {
                out.push('\\');
                out.push(c);
            }
            '_' => {
                if is_word(before) && is_word(after) {
                    out.push('_');
                } else {
                    out.push_str("\\_");
                }
            }
            '@' => {
                if before.is_some() && is_word(before) {
                    out.push('@');
                } else {
                    out.push_str("\\@");
                }
            }
            '&' => {
                let rest: String = chars[i..].iter().collect();
                out.push_str(if ENTITY.is_match(&rest) { "\\&" } else { "&" });
            }
            '\n' => out.push_str("\\\n"),
            _ => out.push(c),
        }
    }
    if !text.contains('\n') && previous != Some('\n') {
        return out;
    }
    // A line after a line break is a line start too: a `|`, `#`, `>`, `-` or `1.` there would begin a table, heading,
    // quote or list (a quote's text "quote\n| a | b |" came back as a table in the quote).
    let mut lines = out.split("\\\n").map(String::from).collect::<Vec<_>>();
    for (index, line) in lines.iter_mut().enumerate() {
        if index == 0 && previous != Some('\n') {
            continue;
        }
        let indent = line.len() - line.trim_start_matches([' ', '\t']).len();
        let (lead, rest) = line.split_at(indent);
        let escaped = if rest.starts_with('|') { format!("\\{rest}") } else { escape_line_start(rest) };
        *line = format!("{lead}{escaped}");
    }
    lines.join("\\\n")
}

/// Escape the characters that would turn the start of a line into block syntax.
pub fn escape_line_start(line: &str) -> String {
    if let Some(rest) = line.strip_prefix("Table:") {
        return format!("Table\\:{rest}");
    }
    if line.starts_with(['#', '>', '+', '=', ':', '-']) {
        return format!("\\{line}");
    }
    let digits = line.chars().take_while(char::is_ascii_digit).count();
    if digits > 0 && line[digits..].starts_with(['.', ')']) {
        return format!("{}\\{}", &line[..digits], &line[digits..]);
    }
    line.to_string()
}

pub fn link_destination(url: &str) -> Option<String> {
    if url.is_empty() || url.chars().any(|c| c == '\n' || c == '\r' || ('\u{e000}'..='\u{e00f}').contains(&c)) {
        return None;
    }
    if url.chars().any(|c| c.is_whitespace() || "()<>".contains(c)) {
        return if url.contains(['<', '>', '\\']) { None } else { Some(format!("<{url}>")) };
    }
    Some(url.to_string())
}

pub fn citation_item(key: &str, braced: bool) -> String {
    if braced || !PLAIN_KEY.is_match(key) { format!("@{{{key}}}") } else { format!("@{key}") }
}

fn safe_locator(locator: &str) -> bool {
    !locator.chars().any(|c| matches!(c, ']' | ';' | '\n' | '\r' | '{' | '}' | '\\') || ('\u{e000}'..='\u{e00f}').contains(&c)) && locator == js_trim(locator)
}

fn inline_element(node: &Json, previous: &str, next: &str) -> Option<String> {
    match node.get("type").and_then(Value::as_str)? {
        "a" => {
            if !has_only(node, &["id", "type", "url", "title", "children"]) {
                return None;
            }
            let url = node.get("url")?.as_str()?;
            let destination = link_destination(url)?;
            let text = serialize_inline(node.get("children")?.as_array()?)?;
            if text.is_empty() {
                return None;
            }
            let title = match node.get("title") {
                None => String::new(),
                Some(Value::String(t)) if !t.contains(['\n', '"', '\\']) => format!(" \"{t}\""),
                _ => return None,
            };
            Some(format!("[{text}]({destination}{title})"))
        }
        "inline_equation" => {
            if !has_only(node, &["id", "type", "texExpression", "children"]) || !is_void_children(node) {
                return None;
            }
            let tex = node.get("texExpression")?.as_str()?;
            if tex.is_empty() || tex != js_trim(tex) || tex.chars().any(|c| c == '$' || c == '\n' || c == '\r' || ('\u{e000}'..='\u{e00f}').contains(&c)) || tex.ends_with('\\') {
                return None;
            }
            Some(format!("${tex}$"))
        }
        "footnoteReference" => {
            if !has_only(node, &["id", "type", "identifier", "children"]) || !is_void_children(node) {
                return None;
            }
            let id = node.get("identifier")?.as_str()?;
            FOOTNOTE_ID.is_match(id).then(|| format!("[^{id}]"))
        }
        "ref" => {
            if !has_only(node, &["id", "type", "target", "form", "children"]) || !is_void_children(node) {
                return None;
            }
            let target = node.get("target")?.as_str()?;
            let form = node.get("form");
            if !BRACED_KEY.is_match(target) || !(form.is_none() || matches!(form.and_then(Value::as_str), Some("full" | "number" | "page"))) {
                return None;
            }
            if KEY_BEFORE.is_match(previous) {
                return None;
            }
            match form.and_then(Value::as_str) {
                Some("page") => Some(format!("{}{{.page}}", citation_item(target, false))),
                form => Some(format!("{}{}", if form == Some("number") { "-" } else { "" }, citation_item(target, KEY_CONTINUES.is_match(next)))),
            }
        }
        "cite" => {
            if !has_only(node, &["id", "type", "keys", "locator", "form", "children"]) || !is_void_children(node) {
                return None;
            }
            let keys = node.get("keys")?.as_array()?;
            let keys: Vec<&str> = keys.iter().map(|k| k.as_str().filter(|k| BRACED_KEY.is_match(k))).collect::<Option<_>>()?;
            if keys.is_empty() {
                return None;
            }
            let form = node.get("form");
            if !(form.is_none() || matches!(form.and_then(Value::as_str), Some("normal" | "prose"))) {
                return None;
            }
            let locator = match node.get("locator") {
                None => None,
                Some(Value::String(l)) if safe_locator(l) => Some(l.as_str()),
                _ => return None,
            };
            let prose = form.and_then(Value::as_str) == Some("prose");
            if prose && keys.len() == 1 && locator.is_none() {
                if KEY_BEFORE.is_match(previous) {
                    return None;
                }
                return Some(citation_item(keys[0], KEY_CONTINUES.is_match(next)));
            }
            if CITE_BEFORE.is_match(previous) {
                return None;
            }
            let items: Vec<String> = keys.iter().map(|k| citation_item(k, false)).collect();
            Some(format!("[{}{}]{}", items.join("; "), locator.map(|l| format!(", {l}")).unwrap_or_default(), if prose { "{.prose}" } else { "" }))
        }
        _ => None,
    }
}

struct Run {
    marks: Vec<&'static str>,
    code: bool,
    text: String,
}

fn text_run(leaf: &Json) -> Option<Run> {
    let text = leaf.get("text")?.as_str()?.to_string();
    let mut marks = vec![];
    let mut code = false;
    for (key, value) in leaf {
        if key == "text" {
            continue;
        }
        if value != &Value::Bool(true) {
            return None;
        }
        if key == "code" {
            code = true;
        } else if let Some(mark) = SUPPORTED_MARKS.iter().find(|m| **m == key) {
            marks.push(*mark);
        } else {
            return None;
        }
    }
    marks.sort_by_key(|m| SUPPORTED_MARKS.iter().position(|s| s == m));
    Some(Run { marks, code, text })
}

fn code_span(text: &str) -> Option<String> {
    if js_trim(text).is_empty() || text.chars().any(|c| c == '\n' || c == '\r' || ('\u{e000}'..='\u{e00f}').contains(&c)) {
        return None;
    }
    let longest = text.split(|c| c != '`').map(str::len).max().unwrap_or(0);
    let fence = "`".repeat(longest + 1);
    let pad = text.starts_with(['`', ' ']) || text.ends_with(['`', ' ']);
    Some(if pad { format!("{fence} {text} {fence}") } else { format!("{fence}{text}{fence}") })
}

enum Item<'a> {
    Run(Run),
    Node(&'a Json),
}

fn last_char(s: &str) -> Option<char> {
    s.chars().next_back()
}

/// Serializes one block's inline children, or `None` when a child has no Markdown spelling.
pub fn serialize_inline(children: &[Value]) -> Option<String> {
    let mut items: Vec<Item> = vec![];
    for child in children {
        let child = child.as_object()?;
        if child.get("text").is_some_and(Value::is_string) {
            let run = text_run(child)?;
            if let Some(Item::Run(last)) = items.last_mut() {
                if last.code == run.code && last.marks == run.marks {
                    last.text.push_str(&run.text);
                    continue;
                }
            }
            items.push(Item::Run(run));
        } else {
            items.push(Item::Node(child));
        }
    }
    let mut result = String::new();
    let mut active: Vec<&'static str> = vec![];
    fn close(result: &mut String, active: &mut Vec<&'static str>, to: usize) {
        let delimiters: String = active.iter().skip(to).rev().map(|m| delimiter(m)).collect();
        if delimiters.is_empty() {
            return;
        }
        let trimmed = result.trim_end_matches(char::is_whitespace).len();
        let trailing = result.split_off(trimmed);
        result.push_str(&delimiters);
        result.push_str(&trailing);
        active.truncate(to);
    }
    for index in 0..items.len() {
        match &items[index] {
            Item::Node(node) => {
                close(&mut result, &mut active, 0);
                let next = match items.get(index + 1) {
                    Some(Item::Run(r)) => r.text.chars().take(2).collect::<String>(),
                    _ => String::new(),
                };
                let previous = last_char(&result).map(String::from).unwrap_or_default();
                let rendered = inline_element(node, &previous, &next)?;
                result.push_str(&rendered);
            }
            Item::Run(run) => {
                if run.text.is_empty() {
                    continue;
                }
                let mut shared = 0;
                while shared < active.len() && shared < run.marks.len() && active[shared] == run.marks[shared] {
                    shared += 1;
                }
                close(&mut result, &mut active, shared);
                if run.code {
                    let span = code_span(&run.text)?;
                    for mark in &run.marks[shared..] {
                        result.push_str(delimiter(mark));
                    }
                    active = run.marks.clone();
                    result.push_str(&span);
                    continue;
                }
                let body = run.text.trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
                let leading = &run.text[..run.text.len() - body.len()];
                if js_trim(body).is_empty() && !run.marks.is_empty() {
                    return None;
                }
                result.push_str(&escape_text(leading, last_char(&result)));
                for mark in &run.marks[shared..] {
                    result.push_str(delimiter(mark));
                }
                active = run.marks.clone();
                let previous = if leading.is_empty() { last_char(&result) } else { last_char(leading) };
                result.push_str(&escape_text(body, previous));
            }
        }
    }
    close(&mut result, &mut active, 0);
    Some(result.chars().filter(|c| !is_sentinel(*c)).collect())
}

//! Normalizations for Markdown written by chat tools (`underleaf-md-chat.ts`):
//! `\( … \)` becomes inline math and `\[ … \]` display math, and (for chat
//! exports) HTML comments are dropped. Code and math already delimited are left alone.

use std::sync::LazyLock;

use regex::Regex;

use crate::syntax::mask_code;

static HTML_COMMENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<!--.*?-->").unwrap());
static DISPLAY_MATH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)\\\[(.{1,5000}?)\\\]").unwrap());
static INLINE_MATH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\\(([^\n]{1,2000}?)\\\)").unwrap());

static MATH_CLOSE_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^(\s{0,3}\$\$)(\s*\{#[^}\n]*\}[ \t]*)$").unwrap());

struct Found<'a> {
    start: usize,
    end: usize,
    inner: &'a str,
}

/// Applies `replace` to every match that lies entirely in prose (not code or math).
fn replace_in_prose(source: &str, pattern: &Regex, replace: &dyn Fn(&Found, &str) -> Option<String>) -> String {
    // A display-math block closed by `$$ {#id}` is not closed for CommonMark; blank the id while finding
    // math, or the block runs on to the next `$$` and the `\[` lines inside it are taken for prose.
    let probe = if source.contains("$$") { MATH_CLOSE_ID.replace_all(source, |c: &regex::Captures| format!("{}{}", &c[1], " ".repeat(c[2].len()))).into_owned() } else { source.to_string() };
    let masked = mask_code(&probe);
    let mut out = String::new();
    let mut cursor = 0;
    let mut from = 0;
    while from <= masked.len() {
        let Some(caps) = pattern.captures_at(&masked, from) else { break };
        let whole = caps.get(0).unwrap();
        let (start, end) = (whole.start(), whole.end());
        // A match that swallowed a masked (opaque) region is not plain prose.
        if source[start..end] != *whole.as_str() {
            from = end.max(start + 1);
            continue;
        }
        let inner = caps.get(1).map_or("", |m| m.as_str());
        match replace(&Found { start, end, inner }, source) {
            None => {
                // Look again from the next character: a rejected opener may hide a real one inside it.
                from = start + source[start..].chars().next().map_or(1, char::len_utf8);
            }
            Some(replacement) => {
                out.push_str(&source[cursor..start]);
                out.push_str(&replacement);
                cursor = end;
                from = end.max(start + 1);
            }
        }
    }
    out.push_str(&source[cursor..]);
    out
}

fn escaped_delimiter(found: &Found, source: &str) -> bool {
    let backslashes = source[..found.start].chars().rev().take_while(|c| *c == '\\').count();
    backslashes % 2 == 1 || found.inner.ends_with('\\')
}

fn display_math(found: &Found, source: &str) -> Option<String> {
    let inner = crate::shared::js_trim(found.inner);
    if inner.is_empty() || inner.contains('$') || escaped_delimiter(found, source) {
        return None;
    }
    let line_start = source[..found.start].rfind('\n').map_or(0, |i| i + 1);
    let before = &source[line_start..found.start];
    let after_end = source[found.end..].find('\n').map_or(source.len(), |i| found.end + i);
    let after = &source[found.end..after_end];
    let indent_only = before.len() <= 3 && before.chars().all(|c| c == ' ');
    if indent_only && crate::shared::js_trim(after).is_empty() {
        return Some(format!("$$\n{inner}\n$$"));
    }
    // Mid-sentence "\[x^2\]" is inline math, but "a\[i\]" or "see \[12\]" are Markdown's escaped brackets.
    if inner.contains('\n') || follows_word(found, source) || !looks_like_math(inner) { None } else { Some(format!("${inner}$")) }
}

/// `f\(x\)` and `a\[i\]`: escaped brackets right after a word, not math.
fn follows_word(found: &Found, source: &str) -> bool {
    source[..found.start].chars().next_back().is_some_and(|c| c.is_alphanumeric() || c == '_')
}

/// Math has an operator, a command or a script; "12", "i" or "1, 2" alone are text in brackets.
fn looks_like_math(inner: &str) -> bool {
    // A LaTeX command is a backslash and a letter; `\@` or `\*` are Markdown escapes.
    let command = inner.as_bytes().windows(2).any(|w| w[0] == b'\\' && w[1].is_ascii_alphabetic());
    command || inner.chars().any(|c| matches!(c, '^' | '_' | '=' | '+' | '<' | '>' | '/' | '|'))
}

fn inline_math(found: &Found, source: &str) -> Option<String> {
    let inner = crate::shared::js_trim(found.inner);
    (!inner.is_empty() && !inner.contains('$') && !escaped_delimiter(found, source) && !follows_word(found, source)).then(|| format!("${inner}$"))
}

/// LaTeX's own math delimiters, `\( … \)` and `\[ … \]`.
pub fn normalize_tex_math_delimiters(markdown: &str) -> String {
    if !markdown.contains("\\[") && !markdown.contains("\\(") {
        return markdown.to_string();
    }
    let display = replace_in_prose(markdown, &DISPLAY_MATH, &display_math);
    replace_in_prose(&display, &INLINE_MATH, &inline_math)
}

/// Rewrites chat-tool Markdown conventions into the dialect the parser reads.
pub fn normalize_chat_markdown(markdown: &str) -> String {
    let without_comments = if markdown.contains("<!--") { replace_in_prose(markdown, &HTML_COMMENT, &|_, _| Some(String::new())) } else { markdown.to_string() };
    normalize_tex_math_delimiters(&without_comments)
}

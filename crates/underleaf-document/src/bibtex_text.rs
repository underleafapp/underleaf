//! LaTeX text and BibTeX name handling for the BibTeX importer
//! (`packages/document-core/src/bibtex-text.ts`). Everything is total:
//! unknown constructs are left visible and reported, never an error.

use std::sync::LazyLock;

use fancy_regex::{Captures, Regex};
use percent_encoding::percent_decode_str;
use unicode_normalization::UnicodeNormalization;

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).unwrap_or_else(|e| panic!("bad pattern {pattern}: {e}"))
}

const OPEN_BRACE: &str = "\u{E000}1";
const CLOSE_BRACE: &str = "\u{E000}2";
const TEXT_WRAPPERS: &str = "textit|textbf|emph|textsc|texttt|textrm|textsf|textnormal|textup|textsl|mathrm|mathit|mbox|hbox|text|url|textsuperscript|textsubscript";

fn combining(accent: &str) -> &'static str {
    match accent {
        "`" => "\u{300}",
        "'" => "\u{301}",
        "^" => "\u{302}",
        "~" => "\u{303}",
        "=" => "\u{304}",
        "." => "\u{307}",
        "\"" => "\u{308}",
        "u" => "\u{306}",
        "v" => "\u{30C}",
        "c" => "\u{327}",
        "H" => "\u{30B}",
        "k" => "\u{328}",
        "r" => "\u{30A}",
        _ => "",
    }
}

fn special_letter(name: &str) -> &str {
    match name {
        "ss" => "ß",
        "aa" => "å",
        "AA" => "Å",
        "ae" => "æ",
        "AE" => "Æ",
        "oe" => "œ",
        "OE" => "Œ",
        "o" => "ø",
        "O" => "Ø",
        "l" => "ł",
        "L" => "Ł",
        other => other,
    }
}

static ESCAPED_BRACE: LazyLock<Regex> = LazyLock::new(|| re(r"\\([{}])"));
static ESCAPED_SPECIAL: LazyLock<Regex> = LazyLock::new(|| re(r"\\([&%$#_])"));
static TEX_LOGOS: LazyLock<Regex> = LazyLock::new(|| re(r"\\(BibTeX|LaTeX|TeX)(?![A-Za-z])(?:\{\})?"));
static SYMBOL_ACCENT: LazyLock<Regex> = LazyLock::new(|| re(r#"\\([`'^"~=.])\s*(?:\{\s*(\\[ij]|[A-Za-z])\s*\}|(\\[ij](?![A-Za-z])|[A-Za-z]))"#));
static LETTER_ACCENT: LazyLock<Regex> = LazyLock::new(|| re(r"\\([uvcHkr])(?:\s*\{\s*(\\[ij]|[A-Za-z])\s*\}|\s+([A-Za-z]))"));
static SPECIAL_LETTER: LazyLock<Regex> = LazyLock::new(|| re(r"\\(ss|aa|AA|ae|AE|oe|OE|o|O|l|L|i|j)(?![A-Za-z])(?:\{\}|\s)?"));
static WRAPPER: LazyLock<Regex> = LazyLock::new(|| re(&format!(r"\\(?:{TEXT_WRAPPERS})\s*\{{([^{{}}]*)\}}")));
static HREF: LazyLock<Regex> = LazyLock::new(|| re(r"\\href\s*\{[^{}]*\}\s*\{([^{}]*)\}"));
static SPACING_COMMAND: LazyLock<Regex> = LazyLock::new(|| re(r"\\[ \\,;!]"));
static COMMAND_ARGUMENT: LazyLock<Regex> = LazyLock::new(|| re(r"(\\[A-Za-z]+)\{([^{}]*)\}"));
static LOGO_COMMAND: LazyLock<Regex> = LazyLock::new(|| re(r"^\\(?:TeX|LaTeX|BibTeX)$"));
static INLINE_MATH: LazyLock<Regex> = LazyLock::new(|| re(r"\$[^$]*\$"));
static COMMAND: LazyLock<Regex> = LazyLock::new(|| re(r"\\[A-Za-z]+"));
static WHITESPACE: LazyLock<Regex> = LazyLock::new(|| re(r"\s+"));

fn group<'a>(caps: &'a Captures, index: usize) -> Option<&'a str> {
    caps.get(index).map(|m| m.as_str())
}

fn base_letter(value: &str) -> &str {
    value.strip_prefix('\\').unwrap_or(value)
}

fn replace(regex: &Regex, text: &str, with: impl Fn(&Captures) -> String) -> String {
    regex.replace_all(text, |caps: &Captures| with(caps)).into_owned()
}

/// Replace `\"o`, `\'{e}`, `\c{c}`, `\v s`, … with composed Unicode letters.
fn apply_accents(text: &str) -> String {
    let accent = |caps: &Captures| format!("{}{}", base_letter(group(caps, 2).or(group(caps, 3)).unwrap_or("")), combining(group(caps, 1).unwrap_or("")));
    let text = replace(&SYMBOL_ACCENT, text, accent);
    let text = replace(&LETTER_ACCENT, &text, accent);
    text.nfc().collect()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CleanResult {
    pub text: String,
    /// Backslash commands that were not understood and are left in the text.
    pub unknown_commands: Vec<String>,
}

/// Convert a raw BibTeX value (braces intact) into plain Unicode text.
pub fn clean_latex(raw: &str) -> CleanResult {
    let mut text = replace(&ESCAPED_BRACE, raw, |c| if group(c, 1) == Some("{") { OPEN_BRACE } else { CLOSE_BRACE }.to_string());
    text = replace(&ESCAPED_SPECIAL, &text, |c| group(c, 1).unwrap_or("").to_string());
    text = replace(&TEX_LOGOS, &text, |c| group(c, 1).unwrap_or("").to_string());
    text = apply_accents(&text);
    text = replace(&SPECIAL_LETTER, &text, |c| special_letter(group(c, 1).unwrap_or("")).to_string());
    for _ in 0..8 {
        let unwrapped = replace(&WRAPPER, &text, |c| group(c, 1).unwrap_or("").to_string());
        if unwrapped == text {
            break;
        }
        text = unwrapped;
    }
    text = replace(&HREF, &text, |c| group(c, 1).unwrap_or("").to_string());
    text = text.replace("---", "\u{2014}").replace("--", "\u{2013}").replace("``", "\u{201C}").replace("''", "\u{201D}");
    text = replace(&SPACING_COMMAND, &text, |_| " ".to_string()).replace('~', " ");
    // Braces after an unknown command are part of its argument, so keep them.
    text = replace(&COMMAND_ARGUMENT, &text, |c| {
        let command = group(c, 1).unwrap_or("");
        if LOGO_COMMAND.is_match(command).unwrap_or(false) { c.get(0).map_or("", |m| m.as_str()).to_string() } else { format!("{command}{OPEN_BRACE}{}{CLOSE_BRACE}", group(c, 2).unwrap_or("")) }
    });
    // Inline math is passed through untouched, so its commands are not "unknown".
    let without_math = INLINE_MATH.replace_all(&text, "").into_owned();
    let mut unknown_commands: Vec<String> = Vec::new();
    for found in COMMAND.find_iter(&without_math).flatten() {
        if !unknown_commands.iter().any(|c| c == found.as_str()) {
            unknown_commands.push(found.as_str().to_string());
        }
    }
    text = text.replace(['{', '}'], "").replace(OPEN_BRACE, "{").replace(CLOSE_BRACE, "}");
    CleanResult { text: WHITESPACE.replace_all(&text, " ").trim_matches(is_js_space).to_string(), unknown_commands }
}

/// JavaScript's `\s`: white space plus the byte order mark.
pub fn is_js_space(c: char) -> bool {
    c.is_whitespace() || c == '\u{feff}'
}

/// Words are whitespace-delimited outside braces.
fn top_level_words(value: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut depth = 0usize;
    let mut current = String::new();
    for c in value.chars() {
        if c == '{' {
            depth += 1;
        } else if c == '}' {
            depth = depth.saturating_sub(1);
        }
        if depth == 0 && is_js_space(c) {
            if !current.is_empty() {
                words.push(std::mem::take(&mut current));
            }
        } else {
            current.push(c);
        }
    }
    if !current.is_empty() {
        words.push(current);
    }
    words
}

fn split_top_level(value: &str, separator: char) -> Vec<String> {
    let mut parts = Vec::new();
    let mut depth = 0usize;
    let mut current = String::new();
    for c in value.chars() {
        if c == '{' {
            depth += 1;
        } else if c == '}' {
            depth = depth.saturating_sub(1);
        }
        if depth == 0 && c == separator {
            parts.push(std::mem::take(&mut current));
        } else {
            current.push(c);
        }
    }
    parts.push(current);
    parts
}

/// True when the whole string is a single brace group, e.g. `{World Health Organization}`.
fn is_whole_brace_group(value: &str) -> bool {
    if !value.starts_with('{') || !value.ends_with('}') {
        return false;
    }
    let mut depth = 0i64;
    let last = value.len() - 1;
    for (index, c) in value.char_indices() {
        if c == '{' {
            depth += 1;
        } else if c == '}' {
            depth -= 1;
            if depth == 0 && index < last {
                return false;
            }
        }
    }
    depth == 0
}

/// Split an author/editor list on top-level `and`.
pub fn split_names(raw: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut current: Vec<String> = Vec::new();
    for word in top_level_words(raw) {
        if word.to_lowercase() == "and" {
            if !current.is_empty() {
                names.push(current.join(" "));
            }
            current.clear();
        } else {
            current.push(word);
        }
    }
    if !current.is_empty() {
        names.push(current.join(" "));
    }
    names
}

fn starts_lowercase(word: &str) -> bool {
    let rest = word.trim_start_matches(['{', '\\', '"', '\'', '`', '^', '~', '=', '.']);
    rest.chars().next().is_some_and(|c| c.is_ascii_lowercase())
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct NameResult {
    pub name: Option<String>,
    /// "others" is a BibTeX truncation marker, not a person.
    pub others: bool,
    pub unknown_commands: Vec<String>,
}

/// Normalize one BibTeX name to "Family, Given". Corporate `{Names}` pass through whole.
pub fn normalize_name(raw: &str) -> NameResult {
    let trimmed = raw.trim_matches(is_js_space);
    if trimmed.to_lowercase() == "others" {
        return NameResult { others: true, ..Default::default() };
    }
    let mut unknown: Vec<String> = Vec::new();
    let mut clean = |value: &str| {
        let result = clean_latex(value);
        unknown.extend(result.unknown_commands);
        result.text
    };
    let non_empty = |name: String| (!name.is_empty()).then_some(name);
    if is_whole_brace_group(trimmed) {
        let name = clean(&trimmed[1..trimmed.len() - 1]);
        return NameResult { name: non_empty(name), others: false, unknown_commands: unknown };
    }
    let comma_parts: Vec<String> = split_top_level(trimmed, ',').iter().map(|p| p.trim_matches(is_js_space).to_string()).collect();
    let (family, given);
    if comma_parts.len() > 1 {
        let mut head = comma_parts[0].clone();
        given = comma_parts[comma_parts.len() - 1].clone();
        // "Family, Jr., Given": the suffix stays attached to the family name.
        if comma_parts.len() > 2 {
            head = format!("{head} {}", comma_parts[1..comma_parts.len() - 1].join(" "));
        }
        family = head;
    } else {
        let words = top_level_words(trimmed);
        let last = words.len().saturating_sub(1);
        let von_start = words[..last].iter().position(|w| starts_lowercase(w));
        let split = von_start.unwrap_or(last);
        given = words[..split].join(" ");
        family = words[split..].join(" ");
    }
    let family_text = clean(&family);
    let given_text = clean(&given);
    let name = if given_text.is_empty() { family_text } else { format!("{family_text}, {given_text}") };
    NameResult { name: non_empty(name), others: false, unknown_commands: unknown }
}

const MONTHS: [&str; 12] = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

pub fn month_number(value: &str) -> Option<u32> {
    let lowered = value.trim_matches(is_js_space).to_lowercase();
    let text = lowered.strip_suffix('.').unwrap_or(&lowered);
    if (1..=2).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_digit()) {
        let number: u32 = text.parse().ok()?;
        return (1..=12).contains(&number).then_some(number);
    }
    if text.encode_utf16().count() < 3 {
        return None;
    }
    MONTHS.iter().position(|m| m.starts_with(text)).map(|i| i as u32 + 1)
}

/// `@string` macros every BibTeX file may use: `jan` to `dec`.
pub fn month_macro(word: &str) -> Option<String> {
    MONTHS.iter().find(|m| m[..3] == *word).map(|m| format!("{}{}", m[..1].to_uppercase(), &m[1..]))
}

static DOI_URL: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)^https?://(?:dx\.)?doi\.org/"));
static DOI_PREFIX: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)^doi:\s*"));
static DOI_TAIL: LazyLock<Regex> = LazyLock::new(|| re(r"[\s.,;]+$"));

/// `decodeURIComponent`, or the text unchanged when that would throw.
fn decode_uri_component(value: &str) -> String {
    let bytes = value.as_bytes();
    let well_formed = bytes.iter().enumerate().all(|(i, b)| *b != b'%' || (bytes.get(i + 1).is_some_and(u8::is_ascii_hexdigit) && bytes.get(i + 2).is_some_and(u8::is_ascii_hexdigit)));
    if !well_formed {
        return value.to_string();
    }
    percent_decode_str(value).decode_utf8().map_or_else(|_| value.to_string(), |s| s.into_owned())
}

pub fn normalize_doi(raw: &str) -> String {
    let value = raw.trim_matches(is_js_space);
    let value = DOI_URL.replace(value, "");
    let value = DOI_PREFIX.replace(&value, "").into_owned();
    let value = decode_uri_component(&value);
    DOI_TAIL.replace(&value, "").into_owned()
}

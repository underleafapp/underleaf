//! Shared vocabulary of the dialect (`underleaf-md-shared.ts`). Private-use
//! sentinels carry block IDs, citation groups and captured fences through the
//! parser; they are stripped from every input so a document can never spoof one.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};

pub const ID_OPEN: char = '\u{e000}';
pub const ID_CLOSE: char = '\u{e001}';
pub const CITE_OPEN: char = '\u{e002}';
pub const CITE_CLOSE: char = '\u{e003}';
pub const FENCE_OPEN: char = '\u{e004}';
pub const FENCE_CLOSE: char = '\u{e005}';

pub fn is_sentinel(c: char) -> bool {
    c == '\0' || ('\u{e000}'..='\u{e00f}').contains(&c)
}

pub fn strip_sentinels(text: &str) -> String {
    text.chars().filter(|c| !is_sentinel(*c)).collect()
}

/// An ID that can be written as `{#id}`.
pub static WRITABLE_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[^\s{}\\\x{e000}-\x{e00f}]{1,256}$").unwrap());
/// A citation key or node ID written without braces: `@key`.
pub static PLAIN_KEY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_](?:[A-Za-z0-9_:.-]*[A-Za-z0-9_])?$").unwrap());
/// A key inside `@{...}`.
pub static BRACED_KEY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[^{}\s\\\x{e000}-\x{e00f}]{1,256}$").unwrap());

pub type Json = Map<String, Value>;

pub fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

/// JavaScript's `String.prototype.trim`.
pub fn js_trim(text: &str) -> &str {
    text.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
}

/// Every key of `node` is in `allowed`.
pub fn has_only(node: &Json, allowed: &[&str]) -> bool {
    node.keys().all(|k| allowed.contains(&k.as_str()))
}

/// `JSON.stringify` of a value: compact, keys in insertion order.
pub fn stringify(value: &Value) -> String {
    serde_json::to_string(value).unwrap_or_default()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Diagnostic {
    pub code: String,
    pub severity: String,
    pub message: String,
    /// Top-level block the observation is about.
    pub path: Option<Vec<String>>,
}

impl Diagnostic {
    pub fn new(code: &str, severity: &str, message: impl Into<String>) -> Diagnostic {
        Diagnostic { code: code.into(), severity: severity.into(), message: message.into(), path: None }
    }
}

/// A number as JavaScript prints it.
pub fn js_number(n: f64) -> String {
    ryu_js::Buffer::new().format(n).to_string()
}

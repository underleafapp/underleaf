//! Shared vocabulary of the dialect (`underleaf-md-shared.ts`). Private-use
//! sentinels carry block IDs, citation groups and captured fences through the
//! parser; they are stripped from every input so a document can never spoof one.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value, json};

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

static IMAGE_WITH_ATTRIBUTES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^( {0,3}!\[.*\]\(.*\))((?:[ \t]*\{[^{}]*\})+)[ \t]*$").unwrap());
static ATTRIBUTE_BLOCK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\{([^{}]*)\}").unwrap());
static ATTRIBUTE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"^(?:#\S+|\.[\w-]+|[\w-]+=(?:"[^"]*"|'[^']*'|\S+))$"#).unwrap());
static ATTRIBUTE_TOKEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"[^\s"']+(?:"[^"]*"|'[^']*')?"#).unwrap());

/// A picture written with pandoc attributes after it, `![x](a.png) {#fig-a width="50%"}`: the
/// image, its ID if one is given, and the attributes Markdown does not carry (set them with
/// `setElementProperties`). `None` when the braces are not attributes.
pub struct ImageAttributes {
    pub image: String,
    pub id: Option<String>,
    pub dropped: Vec<String>,
}

pub fn image_attributes(line: &str) -> Option<ImageAttributes> {
    let captures = IMAGE_WITH_ATTRIBUTES.captures(line)?;
    let (mut id, mut dropped) = (None, vec![]);
    for block in ATTRIBUTE_BLOCK.captures_iter(&captures[2]) {
        let tokens: Vec<&str> = ATTRIBUTE_TOKEN.find_iter(&block[1]).map(|m| m.as_str()).collect();
        if tokens.is_empty() || !tokens.iter().all(|t| ATTRIBUTE.is_match(t)) {
            return None;
        }
        for token in tokens {
            match token.strip_prefix('#') {
                Some(name) if WRITABLE_ID.is_match(name) && id.is_none() => id = Some(name.to_string()),
                Some(_) => return None,
                None => dropped.push(token.to_string()),
            }
        }
    }
    Some(ImageAttributes { image: captures[1].to_string(), id, dropped })
}

pub use underleaf_document::js::{js_number, js_trim, utf16_len};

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

/// Whether `children` is what a void element holds: one empty text leaf and nothing else.
pub fn is_empty_text(children: Option<&Value>) -> bool {
    matches!(children, Some(Value::Array(a)) if a.len() == 1 && a[0].as_object().is_some_and(|o| o.len() == 1 && o.get("text") == Some(&Value::String(String::new()))))
}

/// The text of a node, or of a list of nodes, without its marks.
pub use underleaf_document::node_text as plain_text;

pub fn code_lines(body: &str) -> Vec<Value> {
    body.split('\n').map(|l| json!({ "type": "code_line", "children": [{ "text": l }] })).collect()
}

pub fn code_block_of(body: &str, lang: &str) -> Json {
    let mut node = Json::new();
    node.insert("type".into(), "code_block".into());
    node.insert("lang".into(), lang.into());
    node.insert("children".into(), Value::Array(code_lines(body)));
    node
}

/// The words before a cross-reference that only repeat its kind ("Figure @fig-x").
pub const SUPPLEMENT_WORDS: &str = r"(?:figures?|figs?\.|tables?|tabs?\.|sections?|secs?\.|§|equations?|eqs?\.|eqns?\.|theorems?|thms?\.|lemmas?|definitions?|defs?\.|corollar(?:y|ies)|propositions?|props?\.|remarks?|examples?|appendix|appendices|algorithms?|alg\.)";

//! Parsing of the fenced visual blocks (`underleaf-md-visual.ts`, reading half).
//!
//! Mermaid is read here. Charts, plots, drawings and entries need their block
//! data schemas, which are not ported yet; those fences are kept as a code
//! block with an error saying so.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Value, json};

use crate::preprocess::CapturedFence;
use crate::shared::{Diagnostic, Json, WRITABLE_ID, js_trim};

static ID_IN_INFO: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\{#([^\s{}\\]{1,256})\}").unwrap());
static ATTRIBUTE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"([A-Za-z][A-Za-z0-9]*)=("(?:[^"\\]|\\.)*"|[^\s"{}]+)"#).unwrap());

pub struct VisualFence {
    pub node: Json,
    pub id: Option<String>,
    pub diagnostics: Vec<Diagnostic>,
}

fn code_fallback(fence: &CapturedFence, language: &str) -> Json {
    let lines: Vec<Value> = fence.body.split('\n').map(|l| json!({ "type": "code_line", "children": [{ "text": l }] })).collect();
    let mut node = Json::new();
    node.insert("type".into(), "code_block".into());
    node.insert("lang".into(), language.into());
    node.insert("children".into(), Value::Array(lines));
    node
}

fn parse_attributes(info: &str) -> Json {
    let mut attributes = Json::new();
    let cleaned = ID_IN_INFO.replace_all(info, "");
    for m in ATTRIBUTE.captures_iter(&cleaned) {
        let raw = &m[2];
        let value = serde_json::from_str::<Value>(raw).unwrap_or_else(|_| Value::String(raw.to_string()));
        attributes.insert(m[1].to_string(), value);
    }
    attributes
}

fn mermaid_issue(node: &Json) -> Option<String> {
    let is_str = |v: Option<&Value>| v.is_none_or(Value::is_string);
    if !node.get("source").is_some_and(Value::is_string) {
        return Some("Invalid input: expected string, received undefined".into());
    }
    if let Some(theme) = node.get("theme") {
        if !matches!(theme.as_str(), Some("default" | "neutral" | "forest" | "dark")) {
            return Some("Invalid option: expected one of \"default\"|\"neutral\"|\"forest\"|\"dark\"".into());
        }
    }
    if !is_str(node.get("caption")) {
        return Some("Invalid input: expected string".into());
    }
    if let Some(width) = node.get("width") {
        let ok = width.as_f64().is_some_and(|n| n > 0.0) || width.as_str().is_some_and(|s| !js_trim(s).is_empty() && js_trim(s).chars().count() <= 128);
        if !ok {
            return Some("Invalid input".into());
        }
    }
    if let Some(align) = node.get("align") {
        if !matches!(align.as_str(), Some("center" | "left" | "right" | "justify" | "start" | "end")) {
            return Some("Invalid option: expected one of \"center\"|\"left\"|\"right\"|\"justify\"|\"start\"|\"end\"".into());
        }
    }
    None
}

/// Parses a ```mermaid (or another visual) fence into its node.
pub fn parse_visual_fence(kind: &str, fence: &CapturedFence) -> VisualFence {
    let id = ID_IN_INFO.captures(&fence.info).map(|c| c[1].to_string());
    let reject = |message: String, language: &str| VisualFence {
        node: code_fallback(fence, language),
        id: None,
        diagnostics: vec![Diagnostic::new("markdown-fence-invalid", "error", message)],
    };
    if kind == "mermaid" {
        let mut node = Json::new();
        node.insert("type".into(), "mermaid".into());
        node.extend(parse_attributes(&fence.info));
        node.insert("source".into(), Value::String(fence.body.clone()));
        if let Some(issue) = mermaid_issue(&node) {
            return reject(format!("The mermaid fence attributes are invalid: {issue}; it was kept as a code block."), "mermaid");
        }
        node.insert("children".into(), json!([{ "text": "" }]));
        let _ = &*WRITABLE_ID;
        return VisualFence { node, id, diagnostics: vec![] };
    }
    reject(format!("The {kind} fence is not supported by this engine yet; it was kept as a code block."), "json")
}

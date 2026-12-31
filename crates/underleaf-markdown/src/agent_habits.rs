//! Habits agents bring from plain Markdown and LaTeX that print wrong in a
//! document that numbers things itself: hand-typed section
//! numbers and a QED mark typed at the end of a proof. Each fix is reported as
//! an info diagnostic so the agent knows the document changed.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::shared::{Diagnostic, js_trim};

static HEADING_NUMBER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*(\d{1,2}(?:\.\d{1,2})*)\.?\s+").unwrap());
static QED_TEXT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s*(?:∎|□|■|◻|◼|\(QED\)|Q\.E\.D\.|QED\.?)\s*$").unwrap());
const QED_TEX: [&str; 5] = ["\\square", "\\blacksquare", "\\qed", "\\Box", "\\qedsymbol"];

fn is_heading(kind: &str) -> bool {
    matches!(kind, "h1" | "h2" | "h3" | "h4" | "h5" | "h6")
}

/// The first node that holds `text`, depth first.
fn first_text_mut(node: &mut Value) -> Option<&mut Value> {
    if node.get("text").is_some_and(Value::is_string) {
        return Some(node);
    }
    node.get_mut("children")?.as_array_mut()?.iter_mut().filter(|c| c.is_object()).find_map(first_text_mut)
}

fn with_path(code: &str, message: String, first: &str) -> Diagnostic {
    let mut d = Diagnostic::new(code, "info", message);
    if !first.is_empty() {
        d.path = Some(vec![first.to_string()]);
    }
    d
}

/// Drops hand-typed section numbers when the document numbers headings. One
/// numbered heading could be a title that starts with a number, so a bare
/// "3 Results" is only dropped when at least two headings in the write carry numbers.
pub fn drop_manual_heading_numbers(nodes: &mut [Value], numbering: bool) -> Vec<Diagnostic> {
    if !numbering {
        return vec![];
    }
    // (node index, match length, dotted)
    let mut numbered: Vec<(usize, usize, bool)> = Vec::new();
    for (i, node) in nodes.iter_mut().enumerate() {
        if !node.get("type").and_then(Value::as_str).is_some_and(is_heading) {
            continue;
        }
        let Some(leaf) = first_text_mut(node) else { continue };
        let Some(text) = leaf["text"].as_str() else { continue };
        let Some(m) = HEADING_NUMBER.captures(text) else { continue };
        let Some(whole) = m.get(0) else { continue };
        if text[whole.end()..].chars().next().is_none() {
            continue;
        }
        numbered.push((i, whole.end(), m[1].contains('.') || whole.as_str().contains('.')));
    }
    let count = numbered.len();
    let mut fixed: Vec<String> = Vec::new();
    for (i, len, dotted) in numbered {
        if count < 2 && !dotted {
            continue;
        }
        let node = &mut nodes[i];
        let id = node.get("id").and_then(Value::as_str).unwrap_or("").to_string();
        let Some(leaf) = first_text_mut(node) else { continue };
        let Some(text) = leaf["text"].as_str().map(|t| t[len..].to_string()) else { continue };
        leaf["text"] = Value::String(text);
        fixed.push(id);
    }
    if fixed.is_empty() {
        return vec![];
    }
    vec![with_path(
        "heading-number-removed",
        format!(
            "Removed hand-typed numbers from {} heading{}: heading numbering is on, so the document numbers them. Write \"# Introduction\", not \"# 1 Introduction\".",
            fixed.len(),
            if fixed.len() == 1 { "" } else { "s" }
        ),
        &fixed[0],
    )]
}

/// Path (indexes into `children`) to the container holding the last text-bearing inline, and its index there.
fn last_inline(node: &Value) -> Option<(Vec<usize>, usize)> {
    let children = node.get("children")?.as_array()?;
    for index in (0..children.len()).rev() {
        let child = &children[index];
        if !child.is_object() {
            continue;
        }
        if let Some(text) = child.get("text").and_then(Value::as_str) {
            if js_trim(text).is_empty() && index > 0 {
                continue;
            }
            return Some((vec![], index));
        }
        return match child.get("type").and_then(Value::as_str) {
            Some("inline_equation") => Some((vec![], index)),
            Some("p" | "li") => last_inline(child).map(|(mut path, i)| {
                path.insert(0, index);
                (path, i)
            }),
            _ => None,
        };
    }
    None
}

fn children_at<'a>(node: &'a mut Value, path: &[usize]) -> &'a mut Vec<Value> {
    let mut current = node;
    for &i in path {
        current = &mut current["children"][i];
    }
    current["children"].as_array_mut().expect("container node has children array")
}

/// A proof prints its own QED mark; drops one the agent typed at the end.
pub fn drop_manual_qed(nodes: &mut [Value]) -> Vec<Diagnostic> {
    fn visit(list: &mut [Value], fixed: &mut Vec<String>) {
        for node in list {
            if !node.is_object() {
                continue;
            }
            if node.get("type").and_then(Value::as_str) == Some("theorem") && node.get("kind").and_then(Value::as_str) == Some("proof") {
                if let Some((path, index)) = last_inline(node) {
                    let id = node.get("id").and_then(Value::as_str).map(str::to_string).unwrap_or_default();
                    let siblings = children_at(node, &path);
                    let inline = &mut siblings[index];
                    if let Some(text) = inline.get("text").and_then(Value::as_str).filter(|t| QED_TEXT.is_match(t)) {
                        let stripped = QED_TEXT.replace(text, "").into_owned();
                        inline["text"] = Value::String(stripped);
                        fixed.push(id);
                    } else if inline.get("type").and_then(Value::as_str) == Some("inline_equation")
                        && QED_TEX.contains(&js_trim(inline.get("texExpression").and_then(Value::as_str).unwrap_or("")))
                    {
                        siblings.remove(index);
                        if index > 0 {
                            if let Some(text) = siblings[index - 1].get("text").and_then(Value::as_str) {
                                let trimmed = text.trim_end().to_string();
                                siblings[index - 1]["text"] = Value::String(trimmed);
                            }
                        }
                        if siblings.is_empty() {
                            siblings.push(json!({ "text": "" }));
                        }
                        fixed.push(id);
                    }
                }
            }
            if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) {
                visit(children, fixed);
            }
        }
    }
    let mut fixed = Vec::new();
    visit(nodes, &mut fixed);
    if fixed.is_empty() {
        return vec![];
    }
    vec![with_path(
        "proof-qed-removed",
        format!("Removed a typed QED mark from {}: ::: {{.proof}} prints its own.", if fixed.len() == 1 { "a proof".to_string() } else { format!("{} proofs", fixed.len()) }),
        &fixed[0],
    )]
}

/// Authors in an `updatePublishing` frontMatter patch may name their affiliation
/// (`{name, affiliation: "Halden Institute"}`) instead of pointing into `affiliations`
/// by index. Turns names into indexes; a patch already in index form is returned as is.
pub fn affiliations_by_name(patch: &Map<String, Value>, current: Option<&Value>) -> Map<String, Value> {
    let Some(authors) = patch.get("authors").and_then(Value::as_array) else { return patch.clone() };
    let named = |a: &Value| {
        a.as_object().is_some_and(|a| a.get("affiliation").is_some_and(Value::is_string) || a.get("affiliations").and_then(Value::as_array).is_some_and(|l| l.iter().any(Value::is_string)))
    };
    if !authors.iter().any(named) {
        return patch.clone();
    }
    let base_source = patch.get("affiliations").and_then(Value::as_array).or_else(|| current.and_then(Value::as_array));
    let base: Vec<String> = base_source.map(|l| l.iter().filter_map(|e| e.as_str().map(str::to_string)).collect()).unwrap_or_default();
    let mut affiliations: Vec<String> = Vec::new();
    let mut index_of = |name: &str| -> usize {
        if let Some(at) = affiliations.iter().position(|a| a == name) {
            return at;
        }
        affiliations.push(name.to_string());
        affiliations.len() - 1
    };
    let converted: Vec<Value> = authors
        .iter()
        .map(|author| {
            let Some(object) = author.as_object() else { return author.clone() };
            let mut rest = object.clone();
            let affiliation = rest.shift_remove("affiliation");
            let marks = rest.shift_remove("affiliations");
            let mut names: Vec<String> = Vec::new();
            if let Some(Value::String(a)) = &affiliation {
                names.push(a.clone());
            }
            if let Some(Value::Array(list)) = &marks {
                for entry in list {
                    match entry {
                        Value::Number(n) => {
                            // `base[entry]` of the string-only list; out of range is undefined and dropped.
                            if let Some(i) = n.as_u64() {
                                if let Some(name) = base.get(i as usize) {
                                    names.push(name.clone());
                                }
                            }
                        }
                        Value::String(s) => names.push(s.clone()),
                        _ => {}
                    }
                }
            }
            let names: Vec<String> = names.into_iter().filter(|n| !n.trim().is_empty()).map(|n| n.trim().to_string()).collect();
            if !names.is_empty() {
                let indexes: Vec<Value> = names.iter().map(|n| json!(index_of(n))).collect();
                rest.insert("affiliations".into(), Value::Array(indexes));
            }
            Value::Object(rest)
        })
        .collect();
    let mut out = patch.clone();
    out.insert("authors".into(), Value::Array(converted));
    out.insert("affiliations".into(), json!(affiliations));
    out
}

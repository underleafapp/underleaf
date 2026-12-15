//! Cross-references and citations (`references.ts`). Both point at stable
//! identities (a node ID or a bibliography key), so every broken link is
//! detectable statically, without rendering. Integrity problems are reported,
//! never persisted as schema failures.

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};

use crate::node_schemas::node_data_issue;

#[derive(Debug, Clone, PartialEq)]
pub struct ReferenceIssue {
    pub code: &'static str,
    pub severity: &'static str,
    pub message: String,
    /// ID of the top-level block that contains the problem.
    pub block_id: Option<String>,
}

fn target_kind(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => "heading",
        "equation" => "equation",
        "img" | "mermaid" | "drawing" | "barchart" | "plot" | "terminal" => "figure",
        "table" => "table",
        "theorem" => "theorem",
        _ => return None,
    })
}

fn plain_text(node: &Value) -> String {
    match node {
        Value::Object(m) => match (m.get("text"), m.get("children")) {
            (Some(Value::String(t)), _) => t.clone(),
            (_, Some(Value::Array(c))) => c.iter().map(plain_text).collect(),
            _ => String::new(),
        },
        _ => String::new(),
    }
}

/// The type a ref sees for a node: a proof is unnumbered, so it reads as "proof".
pub fn reference_type_of(node: &Map<String, Value>) -> Option<&str> {
    let kind = node.get("type")?.as_str()?;
    Some(if kind == "theorem" && node.get("kind").and_then(Value::as_str) == Some("proof") { "proof" } else { kind })
}

struct Visit<'a> {
    node: &'a Map<String, Value>,
    top_id: Option<&'a str>,
}

fn walk(content: &[Value]) -> Vec<Visit<'_>> {
    let mut visits = Vec::new();
    let mut pending: Vec<Visit> = content.iter().rev().filter_map(|n| n.as_object().map(|node| Visit { node, top_id: node.get("id").and_then(Value::as_str) })).collect();
    while let Some(current) = pending.pop() {
        if let Some(children) = current.node.get("children").and_then(Value::as_array) {
            for child in children.iter().rev() {
                if let Some(c) = child.as_object().filter(|c| c.get("type").is_some_and(Value::is_string)) {
                    pending.push(Visit { node: c, top_id: current.top_id });
                }
            }
        }
        visits.push(current);
    }
    visits
}

static HEADED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^\s*(?:\d+(?:\.\d+)*\.?\s+)?(?:references|bibliography|works cited|literature)\s*$").unwrap());

/// A key written like a block ID (`fig-plot`, `tbl:results`, `sec-intro`) rather than a bibliography key.
fn looks_like_block_id(key: &str) -> bool {
    ["fig", "tbl", "tab", "table", "eq", "sec", "thm", "lem", "def", "lst", "chart", "plot"].iter().any(|p| key.strip_prefix(p).is_some_and(|rest| rest.starts_with('-') || rest.starts_with(':')))
}

/// Static integrity problems agents can fix before rendering.
pub fn reference_issues(content: &[Value]) -> Vec<ReferenceIssue> {
    let visits = walk(content);
    let mut types: HashMap<&str, &str> = HashMap::new();
    for v in &visits {
        if let (Some(id), Some(kind)) = (v.node.get("id").and_then(Value::as_str), v.node.get("type").and_then(Value::as_str)) {
            types.insert(id, reference_type_of(v.node).unwrap_or(kind));
        }
    }
    let bibliographies: Vec<&Visit> = visits.iter().filter(|v| v.node.get("type").and_then(Value::as_str) == Some("bibliography")).collect();
    let mut issues = Vec::new();
    let primary = bibliographies.first();
    let citation_keys: HashSet<String> = match primary {
        Some(p) if node_data_issue(&Value::Object(p.node.clone())).is_none() => p.node.get("entries").and_then(Value::as_array).map(|e| e.iter().filter_map(|x| x.get("key").and_then(Value::as_str).map(str::to_string)).collect()).unwrap_or_default(),
        _ => HashSet::new(),
    };
    for extra in bibliographies.iter().skip(1) {
        issues.push(ReferenceIssue {
            code: "bibliography-duplicate",
            severity: "error",
            message: "Only one bibliography block is supported; this one is not rendered. Merge its entries into the first bibliography.".into(),
            block_id: extra.top_id.map(str::to_string),
        });
    }
    let mut cited: HashSet<&str> = HashSet::new();
    for Visit { node, top_id } in &visits {
        let block_id = top_id.map(str::to_string);
        match node.get("type").and_then(Value::as_str) {
            Some("ref") => {
                let target = node.get("target").and_then(Value::as_str).unwrap_or("");
                match types.get(target) {
                    None => issues.push(ReferenceIssue {
                        code: "reference-unresolved",
                        severity: "error",
                        message: format!("Reference points at {}.", if target.is_empty() { "no target".to_string() } else { format!("node {target}, which does not exist") }),
                        block_id,
                    }),
                    Some(kind) if target_kind(kind).is_none() => issues.push(ReferenceIssue {
                        code: "reference-unsupported-target",
                        severity: "error",
                        message: format!("Reference points at a {kind} node; only headings, equations, figures (images, diagrams, drawings), tables and numbered theorem-like blocks (not proofs) can be referenced."),
                        block_id,
                    }),
                    Some(_) => {}
                }
            }
            Some("cite") => {
                let keys: Vec<&str> = node.get("keys").and_then(Value::as_array).map(|k| k.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
                if primary.is_none() {
                    issues.push(ReferenceIssue {
                        code: "citation-without-bibliography",
                        severity: "error",
                        message: match keys.iter().find(|k| looks_like_block_id(k)) {
                            Some(key) => format!("@{key} is not the ID of any block, so it was read as a citation and there is no bibliography. Give the figure, table, equation or section that ID ({{#{key}}}), or fix the reference."),
                            None => format!("Citation has no bibliography to resolve against; add a bibliography block with these entries: {}.", keys.iter().map(|k| format!("@{k}")).collect::<Vec<_>>().join(", ")),
                        },
                        block_id,
                    });
                    continue;
                }
                let unknown: Vec<&str> = keys.iter().copied().filter(|k| !citation_keys.contains(*k)).collect();
                if !unknown.is_empty() {
                    let single = unknown.len() == 1;
                    let tail = if unknown.iter().any(|k| types.contains_key(k)) {
                        String::new()
                    } else {
                        format!(
                            ", and no block has {}: add the entry to the bibliography, or give the figure, table or section that ID ({{#{key}}}) and cite it as @{key} to make it a cross-reference",
                            if single { "that ID" } else { "those IDs" },
                            key = unknown[0]
                        )
                    };
                    issues.push(ReferenceIssue {
                        code: "citation-unknown-key",
                        severity: "error",
                        message: format!("Citation key{} {} {} not in the bibliography{tail}.", if single { "" } else { "s" }, unknown.join(", "), if single { "is" } else { "are" }),
                        block_id,
                    });
                }
                cited.extend(keys.iter().copied().filter(|k| citation_keys.contains(*k)));
            }
            _ => {}
        }
    }
    if let Some(p) = primary {
        let mut ordered: Vec<&str> = p.node.get("entries").and_then(Value::as_array).map(|e| e.iter().filter_map(|x| x.get("key").and_then(Value::as_str)).collect()).unwrap_or_default();
        if node_data_issue(&Value::Object(p.node.clone())).is_some() {
            ordered.clear();
        }
        let unused: Vec<&str> = ordered.into_iter().filter(|k| !cited.contains(*k)).collect();
        if !unused.is_empty() {
            issues.push(ReferenceIssue {
                code: "bibliography-unused-entries",
                severity: "info",
                message: format!(
                    "{} bibliography entr{} never cited and will not be listed: {}{}.",
                    unused.len(),
                    if unused.len() == 1 { "y is" } else { "ies are" },
                    unused.iter().take(10).copied().collect::<Vec<_>>().join(", "),
                    if unused.len() > 10 { ", …" } else { "" }
                ),
                block_id: p.top_id.map(str::to_string),
            });
        }
    }
    issues
}

/// Whether a "References" heading sits right before the bibliography block.
pub fn bibliography_headed(content: &[Value]) -> bool {
    let Some(position) = content.iter().position(|n| n.get("type").and_then(Value::as_str) == Some("bibliography")) else { return false };
    let Some(before) = position.checked_sub(1).map(|p| &content[p]) else { return false };
    before.get("type").and_then(Value::as_str).and_then(target_kind) == Some("heading") && HEADED.is_match(&plain_text(before))
}

//! Design guardrails for agent writes (`design-policy.ts`). Agents choose
//! structure (blocks, block kinds, chart types, callout variants) and the
//! document theme; they do not hand-style runs or blocks. `enforce_agent_design_policy`
//! strips hand styling an agent write added (styling a person already applied
//! to that block is kept) and reports it. `design_issues` is the advisory lint
//! shown by writes, `check` and renders.

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use fancy_regex::Regex as Fancy;
use regex::Regex;
use serde_json::{Map, Value};

use crate::canonical::canonical_json;
use crate::state::DocumentState;

pub const THEME_IDS: [&str; 6] = ["classic", "humanities", "report", "memo", "spec", "editorial"];
const CHART_COLOR_TOKENS: [&str; 8] = ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "accent", "neutral"];
const STRIPPED_MARKS: [&str; 11] = ["color", "backgroundColor", "fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight", "textShadow", "style", "className", "class"];
const STRIPPED_ELEMENT_KEYS: [&str; 16] = [
    "fontFamily", "fontSize", "lineSpacing", "lineHeight", "fontWeight", "letterSpacing", "color", "textColor", "backgroundColor", "background", "borderColor", "style", "className", "class", "css", "html",
];
const DIVIDER_COLOR_TOKENS: [&str; 3] = ["rule", "ink", "accent"];
/// The paper sizes print knows (`PAPER_SIZES_MM`, packages/document-export/src/page-geometry.ts).
pub const PAPER_SIZES: [&str; 6] = ["a4", "us-letter", "legal", "a3", "a5", "b5"];

/// A paper size by its name or a common one for it ("Letter", "US Letter", "A4").
pub fn paper_size(name: &str) -> Option<&'static str> {
    let key: String = name.trim().to_lowercase().chars().filter(|c| !matches!(c, ' ' | '_' | '-')).collect();
    match key.as_str() {
        "letter" | "usletter" => Some("us-letter"),
        "legal" | "uslegal" => Some("legal"),
        _ => PAPER_SIZES.iter().copied().find(|size| size.replace('-', "") == key),
    }
}

const FONT_SIZE_RANGE: (f64, f64) = (9.0, 14.0);
const LINE_SPACING_RANGE: (f64, f64) = (1.0, 2.0);

/// Operation names an agent authors content with. Restores, templates and imports are left alone.
pub const AGENT_AUTHORING_OPERATIONS: [&str; 13] = [
    "insertMarkdown", "replaceWithMarkdown", "replaceText", "updatePublishing", "insertNodes", "replaceNode", "replaceElement", "setTextMarks", "setElementProperties", "setTableCellContent", "insertTableRow", "insertTableColumn", "setPublishing",
];

#[derive(Debug, Clone, PartialEq)]
pub struct DesignDiagnostic {
    pub code: String,
    pub severity: &'static str,
    pub message: String,
    pub path: Option<Vec<String>>,
}

fn style_hint() -> String {
    "The document's settings set the look: use updatePublishing with style (accent, bodyFont, headingFont, headingColor, tableStyle…), fontSize, lineSpacing or margin instead.".to_string()
}

fn is_element(v: &Value) -> bool {
    v.as_object().is_some_and(|m| m.get("type").is_some_and(Value::is_string) && m.get("children").is_some_and(Value::is_array))
}
fn is_leaf(v: &Value) -> bool {
    v.as_object().is_some_and(|m| m.get("text").is_some_and(Value::is_string) && !m.get("children").is_some_and(Value::is_array))
}
fn is_chart_color_token(v: &Value) -> bool {
    v.as_str().is_some_and(|s| CHART_COLOR_TOKENS.contains(&s.trim().to_lowercase().as_str()))
}

fn signature(key: &str, value: &Value) -> String {
    format!("{key}={}", canonical_json(value))
}

/// Every `key=value` style pair already present in a node, so edits keep what a person chose.
fn style_signatures(node: &Value, into: &mut HashSet<String>) {
    let Some(map) = node.as_object() else { return };
    let keys: &[&str] = if is_element(node) { &STRIPPED_ELEMENT_KEYS } else { &STRIPPED_MARKS };
    for key in keys {
        if let Some(v) = map.get(*key) {
            into.insert(signature(key, v));
        }
    }
    let kind = map.get("type").and_then(Value::as_str);
    if kind == Some("mermaid") {
        if let Some(theme) = map.get("theme") {
            into.insert(signature("mermaid.theme", theme));
        }
    }
    if kind == Some("barchart") {
        for dataset in map.get("datasets").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_object) {
            if let Some(c) = dataset.get("color") {
                into.insert(signature("dataset.color", c));
            }
            for c in dataset.get("colors").and_then(Value::as_array).into_iter().flatten() {
                into.insert(signature("dataset.color", c));
            }
        }
    }
    for child in map.get("children").and_then(Value::as_array).into_iter().flatten() {
        style_signatures(child, into);
    }
}

fn note(dropped: &mut Vec<String>, name: &str) {
    if !dropped.iter().any(|d| d == name) {
        dropped.push(name.to_string());
    }
}

/// Strips styling not in `kept` from a node tree, in place.
fn strip_styling(node: &mut Value, kept: &HashSet<String>, dropped: &mut Vec<String>) {
    let element = is_element(node);
    let leaf = is_leaf(node);
    let Some(map) = node.as_object_mut() else { return };
    if element || leaf {
        let keys: &[&str] = if element { &STRIPPED_ELEMENT_KEYS } else { &STRIPPED_MARKS };
        for key in keys {
            let Some(value) = map.get(*key) else { continue };
            if kept.contains(&signature(key, value)) {
                continue;
            }
            let kind = map.get("type").and_then(Value::as_str);
            if *key == "style" && kind == Some("bibliography") && value.is_string() {
                continue;
            }
            if *key == "color" && kind == Some("hr") && DIVIDER_COLOR_TOKENS.contains(&value.as_str().unwrap_or("\u{0}")) {
                continue;
            }
            map.shift_remove(*key);
            note(dropped, key);
        }
    }
    let kind = map.get("type").and_then(Value::as_str).map(str::to_string);
    if kind.as_deref() == Some("mermaid") {
        if let Some(theme) = map.get("theme") {
            if !kept.contains(&signature("mermaid.theme", theme)) {
                map.shift_remove("theme");
                note(dropped, "mermaid theme");
            }
        }
    }
    if kind.as_deref() == Some("barchart") {
        if let Some(Value::Array(datasets)) = map.get_mut("datasets") {
            let allowed = |c: &Value| is_chart_color_token(c) || kept.contains(&signature("dataset.color", c));
            for dataset in datasets.iter_mut().filter_map(Value::as_object_mut) {
                if dataset.get("color").is_some_and(|c| !allowed(c)) {
                    dataset.shift_remove("color");
                    note(dropped, "chart color");
                }
                if dataset.get("colors").and_then(Value::as_array).is_some_and(|l| !l.iter().all(allowed)) {
                    dataset.shift_remove("colors");
                    note(dropped, "chart color");
                }
            }
        }
    }
    if let Some(Value::Array(children)) = map.get_mut("children") {
        for child in children {
            strip_styling(child, kept, dropped);
        }
    }
}

fn is_empty_paragraph(node: &Value) -> bool {
    is_element(node)
        && node["type"] == "p"
        && node["children"].as_array().unwrap().iter().all(|c| is_leaf(c) && c["text"].as_str().unwrap().trim_matches(|ch: char| ch.is_whitespace() || ch == '\u{feff}').is_empty())
}

fn js_number(n: f64) -> String {
    ryu_js::Buffer::new().format(n).to_string()
}

pub struct DesignPolicyResult {
    pub state: DocumentState,
    pub diagnostics: Vec<DesignDiagnostic>,
}

/// Applies the agent design policy to the blocks and publishing settings a write
/// changed. Unchanged blocks, and styling a block already had, are kept.
pub fn enforce_agent_design_policy(before: &DocumentState, after: &DocumentState) -> DesignPolicyResult {
    let mut diagnostics: Vec<DesignDiagnostic> = Vec::new();
    let mut previous: HashMap<String, String> = HashMap::new();
    let mut previous_nodes: HashMap<String, &Value> = HashMap::new();
    for node in &before.content {
        if let Some(id) = node.get("id").and_then(Value::as_str) {
            previous.insert(id.to_string(), canonical_json(node));
            previous_nodes.insert(id.to_string(), node);
        }
    }
    let mut changed: HashSet<String> = HashSet::new();
    let mut content: Vec<Value> = Vec::new();
    for node in &after.content {
        let id = node.get("id").and_then(Value::as_str);
        if let Some(id) = id {
            if previous.get(id).is_some_and(|p| *p == canonical_json(node)) {
                content.push(node.clone());
                continue;
            }
            changed.insert(id.to_string());
        }
        let mut copy = node.clone();
        let mut kept = HashSet::new();
        if let Some(old) = id.and_then(|i| previous_nodes.get(i)) {
            style_signatures(old, &mut kept);
        }
        let mut dropped: Vec<String> = Vec::new();
        strip_styling(&mut copy, &kept, &mut dropped);
        if !dropped.is_empty() {
            diagnostics.push(DesignDiagnostic {
                code: "design-style-dropped".into(),
                severity: "info",
                message: format!("Dropped {}. {}", dropped.join(", "), style_hint()),
                path: id.map(|i| vec![i.to_string()]),
            });
        }
        content.push(copy);
    }

    let mut collapsed: Vec<Value> = Vec::new();
    let mut removed = 0;
    for node in &content {
        let id = node.get("id").and_then(Value::as_str);
        let is_new = id.is_none_or(|i| changed.contains(i));
        if let Some(last) = collapsed.last() {
            let repeats_break = is_element(node) && is_element(last) && matches!(node["type"].as_str(), Some("pagebreak" | "hr")) && last["type"] == node["type"];
            if is_new && ((is_empty_paragraph(node) && is_empty_paragraph(last)) || repeats_break) {
                removed += 1;
                continue;
            }
        }
        collapsed.push(node.clone());
    }
    if removed > 0 && !collapsed.is_empty() {
        content = collapsed;
        diagnostics.push(DesignDiagnostic {
            code: "design-spacing-collapsed".into(),
            severity: "info",
            message: format!("Removed {removed} repeated blank paragraph or break block{}; the theme sets spacing.", if removed == 1 { "" } else { "s" }),
            path: None,
        });
    }

    let mut publishing = after.publishing.clone();
    if canonical_json(&Value::Object(before.publishing.clone())) != canonical_json(&Value::Object(after.publishing.clone())) {
        let mut next: Map<String, Value> = after.publishing.clone();
        let mut notes: Vec<String> = Vec::new();
        for (key, (min, max)) in [("fontSize", FONT_SIZE_RANGE), ("lineSpacing", LINE_SPACING_RANGE)] {
            let Some(current) = next.get(key).cloned() else { continue };
            if before.publishing.get(key) == Some(&current) {
                continue;
            }
            let Some(n) = current.as_f64().filter(|n| n.is_finite()) else { continue };
            let value = n.max(min).min(max);
            if value != n {
                notes.push(format!("{key} {} → {}", js_number(n), js_number(value)));
                next.insert(key.into(), if value.fract() == 0.0 { Value::from(value as i64) } else { serde_json::Number::from_f64(value).map_or(Value::Null, Value::Number) });
            }
        }
        let mut paper_note: Option<String> = None;
        // The paper sizes the page and the PDF know; common names for them are taken, anything else is refused.
        if let Some(size) = next.get("paperSize").and_then(Value::as_str).map(String::from).filter(|_| before.publishing.get("paperSize") != next.get("paperSize")) {
            match paper_size(&size) {
                Some(known) if known != size => {
                    paper_note = Some(format!("paperSize \"{size}\" is stored as \"{known}\"."));
                    next.insert("paperSize".into(), known.into());
                }
                Some(_) => {}
                None => {
                    match before.publishing.get("paperSize") {
                        Some(previous) => next.insert("paperSize".into(), previous.clone()),
                        None => next.shift_remove("paperSize"),
                    };
                    paper_note = Some(format!("paperSize \"{size}\" is not a paper size, so it was not set. Use one of {}.", PAPER_SIZES.join(", ")));
                }
            }
        }
        if let Some(message) = paper_note {
            publishing = next.clone();
            diagnostics.push(DesignDiagnostic { code: "design-paper-size".into(), severity: "warning", message, path: None });
        }
        if !notes.is_empty() {
            publishing = next;
            diagnostics.push(DesignDiagnostic {
                code: "design-publishing-clamped".into(),
                severity: "warning",
                message: format!("Clamped {} (body {}–{} pt, line spacing {}–{}).", notes.join(", "), FONT_SIZE_RANGE.0, FONT_SIZE_RANGE.1, LINE_SPACING_RANGE.0, LINE_SPACING_RANGE.1),
                path: None,
            });
        }
    }
    if diagnostics.is_empty() {
        return DesignPolicyResult { state: after.clone(), diagnostics };
    }
    DesignPolicyResult { state: DocumentState { content, publishing, ..after.clone() }, diagnostics }
}

// ---- design lint ----

struct Limits;
impl Limits {
    const HEADING_CHARACTERS: usize = 100;
    const PARAGRAPH_CHARACTERS: usize = 1500;
    const CONSECUTIVE_CALLOUTS: usize = 1;
    const CALLOUT_SHARE: f64 = 0.25;
    const CHART_SERIES: usize = 6;
    const PIE_SLICES: usize = 7;
    const BAR_LABELS: usize = 24;
    const TABLE_COLUMNS: usize = 8;
    const DRAWING_COLORS: usize = 4;
}

static LITERAL_HTML: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)</?(?:span|div|p|br|font|b|i|u|strong|em|h[1-6]|table|tr|td|th|img|style|script|center|sup|sub|mark)\b[^>]*>").unwrap());
static LITERAL_DIRECTIVE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?:^|\n)\s*:::").unwrap());
static MANUAL_NUMBER: LazyLock<Fancy> = LazyLock::new(|| Fancy::new(r"^\s*(?:(?:[0-9]+\.)+[0-9]*|[0-9]{1,2}(?=\s+\p{Lu})|[IVXLC]+\.|[A-Z]\.)\s+\S").unwrap());
static EMOJI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\p{Extended_Pictographic}").unwrap());
static CONTENTS_TITLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^(table of )?contents$").unwrap());

fn heading_level(kind: &str) -> Option<usize> {
    match kind {
        "h1" => Some(1),
        "h2" => Some(2),
        "h3" => Some(3),
        "h4" => Some(4),
        "h5" => Some(5),
        "h6" => Some(6),
        _ => None,
    }
}

fn js_trim(s: &str) -> &str {
    s.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
}
fn len16(s: &str) -> usize {
    s.encode_utf16().count()
}

fn plain_text(node: &Value) -> String {
    if is_leaf(node) {
        return if node.get("code").is_some_and(truthy) { String::new() } else { node["text"].as_str().unwrap().to_string() };
    }
    if !is_element(node) || node["type"] == "code_block" {
        return String::new();
    }
    node["children"].as_array().unwrap().iter().map(plain_text).collect()
}

fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|f| f != 0.0 && !f.is_nan()),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

fn leaf_stats(node: &Value, total: &mut usize, bold: &mut usize) {
    if is_leaf(node) {
        let len = len16(js_trim(node["text"].as_str().unwrap()));
        *total += len;
        if node.get("bold").is_some_and(truthy) {
            *bold += len;
        }
    } else if is_element(node) {
        for child in node["children"].as_array().unwrap() {
            leaf_stats(child, total, bold);
        }
    }
}

fn nested_heading_levels(node: &Value) -> Vec<usize> {
    fn visit(children: Option<&Vec<Value>>, out: &mut Vec<usize>) {
        for child in children.into_iter().flatten() {
            if !is_element(child) {
                continue;
            }
            match heading_level(child["type"].as_str().unwrap()) {
                Some(l) => out.push(l),
                None => visit(child["children"].as_array(), out),
            }
        }
    }
    let mut levels = Vec::new();
    visit(node["children"].as_array(), &mut levels);
    levels
}

/// Advisory design problems in document order, each scoped to a top-level block.
pub fn design_issues(content: &[Value], publishing: Option<&Map<String, Value>>) -> Vec<DesignDiagnostic> {
    let mut issues: Vec<DesignDiagnostic> = Vec::new();
    let numbered = publishing.is_some_and(|p| p.get("headingNumbering").is_some_and(Value::is_string));
    let add = |issues: &mut Vec<DesignDiagnostic>, node: &Value, code: &str, message: String, severity: &'static str| {
        issues.push(DesignDiagnostic { code: code.into(), severity, message, path: node.get("id").and_then(Value::as_str).map(|i| vec![i.to_string()]) });
    };
    let (mut last_level, mut callout_run, mut callouts, mut blank_run) = (0usize, 0usize, 0usize, 0usize);
    let blocks: Vec<&Value> = content.iter().filter(|n| is_element(n)).collect();
    for (index, node) in blocks.iter().enumerate() {
        let kind = node["type"].as_str().unwrap();
        let text = plain_text(node);
        let children = node["children"].as_array().unwrap();
        if let Some(level) = heading_level(kind) {
            let trimmed = js_trim(&text);
            if trimmed.is_empty() {
                add(&mut issues, node, "design-empty-heading", "Empty heading. Give it text or remove it.".into(), "warning");
            }
            if last_level > 0 && level > last_level + 1 {
                add(&mut issues, node, "design-heading-skip", format!("h{level} follows h{last_level}; use h{} so the outline stays even.", last_level + 1), "warning");
            }
            if len16(trimmed) > Limits::HEADING_CHARACTERS {
                add(&mut issues, node, "design-heading-long", format!("Heading is {} characters; keep headings under {} and move detail into a paragraph.", len16(trimmed), Limits::HEADING_CHARACTERS), "warning");
            }
            if numbered && MANUAL_NUMBER.is_match(trimmed).unwrap_or(false) {
                add(&mut issues, node, "design-manual-numbering", "Heading starts with a hand-typed number but heading numbering is on; remove the number.".into(), "warning");
            }
            if EMOJI.is_match(trimmed) {
                add(&mut issues, node, "design-heading-emoji", "Emoji in a heading; polished documents leave them out.".into(), "info");
            }
            let next = blocks.get(index + 1);
            let next_level = next.and_then(|n| heading_level(n["type"].as_str().unwrap()));
            if !trimmed.is_empty() && (next.is_none() || next_level.is_some_and(|nl| nl <= level)) {
                add(&mut issues, node, "design-empty-section", "Heading has no content under it.".into(), "warning");
            }
            if next.is_some_and(|n| n["type"] == "toc") && CONTENTS_TITLE.is_match(trimmed) {
                add(&mut issues, node, "design-toc-heading", "The table of contents prints its own title, so this heading shows twice and is listed (and numbered) in the contents; remove it.".into(), "warning");
            }
            last_level = level;
        }
        if kind == "column_group" {
            let nested = nested_heading_levels(node);
            let skipped = if last_level > 0 { nested.iter().copied().find(|l| *l > last_level + 1) } else { None };
            if let Some(s) = skipped {
                add(&mut issues, node, "design-heading-skip", format!("A column holds an h{s} under an h{last_level}, so it is numbered as if a level were missing; use h{}, or bold text for a column label.", last_level + 1), "warning");
            }
        }
        if kind == "p" {
            let trimmed = js_trim(&text);
            if trimmed.is_empty() && children.iter().all(is_leaf) {
                blank_run += 1;
                if blank_run == 2 {
                    add(&mut issues, node, "design-blank-run", "Several blank paragraphs in a row; remove them, the theme sets spacing.".into(), "warning");
                }
            } else {
                blank_run = 0;
            }
            if len16(trimmed) > Limits::PARAGRAPH_CHARACTERS {
                add(&mut issues, node, "design-wall-of-text", format!("Paragraph is {} characters; split it, or use a list or table.", len16(trimmed)), "warning");
            }
            let letters: String = trimmed.chars().filter(char::is_ascii_alphabetic).collect();
            if letters.len() >= 40 && letters == letters.to_uppercase() {
                add(&mut issues, node, "design-all-caps", "Paragraph is all capitals; use normal case, and a heading or callout for emphasis.".into(), "warning");
            }
            let (mut total, mut bold) = (0, 0);
            leaf_stats(node, &mut total, &mut bold);
            if total >= 80 && bold as f64 / total as f64 > 0.8 {
                add(&mut issues, node, "design-bold-paragraph", "Whole paragraph is bold; bold a few key words, or make it a heading or callout.".into(), "warning");
            }
        } else {
            blank_run = 0;
        }
        if kind != "code_block" && (LITERAL_HTML.is_match(&text) || LITERAL_DIRECTIVE.is_match(&text)) {
            add(&mut issues, node, "design-literal-markup", "Text contains literal HTML or ::: markup, which prints as-is. Use Underleaf Markdown blocks and the theme instead.".into(), "error");
        }
        if kind == "callout" {
            callout_run += 1;
            callouts += 1;
            if callout_run == Limits::CONSECUTIVE_CALLOUTS + 1 {
                add(&mut issues, node, "design-callout-stack", "Callouts back to back; merge them or turn some into paragraphs.".into(), "warning");
            }
        } else {
            callout_run = 0;
        }
        if kind == "barchart" {
            let datasets = node.get("datasets").and_then(Value::as_array).map_or(0, Vec::len);
            let labels = node.get("labels").and_then(Value::as_array).map_or(0, Vec::len);
            let chart_type = node.get("chartType").and_then(Value::as_str);
            let pie = matches!(chart_type, Some("pie" | "donut"));
            if pie && labels > Limits::PIE_SLICES {
                add(&mut issues, node, "design-chart-overload", format!("Pie with {labels} slices; keep {} or fewer (group the rest as \"Other\") or use a bar chart.", Limits::PIE_SLICES), "warning");
            }
            if !pie && datasets > Limits::CHART_SERIES {
                add(&mut issues, node, "design-chart-overload", format!("Chart has {datasets} series; keep {} or fewer, or split it.", Limits::CHART_SERIES), "warning");
            }
            if !pie && !matches!(chart_type, Some("line" | "area" | "scatter")) && labels > Limits::BAR_LABELS {
                add(&mut issues, node, "design-chart-overload", format!("Bar chart has {labels} categories; use a line chart or keep {} or fewer.", Limits::BAR_LABELS), "warning");
            }
        }
        if kind == "table" {
            let first_row = children.iter().find(|c| is_element(c));
            let columns = first_row.map_or(0, |r| r["children"].as_array().unwrap().iter().filter(|c| is_element(c)).count());
            if columns > Limits::TABLE_COLUMNS {
                add(&mut issues, node, "design-table-wide", format!("Table has {columns} columns and won't fit the page; keep {} or fewer or split it.", Limits::TABLE_COLUMNS), "warning");
            }
        }
        if kind == "drawing" {
            if let Some(shapes) = node.get("shapes").and_then(Value::as_array) {
                let mut colors: Vec<String> = Vec::new();
                for shape in shapes.iter().filter_map(Value::as_object) {
                    for key in ["color", "fill"] {
                        if let Some(s) = shape.get(key).and_then(Value::as_str) {
                            let lower = s.to_lowercase();
                            if !colors.contains(&lower) {
                                colors.push(lower);
                            }
                        }
                    }
                }
                if colors.len() > Limits::DRAWING_COLORS {
                    add(&mut issues, node, "design-drawing-colors", format!("Drawing uses {} colors; {} or fewer reads cleaner.", colors.len(), Limits::DRAWING_COLORS), "warning");
                }
            }
        }
    }
    if callouts > 4 && callouts as f64 / blocks.len().max(1) as f64 > Limits::CALLOUT_SHARE {
        issues.push(DesignDiagnostic {
            code: "design-callout-overuse".into(),
            severity: "warning",
            message: format!("{callouts} of {} blocks are callouts; keep callouts for the few things readers must not miss.", blocks.len()),
            path: None,
        });
    }
    issues
}

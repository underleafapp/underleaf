//! Expands `insertMarkdown`, `replaceWithMarkdown`, `replaceText` and
//! `updatePublishing` into native operations, using
//! the same parser as paste. Generated IDs derive from the operation id, so a
//! retried operation produces byte-identical nodes.

use crate::shared::plain_text;
use std::cell::{Cell, RefCell};
use std::collections::HashSet;
use std::rc::Rc;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value, json};
use underleaf_document::DocumentState;
use underleaf_document::theme::{self, StyleChange, ThemeChange};
use underleaf_document::title::is_placeholder_title;

use crate::agent_habits::{affiliations_by_name, drop_manual_heading_numbers};
use crate::parse::{ParseContext, parse_underleaf_markdown};
use crate::replace_text::{ReplaceTextArgs, expand_replace_text};
use crate::shared::{Diagnostic, js_trim, utf16_len};

const INSERT_CHUNK: usize = 100;
pub const MAX_CHARACTERS: usize = 1_000_000;
const MAX_LINES: usize = 12_000;
const MAX_NESTING: usize = 64;
pub const MARKDOWN_OPERATION_NAMES: [&str; 4] = ["insertMarkdown", "replaceWithMarkdown", "replaceText", "updatePublishing"];

#[derive(Clone, Debug)]
pub struct OpRequest {
    pub name: String,
    pub args: Map<String, Value>,
}

impl OpRequest {
    pub fn new(name: &str, args: Value) -> OpRequest {
        OpRequest { name: name.into(), args: args.as_object().cloned().unwrap_or_default() }
    }
}

#[derive(Debug)]
pub struct OperationFailure {
    pub operation_index: usize,
    pub error: String,
}

#[derive(Debug)]
pub enum Expanded {
    Ok { operations: Vec<OpRequest>, diagnostics: Vec<Diagnostic>, source_indexes: Vec<usize> },
    Err { error: String, operation_index: usize, failures: Vec<OperationFailure> },
}

pub use underleaf_document::import_bibtex::fingerprint;

pub fn collect_element_ids(nodes: &[Value]) -> HashSet<String> {
    let mut ids = HashSet::new();
    let mut pending: Vec<&Value> = nodes.iter().collect();
    while let Some(node) = pending.pop() {
        let Some(map) = node.as_object() else { continue };
        if let Some(id) = map.get("id").and_then(Value::as_str) {
            ids.insert(id.to_string());
        }
        if let Some(Value::Array(children)) = map.get("children") {
            pending.extend(children.iter());
        }
    }
    ids
}

fn type_error(expected: &str, value: Option<&Value>) -> String {
    let received = match value {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Number(_)) => "number",
        Some(Value::String(_)) => "string",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    };
    format!("Invalid input: expected {expected}, received {received}")
}

fn quote_depth(text: &str) -> usize {
    static QUOTE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^[ \t]*>(?:[ \t]*>)*").unwrap());
    let mut deepest = 0;
    for m in QUOTE.find_iter(text) {
        let depth = m.as_str().matches('>').count();
        deepest = deepest.max(depth);
        if deepest > MAX_NESTING {
            break;
        }
    }
    deepest
}

fn markdown_text(map: &Map<String, Value>) -> Result<String, String> {
    let Some(Value::String(text)) = map.get("markdown") else { return Err(type_error("string", map.get("markdown"))) };
    let len = utf16_len(text);
    if len < 1 {
        return Err("Too small: expected string to have >=1 characters".into());
    }
    if len > MAX_CHARACTERS {
        return Err(format!("Too big: expected string to have <={MAX_CHARACTERS} characters (markdown has {len}; split it into several insertMarkdown operations)"));
    }
    if text.matches('\n').count() >= MAX_LINES {
        return Err(format!("Markdown writes are limited to {MAX_LINES} lines; split the write into several operations"));
    }
    if quote_depth(text) > MAX_NESTING {
        return Err(format!("Markdown writes are limited to {MAX_NESTING} nested quote levels; flatten the quotes"));
    }
    Ok(text.clone())
}

fn node_id_arg(map: &Map<String, Value>, key: &str) -> Result<Option<String>, String> {
    match map.get(key) {
        None => Ok(None),
        Some(Value::String(s)) => {
            let t = js_trim(s);
            let len = utf16_len(t);
            if len < 1 {
                Err("Too small: expected string to have >=1 characters".into())
            } else if len > 256 {
                Err("Too big: expected string to have <=256 characters".into())
            } else {
                Ok(Some(t.to_string()))
            }
        }
        other => Err(type_error("string", other)),
    }
}

fn strict_keys(map: &Map<String, Value>, allowed: &[&str]) -> Result<(), String> {
    let extra: Vec<String> = map.keys().filter(|k| !allowed.contains(&k.as_str())).map(|k| format!("\"{k}\"")).collect();
    match extra.len() {
        0 => Ok(()),
        1 => Err(format!("Unrecognized key: {}", extra[0])),
        _ => Err(format!("Unrecognized keys: {}", extra.join(", "))),
    }
}

/// The first problem for a Markdown operation's arguments.
pub fn validate_arguments(name: &str, args: &Map<String, Value>) -> Result<(), String> {
    match name {
        "insertMarkdown" => {
            markdown_text(args)?;
            let before = node_id_arg(args, "beforeId")?;
            let after = node_id_arg(args, "afterId")?;
            strict_keys(args, &["markdown", "beforeId", "afterId"])?;
            if before.as_deref().is_some_and(|s| !s.is_empty()) && after.as_deref().is_some_and(|s| !s.is_empty()) {
                return Err("Choose one beforeId or afterId".into());
            }
            Ok(())
        }
        "replaceWithMarkdown" => {
            let ids = match args.get("nodeIds") {
                Some(Value::Array(a)) => a,
                other => return Err(type_error("array", other)),
            };
            if ids.is_empty() {
                return Err("Too small: expected array to have >=1 items".into());
            }
            if ids.len() > 100 {
                return Err("Too big: expected array to have <=100 items".into());
            }
            let mut seen = HashSet::new();
            let mut duplicate = false;
            for id in ids {
                let Value::String(s) = id else { return Err(type_error("string", Some(id))) };
                let t = js_trim(s);
                if utf16_len(t) < 1 {
                    return Err("Too small: expected string to have >=1 characters".into());
                }
                if utf16_len(t) > 256 {
                    return Err("Too big: expected string to have <=256 characters".into());
                }
                duplicate |= !seen.insert(t.to_string());
            }
            if duplicate {
                return Err("replaceWithMarkdown contains duplicate node IDs".into());
            }
            markdown_text(args)?;
            strict_keys(args, &["nodeIds", "markdown"])
        }
        "replaceText" => {
            match args.get("find") {
                Some(Value::String(s)) => {
                    let len = utf16_len(s);
                    if len < 1 {
                        return Err("Too small: expected string to have >=1 characters".into());
                    }
                    if len > 10_000 {
                        return Err("Too big: expected string to have <=10000 characters".into());
                    }
                }
                other => return Err(type_error("string", other)),
            }
            match args.get("replace") {
                Some(Value::String(s)) if utf16_len(s) > 100_000 => return Err("Too big: expected string to have <=100000 characters".into()),
                Some(Value::String(_)) => {}
                other => return Err(type_error("string", other)),
            }
            match args.get("all") {
                None | Some(Value::Bool(_)) => {}
                other => return Err(type_error("boolean", other)),
            }
            node_id_arg(args, "nodeId")?;
            strict_keys(args, &["find", "replace", "all", "nodeId"])
        }
        "updatePublishing" => {
            for key in args.keys() {
                let len = utf16_len(js_trim(key));
                if len < 1 {
                    return Err("Too small: expected string to have >=1 characters".into());
                }
                if len > 64 {
                    return Err("Too big: expected string to have <=64 characters".into());
                }
            }
            if args.is_empty() {
                return Err("Name at least one publishing field to change".into());
            }
            const KNOWN: [&str; 26] = [
                "pageNumbers", "pageNumberStart", "pageNumberOffset", "header", "footer", "headerText", "headerSection", "footerText", "watermark", "coverFullBleed", "coverBackground", "margin", "paperSize",
                "fontSize", "lineSpacing", "justify", "headingNumbering", "equationNumbering", "coverPage", "columns", "maxPages", "chapterBreaks", "frontMatter", "theme", "style", "styleRef",
            ];
            // `{publishing: {...}}` is read as the settings inside it, so those are what is checked.
            let settings = args.get("publishing").filter(|_| args.len() == 1).and_then(Value::as_object).unwrap_or(args);
            if let Some(unknown) = settings.keys().find(|key| !KNOWN.contains(&key.as_str())) {
                return Err(format!("\"{unknown}\" is not a publishing setting. Settings: {}", KNOWN.join(", ")));
            }
            Ok(())
        }
        _ => Err(format!("Invalid {name} operation")),
    }
}

fn is_markdown_operation(name: &str) -> bool {
    MARKDOWN_OPERATION_NAMES.contains(&name)
}

fn apply_ops(state: &DocumentState, ops: &[OpRequest]) -> Result<DocumentState, String> {
    let pairs: Vec<(String, Map<String, Value>)> = ops.iter().map(|o| (o.name.clone(), o.args.clone())).collect();
    underleaf_document::apply_all(state, &pairs).map_err(|e| e.error)
}

fn bibliography_keys(content: &[Value]) -> Vec<String> {
    let Some(bib) = content.iter().find(|n| n.get("type").and_then(Value::as_str) == Some("bibliography")) else { return vec![] };
    bib.get("entries").and_then(Value::as_array).map(|e| e.iter().filter_map(|x| x.get("key").and_then(Value::as_str).map(str::to_string)).collect()).unwrap_or_default()
}

fn truncate_utf16(text: &str, max: usize) -> String {
    let mut out = String::new();
    let mut count = 0;
    for c in text.chars() {
        count += c.len_utf16();
        if count > max {
            break;
        }
        out.push(c);
    }
    out
}

/// Drops null, blank and empty-list fields so a partial update can remove them.
pub fn without_empty(value: &Map<String, Value>) -> Map<String, Value> {
    value
        .iter()
        .filter(|(_, v)| match v {
            Value::Null => false,
            Value::String(s) => !js_trim(s).is_empty(),
            Value::Array(a) => !a.is_empty(),
            _ => true,
        })
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect()
}

/// Keeps only the affiliations some author points at, renumbering the authors' indexes.
fn without_unused_affiliations(front: &Map<String, Value>) -> Map<String, Value> {
    let Some(affiliations) = front.get("affiliations").and_then(Value::as_array) else { return front.clone() };
    let authors: Vec<Value> = front.get("authors").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut used: HashSet<usize> = HashSet::new();
    for a in &authors {
        if let Some(list) = a.get("affiliations").and_then(Value::as_array) {
            used.extend(list.iter().filter_map(Value::as_u64).map(|n| n as usize));
        }
    }
    let kept: Vec<usize> = (0..affiliations.len()).filter(|i| used.contains(i)).collect();
    if kept.len() == affiliations.len() {
        return front.clone();
    }
    let renumber = |old: u64| kept.iter().position(|k| *k as u64 == old).map(|n| n as u64);
    let mut next = front.clone();
    let renumbered: Vec<Value> = authors
        .iter()
        .map(|a| {
            let Some(list) = a.get("affiliations").and_then(Value::as_array) else { return a.clone() };
            let mut a = a.clone();
            let mapped: Vec<Value> = list.iter().map(|i| i.as_u64().and_then(renumber).map_or_else(|| i.clone(), |n| json!(n))).collect();
            a["affiliations"] = Value::Array(mapped);
            a
        })
        .collect();
    next.insert("authors".into(), Value::Array(renumbered));
    if kept.is_empty() {
        next.shift_remove("affiliations");
    } else {
        next.insert("affiliations".into(), Value::Array(kept.iter().map(|i| affiliations[*i].clone()).collect()));
    }
    next
}

const COVER_PAGE_HINT: &str = "coverPage takes {enabled?, title?, author?, subject?, date?, college?, registrationNumber?, lines?: [{label, value}], variant?: \"centered\"|\"minimal\"|\"academic\", fontFamily?, logo?: \"data:image/png;base64,...\"}; null removes the cover.";
const COVER_TEXT_FIELDS: [&str; 7] = ["title", "author", "subject", "date", "college", "registrationNumber", "fontFamily"];
static LOGO_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^data:image/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$").unwrap());

fn cover_page_issue(cover: &Map<String, Value>) -> Option<String> {
    for (key, value) in cover {
        if value.is_null() {
            continue;
        }
        if COVER_TEXT_FIELDS.contains(&key.as_str()) {
            if !value.is_string() {
                return Some(format!("coverPage.{key} must be a string. {COVER_PAGE_HINT}"));
            }
            continue;
        }
        match key.as_str() {
            "enabled" => {
                if !value.is_boolean() {
                    return Some(format!("coverPage.enabled must be true or false. {COVER_PAGE_HINT}"));
                }
            }
            "variant" => {
                if !matches!(value.as_str(), Some("centered" | "minimal" | "academic")) {
                    return Some(format!("coverPage.variant must be centered, minimal or academic. {COVER_PAGE_HINT}"));
                }
            }
            "logo" => {
                if !value.as_str().is_some_and(|s| utf16_len(s) <= 4_000_000 && LOGO_RE.is_match(s)) {
                    return Some(format!("coverPage.logo must be a PNG, JPEG, WebP, GIF or SVG image as a base64 data URL under 4 MB. {COVER_PAGE_HINT}"));
                }
            }
            "lines" => {
                let ok = value.as_array().is_some_and(|l| l.iter().all(|x| x.get("label").is_some_and(Value::is_string) && x.get("value").is_some_and(Value::is_string)));
                if !ok {
                    return Some(format!("coverPage.lines must be a list of {{label, value}} strings. {COVER_PAGE_HINT}"));
                }
            }
            _ => return Some(format!("Unknown coverPage field \"{key}\". {COVER_PAGE_HINT}")),
        }
    }
    None
}

fn without_omitted_markers(record: &Map<String, Value>) -> Map<String, Value> {
    record.iter().filter(|(_, v)| !v.as_str().is_some_and(|s| s.starts_with("[omitted ") && s.ends_with(']'))).map(|(k, v)| (k.clone(), v.clone())).collect()
}

struct Native {
    operations: Vec<OpRequest>,
    diagnostics: Vec<Diagnostic>,
}

fn update_publishing(working: &DocumentState, raw: &Map<String, Value>) -> Result<Native, String> {
    let patch: &Map<String, Value> = if raw.len() == 1 && let Some(inner) = raw.get("publishing").and_then(Value::as_object) { inner } else { raw };
    let current = &working.publishing;
    let empty = Map::new();
    let current_front = current.get("frontMatter").and_then(Value::as_object).unwrap_or(&empty);
    let renamed_author = patch.get("frontMatter").and_then(Value::as_object).is_some_and(|f| f.contains_key("author") && !f.contains_key("authors"));
    let written: Option<Map<String, Value>> = patch.get("frontMatter").and_then(Value::as_object).map(|f| {
        if renamed_author {
            let mut rest = f.clone();
            if let Some(author) = rest.shift_remove("author") {
                rest.insert("authors".into(), if author.is_array() { author } else { json!([author]) });
            }
            rest
        } else {
            f.clone()
        }
    });
    let front_patch = written.as_ref().map(|w| affiliations_by_name(w, current_front.get("affiliations")));
    let merged = front_patch.as_ref().map(|p| {
        let mut m = current_front.clone();
        m.extend(p.clone());
        without_empty(&m)
    });
    let front_matter = match (&merged, &front_patch) {
        (Some(m), Some(p)) if p.contains_key("authors") && !p.contains_key("affiliations") => Some(without_unused_affiliations(m)),
        _ => merged,
    };
    let mut cover_page: Option<Map<String, Value>> = None;
    match patch.get("coverPage") {
        Some(Value::Object(cover)) => {
            let cover_patch = without_omitted_markers(cover);
            if let Some(issue) = cover_page_issue(&cover_patch) {
                return Err(issue);
            }
            let mut m = current.get("coverPage").and_then(Value::as_object).cloned().unwrap_or_default();
            let existing_enabled = m.get("enabled").and_then(Value::as_bool).unwrap_or(true);
            let enabled = cover_patch.get("enabled").and_then(Value::as_bool).unwrap_or(existing_enabled);
            m.extend(cover_patch);
            m.insert("enabled".into(), Value::Bool(enabled));
            cover_page = Some(without_empty(&m));
        }
        None | Some(Value::Null) => {}
        Some(_) => return Err(COVER_PAGE_HINT.into()),
    }
    let mut publishing = publishing_patch(current, patch)?;
    if let Some(f) = front_matter {
        publishing.insert("frontMatter".into(), Value::Object(f));
    }
    if let Some(c) = cover_page {
        publishing.insert("coverPage".into(), Value::Object(c));
    }
    let diagnostics = if renamed_author {
        vec![Diagnostic::new("front-matter-author-renamed", "info", "frontMatter.author was read as frontMatter.authors (the YAML key is author, the setting is authors).")]
    } else {
        vec![]
    };
    Ok(Native { operations: vec![OpRequest::new("setPublishing", json!({ "publishing": publishing }))], diagnostics })
}

/// Shared by YAML writes and updatePublishing. Explicit nulls clear old values
/// when the native setPublishing operation merges this patch into the document.
pub(crate) fn publishing_patch(current: &Map<String, Value>, patch: &Map<String, Value>) -> Result<Map<String, Value>, String> {
    let theme = patch.get("theme");
    let style = patch.get("style");
    let issues = theme::style_issues(theme, None);
    if !issues.is_empty() {
        return Err(issues.iter().map(|i| i.message.as_str()).collect::<Vec<_>>().join(" "));
    }
    let mut themed = current.clone();
    if let Some(theme) = theme {
        let id = theme.as_str().unwrap_or(theme::default_theme_id());
        themed = match theme::apply_builtin_style(&themed, id) {
            Some(applied) => applied,
            None => theme::apply_style_patch(&themed, ThemeChange::Switch(theme.as_str()), StyleChange::Keep),
        };
    }
    if let Some(style) = style {
        // Validate before sanitizing tokens, including inherited ones only if the theme kept them.
        let effective = if let Some(patch) = style.as_object() {
            let mut merged = theme::sanitize_style_overrides(themed.get("style"));
            for (key, value) in patch {
                if value.is_null() {
                    merged.shift_remove(key);
                } else {
                    merged.insert(key.clone(), value.clone());
                }
            }
            Value::Object(merged)
        } else {
            style.clone()
        };
        let issues = theme::style_issues(themed.get("theme"), Some(&effective));
        if !issues.is_empty() {
            return Err(issues.iter().map(|i| i.message.as_str()).collect::<Vec<_>>().join(" "));
        }
        let change = match style {
            Value::Object(tokens) => StyleChange::Merge(tokens),
            _ => StyleChange::Clear,
        };
        themed = theme::apply_style_patch(&themed, ThemeChange::Keep, change);
    }
    let mut publishing = themed;
    for (k, v) in patch {
        if k != "theme" && k != "style" {
            publishing.insert(k.clone(), v.clone());
        }
    }
    for key in ["theme", "style", "styleRef"] {
        if current.contains_key(key) && !publishing.contains_key(key) {
            publishing.insert(key.into(), Value::Null);
        }
    }
    Ok(publishing)
}

fn cover_from_front_matter(current: Option<&Value>, cover: &Map<String, Value>) -> Map<String, Value> {
    let mut m = current.and_then(Value::as_object).cloned().unwrap_or_default();
    m.extend(cover.clone());
    without_empty(&m)
}

struct Ids {
    counter: Rc<Cell<usize>>,
    salt: String,
}

fn native_for(working: &DocumentState, operation: &OpRequest, ids: &Ids, batch_ids: &HashSet<String>) -> Result<Native, String> {
    validate_arguments(&operation.name, &operation.args)?;
    if operation.name == "updatePublishing" {
        return update_publishing(working, &operation.args);
    }
    if operation.name == "replaceText" {
        let args = ReplaceTextArgs {
            find: operation.args["find"].as_str().ok_or("replaceText requires a string find argument.")?.to_string(),
            replace: operation.args["replace"].as_str().ok_or("replaceText requires a string replace argument.")?.to_string(),
            all: operation.args.get("all").and_then(Value::as_bool).unwrap_or(false),
            node_id: node_id_arg(&operation.args, "nodeId")?,
        };
        let replaced = expand_replace_text(working, &args)?;
        let mut operations = Vec::new();
        let mut diagnostics = Vec::new();
        let mut current = working.clone();
        for item in replaced {
            let nested = args.node_id.as_deref().filter(|id| current.top_level_index(id).is_none());
            let expanded = match (item.name.as_str(), nested) {
                ("replaceWithMarkdown", Some(id)) => {
                    let old = underleaf_document::extended::find_node(&current.content, id).ok_or("The nested block was not found.")?;
                    let scoped = DocumentState { content: vec![old.clone()], ..current.clone() };
                    let native = native_for(&scoped, &item, ids, batch_ids)?;
                    let after = apply_ops(&scoped, &native.operations)?;
                    let [node] = after.content.as_slice() else {
                        return Err("The replacement inside a nested block must stay within one block.".into());
                    };
                    if node.get("id") != old.get("id") || node.get("type") != old.get("type") {
                        return Err("The replacement inside a nested block must keep the block's type and ID.".into());
                    }
                    Native {
                        operations: vec![OpRequest::new("replaceElement", json!({ "nodeId": id, "node": node }))],
                        diagnostics: native.diagnostics,
                    }
                }
                ("replaceWithMarkdown", None) => native_for(&current, &item, ids, batch_ids)?,
                ("removeNodes", Some(id)) => Native {
                    operations: vec![OpRequest::new("removeElements", json!({ "nodeIds": [id] }))],
                    diagnostics: vec![],
                },
                _ => Native { operations: vec![item], diagnostics: vec![] },
            };
            current = apply_ops(&current, &expanded.operations)?;
            operations.extend(expanded.operations);
            diagnostics.extend(expanded.diagnostics);
        }
        return Ok(Native { operations, diagnostics });
    }

    let content = &working.content;
    let mut removed: Vec<String> = vec![];
    let mut excluded: HashSet<String> = HashSet::new();
    let mut remaining: Vec<Value> = content.clone();
    let mut replaced: Vec<Value> = vec![];
    let anchor: Map<String, Value>;
    if operation.name == "replaceWithMarkdown" {
        let node_ids: Vec<String> = operation.args["nodeIds"]
            .as_array()
            .ok_or("replaceWithMarkdown requires a nodeIds array.")?
            .iter()
            .filter_map(Value::as_str)
            .map(|id| js_trim(id).to_string())
            .collect();
        if node_ids.is_empty() {
            return Err("replaceWithMarkdown requires at least one nodeId.".into());
        }
        let mut positions = Vec::new();
        for id in &node_ids {
            match content.iter().position(|n| n.get("id").and_then(Value::as_str) == Some(id)) {
                Some(p) => positions.push(p),
                None => return Err(format!("Top-level node \"{id}\" was not found.")),
            }
        }
        positions.sort_unstable();
        if positions.iter().enumerate().any(|(i, p)| *p != positions[0] + i) {
            return Err("replaceWithMarkdown nodeIds must be a contiguous run of top-level nodes.".into());
        }
        replaced = positions.iter().map(|p| content[*p].clone()).collect();
        removed = replaced.iter().map(|n| n["id"].as_str().unwrap_or("").to_string()).collect();
        excluded = collect_element_ids(&replaced);
        let (first, last) = (positions[0], *positions.last().expect("non-empty positions"));
        remaining = content.iter().enumerate().filter(|(i, _)| *i < first || *i > last).map(|(_, n)| n.clone()).collect();
        let before = first.checked_sub(1).and_then(|i| content.get(i)).and_then(|n| n.get("id")).and_then(Value::as_str).filter(|s| !s.is_empty());
        let after = content.get(last + 1).and_then(|n| n.get("id")).and_then(Value::as_str).filter(|s| !s.is_empty());
        let mut a = Map::new();
        match (before, after) {
            (Some(b), _) => { a.insert("afterId".into(), b.into()); }
            (None, Some(after_id)) => { a.insert("beforeId".into(), after_id.into()); }
            _ => {}
        }
        anchor = a;
    } else {
        let mut a = Map::new();
        if let Some(after) = node_id_arg(&operation.args, "afterId")?.filter(|s| !s.is_empty()) {
            a.insert("afterId".into(), after.into());
        }
        if let Some(before) = node_id_arg(&operation.args, "beforeId")?.filter(|s| !s.is_empty()) {
            a.insert("beforeId".into(), before.into());
        }
        anchor = a;
    }

    let existing: Vec<String> = collect_element_ids(content).into_iter().filter(|id| !excluded.contains(id)).collect();
    let generated: Rc<RefCell<HashSet<String>>> = Rc::new(RefCell::new(HashSet::new()));
    let (counter, salt) = (ids.counter.clone(), ids.salt.clone());
    let sink = generated.clone();
    let context = ParseContext {
        existing_ids: existing,
        citation_keys: bibliography_keys(&remaining),
        has_bibliography: remaining.iter().any(|n| n.get("type").and_then(Value::as_str) == Some("bibliography")),
        id_factory: Some(Box::new(move || {
            counter.set(counter.get() + 1);
            let id = format!("md-{salt}-{}", counter.get());
            sink.borrow_mut().insert(id.clone());
            id
        })),
        known_ids: batch_ids.iter().cloned().collect(),
        ..ParseContext::default()
    };
    let markdown = markdown_text(&operation.args)?;
    let parsed = parse_underleaf_markdown(&markdown, &context);
    if let Some(conflict) = parsed.id_conflicts.first() {
        return Err(format!("The Markdown {{#{conflict}}} collides with an existing node ID in this document. Use a different ID, omit it, or replace that node with replaceWithMarkdown."));
    }
    let mut nodes = parsed.content;
    let numbering = parsed.number_sections.unwrap_or_else(|| {
        parsed.publishing.as_ref().and_then(|p| p.get("headingNumbering"))
            .or_else(|| working.publishing.get("headingNumbering")).and_then(Value::as_str).is_some_and(|s| s != "none")
    });
    let mut habits = drop_manual_heading_numbers(&mut nodes, numbering);
    let generated = generated.borrow().clone();
    let declared: HashSet<String> = nodes.iter().filter_map(|n| n.get("id").and_then(Value::as_str)).filter(|id| !generated.contains(*id)).map(str::to_string).collect();
    for (index, node) in nodes.iter_mut().enumerate() {
        let Some(old) = replaced.get(index) else { continue };
        let (Some(id), Some(old_id)) = (node.get("id").and_then(Value::as_str), old.get("id").and_then(Value::as_str)) else { continue };
        if generated.contains(id) && old.get("type") == node.get("type") && !declared.contains(old_id) {
            node["id"] = Value::String(old_id.to_string());
        }
    }
    if nodes.is_empty() && parsed.bibtex_imports.is_empty() && parsed.front_matter.is_none() && parsed.publishing.is_none() {
        if let Some(error) = parsed.diagnostics.iter().find(|d| d.severity == "error") {
            return Err(error.message.clone());
        }
        return Err("The Markdown contains no blocks to write.".into());
    }

    let mut operations: Vec<OpRequest> = vec![];
    if !removed.is_empty() && !(nodes.is_empty() && parsed.front_matter.is_some() && parsed.bibtex_imports.is_empty()) {
        operations.push(OpRequest::new("removeNodes", json!({ "nodeIds": removed })));
    }
    let mut chunk_anchor = anchor;
    for chunk in nodes.chunks(INSERT_CHUNK) {
        let mut args = Map::new();
        args.insert("nodes".into(), Value::Array(chunk.to_vec()));
        args.extend(chunk_anchor.clone());
        operations.push(OpRequest { name: "insertNodes".into(), args });
        chunk_anchor = Map::new();
        if let Some(last) = chunk.last() {
            chunk_anchor.insert("afterId".into(), last["id"].clone());
        }
    }
    for bibtex in &parsed.bibtex_imports {
        operations.push(OpRequest { name: "importBibtex".into(), args: json!({ "bibtex": bibtex }).as_object().cloned().unwrap_or_default() });
    }
    if parsed.front_matter.is_some() || parsed.publishing.is_some() {
        let mut pages = publishing_patch(&working.publishing, parsed.publishing.as_ref().unwrap_or(&Map::new()))?;
        if let Some(number) = parsed.number_sections {
            let value = if number { pages.get("headingNumbering").filter(|v| !v.is_null()).cloned().unwrap_or_else(|| json!("1")) } else { Value::Null };
            pages.insert("headingNumbering".into(), value);
        }
        let cover = parsed.cover.as_ref().map(|c| cover_from_front_matter(pages.get("coverPage"), c));
        if let Some(max) = parsed.max_pages {
            pages.insert("maxPages".into(), max.map_or(Value::Null, |n| json!(n)));
        }
        if let Some(front) = &parsed.front_matter {
            if !front.is_empty() {
                let mut merged = pages.get("frontMatter").and_then(Value::as_object).cloned().unwrap_or_default();
                merged.extend(front.clone());
                pages.insert("frontMatter".into(), Value::Object(merged));
            }
        }
        if let Some(c) = cover {
            pages.insert("coverPage".into(), Value::Object(c));
        }
        operations.push(OpRequest::new("setPublishing", json!({ "publishing": pages })));
    }
    if let Some(heading) = nodes.first().filter(|n| n.get("type").and_then(Value::as_str) == Some("h1")) {
        let printed = working.publishing.get("frontMatter").and_then(|f| f.get("title")).and_then(Value::as_str).is_some_and(|t| !js_trim(t).is_empty())
            || parsed.front_matter.as_ref().and_then(|f| f.get("title")).and_then(Value::as_str).is_some_and(|t| !js_trim(t).is_empty());
        if is_placeholder_title(&working.title) && !printed {
            if let Ok(applied) = apply_ops(working, &operations) {
                let name = js_trim(&plain_text(heading)).to_string();
                if applied.content.first().and_then(|n| n.get("id")) == heading.get("id") && !name.is_empty() {
                    operations.push(OpRequest::new("setTitle", json!({ "title": truncate_utf16(&name, 200) })));
                }
            }
        }
    }
    let printed_title = parsed.front_matter.as_ref().and_then(|f| f.get("title")).and_then(Value::as_str).map(|t| js_trim(t).to_string()).filter(|t| !t.is_empty());
    if let (Some(printed), Some(heading)) = (printed_title, nodes.first().filter(|n| n.get("type").and_then(Value::as_str) == Some("h1"))) {
        if js_trim(&plain_text(heading)).to_lowercase() == printed.to_lowercase() {
            let mut d = Diagnostic::new(
                "front-matter-title-repeated",
                "warning",
                format!(
                    "The front matter's title \"{}\" prints a title block, and the first heading prints it again. Keep one: for a document or letter, drop title/author from the front matter; for a paper, drop the heading.",
                    truncate_utf16(&printed, 80)
                ),
            );
            d.path = Some(vec![heading["id"].as_str().unwrap_or("").to_string()]);
            habits.push(d);
        }
    }
    let mut diagnostics = parsed.diagnostics;
    diagnostics.extend(habits);
    Ok(Native { operations, diagnostics })
}

fn batch_failure(failures: Vec<OperationFailure>, total: usize) -> Expanded {
    let first = failures[0].operation_index;
    let error = if failures.len() == 1 {
        failures[0].error.clone()
    } else {
        let listed: Vec<String> = failures.iter().map(|f| format!("[{}] {}", f.operation_index, f.error)).collect();
        format!("{} of {total} operations failed and nothing was applied; resend the batch with these fixed: {}", failures.len(), listed.join(" "))
    };
    Expanded::Err { error, operation_index: first, failures }
}

/// Expands every Markdown operation in a batch into native operations.
pub fn expand_markdown_operations(state: &DocumentState, operations: &[OpRequest], operation_id: &str) -> Expanded {
    let ids = Ids { counter: Rc::new(Cell::new(0)), salt: fingerprint(operation_id) };
    let mut expanded: Vec<OpRequest> = vec![];
    let mut source_indexes: Vec<usize> = vec![];
    let mut diagnostics: Vec<Diagnostic> = vec![];
    let mut working = state.clone();
    let mut live = true;
    let mut failures: Vec<OperationFailure> = vec![];
    let mut batch_ids: HashSet<String> = HashSet::new();
    for op in operations {
        let text = ["markdown", "replace"].iter().find_map(|k| op.args.get(*k).and_then(Value::as_str));
        let Some(text) = text else { continue };
        if !is_markdown_operation(&op.name) || validate_arguments(&op.name, &op.args).is_err() {
            continue;
        }
        batch_ids.extend(crate::preprocess::preprocess_markdown(text).declared_ids.iter().cloned());
    }
    for (index, operation) in operations.iter().enumerate() {
        if !is_markdown_operation(&operation.name) {
            expanded.push(operation.clone());
            source_indexes.push(index);
            if live {
                match apply_ops(&working, std::slice::from_ref(operation)) {
                    Ok(next) => working = next,
                    Err(error) => {
                        if !failures.is_empty() {
                            failures.push(OperationFailure { operation_index: index, error });
                        } else {
                            live = false;
                        }
                    }
                }
            }
            continue;
        }
        if !live {
            return Expanded::Err { error: "An earlier operation in the batch failed, so this Markdown could not be converted.".into(), operation_index: index, failures: vec![] };
        }
        let result = native_for(&working, operation, &ids, &batch_ids).and_then(|native| apply_ops(&working, &native.operations).map(|next| (native, next)));
        match result {
            Ok((native, next)) => {
                working = next;
                for item in native.operations {
                    expanded.push(item);
                    source_indexes.push(index);
                }
                diagnostics.extend(native.diagnostics);
            }
            Err(error) => failures.push(OperationFailure { operation_index: index, error: explain_batch_conflict(state, &working, operation, error) }),
        }
    }
    if !failures.is_empty() {
        return batch_failure(failures, operations.len());
    }
    Expanded::Ok { operations: expanded, diagnostics, source_indexes }
}

/// A replaceText whose text was there before the batch but not by its turn was changed by an
/// earlier operation in the same batch; say so instead of "not found".
fn explain_batch_conflict(original: &DocumentState, working: &DocumentState, operation: &OpRequest, error: String) -> String {
    if operation.name != "replaceText" || original == working || !error.contains("was not found") {
        return error;
    }
    let (Some(find), Some(replace)) = (operation.args.get("find").and_then(Value::as_str), operation.args.get("replace").and_then(Value::as_str)) else { return error };
    let args = ReplaceTextArgs { find: find.to_string(), replace: replace.to_string(), all: operation.args.get("all").and_then(Value::as_bool).unwrap_or(false), node_id: operation.args.get("nodeId").and_then(Value::as_str).map(|s| js_trim(s).to_string()) };
    if expand_replace_text(original, &args).is_err() {
        return error;
    }
    format!("\"{}\" was in the document, but an earlier operation in this batch changed that text. Operations run in order: make one replaceText that does both changes, or find the text as the earlier operation left it.", truncate_utf16(find, 120))
}

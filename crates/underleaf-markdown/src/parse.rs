//! Underleaf Markdown to V2 content (`underleaf-md-parse.ts`): the one parser shared
//! by web paste and the agent `insertMarkdown` / `replaceWithMarkdown` operations.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Value, json};

use crate::div::{DivAttributes, parse_div_attributes};
use crate::front_matter::{Split, split_front_matter};
use crate::lint::{lint_markdown_source, unwrap_figure_divs};
use crate::mdast;
use crate::preprocess::{CapturedFence, CitationToken, Preprocessed, preprocess_markdown};
use crate::shared::{CITE_CLOSE, CITE_OPEN, Diagnostic, FENCE_CLOSE, FENCE_OPEN, ID_CLOSE, ID_OPEN, Json, js_trim, utf16_len};
use crate::visual_parse::parse_visual_fence;
use underleaf_document::bibtex::{merge_bibliography_entries, parse_bibtex};
use underleaf_document::node_schemas::CITATION_STYLES;

#[derive(Default)]
pub struct ParseContext {
    /// Every element ID already in the destination document.
    pub existing_ids: Vec<String>,
    /// Bibliography keys of the destination document.
    pub citation_keys: Vec<String>,
    /// Whether the destination document already has a bibliography block.
    pub has_bibliography: bool,
    /// Source of generated IDs; defaults to random UUIDs.
    pub id_factory: Option<Box<dyn Fn() -> String>>,
    /// A bare `@key` becomes a citation only when the key is known (used for paste).
    pub known_bare_citations_only: bool,
    /// Regenerate `{#id}`s already used in the destination instead of reporting them.
    pub regenerate_conflicts: bool,
    /// Markdown from a chat tool: read `\(...\)` and `\[...\]` as math and drop HTML comments.
    pub chat_export: bool,
    /// IDs other parts of the same write declare: `@id` resolves to them as a cross-reference.
    pub known_ids: Vec<String>,
}

#[derive(Default)]
pub struct ParseResult {
    pub content: Vec<Value>,
    pub diagnostics: Vec<Diagnostic>,
    /// BibTeX texts that must merge into the destination's existing bibliography.
    pub bibtex_imports: Vec<String>,
    /// Explicit IDs that collide with `existing_ids` (only when not regenerating).
    pub id_conflicts: Vec<String>,
    pub front_matter: Option<Json>,
    pub number_sections: Option<bool>,
    pub cover: Option<Json>,
    pub max_pages: Option<Option<u32>>,
}

struct Entry {
    node: Json,
    id: Option<String>,
    diagnostics: Vec<Diagnostic>,
    drop: bool,
}

impl Entry {
    fn new(node: Json) -> Entry {
        Entry { node, id: None, diagnostics: vec![], drop: false }
    }
}

/// `*a*`, `**a**`, `_a_` or `__a__` in text that cannot hold formatting.
static EMPHASIS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(\*\*|__|\*|\b_)([^\s*_](?:[^*\n]*?[^\s*_])?)(?:\*\*|__|\*|_\b)").unwrap());
static LIST_FROM_ZERO: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^ {0,3}0+[.)][ \t]+\S").unwrap());
static ORDERED_TASK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^ {0,3}\d{1,9}[.)][ \t]+\[[ xX]\][ \t]").unwrap());
static TOKEN_PATTERN: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!("{CITE_OPEN}(\\d+){CITE_CLOSE}|[ \\t]*{ID_OPEN}([^{ID_CLOSE}]*){ID_CLOSE}")).unwrap());
static ONLY_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!(r"^\s*{ID_OPEN}([^{ID_CLOSE}]*){ID_CLOSE}\s*$")).unwrap());
static ONLY_FENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!(r"^\s*{FENCE_OPEN}(\d+){FENCE_CLOSE}\s*$")).unwrap());
static UUID_V4: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$").unwrap());
static CITATION_KEY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[!$&'()*+\-./0-9:;<=>?@A-Z\[\]^_`a-z|]{1,128}$").unwrap());
static SUPPLEMENT_BEFORE_REF: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(^|[\s(])(?:figures?|figs?\.|tables?|tabs?\.|sections?|secs?\.|§|equations?|eqs?\.|eqns?\.|theorems?|thms?\.|lemmas?|definitions?|defs?\.|corollar(?:y|ies)|propositions?|props?\.|remarks?|examples?|appendix|appendices|algorithms?|alg\.)[ \t\u{a0}~]+$").unwrap()
});
static META_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?:^|\s)\{#([^\s{}\\]{1,256})\}\s*$").unwrap());
static TABLE_CAPTION_AFTER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(?:Table:|:\s)").unwrap());

const MAX_ID_LENGTH: usize = 256;
const OPAQUE_TYPES: [&str; 4] = ["code_block", "code_line", "inline_equation", "equation"];
const KNOWN_TYPES: &[&str] = &[
    "p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "code_block", "code_line", "table", "tr", "td", "th", "img", "hr", "equation", "inline_equation", "a", "callout", "theorem", "column_group", "column", "toc", "pagebreak", "barchart",
    "plot", "drawing", "mermaid", "terminal", "entry", "bibliography", "cite", "ref", "footnoteDefinition", "footnoteReference", "date", "mention", "li", "lic", "file", "audio", "video", "media_embed", "toggle", "code_syntax", "footnote", "footnoteInput",
];

fn has_sentinel(text: &str) -> bool {
    text.chars().any(|c| ('\u{e000}'..='\u{e00f}').contains(&c))
}

fn text_leaf(text: &str, like: Option<&Json>) -> Value {
    let mut map = Json::new();
    if let Some(like) = like {
        for (k, v) in like {
            if k != "text" {
                map.insert(k.clone(), v.clone());
            }
        }
    }
    map.insert("text".into(), text.into());
    Value::Object(map)
}

struct Resolver<'a> {
    ids: Vec<String>,
    known_ids: HashSet<String>,
    citation_keys: HashSet<String>,
    known_only: bool,
    tokens: &'a [CitationToken],
    diagnostics: Vec<Diagnostic>,
}

enum Resolved {
    Node(Json),
    Text(String),
}

fn cite_valid(keys: &[String], locator: Option<&str>) -> bool {
    (1..=20).contains(&keys.len()) && keys.iter().all(|k| CITATION_KEY.is_match(k)) && locator.is_none_or(|l| (1..=80).contains(&utf16_len(js_trim(l))) || false)
}

fn ref_node(target: &str, form: Option<&str>) -> Json {
    let mut node = Json::new();
    node.insert("type".into(), "ref".into());
    node.insert("target".into(), target.into());
    if let Some(form) = form {
        node.insert("form".into(), form.into());
    }
    node.insert("children".into(), json!([{ "text": "" }]));
    node
}

fn citation_node(token: &CitationToken, resolver: &mut Resolver) -> Resolved {
    match token {
        CitationToken::Bare { key, page: true, .. } => {
            if resolver.known_ids.contains(key) {
                return Resolved::Node(ref_node(key, Some("page")));
            }
            // Only cross-references have pages; anything else stays text.
            Resolved::Text(format!("@{key}{{.page}}"))
        }
        CitationToken::Bare { key, number, .. } => {
            if resolver.known_ids.contains(key) {
                return Resolved::Node(ref_node(key, number.then_some("number")));
            }
            if resolver.known_only && !resolver.citation_keys.contains(key) {
                return Resolved::Text(format!("{}@{key}", if *number { "-" } else { "" }));
            }
            let mut node = Json::new();
            node.insert("type".into(), "cite".into());
            node.insert("keys".into(), json!([key]));
            node.insert("form".into(), if *number { "normal" } else { "prose" }.into());
            node.insert("children".into(), json!([{ "text": "" }]));
            Resolved::Node(node)
        }
        CitationToken::Group { keys, locator, prose } => {
            // "[@fig-a]" written for a figure: a cross-reference, not a citation, when the key names a block and no reference.
            if keys.len() == 1 && locator.is_none() && resolver.known_ids.contains(&keys[0]) && !resolver.citation_keys.contains(&keys[0]) {
                resolver.diagnostics.push(Diagnostic::new("markdown-citation-is-reference", "info", format!("[@{0}] names a block of this document, not a bibliography entry, so it is a cross-reference; write @{0} for cross-references.", keys[0])));
                return Resolved::Node(ref_node(&keys[0], None));
            }
            if cite_valid(keys, locator.as_deref()) {
                let mut node = Json::new();
                node.insert("type".into(), "cite".into());
                node.insert("keys".into(), json!(keys));
                if let Some(l) = locator {
                    node.insert("locator".into(), l.clone().into());
                }
                if *prose {
                    node.insert("form".into(), "prose".into());
                }
                node.insert("children".into(), json!([{ "text": "" }]));
                return Resolved::Node(node);
            }
            let shown: Vec<String> = keys.iter().map(|k| format!("@{k}")).collect();
            resolver.diagnostics.push(Diagnostic::new("markdown-citation-invalid", "warning", format!(
                    "The citation [{}] has an invalid key or locator and was kept as text.{}",
                    shown.join("; "),
                    if keys.iter().any(|k| k.chars().any(|c| !(' '..='~').contains(&c))) { " Citation keys are printable ASCII (as in BibTeX): rename the entry's key, for example mueller2020." } else { "" }
                )));
            Resolved::Text(format!("[{}{}]", shown.join("; "), locator.as_ref().map(|l| format!(", {l}")).unwrap_or_default()))
        }
    }
}

fn marks_key(leaf: &Json) -> Vec<(String, String)> {
    let mut marks: Vec<(String, String)> = leaf.iter().filter(|(k, _)| *k != "text").map(|(k, v)| (k.clone(), v.to_string())).collect();
    marks.sort();
    marks
}

/// Merges adjacent text leaves with identical marks.
fn merge_leaves(children: Vec<Value>) -> Vec<Value> {
    let mut result: Vec<Value> = vec![];
    for child in children {
        if let (Some(Value::Object(last)), Value::Object(new)) = (result.last_mut(), &child) {
            if last.get("text").is_some_and(Value::is_string) && new.get("text").is_some_and(Value::is_string) && marks_key(last) == marks_key(new) {
                let joined = format!("{}{}", last["text"].as_str().unwrap(), new["text"].as_str().unwrap());
                last.insert("text".into(), Value::String(joined));
                continue;
            }
        }
        result.push(child);
    }
    result
}

/// A full ref already prints its kind ("Figure 2"), so the LaTeX habit "Figure @fig-x"
/// would print "Figure Figure 2". Drops that word before the ref.
fn drop_supplement_word(result: &mut [Value]) {
    let Some(Value::Object(last)) = result.last_mut() else { return };
    let Some(text) = last.get("text").and_then(Value::as_str) else { return };
    if last.get("code") == Some(&Value::Bool(true)) {
        return;
    }
    if let Some(m) = SUPPLEMENT_BEFORE_REF.captures(text) {
        let keep = m.get(0).unwrap().start() + m.get(1).unwrap().len();
        let trimmed = text[..keep].to_string();
        last.insert("text".into(), trimmed.into());
    }
}

fn resolve_children(children: Vec<Value>, resolver: &mut Resolver) -> Vec<Value> {
    let merged = merge_leaves(children);
    let mut result: Vec<Value> = vec![];
    for child in merged {
        let Value::Object(map) = &child else {
            result.push(child);
            continue;
        };
        if let Some(text) = map.get("text").and_then(Value::as_str) {
            if map.get("code") == Some(&Value::Bool(true)) || !has_sentinel(text) {
                result.push(child.clone());
                continue;
            }
            let mut cursor = 0;
            for m in TOKEN_PATTERN.captures_iter(text) {
                let whole = m.get(0).unwrap();
                if whole.start() > cursor {
                    result.push(text_leaf(&text[cursor..whole.start()], Some(map)));
                }
                cursor = whole.end();
                if let Some(index) = m.get(1) {
                    let token = index.as_str().parse::<usize>().ok().and_then(|i| resolver.tokens.get(i));
                    let node = match token {
                        Some(t) => citation_node(t, resolver),
                        None => Resolved::Text(String::new()),
                    };
                    match node {
                        Resolved::Node(node) => {
                            if node.get("type").and_then(Value::as_str) == Some("ref") && !node.contains_key("form") {
                                drop_supplement_word(&mut result);
                            }
                            result.push(Value::Object(node));
                        }
                        Resolved::Text(t) => result.push(text_leaf(&t, Some(map))),
                    }
                } else if let Some(id) = m.get(2) {
                    resolver.ids.push(id.as_str().to_string());
                }
            }
            if cursor < text.len() {
                result.push(text_leaf(&text[cursor..], Some(map)));
            }
            continue;
        }
        let kind = map.get("type").and_then(Value::as_str);
        if let (Some(kind), Some(Value::Array(kids))) = (kind, map.get("children")) {
            if !OPAQUE_TYPES.contains(&kind) {
                let mut next = map.clone();
                if let Some(caption) = map.get("caption").map(plain_text).filter(|c| has_sentinel(c)) {
                    next.insert("caption".into(), json!([{ "text": caption_source(&caption, resolver.tokens) }]));
                }
                next.insert("children".into(), Value::Array(resolve_children(kids.clone(), resolver)));
                result.push(Value::Object(next));
                continue;
            }
        }
        result.push(child);
    }
    // Plate keeps a text leaf on both sides of every inline element.
    let mut padded: Vec<Value> = vec![];
    let last = result.len().saturating_sub(1);
    for (index, child) in result.iter().enumerate() {
        let inline = child.get("type").and_then(Value::as_str).is_some_and(|t| t == "cite" || t == "ref") && child.get("text").is_none();
        let previous_is_text = index > 0 && result[index - 1].get("text").is_some();
        if inline && (index == 0 || !previous_is_text) {
            padded.push(json!({ "text": "" }));
        }
        padded.push(child.clone());
        if inline && index == last {
            padded.push(json!({ "text": "" }));
        }
    }
    if padded.is_empty() { vec![json!({ "text": "" })] } else { padded }
}

/// A citation as it was written, for text that stays text (a caption).
fn citation_source(token: &CitationToken) -> String {
    match token {
        CitationToken::Bare { key, number, page } => format!("{}{}{}", if *number { "-" } else { "" }, crate::inline::citation_item(key, false), if *page { "{.page}" } else { "" }),
        CitationToken::Group { keys, locator, prose } => {
            let items: Vec<String> = keys.iter().map(|k| crate::inline::citation_item(k, false)).collect();
            let locator = locator.as_ref().map(|l| format!(", {l}")).unwrap_or_default();
            format!("[{}{locator}]{}", items.join("; "), if *prose { "{.prose}" } else { "" })
        }
    }
}

/// Caption text with each citation sentinel put back as its source, and any other sentinel dropped.
fn caption_source(text: &str, tokens: &[CitationToken]) -> String {
    let restored = TOKEN_PATTERN.replace_all(text, |caps: &regex::Captures| {
        caps.get(1).and_then(|i| i.as_str().parse::<usize>().ok()).and_then(|i| tokens.get(i)).map(citation_source).unwrap_or_default()
    });
    crate::shared::strip_sentinels(&restored)
}

/// A caption is plain text: math, citations and references keep their Markdown source, links and marks their text.
fn caption_plain(value: &Value) -> String {
    match value {
        Value::Array(items) => items.iter().map(caption_plain).collect(),
        Value::Object(m) => {
            if let Some(t) = m.get("text").and_then(Value::as_str) {
                return t.to_string();
            }
            match m.get("type").and_then(Value::as_str) {
                Some("inline_equation") => format!("${}$", m.get("texExpression").and_then(Value::as_str).unwrap_or("")),
                Some("cite" | "ref") => crate::inline::serialize_inline(&[json!({ "text": "" }), value.clone(), json!({ "text": "" })]).unwrap_or_default(),
                _ => m.get("children").map(caption_plain).unwrap_or_default(),
            }
        }
        _ => String::new(),
    }
}

/// Captions print as plain text; a caption written with math, citations, references, links or
/// formatting keeps their source as text, and says so.
/// Whether inline content has anything a plain-text caption cannot show.
fn has_rich_inline(value: &Value) -> bool {
    match value {
        Value::Array(items) => items.iter().any(has_rich_inline),
        Value::Object(m) => m.contains_key("type") || m.keys().any(|k| k != "text") || m.get("children").is_some_and(has_rich_inline),
        _ => false,
    }
}

fn caption_diagnostic(source: &str, rich: bool) -> Option<Diagnostic> {
    let marked = rich || source.contains('$') || source.contains('@') || source.contains("](") || source.contains("**") || source.contains('`');
    marked.then(|| Diagnostic::new("markdown-caption-plain", "warning", format!("Captions are plain text, so the math, citations, references, links and formatting in \"{}\" are kept as written rather than typeset.", source.chars().take(80).collect::<String>())))
}

fn strip_generated_ids(value: Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.into_iter().map(strip_generated_ids).collect()),
        Value::Object(mut map) => {
            let keep = map.get("id").and_then(Value::as_str).is_some_and(|id| !UUID_V4.is_match(id));
            if !keep {
                map.shift_remove("id");
            }
            if let Some(Value::Array(kids)) = map.shift_remove("children") {
                let kids: Vec<Value> = kids.into_iter().map(strip_generated_ids).collect();
                map.insert("children".into(), Value::Array(kids));
            }
            Value::Object(map)
        }
        other => other,
    }
}

fn plain_text(value: &Value) -> String {
    match value {
        Value::Array(items) => items.iter().map(plain_text).collect(),
        Value::Object(m) => match m.get("text").and_then(Value::as_str) {
            Some(t) => t.to_string(),
            None => m.get("children").map(plain_text).unwrap_or_default(),
        },
        _ => String::new(),
    }
}

fn code_block_of(body: &str, lang: &str) -> Json {
    let lines: Vec<Value> = body.split('\n').map(|l| json!({ "type": "code_line", "children": [{ "text": l }] })).collect();
    let mut node = Json::new();
    node.insert("type".into(), "code_block".into());
    node.insert("lang".into(), lang.into());
    node.insert("children".into(), Value::Array(lines));
    node
}

fn collect_ids(value: &Value, into: &mut HashSet<String>) {
    match value {
        Value::Array(items) => items.iter().for_each(|v| collect_ids(v, into)),
        Value::Object(m) => {
            if let Some(id) = m.get("id").and_then(Value::as_str) {
                into.insert(id.to_string());
            }
            if let Some(kids) = m.get("children") {
                collect_ids(kids, into);
            }
        }
        _ => {}
    }
}

fn tree_bounds_issue(nodes: &[Value]) -> Option<String> {
    underleaf_document::validate::tree_bounds_error(nodes)
}

/// The first node in a fence that the document would refuse, so the fence alone is kept as code
/// rather than the whole write failing (`fenceNodeIssue`).
fn fence_node_issue(nodes: &[Value]) -> Option<String> {
    let mut pending: Vec<&Value> = nodes.iter().rev().collect();
    while let Some(node) = pending.pop() {
        let Some(kind) = node.get("type").and_then(Value::as_str) else { continue };
        if !underleaf_document::validate::ELEMENT_TYPES.contains(&kind) {
            return Some(format!("The underleaf fence holds a \"{}\" block, which is not an Underleaf block type; it was kept as a code block. The block types are in underleaf://guide/authoring.", kind.chars().take(40).collect::<String>()));
        }
        let issue = if matches!(kind, "equation" | "inline_equation") {
            (!node.get("texExpression").is_some_and(Value::is_string)).then(|| "Equation nodes require a string texExpression".to_string())
        } else {
            underleaf_document::node_schemas::node_data_issue(node).map(|i| i.message)
        };
        if let Some(issue) = issue {
            let hint = if kind == "bibliography" { " Write a bibliography as a ```bibtex fence." } else { "" };
            return Some(format!("The underleaf fence's {kind} block is invalid ({issue}); it was kept as a code block.{hint}"));
        }
        if let Some(children) = node.get("children").and_then(Value::as_array) {
            pending.extend(children.iter().rev());
        }
    }
    None
}

fn underleaf_fence(fence: &CapturedFence, diagnostics: &mut Vec<Diagnostic>) -> Vec<Json> {
    let mut reject = |message: String| -> Vec<Json> {
        diagnostics.push(Diagnostic::new("markdown-fence-invalid", "error", message));
        vec![code_block_of(&fence.body, "json")]
    };
    let parsed: Value = match serde_json::from_str(&fence.body) {
        Ok(v) => v,
        Err(e) => return reject(format!("The underleaf fence is not valid JSON ({e}); it was kept as a code block.")),
    };
    let items = match parsed {
        Value::Array(items) => items,
        other => vec![other],
    };
    // A void block (toc, entry, chart) written without its empty children gets them.
    let nodes: Vec<Value> = items
        .into_iter()
        .map(|node| match node {
            Value::Object(mut m) if m.get("type").and_then(Value::as_str).is_some_and(|t| KNOWN_TYPES.contains(&t)) && !m.contains_key("children") => {
                m.insert("children".into(), json!([{ "text": "" }]));
                Value::Object(m)
            }
            other => other,
        })
        .collect();
    if nodes.is_empty() || !nodes.iter().all(|n| n.as_object().is_some_and(|m| m.get("type").is_some_and(Value::is_string) && m.get("children").is_some_and(Value::is_array))) {
        return reject("The underleaf fence must contain a node object with a type and children (or an array of them); it was kept as a code block.".into());
    }
    if let Some(bounds) = tree_bounds_issue(&nodes) {
        return reject(format!("The underleaf fence is too large: {bounds}."));
    }
    let mut ids = HashSet::new();
    collect_ids(&Value::Array(nodes.clone()), &mut ids);
    if ids.iter().any(|id| utf16_len(id) > MAX_ID_LENGTH) {
        return reject(format!("The underleaf fence has a node ID longer than {MAX_ID_LENGTH} characters; it was kept as a code block."));
    }
    if let Some(message) = fence_node_issue(&nodes) {
        return reject(message);
    }
    nodes.into_iter().filter_map(|n| if let Value::Object(m) = n { Some(m) } else { None }).collect()
}

fn id_from_meta(node: &mut Json) -> Option<String> {
    if node.get("type").and_then(Value::as_str) != Some("code_block") {
        return None;
    }
    let meta = node.get("meta")?.as_str()?.to_string();
    let m = META_ID.captures(&meta)?;
    let rest = meta[..m.get(0).unwrap().start()].trim().to_string();
    if rest.is_empty() {
        node.shift_remove("meta");
    } else {
        node.insert("meta".into(), rest.into());
    }
    Some(m[1].to_string())
}

fn empty_paragraph() -> Value {
    json!({ "type": "p", "children": [{ "text": "" }] })
}

fn div_error(message: &str) -> Diagnostic {
    Diagnostic::new("markdown-div-invalid", "error", message)
}

fn div_entry(fence: &CapturedFence, resolver: &mut Resolver, context: &ParseContext, imports: &mut Vec<String>, parent: Option<&str>) -> Entry {
    let DivAttributes { kind, id, values } = parse_div_attributes(&fence.info).unwrap();
    let inner = preprocess_markdown(&fence.body, false);
    let mut known = resolver.known_ids.clone();
    known.extend(inner.declared_ids.iter().cloned());
    let mut inner_resolver = Resolver { ids: vec![], known_ids: known, citation_keys: resolver.citation_keys.clone(), known_only: resolver.known_only, tokens: &inner.citations, diagnostics: vec![] };
    let raw: Vec<Value> = if js_trim(&inner.source).is_empty() { vec![] } else { mdast::deserialize(&inner.source).into_iter().map(strip_generated_ids).collect() };
    let entries = merge_table_captions(classify(raw, &inner, &mut inner_resolver, context, imports, Some(&kind)));
    resolver.diagnostics.extend(inner_resolver.diagnostics);
    let mut diagnostics: Vec<Diagnostic> = vec![];
    let children: Vec<Value> = entries
        .into_iter()
        .map(|mut entry| {
            diagnostics.append(&mut entry.diagnostics);
            if let Some(id) = entry.id {
                entry.node.insert("id".into(), id.into());
            }
            Value::Object(entry.node)
        })
        .collect();
    let mut node = Json::new();
    match kind.as_str() {
        "columns" => {
            let columns: Vec<Value> = children.iter().filter(|c| c.get("type").and_then(Value::as_str) == Some("column")).cloned().collect();
            if columns.is_empty() || columns.len() != children.len() {
                diagnostics.push(div_error("A ::: {.columns} div holds only ::: {.column} divs, at least one."));
            }
            node.insert("type".into(), "column_group".into());
            node.insert("children".into(), Value::Array(if columns.is_empty() { vec![json!({ "type": "column", "children": [empty_paragraph()] })] } else { columns }));
        }
        "column" => {
            if parent != Some("columns") {
                diagnostics.push(div_error("A ::: {.column} div belongs inside a ::: {.columns} div."));
            }
            node.insert("type".into(), "column".into());
            for (k, v) in &values {
                node.insert(k.clone(), v.clone().into());
            }
            node.insert("children".into(), Value::Array(if children.is_empty() { vec![empty_paragraph()] } else { children }));
        }
        "callout" => {
            // A callout of one paragraph keeps its text directly, as the editor makes callouts.
            let inline = match children.as_slice() {
                [Value::Object(only)] if only.get("type").and_then(Value::as_str) == Some("p") && only.keys().all(|k| k == "type" || k == "children") => only.get("children").and_then(Value::as_array).cloned(),
                _ => None,
            };
            node.insert("type".into(), "callout".into());
            for (k, v) in &values {
                node.insert(k.clone(), v.clone().into());
            }
            node.insert("children".into(), Value::Array(inline.unwrap_or_else(|| if children.is_empty() { vec![json!({ "text": "" })] } else { children })));
        }
        _ => {
            node.insert("type".into(), "theorem".into());
            node.insert("kind".into(), kind.clone().into());
            for (k, v) in &values {
                node.insert(k.clone(), v.clone().into());
            }
            node.insert("children".into(), Value::Array(if children.is_empty() { vec![empty_paragraph()] } else { children }));
        }
    }
    Entry { node, id, diagnostics, drop: false }
}

#[derive(Default)]
struct BibliographyState {
    /// Index (in the block list) of the bibliography block the first fence made.
    entry: Option<usize>,
    entries: Vec<Value>,
    /// Diagnostics of a later fence, waiting to join the block's own.
    pending: Vec<Diagnostic>,
}

static FENCE_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\{#([^\s{}\\]{1,256})\}").unwrap());
static FENCE_STYLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?-u:\b)style=([a-z-]+)").unwrap());
static FENCE_TITLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?-u:\b)title=("(?:[^"\\]|\\.)*")"#).unwrap());

/// A `bibtex` fence: the first makes a bibliography block, later ones add to it.
/// `None` means no new block (the entries joined the first one, in `state`).
fn bibtex_fence(fence: &CapturedFence, state: &mut BibliographyState, next_index: usize) -> Option<Entry> {
    let parsed = parse_bibtex(&fence.body);
    let mut diagnostics: Vec<Diagnostic> = parsed
        .diagnostics
        .iter()
        .map(|d| Diagnostic::new(d.code, d.severity, format!("{}{}", d.key.as_ref().map_or(String::new(), |k| format!("{k}: ")), d.message)))
        .collect();
    let merge = merge_bibliography_entries(&state.entries, &parsed.entries, false);
    for key in &merge.skipped {
        diagnostics.push(Diagnostic::new("bibtex-key-conflict", "warning", format!("{key}: kept the earlier bibliography entry and skipped the later one.")));
    }
    let incoming: Vec<Value> = parsed.entries.iter().filter(|e| !merge.skipped.iter().any(|k| Some(k.as_str()) == e.get("key").and_then(Value::as_str))).cloned().collect();
    if state.entry.is_some() {
        state.entries.extend(incoming);
        state.pending = diagnostics;
        return None;
    }
    if incoming.is_empty() {
        let first = parsed.diagnostics.iter().find(|d| d.severity == "error");
        diagnostics.push(Diagnostic::new("bibtex-no-entries", "error", format!("The bibtex fence contains no importable entries{}", first.map_or(".".to_string(), |d| format!(": {}", d.message)))));
        let mut entry = Entry::new(code_block_of(&fence.body, "bibtex"));
        entry.diagnostics = diagnostics;
        return Some(entry);
    }
    state.entries.extend(incoming);
    let id = FENCE_ID.captures(&fence.info).map(|c| c[1].to_string());
    let style = FENCE_STYLE.captures(&fence.info).map(|c| c[1].to_string());
    let title = FENCE_TITLE.captures(&fence.info).and_then(|c| serde_json::from_str::<Value>(&c[1]).ok()).and_then(|v| v.as_str().map(String::from));
    let mut node = Json::new();
    node.insert("type".into(), "bibliography".into());
    let style = style.filter(|s| CITATION_STYLES.contains(&s.as_str())).unwrap_or_else(|| "ieee".into());
    node.insert("style".into(), style.into());
    if let Some(title) = title {
        node.insert("title".into(), title.into());
    }
    node.insert("entries".into(), Value::Array(state.entries.clone()));
    node.insert("children".into(), json!([{ "text": "" }]));
    state.entry = Some(next_index);
    Some(Entry { node, id, diagnostics, drop: false })
}

fn classify(raw: Vec<Value>, pre: &Preprocessed, resolver: &mut Resolver, context: &ParseContext, imports: &mut Vec<String>, parent: Option<&str>) -> Vec<Entry> {
    let mut entries: Vec<Entry> = vec![];
    let mut bibliography = BibliographyState::default();
    for original in raw {
        let Value::Object(original) = original else { continue };
        let children: Vec<Value> = original.get("children").and_then(Value::as_array).cloned().unwrap_or_default();
        let sole: Option<String> = if original.get("type").and_then(Value::as_str) == Some("p") && children.len() == 1 { children[0].get("text").and_then(Value::as_str).map(String::from) } else { None };
        if let Some(caps) = sole.as_deref().and_then(|s| ONLY_FENCE.captures(s)) {
            let fence = &pre.fences[caps[1].parse::<usize>().unwrap()];
            match fence.kind.as_str() {
                "div" => entries.push(div_entry(fence, resolver, context, imports, parent)),
                "bibtex" => {
                    if context.has_bibliography {
                        imports.push(fence.body.clone());
                    } else if let Some(entry) = bibtex_fence(fence, &mut bibliography, entries.len()) {
                        entries.push(entry);
                    } else if let Some(index) = bibliography.entry {
                        // Later fences extend the block the first one made.
                        entries[index].node.insert("entries".into(), Value::Array(bibliography.entries.clone()));
                        entries[index].diagnostics.append(&mut bibliography.pending);
                    }
                }
                "chart" | "plot" | "drawing" | "mermaid" | "terminal" | "entry" => {
                    let parsed = parse_visual_fence(&fence.kind, fence);
                    entries.push(Entry { node: parsed.node, id: parsed.id, diagnostics: parsed.diagnostics, drop: false });
                }
                _ => {
                    let mut diagnostics = vec![];
                    let nodes = underleaf_fence(fence, &mut diagnostics);
                    for (index, node) in nodes.into_iter().enumerate() {
                        let id = node.get("id").and_then(Value::as_str).map(String::from);
                        entries.push(Entry { node, id, diagnostics: if index == 0 { std::mem::take(&mut diagnostics) } else { vec![] }, drop: false });
                    }
                }
            }
            continue;
        }
        if let Some(caps) = sole.as_deref().and_then(|s| ONLY_ID.captures(s)) {
            let id = caps[1].to_string();
            match entries.last_mut() {
                Some(previous) => previous.id = Some(id),
                None => {
                    let mut entry = Entry::new(paragraph_node());
                    entry.diagnostics.push(Diagnostic::new("markdown-orphan-id", "warning", format!("{{#{id}}} has no block before it to name.")));
                    entries.push(entry);
                }
            }
            continue;
        }
        resolver.ids.clear();
        let mut node = original.clone();
        node.insert("children".into(), Value::Array(resolve_children(children, resolver)));
        if let Some(meta_id) = id_from_meta(&mut node) {
            resolver.ids.push(meta_id);
        }
        if node.get("type").and_then(Value::as_str) == Some("img") && node.get("preview") == node.get("url") {
            node.shift_remove("preview");
        }
        // `![caption](#fig-x)` is a figure placeholder, not an image file.
        if node.get("type").and_then(Value::as_str) == Some("img") {
            if let Some(url) = node.get("url").and_then(Value::as_str).filter(|u| u.starts_with('#')) {
                let mut entry = Entry::new(paragraph_node());
                entry.drop = true;
                entry.diagnostics.push(Diagnostic::new("markdown-image-anchor", "warning", format!("![…]({url}) is not an image file, so it was left out. The block with {{{url}}} is the figure; write @{} to refer to it.", &url[1..])));
                entries.push(entry);
                continue;
            }
        }
        let mut diagnostics = vec![];
        if let Some(caption) = node.get("caption").map(plain_text) {
            let caption = if has_sentinel(&caption) { caption_source(&caption, resolver.tokens) } else { caption };
            diagnostics.extend(caption_diagnostic(&caption, false));
            node.insert("caption".into(), json!([{ "text": caption }]));
        }
        let id = resolver.ids.last().cloned();
        entries.push(Entry { node, id, diagnostics, drop: false });
    }
    entries
}

fn paragraph_node() -> Json {
    let mut node = Json::new();
    node.insert("type".into(), "p".into());
    node.insert("children".into(), json!([{ "text": "" }]));
    node
}

fn caption_text(entry: Option<&Entry>) -> String {
    match entry {
        Some(e) if e.node.get("type").and_then(Value::as_str) == Some("p") && !e.node.contains_key("listStyleType") => e.node.get("children").map(caption_plain).unwrap_or_default(),
        _ => String::new(),
    }
}

/// `Table: caption {#id}` before a table (or, as pandoc also allows, right after it) names and captions it.
fn merge_table_captions(entries: Vec<Entry>) -> Vec<Entry> {
    let mut entries: Vec<Option<Entry>> = entries.into_iter().map(Some).collect();
    let mut result: Vec<Entry> = vec![];
    let mut index = 0;
    while index < entries.len() {
        let is_table = |e: &Option<Entry>| e.as_ref().is_some_and(|e| e.node.get("type").and_then(Value::as_str) == Some("table"));
        let text = caption_text(entries[index].as_ref());
        let following = caption_text(entries.get(index + 1).and_then(|e| e.as_ref()));
        let third_is_table = entries.get(index + 2).is_some_and(is_table);
        if is_table(&entries[index]) && !entries[index].as_ref().unwrap().node.contains_key("caption") && TABLE_CAPTION_AFTER.is_match(&following) && !third_is_table {
            let mut table = entries[index].take().unwrap();
            let next = entries[index + 1].take().unwrap();
            let caption = following.trim_start_matches("Table").trim_start_matches(':').trim().to_string();
            let caption = caption.trim().to_string();
            if !caption.is_empty() {
                if next.node.get("children").is_some_and(has_rich_inline) {
                    table.diagnostics.extend(caption_diagnostic(&caption, true));
                }
                table.node.insert("caption".into(), json!([{ "text": caption }]));
            }
            if next.id.is_some() {
                table.id = next.id;
            }
            table.diagnostics.extend(next.diagnostics);
            result.push(table);
            index += 2;
            continue;
        }
        if entries.get(index + 1).is_some_and(is_table) && text.starts_with("Table:") {
            let caption = text.trim_start_matches("Table:").trim().to_string();
            let entry = entries[index].take().unwrap();
            let mut table = entries[index + 1].take().unwrap();
            if caption.is_empty() {
                table.node.shift_remove("caption");
            } else {
                if entry.node.get("children").is_some_and(has_rich_inline) {
                    table.diagnostics.extend(caption_diagnostic(&caption, true));
                }
                table.node.insert("caption".into(), json!([{ "text": caption }]));
            }
            if entry.id.is_some() && table.id.is_none() {
                table.id = entry.id;
            }
            let mut diagnostics = entry.diagnostics;
            diagnostics.extend(table.diagnostics);
            table.diagnostics = diagnostics;
            result.push(table);
            index += 2;
            continue;
        }
        result.push(entries[index].take().unwrap());
        index += 1;
    }
    result
}

fn strip_generated_ids_deep(value: Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.into_iter().map(strip_generated_ids_deep).collect()),
        Value::Object(mut map) => {
            map.shift_remove("id");
            if let Some(Value::Array(kids)) = map.shift_remove("children") {
                map.insert("children".into(), Value::Array(kids.into_iter().map(strip_generated_ids_deep).collect()));
            }
            Value::Object(map)
        }
        other => other,
    }
}

/// Keeps claimed explicit IDs, gives every other element a fresh one, in document order.
fn assign_ids(node: Value, used: &mut HashSet<String>, claimed: &mut HashSet<String>, factory: &dyn Fn() -> String) -> Value {
    match node {
        Value::Array(items) => Value::Array(items.into_iter().map(|c| assign_ids(c, used, claimed, factory)).collect()),
        Value::Object(mut map) if map.get("type").is_some_and(Value::is_string) && map.get("children").is_some_and(Value::is_array) => {
            let current = map.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()).map(String::from);
            let id = match current {
                Some(id) if claimed.remove(&id) => id,
                _ => {
                    // A factory may repeat itself, so disambiguate instead of looping.
                    let base = factory();
                    let mut candidate = base.clone();
                    let mut suffix = 1;
                    while used.contains(&candidate) {
                        candidate = format!("{base}-{suffix}");
                        suffix += 1;
                    }
                    candidate
                }
            };
            used.insert(id.clone());
            map.insert("id".into(), id.into());
            if let Some(Value::Array(kids)) = map.shift_remove("children") {
                let kids: Vec<Value> = kids.into_iter().map(|c| assign_ids(c, used, claimed, factory)).collect();
                map.insert("children".into(), Value::Array(kids));
            }
            Value::Object(map)
        }
        other => other,
    }
}

/// Underleaf Markdown to V2 content.
pub fn parse_underleaf_markdown(markdown: &str, context: &ParseContext) -> ParseResult {
    let split = split_front_matter(markdown);
    let mut result = ParseResult::default();
    let mut diagnostics: Vec<Diagnostic> = vec![];
    let body_source: String;
    match split {
        Split::None => body_source = markdown.to_string(),
        Split::Invalid { message, rest } => {
            diagnostics.push(Diagnostic::new("front-matter-invalid", "error", message));
            body_source = rest;
        }
        Split::Ok { front_matter, rest, ignored, number_sections, cover, max_pages } => {
            if !ignored.is_empty() {
                let keys: Vec<String> = ignored.iter().map(|k| format!("\"{k}\"")).collect();
                diagnostics.push(Diagnostic::new("front-matter-invalid", "warning", format!("Front matter keys {} are not used; set other options with the underleaf_apply action set_publishing.", keys.join(", "))));
            }
            let mut front_matter = front_matter;
            if let Some(abstract_) = front_matter.get("abstract").and_then(Value::as_str).map(String::from) {
                let plain = EMPHASIS.replace_all(&abstract_, "$2").into_owned();
                if plain != abstract_ || plain.contains('$') {
                    diagnostics.push(Diagnostic::new("front-matter-abstract-plain", "warning", "The abstract is plain text: emphasis marks were removed, and math is kept as written rather than typeset."));
                    front_matter.insert("abstract".into(), plain.into());
                }
            }
            result.front_matter = Some(front_matter);
            result.number_sections = number_sections;
            result.cover = cover;
            result.max_pages = max_pages;
            body_source = rest;
        }
    }
    let body = unwrap_figure_divs(&body_source);
    diagnostics.extend(lint_markdown_source(&body));
    // What a list block cannot hold: numbering from 0, and numbers on a checklist.
    if LIST_FROM_ZERO.is_match(&body) {
        diagnostics.push(Diagnostic::new("markdown-list-start-zero", "warning", "Numbered lists start at 1 or more, so a list written from 0 starts at 1."));
    }
    if ORDERED_TASK.is_match(&body) {
        diagnostics.push(Diagnostic::new("markdown-ordered-task-list", "warning", "A checklist has checkboxes rather than numbers, so a numbered task list became a checklist."));
    }
    let pre = preprocess_markdown(&body, context.chat_export);
    let mut imports: Vec<String> = vec![];
    if js_trim(&pre.source).is_empty() {
        result.diagnostics = diagnostics;
        return result;
    }
    let existing: HashSet<String> = context.existing_ids.iter().cloned().collect();
    let mut keys: HashSet<String> = context.citation_keys.iter().cloned().collect();
    for fence in pre.fences.iter().filter(|f| f.kind == "bibtex") {
        keys.extend(parse_bibtex(&fence.body).entries.iter().filter_map(|e| e.get("key").and_then(Value::as_str).map(String::from)));
    }
    let mut known_ids: HashSet<String> = existing.clone();
    known_ids.extend(pre.declared_ids.iter().cloned());
    known_ids.extend(context.known_ids.iter().cloned());
    let mut resolver = Resolver { ids: vec![], known_ids, citation_keys: keys, known_only: context.known_bare_citations_only, tokens: &pre.citations, diagnostics: vec![] };

    let raw: Vec<Value> = mdast::deserialize(&pre.source).into_iter().map(strip_generated_ids).collect();
    let mut entries = merge_table_captions(classify(raw, &pre, &mut resolver, context, &mut imports, None));
    diagnostics.extend(std::mem::take(&mut resolver.diagnostics));

    let mut used: HashSet<String> = existing.clone();
    let mut conflicts: Vec<String> = vec![];
    let mut seen: HashSet<String> = HashSet::new();
    let random = || uuid::Uuid::new_v4().to_string();
    let factory_ref: &dyn Fn() -> String = context.id_factory.as_deref().unwrap_or(&random);
    for entry in &mut entries {
        let explicit = entry.id.clone().or_else(|| entry.node.get("id").and_then(Value::as_str).map(String::from));
        entry.node.shift_remove("id");
        // Nested IDs (inside an `underleaf` fence) must not collide with the destination either.
        let mut nested = HashSet::new();
        collect_ids(&Value::Object(entry.node.clone()), &mut nested);
        let taken = explicit.iter().chain(nested.iter()).find(|id| existing.contains(*id)).cloned();
        if let Some(taken) = taken {
            if !context.regenerate_conflicts {
                conflicts.push(taken);
            } else {
                if let Value::Object(m) = strip_generated_ids_deep(Value::Object(entry.node.clone())) {
                    entry.node = m;
                }
                continue;
            }
        }
        let Some(explicit) = explicit else { continue };
        if !seen.insert(explicit.clone()) {
            entry.diagnostics.push(Diagnostic::new("markdown-duplicate-id", "error", format!("{{#{explicit}}} is used by more than one block; later blocks were given new IDs.")));
            continue;
        }
        entry.node.insert("id".into(), explicit.into());
    }
    let mut claimed: HashSet<String> = HashSet::new();
    for entry in &entries {
        collect_ids(&Value::Object(entry.node.clone()), &mut claimed);
    }
    used.extend(claimed.iter().cloned());
    let mut content: Vec<Value> = vec![];
    for entry in entries {
        if entry.drop {
            diagnostics.extend(entry.diagnostics);
            continue;
        }
        let node = assign_ids(Value::Object(entry.node), &mut used, &mut claimed, factory_ref);
        let path = node.get("id").and_then(Value::as_str).map(|id| vec![id.to_string()]);
        for mut item in entry.diagnostics {
            if let Some(p) = &path {
                item.path = Some(p.clone());
            }
            diagnostics.push(item);
        }
        content.push(node);
    }
    if let Some(message) = underleaf_document::validate::content_error(&content) {
        if conflicts.is_empty() {
            diagnostics.push(Diagnostic::new("markdown-invalid-content", "error", message));
        }
    }
    let mut unique: Vec<String> = vec![];
    for c in conflicts {
        if !unique.contains(&c) {
            unique.push(c);
        }
    }
    result.content = content;
    result.diagnostics = diagnostics;
    result.bibtex_imports = imports;
    result.id_conflicts = unique;
    result
}

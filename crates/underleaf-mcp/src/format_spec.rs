//! Checking a document against a format spec (`packages/document-core/src/format-spec.ts` and
//! `packages/contracts/src/format-spec.ts`): the rules a document must meet before it is submitted.
//! The evaluator is pure; page count and layout overflow come from one print render.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{json, Map, Value};
use underleaf_document::references::reference_issues;
use underleaf_render::jsnum::{js_num, round};
use underleaf_service::contracts::AgentError;

use crate::assets;

const DEFAULT_BODY_FONT_ID: &str = "latin-modern-roman";
const LINE_HEIGHT_BASE: f64 = 0.8;
const DEFAULT_LINE_SPACING: f64 = 0.65;
const FIGURE_TYPES: [&str; 6] = ["img", "mermaid", "drawing", "barchart", "plot", "terminal"];

// --- the spec contract -------------------------------------------------------------------

fn as_trimmed(v: &Value) -> Option<String> {
    v.as_str().map(|s| s.trim().to_string())
}

fn strict<'a>(value: &'a Value, path: &str, allowed: &[&str], problems: &mut Vec<String>) -> Option<&'a Map<String, Value>> {
    let Some(map) = value.as_object() else {
        problems.push(format!("{path}: Invalid input: expected object"));
        return None;
    };
    for key in map.keys().filter(|k| !allowed.contains(&k.as_str())) {
        problems.push(format!("{path}: Unrecognized key: \"{key}\""));
    }
    Some(map)
}

fn count(value: &Value, path: &str, problems: &mut Vec<String>) {
    let ok = value.as_f64().is_some_and(|n| n.fract() == 0.0 && (1.0..=1_000_000.0).contains(&n));
    if !ok {
        problems.push(format!("{path}: Invalid input: expected an integer from 1 to 1000000"));
    }
}

fn id_list(value: &Value, path: &str, max: usize, problems: &mut Vec<String>) {
    match value.as_array() {
        Some(items) if (1..=max).contains(&items.len()) => {
            for (i, item) in items.iter().enumerate() {
                if !as_trimmed(item).is_some_and(|s| (1..=64).contains(&s.chars().count())) {
                    problems.push(format!("{path}.{i}: Invalid input: expected a short text"));
                }
            }
        }
        _ => problems.push(format!("{path}: Invalid input: expected a list of 1 to {max} items")),
    }
}

fn range(value: &Value, path: &str, problems: &mut Vec<String>) {
    let Some(map) = strict(value, path, &["min", "max"], problems) else { return };
    let get = |key: &str, problems: &mut Vec<String>| -> Option<f64> {
        let v = map.get(key)?;
        match v.as_f64().filter(|n| *n > 0.0) {
            Some(n) => Some(n),
            None => {
                problems.push(format!("{path}.{key}: Invalid input: expected a positive number"));
                None
            }
        }
    };
    let (min, max) = (get("min", problems), get("max", problems));
    if !map.contains_key("min") && !map.contains_key("max") {
        problems.push(format!("{path}: Give min, max or both."));
    } else if let (Some(a), Some(b)) = (min, max) {
        if a > b {
            problems.push(format!("{path}: min must not exceed max."));
        }
    }
}

fn boolean(map: &Map<String, Value>, key: &str, path: &str, problems: &mut Vec<String>) {
    if map.get(key).is_some_and(|v| !v.is_boolean()) {
        problems.push(format!("{path}.{key}: Invalid input: expected boolean"));
    }
}

static SLUG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[a-z0-9][a-z0-9-]{0,63}$").unwrap());
static DATE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{4}-\d{2}-\d{2}$").unwrap());

/// Validates a spec object; the first problems are reported together.
pub fn parse_spec(value: &Value) -> Result<Value, AgentError> {
    let mut p: Vec<String> = vec![];
    if let Some(spec) = strict(value, "spec", &["id", "name", "description", "source", "page", "type", "length", "structure", "integrity"], &mut p) {
        if !spec.get("id").and_then(as_trimmed).is_some_and(|s| SLUG.is_match(&s)) {
            p.push("id: Use a lowercase slug such as my-journal.".into());
        }
        if !spec.get("name").and_then(as_trimmed).is_some_and(|s| (1..=200).contains(&s.chars().count())) {
            p.push("name: Invalid input: expected a name of 1 to 200 characters".into());
        }
        if spec.get("description").is_some_and(|d| !as_trimmed(d).is_some_and(|s| s.chars().count() <= 1000)) {
            p.push("description: Invalid input: expected text of at most 1000 characters".into());
        }
        if let Some(source) = spec.get("source") {
            if let Some(m) = strict(source, "source", &["url", "retrieved"], &mut p) {
                if !m.get("url").and_then(Value::as_str).is_some_and(|u| u.len() <= 2000 && (u.starts_with("http://") || u.starts_with("https://"))) {
                    p.push("source.url: Invalid URL".into());
                }
                if !m.get("retrieved").and_then(Value::as_str).is_some_and(|d| DATE.is_match(d)) {
                    p.push("source.retrieved: Use YYYY-MM-DD.".into());
                }
            }
        }
        if let Some(page) = spec.get("page") {
            if let Some(m) = strict(page, "page", &["sizes", "margin", "columns"], &mut p) {
                if let Some(v) = m.get("sizes") {
                    id_list(v, "page.sizes", 10, &mut p);
                }
                if let Some(margin) = m.get("margin") {
                    if let Some(mm) = strict(margin, "page.margin", &["minMm", "exactMm"], &mut p) {
                        for key in ["minMm", "exactMm"] {
                            if mm.get(key).is_some_and(|v| !v.as_f64().is_some_and(|n| (0.0..=200.0).contains(&n))) {
                                p.push(format!("page.margin.{key}: Invalid input: expected a number from 0 to 200"));
                            }
                        }
                        if !mm.contains_key("minMm") && !mm.contains_key("exactMm") {
                            p.push("page.margin: Give minMm, exactMm or both.".into());
                        }
                    }
                }
                if m.get("columns").is_some_and(|v| v.as_i64().is_none_or(|n| n != 1 && n != 2)) {
                    p.push("page.columns: Invalid input: expected 1 or 2".into());
                }
            }
        }
        if let Some(t) = spec.get("type") {
            if let Some(m) = strict(t, "type", &["fonts", "fontSizePt", "lineHeight"], &mut p) {
                if let Some(v) = m.get("fonts") {
                    id_list(v, "type.fonts", 50, &mut p);
                }
                for key in ["fontSizePt", "lineHeight"] {
                    if let Some(v) = m.get(key) {
                        range(v, &format!("type.{key}"), &mut p);
                    }
                }
            }
        }
        if let Some(l) = spec.get("length") {
            if let Some(m) = strict(l, "length", &["maxPages", "maxAbstractWords", "maxWords"], &mut p) {
                for key in ["maxPages", "maxAbstractWords", "maxWords"] {
                    if let Some(v) = m.get(key) {
                        count(v, &format!("length.{key}"), &mut p);
                    }
                }
            }
        }
        if let Some(s) = spec.get("structure") {
            if let Some(m) = strict(s, "structure", &["frontMatter", "headings", "bibliography", "citationStyle"], &mut p) {
                if let Some(v) = m.get("frontMatter") {
                    let ok = v.as_array().is_some_and(|a| a.len() <= 4 && a.iter().all(|x| matches!(x.as_str(), Some("title" | "authors" | "abstract" | "keywords"))));
                    if !ok {
                        p.push("structure.frontMatter: Invalid option: expected one of \"title\"|\"authors\"|\"abstract\"|\"keywords\"".into());
                    }
                }
                if let Some(v) = m.get("headings") {
                    let ok = v.as_array().is_some_and(|a| a.len() <= 50 && a.iter().all(|x| as_trimmed(x).is_some_and(|s| (1..=200).contains(&s.chars().count()))));
                    if !ok {
                        p.push("structure.headings: Invalid input: expected up to 50 headings of 1 to 200 characters".into());
                    }
                }
                boolean(m, "bibliography", "structure", &mut p);
                if m.get("citationStyle").is_some_and(|v| !as_trimmed(v).is_some_and(|s| (1..=64).contains(&s.chars().count()))) {
                    p.push("structure.citationStyle: Invalid input: expected a short text".into());
                }
            }
        }
        if let Some(i) = spec.get("integrity") {
            if let Some(m) = strict(i, "integrity", &["noUnresolvedReferences", "noLayoutOverflow", "captions"], &mut p) {
                for key in ["noUnresolvedReferences", "noLayoutOverflow", "captions"] {
                    boolean(m, key, "integrity", &mut p);
                }
            }
        }
    }
    if !p.is_empty() {
        let issues: Vec<String> = p.into_iter().take(5).collect();
        return Err(AgentError::new("INVALID_INPUT", format!("The format spec is not valid: {}.", issues.join("; "))));
    }
    let mut spec = value.as_object().cloned().unwrap_or_default();
    for key in ["id", "name", "description"] {
        if let Some(text) = spec.get(key).and_then(as_trimmed) {
            spec.insert(key.into(), text.into());
        }
    }
    Ok(Value::Object(spec))
}

/// A spec id (built in) or a spec object.
pub fn resolve_spec(spec: &Value) -> Result<Value, AgentError> {
    let Some(id) = spec.as_str() else { return parse_spec(spec) };
    let specs = assets::FORMAT_SPECS.as_array().cloned().unwrap_or_default();
    if let Some(found) = specs.iter().find(|s| s["id"] == id) {
        return Ok(found.clone());
    }
    let ids: Vec<&str> = specs.iter().filter_map(|s| s["id"].as_str()).collect();
    Err(AgentError::new("INVALID_INPUT", format!("Unknown format spec \"{id}\". Built-in specs: {}; or pass a spec file or object.", ids.join(", "))))
}

// --- the evaluator -----------------------------------------------------------------------

/// What the print render measured.
pub struct Measured {
    pub page_count: u32,
    /// `layout-overflow-*` diagnostics.
    pub diagnostics: Vec<Value>,
}

pub struct Options {
    pub measured: Option<Measured>,
    pub skip_reason: Option<String>,
}

fn plain_text(node: &Value) -> String {
    match node {
        Value::String(s) => s.clone(),
        Value::Array(items) => items.iter().map(plain_text).collect(),
        Value::Object(m) => match (m.get("text"), m.get("children")) {
            (Some(Value::String(t)), _) => t.clone(),
            (_, Some(Value::Array(c))) => c.iter().map(plain_text).collect(),
            _ => String::new(),
        },
        _ => String::new(),
    }
}

fn js_trim(s: &str) -> &str {
    s.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
}

static LETTER_OR_NUMBER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\p{L}\p{N}]").unwrap());

fn count_words(text: &str) -> usize {
    text.split(char::is_whitespace).filter(|t| LETTER_OR_NUMBER.is_match(t)).count()
}

fn has_caption(value: &Value) -> bool {
    match value {
        Value::String(s) => !js_trim(s).is_empty(),
        Value::Array(items) => items.iter().any(|item| match item.as_object() {
            Some(m) => match m.get("text").and_then(Value::as_str) {
                Some(t) => !js_trim(t).is_empty(),
                None => m.get("children").is_some_and(has_caption) || m.get("type").is_some_and(Value::is_string),
            },
            None => false,
        }),
        Value::Object(m) => m.get("children").is_some_and(has_caption),
        _ => false,
    }
}

static NUMBERING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d+(?:\.\d+)*\.?\s+").unwrap());
static SPACES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+").unwrap());
static HEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^h[1-6]$").unwrap());

fn normalize_heading(text: &str) -> String {
    let stripped = NUMBERING.replace(js_trim(text), "");
    SPACES.replace_all(&stripped, " ").to_lowercase()
}

fn heading_texts(content: &[Value]) -> Vec<String> {
    fn visit(node: &Value, found: &mut Vec<String>) {
        let Some(m) = node.as_object() else { return };
        if m.get("type").and_then(Value::as_str).is_some_and(|t| HEADING.is_match(t)) {
            found.push(normalize_heading(&plain_text(node)));
        }
        if let Some(children) = m.get("children").and_then(Value::as_array) {
            children.iter().for_each(|c| visit(c, found));
        }
    }
    let mut found = vec![];
    content.iter().for_each(|n| visit(n, &mut found));
    found
}

fn uncaptioned(content: &[Value]) -> Vec<(Option<String>, &'static str)> {
    fn visit(node: &Value, top: &Option<String>, found: &mut Vec<(Option<String>, &'static str)>) {
        let Some(m) = node.as_object() else { return };
        if let Some(kind) = m.get("type").and_then(Value::as_str) {
            if (FIGURE_TYPES.contains(&kind) || kind == "table") && !m.get("caption").is_some_and(has_caption) {
                found.push((top.clone(), if kind == "table" { "table" } else { "figure" }));
            }
        }
        if let Some(children) = m.get("children").and_then(Value::as_array) {
            children.iter().for_each(|c| visit(c, top, found));
        }
    }
    let mut found = vec![];
    for node in content {
        let top = node.get("id").and_then(Value::as_str).map(String::from);
        visit(node, &top, &mut found);
    }
    found
}

/// The first bibliography block anywhere in the document: the one that prints.
fn bibliography_id(content: &[Value]) -> Option<Option<String>> {
    fn find(node: &Value) -> Option<Option<String>> {
        let m = node.as_object()?;
        if m.get("type").and_then(Value::as_str) == Some("bibliography") {
            return Some(m.get("id").and_then(Value::as_str).map(String::from));
        }
        m.get("children").and_then(Value::as_array)?.iter().find_map(find)
    }
    content.iter().find_map(find)
}

fn range_problem(value: f64, range: &Value) -> Option<String> {
    let (min, max) = (range.get("min").and_then(Value::as_f64), range.get("max").and_then(Value::as_f64));
    if let Some(lo) = min.filter(|lo| value < *lo) {
        return Some(match max {
            None => format!("at least {}", js_num(lo)),
            Some(hi) => format!("between {} and {}", js_num(lo), js_num(hi)),
        });
    }
    if let Some(hi) = max.filter(|hi| value > *hi) {
        return Some(match min {
            None => format!("at most {}", js_num(hi)),
            Some(lo) => format!("between {} and {}", js_num(lo), js_num(hi)),
        });
    }
    None
}

fn diag(code: &str, severity: &str, message: String, block: Option<&str>) -> Value {
    let mut m = Map::new();
    m.insert("code".into(), code.into());
    m.insert("severity".into(), severity.into());
    m.insert("message".into(), message.into());
    if let Some(b) = block {
        m.insert("path".into(), json!([b]));
    }
    Value::Object(m)
}

/// The catalog id of a font family name, when it is in the catalog.
fn catalog_font_id(family: &str) -> Option<&'static str> {
    const IDS: [&str; 11] = ["source-serif-4", "lora", "eb-garamond", "playfair-display", "inter", "source-sans-3", "ibm-plex-sans", "jetbrains-mono", "ibm-plex-mono", "source-code-pro", "caveat"];
    IDS.into_iter().find(|id| underleaf_typst::theme::font_family(id) == Some(family))
}

pub fn evaluate(content: &[Value], publishing: &Map<String, Value>, spec: &Value, options: &Options) -> Value {
    let mut diagnostics: Vec<Value> = vec![];
    let mut skipped: Vec<String> = vec![];
    let fail = |diagnostics: &mut Vec<Value>, code: &str, message: String, block: Option<&str>| diagnostics.push(diag(code, "error", message, block));
    let skip = |diagnostics: &mut Vec<Value>, skipped: &mut Vec<String>, rule: &str| {
        skipped.push(rule.to_string());
        diagnostics.push(diag(
            "format-rule-skipped",
            "info",
            format!("Rule {rule} was not checked: {}. Run the check with rendering enabled.", options.skip_reason.as_deref().unwrap_or("the document was not rendered")),
            None,
        ));
    };
    let publishing_value = Value::Object(publishing.clone());

    if let Some(sizes) = spec["page"]["sizes"].as_array() {
        let size = publishing.get("paperSize").and_then(Value::as_str).unwrap_or("a4");
        if !sizes.iter().any(|s| s.as_str() == Some(size)) {
            let list: Vec<&str> = sizes.iter().filter_map(Value::as_str).collect();
            fail(&mut diagnostics, "format-page-size", format!("Rule page.sizes: the paper size must be one of {}; it is {size}. Set publishing.paperSize.", list.join(", ")), None);
        }
    }
    if let Some(margin) = spec["page"].get("margin") {
        let preset = match publishing.get("margin").and_then(Value::as_str) {
            Some(p @ ("compact" | "wide")) => p,
            _ => "normal",
        };
        let actual = match preset {
            "compact" => 15.0,
            "wide" => 35.0,
            _ => 25.0,
        };
        let (min, exact) = (margin.get("minMm").and_then(Value::as_f64), margin.get("exactMm").and_then(Value::as_f64));
        if let Some(e) = exact.filter(|e| *e != actual) {
            fail(&mut diagnostics, "format-page-margin", format!("Rule page.margin: margins must be exactly {} mm; they are {} mm (publishing.margin \"{preset}\"; presets are compact 15, normal 25, wide 35 mm).", js_num(e), js_num(actual)), None);
        } else if let Some(m) = min.filter(|m| actual < *m) {
            fail(&mut diagnostics, "format-page-margin", format!("Rule page.margin: margins must be at least {} mm; they are {} mm (publishing.margin \"{preset}\"; presets are compact 15, normal 25, wide 35 mm).", js_num(m), js_num(actual)), None);
        }
    }
    if let Some(wanted) = spec["page"]["columns"].as_i64() {
        let columns = if publishing.get("columns").and_then(Value::as_f64) == Some(2.0) { 2 } else { 1 };
        if columns != wanted {
            fail(&mut diagnostics, "format-page-columns", format!("Rule page.columns: the body must have {wanted} column{}; it has {columns}. Set publishing.columns.", if wanted == 1 { "" } else { "s" }), None);
        }
    }

    if let Some(fonts) = spec["type"]["fonts"].as_array() {
        let theme = underleaf_typst::theme::Theme::resolve(&publishing_value);
        let actual = catalog_font_id(theme.body_family).unwrap_or(DEFAULT_BODY_FONT_ID);
        if !fonts.iter().any(|f| f.as_str() == Some(actual)) {
            let list: Vec<&str> = fonts.iter().filter_map(Value::as_str).collect();
            fail(&mut diagnostics, "format-type-font", format!("Rule type.fonts: the body font must be one of {}; it is {actual}. Set publishing.style.bodyFont.", list.join(", ")), None);
        }
    }
    if let Some(range) = spec["type"].get("fontSizePt") {
        let size = publishing.get("fontSize").and_then(Value::as_f64).unwrap_or(11.0);
        if let Some(wanted) = range_problem(size, range) {
            fail(&mut diagnostics, "format-type-font-size", format!("Rule type.fontSizePt: the body font size must be {wanted} pt; it is {} pt. Set publishing.fontSize.", js_num(size)), None);
        }
    }
    if let Some(range) = spec["type"].get("lineHeight") {
        let spacing = publishing.get("lineSpacing").and_then(Value::as_f64).unwrap_or(DEFAULT_LINE_SPACING);
        let height = round((LINE_HEIGHT_BASE + spacing) * 100.0) / 100.0;
        if let Some(wanted) = range_problem(height, range) {
            fail(&mut diagnostics, "format-type-line-height", format!("Rule type.lineHeight: line height must be {wanted} times the font size; it is {} (publishing.lineSpacing {}; line height = 0.8 + lineSpacing).", js_num(height), js_num(spacing)), None);
        }
    }

    let front = underleaf_markdown::front_matter::parse_front_matter(publishing.get("frontMatter"));
    if let Some(max) = spec["length"]["maxAbstractWords"].as_u64() {
        let words = count_words(front.as_ref().and_then(|f| f.get("abstract")).and_then(Value::as_str).unwrap_or(""));
        if words as u64 > max {
            fail(&mut diagnostics, "format-length-abstract", format!("Rule length.maxAbstractWords: the abstract may have at most {max} words; it has {words}. Shorten publishing.frontMatter.abstract."), None);
        }
    }
    if let Some(max) = spec["length"]["maxWords"].as_u64() {
        let words: usize = content.iter().filter(|n| !matches!(n.get("type").and_then(Value::as_str), Some("bibliography" | "code_block"))).map(|n| count_words(&plain_text(n))).sum();
        if words as u64 > max {
            fail(&mut diagnostics, "format-length-words", format!("Rule length.maxWords: the body may have at most {max} words; it has {words} (bibliography, code and front matter not counted)."), None);
        }
    }
    if let Some(max) = spec["length"]["maxPages"].as_u64() {
        match &options.measured {
            None => skip(&mut diagnostics, &mut skipped, "length.maxPages"),
            Some(m) if m.page_count as u64 > max => fail(&mut diagnostics, "format-length-pages", format!("Rule length.maxPages: the document may have at most {max} pages; it has {}.", m.page_count), None),
            Some(_) => {}
        }
    }

    for field in spec["structure"]["frontMatter"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        let entry = front.as_ref().and_then(|f| f.get(field));
        let present = match field {
            "authors" | "keywords" => entry.and_then(Value::as_array).is_some_and(|a| !a.is_empty()),
            _ => entry.and_then(Value::as_str).is_some_and(|s| !js_trim(s).is_empty()),
        };
        if !present {
            let what = match field {
                "title" => "a title",
                "authors" => "at least one author",
                "abstract" => "an abstract",
                _ => "keywords",
            };
            fail(&mut diagnostics, "format-structure-front-matter", format!("Rule structure.frontMatter: the document needs {what}; publishing.frontMatter.{field} is empty. Set it with updatePublishing."), None);
        }
    }
    if let Some(headings) = spec["structure"]["headings"].as_array().filter(|h| !h.is_empty()) {
        let present: std::collections::HashSet<String> = heading_texts(content).into_iter().collect();
        for heading in headings.iter().filter_map(Value::as_str) {
            if !present.contains(&normalize_heading(heading)) {
                fail(&mut diagnostics, "format-structure-heading", format!("Rule structure.headings: a heading \"{heading}\" is required (case-insensitive); the document has none."), None);
            }
        }
    }
    let bibliography = bibliography_id(content);
    if let Some(wanted) = spec["structure"]["bibliography"].as_bool() {
        let has = bibliography.is_some();
        if wanted && !has {
            fail(&mut diagnostics, "format-structure-bibliography", "Rule structure.bibliography: the document needs a bibliography block; it has none.".into(), None);
        }
        if !wanted && has {
            fail(&mut diagnostics, "format-structure-bibliography", "Rule structure.bibliography: this format has no bibliography; remove the bibliography block.".into(), bibliography.as_ref().and_then(|b| b.as_deref()));
        }
    }
    if let Some(style) = spec["structure"]["citationStyle"].as_str() {
        match bibliography.as_ref().and_then(|b| b.as_deref()) {
            None => fail(&mut diagnostics, "format-structure-citation-style", format!("Rule structure.citationStyle: the bibliography style must be {style}; the document has no bibliography."), None),
            Some(id) => {
                let node = content.iter().find(|n| n.get("id").and_then(Value::as_str) == Some(id));
                let actual = node.and_then(|n| n.get("style")).and_then(Value::as_str).unwrap_or("ieee");
                if actual != style {
                    fail(&mut diagnostics, "format-structure-citation-style", format!("Rule structure.citationStyle: the bibliography style must be {style}; it is {actual}."), Some(id));
                }
            }
        }
    }

    if spec["integrity"]["noUnresolvedReferences"] == true {
        for issue in reference_issues(content).into_iter().filter(|i| i.severity == "error") {
            diagnostics.push(diag(issue.code, "error", issue.message, issue.block_id.as_deref()));
        }
    }
    if spec["integrity"]["captions"] == true {
        for (block, kind) in uncaptioned(content) {
            fail(&mut diagnostics, "format-caption-missing", format!("Rule integrity.captions: every figure and table needs a caption; this {kind} has none."), block.as_deref());
        }
    }
    if spec["integrity"]["noLayoutOverflow"] == true {
        match &options.measured {
            None => skip(&mut diagnostics, &mut skipped, "integrity.noLayoutOverflow"),
            Some(m) => {
                for item in m.diagnostics.iter().filter(|d| d["code"].as_str().is_some_and(|c| c.starts_with("layout-overflow-"))) {
                    let mut item = item.clone();
                    if let Some(map) = item.as_object_mut() {
                        map.insert("severity".into(), "error".into());
                    }
                    diagnostics.push(item);
                }
            }
        }
    }

    let clean = !diagnostics.iter().any(|d| d["severity"] == "error");
    json!({ "specId": spec["id"], "clean": clean, "complete": skipped.is_empty(), "skipped": skipped, "diagnostics": diagnostics })
}

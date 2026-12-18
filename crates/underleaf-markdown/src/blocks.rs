//! The block half of the serializer (`underleaf-md-blocks.ts`). One block per
//! top-level node; anything without a faithful spelling is kept as an
//! `underleaf` JSON fence, which the parser accepts back unchanged.

use serde_json::Value;
use underleaf_document::bibtex::serialize_bibtex_exact;

use crate::inline::{escape_line_start, escape_text, link_destination, serialize_inline};
use crate::shared::{Json, WRITABLE_ID, has_only, js_trim, stringify};

#[derive(Clone, Debug, PartialEq)]
pub struct CompactBlock {
    pub markdown: String,
    /// Separator that follows the previous block: list items are tight, everything else is a paragraph break.
    pub join_previous: &'static str,
    /// True when the block is a raw `underleaf` JSON fence.
    pub fenced: bool,
    pub id: Option<String>,
}

const LIST_STYLES: [&str; 3] = ["disc", "decimal", "todo"];
const THEOREM_KINDS: [&str; 8] = ["theorem", "lemma", "proposition", "corollary", "definition", "remark", "example", "proof"];
const CALLOUT_VARIANTS: [&str; 6] = ["info", "warning", "tip", "note", "success", "error"];
const INLINE_ELEMENTS: [&str; 8] = ["a", "inline_equation", "ref", "cite", "footnoteReference", "footnote", "date", "mention"];

pub fn fence_node(node: &Value) -> String {
    format!("```underleaf\n{}\n```", stringify(node))
}

fn children(node: &Json) -> Option<&Vec<Value>> {
    node.get("children")?.as_array()
}

fn inline_children(node: &Json) -> Option<String> {
    serialize_inline(children(node)?)
}

/// `plainText`: leaves carrying only text, on one line.
fn plain_text(value: &Value) -> Option<String> {
    let text = match value {
        Value::String(s) => s.clone(),
        Value::Array(items) => {
            let mut text = String::new();
            for child in items {
                let child = child.as_object()?;
                if !has_only(child, &["text"]) {
                    return None;
                }
                text.push_str(child.get("text")?.as_str()?);
            }
            text
        }
        _ => return None,
    };
    (!text.contains(['\n', '\r'])).then_some(text)
}

/// A bibliography as a `bibtex` fence, when the BibTeX parses back to exactly the same entries.
fn bibliography_markdown(node: &Json, id: &str) -> Option<String> {
    if !has_only(node, &["id", "type", "entries", "style", "title", "children"]) || !is_void(node) {
        return None;
    }
    let value = Value::Object(node.clone());
    if underleaf_document::node_schemas::node_data_issue(&value).is_some() {
        return None;
    }
    let bibtex = serialize_bibtex_exact(value["entries"].as_array()?)?;
    let style = match node.get("style").and_then(Value::as_str) {
        None => String::new(),
        Some(style) if !style.is_empty() && style.bytes().all(|b| b.is_ascii_lowercase() || b == b'-') => format!(" style={style}"),
        Some(_) => return None,
    };
    // Zod trims the title on the way in.
    let title = match node.get("title").and_then(Value::as_str) {
        None => String::new(),
        Some(title) => format!(" title={}", stringify(&Value::String(js_trim(title).to_string()))),
    };
    // The private-use characters are the sentinels the preprocessor reserves.
    if title.chars().any(|c| matches!(c, '\n' | '\r' | '\u{E000}'..='\u{E00F}')) {
        return None;
    }
    let fence = if bibtex.contains("```") { "~~~~" } else { "```" };
    Some(format!("{fence}bibtex {{#{id}}}{style}{title}\n{bibtex}\n{fence}"))
}

fn is_void(node: &Json) -> bool {
    children(node).is_some_and(|c| c.len() == 1 && c[0].as_object().is_some_and(|l| l.get("text") == Some(&Value::String(String::new())) && has_only(l, &["text"])))
}

#[derive(Default)]
struct ListState {
    counters: Vec<i64>,
    previous_indent: i64,
    /// Per level, whether the list there is written `1)` rather than `1.`: a list that starts again right after
    /// another one switches, since Markdown reads `1.` after `2.` as the same list going on (two lists became one).
    parens: Vec<bool>,
}

fn list_prefix(node: &Json, state: &mut ListState) -> Option<String> {
    let indent = node.get("indent").and_then(Value::as_i64).filter(|_| node["indent"].is_i64() || node["indent"].is_u64())?;
    let style = node.get("listStyleType").and_then(Value::as_str)?;
    if indent < 1 || indent > state.previous_indent + 1 || !LIST_STYLES.contains(&style) {
        return None;
    }
    if !has_only(node, &["id", "type", "children", "indent", "listStyleType", "listStart", "listRestartPolite", "checked"]) {
        return None;
    }
    let pad = "    ".repeat((indent - 1) as usize);
    let continues = state.previous_indent >= indent;
    state.counters.resize(indent as usize, 0);
    state.parens.resize(indent as usize, false);
    let slot = (indent - 1) as usize;
    if style == "decimal" {
        let number = match node.get("listStart").and_then(Value::as_i64) {
            Some(n) if n >= 0 => n,
            _ => state.counters[slot] + 1,
        };
        if !continues || state.counters[slot] == 0 {
            state.parens[slot] = false;
        } else if number != state.counters[slot] + 1 {
            state.parens[slot] = !state.parens[slot];
        }
        state.counters[slot] = number;
        state.previous_indent = indent;
        return Some(format!("{pad}{number}{} ", if state.parens[slot] { ")" } else { "." }));
    }
    state.counters[slot] = 0;
    state.previous_indent = indent;
    Some(if style == "todo" { format!("{pad}- [{}] ", if node.get("checked") == Some(&Value::Bool(true)) { "x" } else { " " }) } else { format!("{pad}- ") })
}

fn quote_lines(text: &str) -> String {
    text.split('\n').map(|l| if l.is_empty() { ">".to_string() } else { format!("> {l}") }).collect::<Vec<_>>().join("\n")
}

fn table_markdown(node: &Json, id_suffix: &str) -> Option<String> {
    if !has_only(node, &["id", "type", "caption", "children"]) {
        return None;
    }
    let rows_in = children(node).filter(|c| !c.is_empty())?;
    let caption = match node.get("caption") {
        None => String::new(),
        Some(c) => plain_text(c)?,
    };
    let mut rows: Vec<Vec<String>> = vec![];
    let mut alignments: Vec<Option<String>> = vec![];
    for (row_index, row) in rows_in.iter().enumerate() {
        let row = row.as_object()?;
        if row.get("type")?.as_str()? != "tr" || !has_only(row, &["id", "type", "children"]) {
            return None;
        }
        let cells_in = children(row).filter(|c| !c.is_empty())?;
        let mut cells = vec![];
        for (cell_index, cell) in cells_in.iter().enumerate() {
            let cell = cell.as_object()?;
            if cell.get("type")?.as_str()? != if row_index == 0 { "th" } else { "td" } || !has_only(cell, &["id", "type", "children"]) {
                return None;
            }
            let paragraphs = children(cell)?;
            let paragraph = (paragraphs.len() == 1).then(|| paragraphs[0].as_object()).flatten()?;
            if paragraph.get("type")?.as_str()? != "p" || !has_only(paragraph, &["id", "type", "children", "align"]) {
                return None;
            }
            let align = match paragraph.get("align") {
                None => None,
                Some(Value::String(a)) if matches!(a.as_str(), "left" | "center" | "right") => Some(a.clone()),
                _ => return None,
            };
            if row_index == 0 {
                if alignments.len() <= cell_index {
                    alignments.resize(cell_index + 1, None);
                }
                alignments[cell_index] = align;
            } else if alignments.get(cell_index).cloned().flatten() != align {
                return None;
            }
            let text = inline_children(paragraph)?;
            if text.contains('\n') {
                return None;
            }
            cells.push(text.replace('|', "\\|"));
        }
        if let Some(first) = rows.first() {
            if cells.len() != first.len() {
                return None;
            }
        }
        rows.push(cells);
    }
    let delimiter: Vec<String> = (0..rows[0].len())
        .map(|i| match alignments.get(i).and_then(|a| a.as_deref()) {
            Some("left") => ":--",
            Some("center") => ":-:",
            Some("right") => "--:",
            _ => "---",
        }.to_string())
        .collect();
    let mut lines = vec![rows[0].clone(), delimiter];
    lines.extend(rows[1..].iter().cloned());
    let lines: Vec<String> = lines.iter().map(|cells| format!("| {} |", cells.join(" | "))).collect();
    Some(format!("Table: {}{}\n\n{}", escape_text(&caption, None), id_suffix, lines.join("\n")))
}

fn code_block_markdown(node: &Json, id_suffix: &str) -> Option<String> {
    if !has_only(node, &["id", "type", "lang", "children"]) {
        return None;
    }
    let lang = match node.get("lang") {
        None => "",
        Some(Value::String(l)) if l.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '+' | '#' | '.' | '-')) => l.as_str(),
        _ => return None,
    };
    let mut lines = vec![];
    for line in children(node)? {
        let line = line.as_object()?;
        if line.get("type")?.as_str()? != "code_line" || !has_only(line, &["id", "type", "children"]) {
            return None;
        }
        let kids = children(line).filter(|c| c.len() == 1)?;
        let leaf = kids[0].as_object()?;
        let text = leaf.get("text")?.as_str()?;
        if !has_only(leaf, &["text"]) || text.contains(['\n', '\r']) || text.chars().any(|c| ('\u{e000}'..='\u{e00f}').contains(&c)) {
            return None;
        }
        lines.push(text);
    }
    if lines.is_empty() {
        return None;
    }
    let longest = lines.iter().map(|l| l.trim_start().chars().take_while(|c| *c == '`').count()).max().unwrap_or(0);
    let fence = "`".repeat(3.max(longest + 1));
    Some(format!("{fence}{lang}{id_suffix}\n{}\n{fence}", lines.join("\n")))
}

struct BlockResult {
    markdown: String,
    list: bool,
}

fn div_open(kind: &str, id: Option<&str>, values: &[(&str, Option<&str>)]) -> String {
    let mut parts = vec![format!(".{kind}")];
    if let Some(id) = id {
        parts.push(format!("#{id}"));
    }
    for key in ["variant", "icon", "width", "title"] {
        if let Some(Some(value)) = values.iter().find(|(k, _)| *k == key).map(|(_, v)| v) {
            parts.push(format!("{key}={}", stringify(&Value::String((*value).to_string()))));
        }
    }
    format!("::: {{{}}}", parts.join(" "))
}

fn div_markdown(open: String, body: &str) -> String {
    if body.is_empty() { format!("{open}\n:::") } else { format!("{open}\n{body}\n:::") }
}

fn has_colon_line(text: &str) -> bool {
    text.split('\n').any(|line| {
        let stripped = line.trim_start_matches(' ');
        line.len() - stripped.len() <= 3 && stripped.starts_with(":::")
    })
}

const DIV_TYPES: [&str; 4] = ["theorem", "callout", "column_group", "column"];

fn div_body(kids: &[Value], forbidden: &[&str]) -> Option<String> {
    if let [only] = kids {
        if let Some(p) = only.as_object() {
            if p.get("type").and_then(Value::as_str) == Some("p") && has_only(p, &["id", "type", "children"]) && is_void(p) {
                return Some(String::new());
            }
        }
    }
    let mut state = ListState::default();
    let mut body = String::new();
    let mut previous_list = false;
    for child in kids {
        let child = child.as_object()?;
        let kind = child.get("type")?.as_str()?;
        if forbidden.contains(&kind) {
            return None;
        }
        let rendered = serialize_node(child, &mut state, false)?;
        if rendered.markdown.is_empty() || (!DIV_TYPES.contains(&kind) && has_colon_line(&rendered.markdown)) {
            return None;
        }
        if !body.is_empty() {
            body.push_str(if rendered.list && previous_list { "\n" } else { "\n\n" });
        }
        body.push_str(&rendered.markdown);
        previous_list = rendered.list;
    }
    Some(body)
}

/// `Some(None)` for absent, `Some(Some(text))` for a non-empty string, `None` for anything else.
fn optional_text(value: Option<&Value>) -> Option<Option<&str>> {
    match value {
        None => Some(None),
        Some(Value::String(s)) if !s.is_empty() => Some(Some(s.as_str())),
        _ => None,
    }
}

fn theorem_markdown(node: &Json, id: Option<&str>) -> Option<String> {
    let id = id?;
    let kind = node.get("kind").and_then(Value::as_str).filter(|k| THEOREM_KINDS.contains(k))?;
    if !has_only(node, &["id", "type", "kind", "title", "children"]) {
        return None;
    }
    let kids = children(node).filter(|c| !c.is_empty())?;
    let title = optional_text(node.get("title"))?;
    let body = div_body(kids, &["theorem", "column", "column_group"])?;
    Some(div_markdown(div_open(kind, Some(id), &[("title", title)]), &body))
}

fn callout_markdown(node: &Json, id: Option<&str>) -> Option<String> {
    if !has_only(node, &["id", "type", "variant", "icon", "title", "children"]) {
        return None;
    }
    let kids = children(node).filter(|c| !c.is_empty())?;
    let variant = match node.get("variant") {
        None => None,
        Some(Value::String(v)) if CALLOUT_VARIANTS.contains(&v.as_str()) => Some(v.as_str()),
        _ => return None,
    };
    let icon = optional_text(node.get("icon"))?;
    let title = optional_text(node.get("title"))?;
    let blocks = kids.iter().any(|c| c.get("type").and_then(Value::as_str).is_some_and(|t| !INLINE_ELEMENTS.contains(&t)));
    let body = if blocks {
        if let [only] = kids.as_slice() {
            if let Some(p) = only.as_object() {
                if p.get("type").and_then(Value::as_str) == Some("p") && !p.contains_key("id") && has_only(p, &["type", "children"]) {
                    return None;
                }
            }
        }
        div_body(kids, &["column", "column_group"])?
    } else {
        let body = serialize_inline(kids)?;
        if has_colon_line(&body) {
            return None;
        }
        if body.is_empty() { body } else { escape_line_start(&body) }
    };
    Some(div_markdown(div_open("callout", id, &[("variant", variant), ("icon", icon), ("title", title)]), &body))
}

fn columns_markdown(node: &Json, id: Option<&str>) -> Option<String> {
    if !has_only(node, &["id", "type", "children"]) {
        return None;
    }
    let mut columns = vec![];
    for column in children(node).filter(|c| !c.is_empty())? {
        let column = column.as_object()?;
        if column.get("type")?.as_str()? != "column" || !has_only(column, &["id", "type", "width", "children"]) {
            return None;
        }
        let kids = children(column).filter(|c| !c.is_empty())?;
        let column_id = match column.get("id") {
            None => None,
            Some(Value::String(s)) if WRITABLE_ID.is_match(s) => Some(s.as_str()),
            _ => return None,
        };
        let width = optional_text(column.get("width"))?;
        let body = div_body(kids, &["column", "column_group"])?;
        columns.push(div_markdown(div_open("column", column_id, &[("width", width)]), &body));
    }
    Some(div_markdown(div_open("columns", id, &[]), &columns.join("\n\n")))
}

fn serialize_node(node: &Json, state: &mut ListState, top: bool) -> Option<BlockResult> {
    let id = node.get("id").and_then(Value::as_str);
    match id {
        None if top => return None,
        Some(id) if !WRITABLE_ID.is_match(id) => return None,
        _ => {}
    }
    let suffix = id.map(|id| format!(" {{#{id}}}")).unwrap_or_default();
    let kind = node.get("type").and_then(Value::as_str);
    if kind != Some("p") || !node.contains_key("listStyleType") {
        state.previous_indent = 0;
    }
    let plain = |markdown: String| Some(BlockResult { markdown, list: false });
    match kind? {
        "p" => {
            if node.contains_key("listStyleType") || node.contains_key("indent") {
                let text = inline_children(node)?;
                if text.contains('\n') {
                    return None;
                }
                let prefix = list_prefix(node, state)?;
                return Some(BlockResult { markdown: format!("{prefix}{text}{suffix}"), list: true });
            }
            if !has_only(node, &["id", "type", "children"]) {
                return None;
            }
            let text = inline_children(node).filter(|t| !t.is_empty())?;
            plain(format!("{}{suffix}", escape_line_start(&text)))
        }
        h @ ("h1" | "h2" | "h3" | "h4" | "h5" | "h6") => {
            if !has_only(node, &["id", "type", "children"]) {
                return None;
            }
            let text = inline_children(node).filter(|t| !t.is_empty() && !t.contains('\n'))?;
            plain(format!("{} {text}{suffix}", "#".repeat(h[1..].parse().ok()?)))
        }
        "blockquote" => {
            if !has_only(node, &["id", "type", "children"]) {
                return None;
            }
            let mut paragraphs = vec![];
            for child in children(node).filter(|c| !c.is_empty())? {
                let child = child.as_object()?;
                if child.get("type")?.as_str()? != "p" || !has_only(child, &["id", "type", "children"]) {
                    return None;
                }
                let text = inline_children(child).filter(|t| !t.is_empty())?;
                paragraphs.push(quote_lines(&text));
            }
            plain(format!("{}{suffix}", paragraphs.join("\n>\n")))
        }
        "hr" => (has_only(node, &["id", "type", "children"]) && is_void(node)).then(|| BlockResult { markdown: id.map_or("---".to_string(), |id| format!("---\n{{#{id}}}")), list: false }),
        "equation" => {
            let tex = node.get("texExpression")?.as_str()?;
            if !has_only(node, &["id", "type", "texExpression", "children"]) || !is_void(node) {
                return None;
            }
            let bad = tex.is_empty() || tex != crate::shared::js_trim(tex) || tex.contains(['\r']) || tex.chars().any(|c| ('\u{e000}'..='\u{e00f}').contains(&c)) || tex.trim_end().ends_with("$$") || tex.split('\n').any(|l| l.trim_start().starts_with("$$"));
            if bad {
                return None;
            }
            plain(format!("$$\n{tex}\n$${suffix}"))
        }
        "img" => {
            if !has_only(node, &["id", "type", "url", "caption", "preview", "children"]) || !is_void(node) {
                return None;
            }
            let url = node.get("url")?.as_str()?;
            if node.get("preview").is_some_and(|p| p.as_str() != Some(url)) {
                return None;
            }
            let caption = match node.get("caption") {
                None => String::new(),
                Some(c) => plain_text(c)?,
            };
            let destination = link_destination(url)?;
            // A `]` would close the alt text; as an entity it cannot, and it never pairs with `\[` as math.
            plain(format!("![{}]({destination}){suffix}", escape_text(&caption, None).replace(']', "&#93;")))
        }
        "table" => table_markdown(node, &suffix).and_then(plain),
        "code_block" => code_block_markdown(node, &suffix).and_then(plain),
        "footnoteDefinition" => {
            let identifier = node.get("identifier")?.as_str()?;
            let kids = children(node).filter(|c| c.len() == 1)?;
            let paragraph = kids[0].as_object()?;
            let id_ok = !identifier.is_empty() && identifier.chars().enumerate().all(|(i, c)| !c.is_whitespace() && !matches!(c, '[' | ']' | '\\') && !(i == 0 && c == '^') && !('\u{e000}'..='\u{e00f}').contains(&c));
            if !has_only(node, &["id", "type", "identifier", "children"]) || !id_ok || paragraph.get("type")?.as_str()? != "p" || !has_only(paragraph, &["id", "type", "children"]) {
                return None;
            }
            let text = inline_children(paragraph).filter(|t| !t.is_empty() && !t.contains('\n'))?;
            plain(format!("[^{identifier}]: {text}{suffix}"))
        }
        "theorem" => theorem_markdown(node, id).and_then(plain),
        "callout" => callout_markdown(node, id).and_then(plain),
        "column_group" => columns_markdown(node, id).and_then(plain),
        "bibliography" => bibliography_markdown(node, id?).and_then(plain),
        "barchart" | "plot" | "drawing" | "mermaid" | "terminal" | "entry" => crate::visual::visual_block_markdown(node, id?).and_then(plain),
        _ => None,
    }
}

/// One block per top-level node.
pub fn serialize_blocks(nodes: &[Value]) -> Vec<CompactBlock> {
    let mut state = ListState::default();
    let mut previous_list = false;
    nodes
        .iter()
        .map(|node| {
            let record = node.as_object();
            let rendered = record.and_then(|r| serialize_node(r, &mut state, true));
            if rendered.is_none() {
                state.previous_indent = 0;
            }
            let list = rendered.as_ref().is_some_and(|r| r.list);
            let block = CompactBlock {
                join_previous: if list && previous_list { "\n" } else { "\n\n" },
                fenced: rendered.is_none(),
                id: record.and_then(|r| r.get("id")).and_then(Value::as_str).map(String::from),
                markdown: rendered.map_or_else(|| fence_node(node), |r| r.markdown),
            };
            previous_list = list;
            block
        })
        .collect()
}

pub fn join_blocks(blocks: &[CompactBlock]) -> String {
    blocks.iter().enumerate().map(|(i, b)| if i == 0 { b.markdown.clone() } else { format!("{}{}", b.join_previous, b.markdown) }).collect()
}

//! Standard Markdown (CommonMark plus GFM tables, strikethrough, task lists and
//! footnotes, and `$` math) to Plate nodes. This is Plate's `defaultRules`
//! deserializer plus the editor's own list, table and code rules, reading
//! comrak's tree instead of remark's.

use comrak::nodes::{AstNode, ListType, NodeValue, TableAlignment};
use comrak::{Arena, Options, parse_document};
use serde_json::{Map, Value, json};

use crate::shared::Json;

pub fn options() -> Options<'static> {
    let mut options = Options::default();
    options.extension.strikethrough = true;
    options.extension.table = true;
    options.extension.autolink = true;
    options.extension.tasklist = true;
    options.extension.footnotes = true;
    options.extension.math_dollars = true;
    options.extension.math_dollars_block = true;
    options
}

fn node(map: Json) -> Value {
    Value::Object(map)
}

fn empty_text() -> Value {
    json!({ "text": "" })
}

fn is_inline_type(kind: &str) -> bool {
    matches!(kind, "a" | "inline_equation" | "footnoteReference" | "footnoteInput" | "date" | "mention" | "cite" | "ref")
}

/// Marks carried down through emphasis, strong and strikethrough.
type Deco = Json;

/// Appends a text leaf, joining it to the previous one when they carry the same marks.
fn push_leaf(out: &mut Vec<Value>, leaf: Value) {
    if let (Some(Value::Object(last)), Value::Object(new)) = (out.last_mut(), &leaf) {
        let plain = |m: &Json| m.get("text").is_some_and(Value::is_string) && !m.contains_key("type");
        if plain(last) && plain(new) && last.len() == new.len() && last.iter().all(|(k, v)| k == "text" || new.get(k) == Some(v)) {
            let joined = format!("{}{}", last["text"].as_str().unwrap_or(""), new["text"].as_str().unwrap_or(""));
            last.insert("text".into(), Value::String(joined));
            return;
        }
    }
    out.push(leaf);
}

fn leaf(text: &str, deco: &Deco) -> Value {
    let mut map = deco.clone();
    map.insert("text".into(), Value::String(text.to_string()));
    node(map)
}

/// An image's alt text as its caption. Captions are plain text, so math keeps its source (`$x^2$`)
/// rather than being dropped; citations stay as sentinels here and get their source back in parse.rs.
fn caption_text<'a>(n: &'a AstNode<'a>) -> String {
    let mut out = String::new();
    for d in n.descendants() {
        match &d.data.borrow().value {
            NodeValue::Text(t) => out.push_str(t),
            NodeValue::Code(c) => out.push_str(&c.literal),
            NodeValue::Math(m) => {
                out.push('$');
                out.push_str(&unwrap_tex_delimiters(&m.literal));
                out.push('$');
            }
            NodeValue::SoftBreak | NodeValue::LineBreak => out.push(' '),
            _ => {}
        }
    }
    out
}

fn inline_children<'a>(parent: &'a AstNode<'a>, deco: &Deco) -> Vec<Value> {
    let mut out: Vec<Value> = vec![];
    let mut buffer = String::new();
    let mut strip_leading_newline = false;
    let flush = |out: &mut Vec<Value>, buffer: &mut String, strip: &mut bool| {
        if buffer.is_empty() {
            return;
        }
        let text = if *strip { buffer.strip_prefix('\n').unwrap_or(buffer) } else { buffer.as_str() };
        push_leaf(out, leaf(text, deco));
        buffer.clear();
        *strip = false;
    };
    for child in parent.children() {
        let value = child.data.borrow().value.clone();
        match value {
            NodeValue::Text(text) => buffer.push_str(&text),
            NodeValue::SoftBreak => {
                if buffer.is_empty() {
                    strip_leading_newline = true;
                }
                buffer.push('\n');
            }
            other => {
                flush(&mut out, &mut buffer, &mut strip_leading_newline);
                match other {
                    NodeValue::LineBreak => out.push(json!({ "text": "\n" })),
                    NodeValue::Code(code) => {
                        let mut d = deco.clone();
                        d.insert("code".into(), Value::Bool(true));
                        push_leaf(&mut out, leaf(&code.literal, &d));
                    }
                    NodeValue::Emph(_) | NodeValue::Strong(_) | NodeValue::Strikethrough(_) => {
                        let mark = match other {
                            NodeValue::Emph(_) => "italic",
                            NodeValue::Strong(_) => "bold",
                            _ => "strikethrough",
                        };
                        let mut d = deco.clone();
                        d.insert(mark.into(), Value::Bool(true));
                        out.extend(inline_children(child, &d));
                    }
                    NodeValue::Link(link) => {
                        let mut map = Json::new();
                        map.insert("type".into(), "a".into());
                        map.insert("url".into(), Value::String(link.url.clone()));
                        map.insert("children".into(), Value::Array(inline_children(child, deco)));
                        if !link.title.is_empty() {
                            map.insert("title".into(), Value::String(link.title.clone()));
                        }
                        out.push(node(map));
                    }
                    NodeValue::Image(link) => {
                        let mut map = Json::new();
                        map.insert("caption".into(), json!([{ "text": caption_text(child) }]));
                        map.insert("children".into(), json!([{ "text": "" }]));
                        if !link.title.is_empty() {
                            map.insert("title".into(), Value::String(link.title.clone()));
                        }
                        map.insert("type".into(), "img".into());
                        map.insert("url".into(), Value::String(link.url.clone()));
                        out.push(node(map));
                    }
                    NodeValue::Math(math) => out.push(json!({ "children": [{ "text": "" }], "texExpression": unwrap_tex_delimiters(&math.literal), "type": "inline_equation" })),
                    NodeValue::FootnoteReference(r) => out.push(json!({ "children": [{ "text": "" }], "identifier": r.name.to_lowercase(), "type": "footnoteReference" })),
                    NodeValue::HtmlInline(html) => push_leaf(&mut out, json!({ "text": break_tags(&html) })),
                    _ => out.extend(inline_children(child, deco)),
                }
            }
        }
    }
    flush(&mut out, &mut buffer, &mut strip_leading_newline);
    out
}

fn kind_of(value: &Value) -> Option<&str> {
    value.get("type").and_then(Value::as_str)
}

fn paragraph<'a>(n: &'a AstNode<'a>) -> Vec<Value> {
    let mut children = inline_children(n, &Json::new());
    for child in &mut children {
        if child.get("text").and_then(Value::as_str) == Some("\u{200b}") {
            child["text"] = Value::String(String::new());
        }
    }
    // Images are blocks, so text around one becomes paragraphs of its own, without the spaces that joined them.
    let flush = |inline: &mut Vec<Value>, elements: &mut Vec<Value>| {
        let mut run = std::mem::take(inline);
        let after_image = elements.last().is_some_and(|e| kind_of(e) == Some("img"));
        if after_image {
            if let Some(text) = run.first().and_then(|c| c.get("text")).and_then(Value::as_str) {
                run[0]["text"] = Value::String(text.trim_start().to_string());
            }
        }
        if run.iter().all(|c| c.get("text").and_then(Value::as_str).is_some_and(|t| t.trim().is_empty())) && !elements.is_empty() {
            return;
        }
        elements.push(json!({ "children": run, "type": "p" }));
    };
    let mut elements: Vec<Value> = vec![];
    let mut inline: Vec<Value> = vec![];
    let total = children.len();
    for (index, child) in children.into_iter().enumerate() {
        if kind_of(&child) == Some("img") {
            if let Some(text) = inline.last().and_then(|c| c.get("text")).and_then(Value::as_str) {
                let trimmed = text.trim_end().to_string();
                inline.last_mut().unwrap()["text"] = Value::String(trimmed);
            }
            if !inline.is_empty() {
                flush(&mut inline, &mut elements);
            }
            elements.push(child);
        } else if child.get("text").and_then(Value::as_str) == Some("\n") && total > 1 && index == total - 1 {
        } else {
            inline.push(child);
        }
    }
    if !inline.is_empty() {
        flush(&mut inline, &mut elements);
    }
    elements
}

/// Plate's `groupInlineChildrenIntoParagraphs`.
fn group_inline(children: Vec<Value>) -> Vec<Value> {
    let mut elements = vec![];
    let mut inline = vec![];
    for child in children {
        if kind_of(&child).is_some_and(|k| !is_inline_type(k)) {
            if !inline.is_empty() {
                elements.push(json!({ "children": std::mem::take(&mut inline), "type": "p" }));
            }
            elements.push(child);
        } else {
            inline.push(child);
        }
    }
    if !inline.is_empty() {
        elements.push(json!({ "children": inline, "type": "p" }));
    }
    if elements.is_empty() { vec![json!({ "children": [{ "text": "" }], "type": "p" })] } else { elements }
}

fn blocks<'a>(parent: &'a AstNode<'a>) -> Vec<Value> {
    parent.children().flat_map(block).collect()
}

fn code_lines(value: &str) -> Vec<Value> {
    value.split('\n').map(|line| json!({ "children": [{ "text": line }], "type": "code_line" })).collect()
}

fn list_items<'a>(list: &'a AstNode<'a>, indent: i64) -> Vec<Value> {
    let (ordered, start) = match &list.data.borrow().value {
        NodeValue::List(l) => (l.list_type == ListType::Ordered, l.start as i64),
        _ => return vec![],
    };
    let mut out = vec![];
    for (index, item) in list.children().enumerate() {
        let checked = match &item.data.borrow().value {
            NodeValue::TaskItem(t) => Some(t.symbol.is_some()),
            _ => None,
        };
        let mut had_child = false;
        for (child_index, child) in item.children().enumerate() {
            had_child = true;
            if matches!(child.data.borrow().value, NodeValue::List(_)) {
                out.extend(list_items(child, indent + 1));
                continue;
            }
            for candidate in block(child) {
                let mut map = match candidate {
                    Value::Object(m) => m,
                    other => {
                        let mut m = Json::new();
                        m.insert("type".into(), "p".into());
                        m.insert("children".into(), Value::Array(vec![other]));
                        m
                    }
                };
                if child_index != 0 {
                    map.insert("indent".into(), (indent + 1).into());
                    out.push(node(map));
                    continue;
                }
                if map.get("type").and_then(Value::as_str) != Some("img") {
                    map.insert("type".into(), "p".into());
                }
                map.insert("indent".into(), indent.into());
                map.insert("listStyleType".into(), if checked.is_some() { "todo" } else if ordered { "decimal" } else { "disc" }.into());
                if let Some(checked) = checked {
                    map.insert("checked".into(), checked.into());
                }
                if ordered {
                    let number = start.max(1) + index as i64;
                    map.insert("listStart".into(), number.into());
                    if index == 0 && number != 1 {
                        map.insert("listRestartPolite".into(), number.into());
                    }
                }
                out.push(node(map));
            }
        }
        if !had_child {
            out.push(json!({ "type": "p", "indent": indent, "listStyleType": if ordered { "decimal" } else { "disc" }, "children": [{ "text": "" }] }));
        }
    }
    out
}

fn table<'a>(n: &'a AstNode<'a>, alignments: &[TableAlignment]) -> Value {
    let mut rows = vec![];
    for (row_index, row) in n.children().enumerate() {
        let mut cells = vec![];
        for (cell_index, cell) in row.children().enumerate() {
            let align = match alignments.get(cell_index) {
                Some(TableAlignment::Left) => Some("left"),
                Some(TableAlignment::Center) => Some("center"),
                Some(TableAlignment::Right) => Some("right"),
                _ => None,
            };
            let content = inline_children(cell, &Json::new());
            let mut grouped: Vec<Value> = vec![];
            let mut run: Vec<Value> = vec![];
            for child in content {
                if kind_of(&child).is_none_or(is_inline_type) || kind_of(&child) == Some("inline_equation") {
                    run.push(child);
                } else {
                    if !run.is_empty() {
                        grouped.push(json!({ "children": std::mem::take(&mut run), "type": "p" }));
                    }
                    grouped.push(child);
                }
            }
            if !run.is_empty() {
                grouped.push(json!({ "children": run, "type": "p" }));
            }
            if grouped.is_empty() {
                grouped.push(json!({ "children": [{ "text": "" }], "type": "p" }));
            }
            if let Some(align) = align {
                for child in &mut grouped {
                    child["align"] = Value::String(align.to_string());
                }
            }
            cells.push(json!({ "children": grouped, "type": if row_index == 0 { "th" } else { "td" } }));
        }
        rows.push(json!({ "children": cells, "type": "tr" }));
    }
    json!({ "children": rows, "type": "table" })
}

fn block<'a>(n: &'a AstNode<'a>) -> Vec<Value> {
    let value = n.data.borrow().value.clone();
    match value {
        NodeValue::Paragraph => paragraph(n),
        NodeValue::Heading(h) => vec![json!({ "children": inline_children(n, &Json::new()), "type": format!("h{}", h.level) })],
        NodeValue::BlockQuote => vec![json!({ "children": group_inline(blocks(n)), "type": "blockquote" })],
        NodeValue::ThematicBreak(_) => vec![json!({ "children": [{ "text": "" }], "type": "hr" })],
        // Indented code is code, as in CommonMark, with no language.
        NodeValue::CodeBlock(code) if !code.fenced => {
            vec![json!({ "children": code_lines(code.literal.trim_end_matches('\n')), "type": "code_block" })]
        }
        NodeValue::CodeBlock(code) => {
            let literal = code.literal.strip_suffix('\n').unwrap_or(&code.literal);
            let info = code.info.trim();
            let (lang, meta) = match info.split_once(char::is_whitespace) {
                // "``` {#id}": no language, only attributes.
                _ if info.starts_with('{') => ("", info),
                Some((lang, meta)) => (lang, meta.trim()),
                None => (info, ""),
            };
            let mut map = Json::new();
            map.insert("children".into(), Value::Array(code_lines(literal)));
            if !lang.is_empty() {
                map.insert("lang".into(), Value::String(lang.to_string()));
            }
            map.insert("type".into(), "code_block".into());
            if !meta.is_empty() {
                map.insert("meta".into(), Value::String(meta.to_string()));
            }
            vec![node(map)]
        }
        NodeValue::HtmlBlock(html) => vec![json!({ "type": "p", "children": [{ "text": break_tags(html.literal.trim_end_matches('\n')) }] })],
        NodeValue::MathBlock(math) => vec![json!({ "children": [{ "text": "" }], "texExpression": unwrap_tex_delimiters(math.literal.trim_end_matches('\n')), "type": "equation" })],
        NodeValue::List(_) => list_items(n, 1),
        NodeValue::Table(t) => vec![table(n, &t.alignments)],
        NodeValue::FootnoteDefinition(def) => {
            let kids: Vec<Value> = blocks(n).into_iter().map(|c| if kind_of(&c) == Some("p") { c } else { json!({ "children": [c], "type": "p" }) }).collect();
            let kids = if kids.is_empty() { vec![json!({ "children": [{ "text": "" }], "type": "p" })] } else { kids };
            vec![json!({ "children": kids, "identifier": def.name.to_lowercase(), "type": "footnoteDefinition" })]
        }
        NodeValue::Document | NodeValue::Item(_) | NodeValue::TaskItem(_) => blocks(n),
        _ => vec![],
    }
}

/// A top-level footnote definition found in the source: where it starts and its text.
struct Definition {
    label: String,
    body: String,
}

enum Segment {
    Text(String),
    Definition(usize),
}

/// comrak keeps a footnote definition only when something refers to it, and moves it to
/// the end in reference order. Markdown keeps every definition where it was written, so
/// definitions are cut out here and read separately; the rest is parsed with the
/// definitions appended, so that `[^1]` still resolves to a reference.
fn split_footnote_definitions(markdown: &str) -> (Vec<Definition>, Vec<Segment>) {
    static START: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$").unwrap());
    let lines: Vec<&str> = markdown.split('\n').collect();
    let mut definitions = vec![];
    let mut segments = vec![];
    let mut text: Vec<&str> = vec![];
    let mut fence: Option<(char, usize)> = None;
    let mut index = 0;
    while index < lines.len() {
        let line = lines[index];
        let trimmed = line.trim_start_matches(' ');
        if line.len() - trimmed.len() <= 3 {
            let run = trimmed.chars().take_while(|c| *c == '`' || *c == '~').count();
            let marker = trimmed.chars().next();
            if run >= 3 && matches!(marker, Some('`' | '~')) {
                match fence {
                    Some((ch, len)) if marker == Some(ch) && run >= len && trimmed[run..].trim().is_empty() => fence = None,
                    None => fence = Some((marker.unwrap(), run)),
                    _ => {}
                }
            }
        }
        if fence.is_none() {
            if let Some(caps) = START.captures(line) {
                let mut body = vec![caps[2].to_string()];
                let mut next = index + 1;
                while next < lines.len() {
                    let continuation = lines[next];
                    if continuation.trim().is_empty() {
                        // A blank line continues the definition only when an indented line follows.
                        let following = lines[next..].iter().find(|l| !l.trim().is_empty());
                        if following.is_some_and(|l| l.starts_with("    ") || l.starts_with('\t')) {
                            body.push(String::new());
                            next += 1;
                            continue;
                        }
                        break;
                    }
                    if continuation.starts_with("    ") || continuation.starts_with('\t') {
                        body.push(continuation.strip_prefix("    ").or_else(|| continuation.strip_prefix('\t')).unwrap().to_string());
                        next += 1;
                        continue;
                    }
                    break;
                }
                if !text.is_empty() {
                    segments.push(Segment::Text(text.join("\n")));
                    text.clear();
                }
                definitions.push(Definition { label: caps[1].to_lowercase(), body: body.join("\n") });
                segments.push(Segment::Definition(definitions.len() - 1));
                index = next;
                continue;
            }
        }
        text.push(line);
        index += 1;
    }
    if !text.is_empty() {
        segments.push(Segment::Text(text.join("\n")));
    }
    (definitions, segments)
}

fn parse_blocks(source: &str) -> Vec<Value> {
    let arena = Arena::new();
    let root = parse_document(&arena, source, &options());
    root.children().filter(|c| !matches!(c.data.borrow().value, NodeValue::FootnoteDefinition(_))).flat_map(block).collect()
}

/// Markdown to Plate nodes, as `deserializeMarkdown` returns them (before IDs).
pub fn deserialize(markdown: &str) -> Vec<Value> {
    let (definitions, segments) = split_footnote_definitions(markdown);
    let mut out: Vec<Value> = vec![];
    if definitions.is_empty() {
        let arena = Arena::new();
        let root = parse_document(&arena, markdown, &options());
        out = blocks(root);
    } else {
        let appended: String = definitions.iter().map(|d| format!("[^{}]: {}", d.label, d.body.replace('\n', "\n    "))).collect::<Vec<_>>().join("\n\n");
        for segment in &segments {
            match segment {
                Segment::Text(text) if !text.trim().is_empty() => out.extend(parse_blocks(&format!("{text}\n\n{appended}"))),
                Segment::Text(_) => {}
                Segment::Definition(i) => {
                    let d = &definitions[*i];
                    let kids: Vec<Value> = parse_blocks(&d.body).into_iter().map(|c| if kind_of(&c) == Some("p") { c } else { json!({ "children": [c], "type": "p" }) }).collect();
                    let kids = if kids.is_empty() { vec![json!({ "children": [{ "text": "" }], "type": "p" })] } else { kids };
                    out.push(json!({ "children": kids, "identifier": d.label, "type": "footnoteDefinition" }));
                }
            }
        }
    }
    for item in &mut out {
        if item.get("text").is_some() {
            *item = json!({ "type": "p", "children": [item.clone()] });
        }
    }
    canonicalize(out)
}

/// The IR round trip (`canonicalizeForCodec`): empty children become one empty
/// leaf, and a blockquote's inline children are wrapped in identified paragraphs.
fn canonicalize(nodes: Vec<Value>) -> Vec<Value> {
    nodes.into_iter().map(canonical_node).collect()
}

fn canonical_node(value: Value) -> Value {
    let Value::Object(mut map) = value else { return value };
    if map.get("type").and_then(Value::as_str) == Some("img") {
        if let Some(url) = map.get("url").cloned().filter(Value::is_string) {
            map.insert("preview".into(), url);
        }
    }
    if let Some(Value::Array(children)) = map.remove("children") {
        let children: Vec<Value> = children.into_iter().map(canonical_node).collect();
        map.insert("children".into(), Value::Array(if children.is_empty() { vec![empty_text()] } else { children }));
    }
    Value::Object(map)
}

#[allow(dead_code)]
fn unused(_: Map<String, Value>) {}

/// `<br>`, `<br/>` and `<br />` (any case) are a line break, as in the page's paste path.
fn break_tags(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(i) = rest.find('<') {
        let tail = &rest[i..];
        let lower = tail.get(..6).unwrap_or(tail).to_ascii_lowercase();
        let len = if lower.starts_with("<br>") {
            4
        } else if lower.starts_with("<br/>") {
            5
        } else if lower.starts_with("<br />") {
            6
        } else {
            0
        };
        out.push_str(&rest[..i]);
        if len > 0 {
            out.push('\n');
            rest = &rest[i + len..];
        } else {
            out.push('<');
            rest = &rest[i + 1..];
        }
    }
    out.push_str(rest);
    out
}

/// Agents sometimes write LaTeX's own delimiters inside Markdown math (`$$ \[ x \] $$`,
/// `$\(x\)$`). KaTeX can't read them there, so keep only what is inside.
pub(crate) fn unwrap_tex_delimiters(tex: &str) -> String {
    let trimmed = tex.trim();
    for (open, close) in [("\\[", "\\]"), ("\\(", "\\)")] {
        if let Some(inner) = trimmed.strip_prefix(open).and_then(|rest| rest.strip_suffix(close)) {
            if !inner.contains(open) && !inner.contains(close) {
                return inner.trim().to_string();
            }
        }
    }
    tex.to_string()
}

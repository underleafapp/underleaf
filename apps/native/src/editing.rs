//! Text edits on the document model. A caret is a top-level block id plus a
//! UTF-16 offset into that block's plain text, the coordinates the platform's
//! text input (IME) and the Typst page map both use. Edits change the Plate
//! value in place, and the block's id goes to `Session::update_delta` as the
//! only dirty block.

use std::ops::Range;

use serde_json::Value;

/// The element with this id: a top-level block, or a paragraph inside a table
/// cell, callout or column (the engine maps those too).
pub fn block<'a>(document: &'a Value, id: &str) -> Option<&'a Value> {
    let path = path_of(document, id)?;
    let mut node = &document["content"][path[0]];
    for &index in &path[1..] {
        node = &node["children"][index];
    }
    Some(node)
}

pub fn block_mut<'a>(document: &'a mut Value, id: &str) -> Option<&'a mut Value> {
    let path = path_of(document, id)?;
    let mut node = &mut document["content"][path[0]];
    for &index in &path[1..] {
        node = &mut node["children"][index];
    }
    Some(node)
}

/// Indices from `content` down to the element with this id.
pub fn path_of(document: &Value, id: &str) -> Option<Vec<usize>> {
    fn search(nodes: &[Value], id: &str, path: &mut Vec<usize>) -> bool {
        for (index, node) in nodes.iter().enumerate() {
            path.push(index);
            if node.get("id").and_then(Value::as_str) == Some(id) {
                return true;
            }
            if let Some(children) = node.get("children").and_then(Value::as_array)
                && search(children, id, path)
            {
                return true;
            }
            path.pop();
        }
        false
    }
    let mut path = Vec::new();
    search(document.get("content")?.as_array()?, id, &mut path).then_some(path)
}

/// The id of the top-level block that holds an element (itself when top-level).
pub fn top_level(document: &Value, id: &str) -> Option<String> {
    let path = path_of(document, id)?;
    document["content"][path[0]].get("id").and_then(Value::as_str).map(str::to_string)
}

/// The top-level block that holds `id` (itself when it is top level).
pub fn top_level_block<'a>(document: &'a Value, id: &str) -> Option<&'a Value> {
    let path = path_of(document, id)?;
    document["content"].get(path[0])
}

fn top_index(document: &Value, id: &str) -> Option<usize> {
    document.get("content")?.as_array()?.iter().position(|b| b.get("id").and_then(Value::as_str) == Some(id))
}

/// Inline elements that live inside a paragraph's text.
const INLINE: &[&str] = &["a", "inline_equation", "ref", "cite", "footnoteReference", "mention", "date"];

/// A top-level block whose children are text and inline elements only (a
/// paragraph, heading, quote or list item), so it can be split and joined.
pub fn is_text_block(document: &Value, id: &str) -> bool {
    let Some(index) = top_index(document, id) else { return false };
    let node = &document["content"][index];
    let kind = node.get("type").and_then(Value::as_str).unwrap_or("p");
    matches!(kind, "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote")
        && node.get("children").and_then(Value::as_array).is_some_and(|children| {
        !children.is_empty()
            && children.iter().all(|c| c.get("text").is_some() || c.get("type").and_then(Value::as_str).is_some_and(|t| INLINE.contains(&t)))
    })
}

/// A node that holds typed text itself: a text type whose children are all text or inline nodes.
pub fn holds_text(node: &Value) -> bool {
    let kind = node.get("type").and_then(Value::as_str).unwrap_or("p");
    matches!(kind, "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote" | "callout" | "code_line" | "lic" | "td" | "th")
        && node.get("children").and_then(Value::as_array).is_some_and(|children| {
            !children.is_empty() && children.iter().all(|c| c.get("text").is_some() || c.get("type").and_then(Value::as_str).is_some_and(|t| INLINE.contains(&t)))
        })
}

fn text_len(node: &Value) -> usize {
    let mut leaves = Vec::new();
    collect_leaves(node, &mut leaves);
    leaves.iter().map(|t| utf16_len(t)).sum()
}

/// Splits inline children at a UTF-16 offset. Each side keeps at least one text leaf.
fn split_children(children: &[Value], offset: usize) -> (Vec<Value>, Vec<Value>) {
    let (mut left, mut right) = (Vec::new(), Vec::new());
    let mut position = 0;
    for child in children {
        let length = text_len(child);
        let (start, end) = (position, position + length);
        position = end;
        if end <= offset && !(length == 0 && start == offset && !left.is_empty()) {
            left.push(child.clone());
        } else if start >= offset {
            right.push(child.clone());
        } else if let Some(text) = child.get("text").and_then(Value::as_str) {
            let cut = byte_offset(text, offset - start);
            let (mut a, mut b) = (child.clone(), child.clone());
            a["text"] = Value::String(text[..cut].to_string());
            b["text"] = Value::String(text[cut..].to_string());
            left.push(a);
            right.push(b);
        } else {
            // An inline element with text (a link) is split in two.
            let inner = child.get("children").and_then(Value::as_array).cloned().unwrap_or_default();
            let (l, r) = split_children(&inner, offset - start);
            let (mut a, mut b) = (child.clone(), child.clone());
            a["children"] = Value::Array(l);
            b["children"] = Value::Array(r);
            left.push(a);
            right.push(b);
        }
    }
    for side in [&mut left, &mut right] {
        if !side.iter().any(|c| c.get("text").is_some()) {
            side.push(serde_json::json!({ "text": "" }));
        }
    }
    (left, right)
}

/// Splits a text block at an offset; the second half becomes a new block with
/// `new_id` right after it. A heading split at its end continues as a paragraph.
pub fn split(document: &mut Value, id: &str, offset: usize, new_id: &str) -> bool {
    if !is_text_block(document, id) {
        return false;
    }
    let index = top_index(document, id).unwrap();
    let content = document["content"].as_array_mut().unwrap();
    let block = &mut content[index];
    let length = text_len(block);
    let children = block["children"].as_array().cloned().unwrap_or_default();
    let (left, right) = split_children(&children, offset.min(length));
    block["children"] = Value::Array(left);
    let mut next = block.clone();
    next["id"] = Value::String(new_id.to_string());
    // Inline elements cut in two (a link) would otherwise share an id with their first half.
    let mut right = right;
    right.iter_mut().for_each(fresh_ids);
    next["children"] = Value::Array(right);
    // A new list item starts unticked.
    if next.get("checked").is_some() {
        next["checked"] = Value::Bool(false);
    }
    let heading = next.get("type").and_then(Value::as_str).is_some_and(|t| t.len() == 2 && t.starts_with('h'));
    if heading && offset >= length {
        next["type"] = Value::String("p".into());
    }
    content.insert(index + 1, next);
    true
}

/// Gives a node and everything under it new ids, where they have one.
fn fresh_ids(node: &mut Value) {
    if node.get("id").is_some_and(Value::is_string) {
        node["id"] = Value::String(new_id());
    }
    if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) {
        children.iter_mut().for_each(fresh_ids);
    }
}

/// Appends the second text block's content to the first and removes the second.
/// Returns the offset in the first block where the joined text starts.
pub fn join(document: &mut Value, first: &str, second: &str) -> Option<usize> {
    if !is_text_block(document, first) || !is_text_block(document, second) {
        return None;
    }
    let (a, b) = (top_index(document, first)?, top_index(document, second)?);
    let content = document["content"].as_array_mut()?;
    let moved = content.remove(b);
    let a = if b < a { a - 1 } else { a };
    let at = text_len(&content[a]);
    let mut children = content[a]["children"].as_array().cloned().unwrap_or_default();
    // An empty first block takes the second block's type and settings.
    if at == 0 {
        let mut replacement = moved.clone();
        replacement["id"] = content[a]["id"].clone();
        content[a] = replacement;
        return Some(0);
    }
    children.extend(moved["children"].as_array().cloned().unwrap_or_default());
    content[a]["children"] = Value::Array(children);
    Some(at)
}

/// Whether every character of a range of the element's text carries a mark.
pub fn has_mark(document: &Value, id: &str, range: Range<usize>, mark: &str) -> bool {
    fn walk(node: &Value, position: &mut usize, range: &Range<usize>, mark: &str, all: &mut bool, any: &mut bool) {
        if let Some(text) = node.get("text").and_then(Value::as_str) {
            let (start, end) = (*position, *position + utf16_len(text));
            *position = end;
            if start < range.end && end > range.start {
                *any = true;
                *all &= node.get(mark).and_then(Value::as_bool).unwrap_or(false);
            }
            return;
        }
        for child in node.get("children").and_then(Value::as_array).into_iter().flatten() {
            walk(child, position, range, mark, all, any);
        }
    }
    let Some(node) = block(document, id) else { return false };
    let (mut all, mut any) = (true, false);
    walk(node, &mut 0, &range, mark, &mut all, &mut any);
    all && any
}

/// Sets or clears a mark on a range of the element's text, splitting leaves at its ends.
pub fn set_mark(document: &mut Value, id: &str, range: Range<usize>, mark: &str, on: bool) -> bool {
    fn walk(children: &mut Vec<Value>, position: &mut usize, range: &Range<usize>, mark: &str, on: bool) {
        let mut out = Vec::with_capacity(children.len() + 2);
        for mut child in children.drain(..) {
            let Some(text) = child.get("text").and_then(Value::as_str).map(str::to_string) else {
                if let Some(inner) = child.get_mut("children").and_then(Value::as_array_mut) {
                    walk(inner, position, range, mark, on);
                }
                out.push(child);
                continue;
            };
            let (start, end) = (*position, *position + utf16_len(&text));
            *position = end;
            let (from, to) = (range.start.clamp(start, end) - start, range.end.clamp(start, end) - start);
            if from == to {
                out.push(child);
                continue;
            }
            let (a, b) = (byte_offset(&text, from), byte_offset(&text, to));
            for (piece, marked) in [(&text[..a], false), (&text[a..b], true), (&text[b..], false)] {
                if piece.is_empty() {
                    continue;
                }
                let mut leaf = child.clone();
                leaf["text"] = Value::String(piece.to_string());
                if marked {
                    match leaf.as_object_mut() {
                        Some(object) if on => {
                            object.insert(mark.to_string(), Value::Bool(true));
                        }
                        Some(object) => {
                            object.remove(mark);
                        }
                        None => {}
                    }
                }
                out.push(leaf);
            }
        }
        // Neighboring leaves that now look the same become one.
        let mut merged: Vec<Value> = Vec::with_capacity(out.len());
        for child in out {
            if let (Some(last), Some(text)) = (merged.last_mut(), child.get("text").and_then(Value::as_str))
                && let Some(previous) = last.get("text").and_then(Value::as_str)
                && same_marks(last, &child)
            {
                last["text"] = Value::String(format!("{previous}{text}"));
                continue;
            }
            merged.push(child);
        }
        *children = merged;
    }
    let Some(node) = block_mut(document, id) else { return false };
    let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) else { return false };
    walk(children, &mut 0, &range, mark, on);
    true
}

/// Makes a range of the element's text a link to `url`, or takes links off it (`None`).
/// Links already in the range get the new address.
pub fn set_link(document: &mut Value, id: &str, range: Range<usize>, url: Option<&str>) -> bool {
    const MARK: &str = "__link";
    if range.is_empty() || !set_mark(document, id, range, MARK, true) {
        return false;
    }
    fn strip(node: &mut Value) -> bool {
        let mut hit = node.as_object_mut().and_then(|o| o.remove(MARK)).is_some();
        if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) {
            for child in children {
                hit |= strip(child);
            }
        }
        hit
    }
    let Some(node) = block_mut(document, id) else { return false };
    let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) else { return false };
    let mut out: Vec<Value> = Vec::with_capacity(children.len());
    let mut run: Vec<Value> = Vec::new();
    let flush = |run: &mut Vec<Value>, out: &mut Vec<Value>| {
        if run.is_empty() {
            return;
        }
        match url {
            Some(url) => out.push(serde_json::json!({ "type": "a", "id": new_id(), "url": url, "children": std::mem::take(run) })),
            None => out.append(run),
        }
    };
    for mut child in children.drain(..) {
        let is_leaf = child.get("text").is_some();
        if is_leaf && child.get(MARK).is_some() {
            strip(&mut child);
            run.push(child);
            continue;
        }
        flush(&mut run, &mut out);
        let is_link = child.get("type").and_then(Value::as_str) == Some("a");
        if strip(&mut child) && is_link {
            match url {
                Some(url) => {
                    child["url"] = Value::String(url.to_string());
                    out.push(child);
                }
                // Taking the link off: its text stays, as plain leaves.
                None => out.extend(child.get_mut("children").and_then(Value::as_array_mut).map(std::mem::take).unwrap_or_default()),
            }
        } else {
            out.push(child);
        }
    }
    flush(&mut run, &mut out);
    if out.is_empty() {
        out.push(serde_json::json!({ "text": "" }));
    }
    *children = out;
    true
}

/// Replaces a range of the element's plain text with one inline equation whose TeX is that text
/// (main's inline equation button on a selection). False when the range holds anything but leaves.
pub fn set_inline_math(document: &mut Value, id: &str, range: Range<usize>) -> bool {
    const MARK: &str = "__math";
    if range.is_empty() || !set_mark(document, id, range, MARK, true) {
        return false;
    }
    let Some(node) = block_mut(document, id) else { return false };
    let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) else { return false };
    // Only top-level leaves are taken; a mark inside a link is left as it was.
    let nested = children.iter().any(|c| c.get("text").is_none() && serde_json::to_string(c).is_ok_and(|s| s.contains(MARK)));
    let mut out: Vec<Value> = Vec::with_capacity(children.len() + 2);
    let mut tex = String::new();
    let mut placed = false;
    for mut child in children.drain(..) {
        if child.get("text").is_some() && child.get(MARK).is_some() && !nested {
            tex.push_str(child["text"].as_str().unwrap_or(""));
            if !placed {
                placed = true;
                out.push(Value::Null);
            }
            continue;
        }
        strip_mark(&mut child, MARK);
        out.push(child);
    }
    if nested || !placed {
        for child in out.iter_mut() {
            strip_mark(child, MARK);
        }
        out.retain(|c| !c.is_null());
        *children = out;
        return false;
    }
    let equation = serde_json::json!({ "type": "inline_equation", "id": new_id(), "texExpression": tex.trim(), "children": [{ "text": "" }] });
    let mut done: Vec<Value> = Vec::with_capacity(out.len() + 2);
    for child in out {
        if child.is_null() {
            // Text on both sides keeps the caret able to stand before and after the equation.
            if !done.last().is_some_and(|c: &Value| c.get("text").is_some()) {
                done.push(serde_json::json!({ "text": "" }));
            }
            done.push(equation.clone());
            done.push(serde_json::json!({ "text": "" }));
        } else {
            done.push(child);
        }
    }
    *children = done;
    true
}

fn strip_mark(node: &mut Value, mark: &str) {
    if let Some(o) = node.as_object_mut() {
        o.remove(mark);
    }
    if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) {
        for child in children {
            strip_mark(child, mark);
        }
    }
}

/// Puts an inline element (a cross-reference, a citation) at a text offset of the element,
/// with text leaves on both sides so the caret can stand before and after it.
pub fn insert_inline(document: &mut Value, id: &str, offset: usize, inline: Value) -> bool {
    let Some(node) = block_mut(document, id) else { return false };
    let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) else { return false };
    let (mut left, mut right) = split_children(children, offset);
    if !left.last().is_some_and(|c| c.get("text").is_some()) {
        left.push(serde_json::json!({ "text": "" }));
    }
    if !right.first().is_some_and(|c| c.get("text").is_some()) {
        right.insert(0, serde_json::json!({ "text": "" }));
    }
    left.push(inline);
    left.append(&mut right);
    *children = left;
    true
}

/// The link at a text offset of the element: its address and its range of the text.
pub fn link_at(document: &Value, id: &str, offset: usize) -> Option<(String, Range<usize>)> {
    let children = block(document, id)?.get("children")?.as_array()?;
    let mut position = 0;
    for child in children {
        let length = utf16_len(&plain_text(child));
        if child.get("type").and_then(Value::as_str) == Some("a") && offset >= position && offset <= position + length && length > 0 {
            return child.get("url").and_then(Value::as_str).map(|url| (url.to_string(), position..position + length));
        }
        position += length;
    }
    None
}

fn plain_text(node: &Value) -> String {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        return text.to_string();
    }
    node.get("children").and_then(Value::as_array).map(|c| c.iter().map(plain_text).collect()).unwrap_or_default()
}

/// A page break before a top-level block (Cmd/Ctrl+Enter): a `pagebreak` node, as the web editor stores it.
pub fn page_break() -> Value {
    serde_json::json!({ "type": "pagebreak", "id": new_id(), "children": [{ "text": "" }] })
}

fn same_marks(a: &Value, b: &Value) -> bool {
    let strip = |v: &Value| v.as_object().map(|o| o.iter().filter(|(k, _)| *k != "text").map(|(k, v)| (k.clone(), v.clone())).collect::<Vec<_>>());
    let (mut x, mut y) = (strip(a), strip(b));
    x.as_mut().map(|v| v.sort_by(|p, q| p.0.cmp(&q.0)));
    y.as_mut().map(|v| v.sort_by(|p, q| p.0.cmp(&q.0)));
    x == y
}

/// Text styles a text block can take, as the editor's style picker lists them.
pub const STYLES: &[(&str, &str)] = &[("p", "Text"), ("h1", "Heading 1"), ("h2", "Heading 2"), ("h3", "Heading 3"), ("blockquote", "Quote")];

/// Turns a top-level text block into another text style.
pub fn set_style(document: &mut Value, id: &str, kind: &str) -> bool {
    if !is_text_block(document, id) || !STYLES.iter().any(|(k, _)| *k == kind) {
        return false;
    }
    let Some(node) = block_mut(document, id) else { return false };
    node["type"] = Value::String(kind.to_string());
    if kind != "p" && let Some(object) = node.as_object_mut() {
        // Headings and quotes are not list items.
        for key in ["listStyleType", "indent", "listStart", "checked"] {
            object.remove(key);
        }
    }
    true
}

/// The block's text style, when it is a text block.
pub fn style_of(document: &Value, id: &str) -> Option<String> {
    is_text_block(document, id).then(|| block(document, id)?.get("type")?.as_str().map(str::to_string)).flatten()
}

/// The list kinds a paragraph can take (Plate's `listStyleType`).
pub const LISTS: &[(&str, &str)] = &[("disc", "Bullets"), ("decimal", "Numbers"), ("todo", "Checklist")];

pub fn list_of(document: &Value, id: &str) -> Option<String> {
    block(document, id)?.get("listStyleType")?.as_str().map(str::to_string)
}

/// Makes a text block a list item of a kind, or (with `None`) a plain paragraph again.
pub fn set_list(document: &mut Value, id: &str, kind: Option<&str>) -> bool {
    if !is_text_block(document, id) {
        return false;
    }
    let Some(object) = block_mut(document, id).and_then(Value::as_object_mut) else { return false };
    match kind {
        Some(kind) => {
            object.insert("type".into(), Value::String("p".into()));
            object.insert("listStyleType".into(), Value::String(kind.into()));
            object.entry("indent").or_insert(Value::from(1));
            if kind == "todo" {
                object.entry("checked").or_insert(Value::Bool(false));
            } else {
                object.remove("checked");
            }
        }
        None => {
            for key in ["listStyleType", "indent", "listStart", "checked"] {
                object.remove(key);
            }
        }
    }
    true
}

/// Moves a list item one level in or out (1 to 8). False when it isn't a list item.
pub fn shift_indent(document: &mut Value, id: &str, delta: i64) -> bool {
    let Some(node) = block_mut(document, id) else { return false };
    if node.get("listStyleType").is_none() {
        return false;
    }
    let level = node.get("indent").and_then(Value::as_i64).unwrap_or(1);
    node["indent"] = Value::from((level + delta).clamp(1, 8));
    true
}

pub fn toggle_checked(document: &mut Value, id: &str) -> bool {
    let Some(node) = block_mut(document, id) else { return false };
    if node.get("listStyleType").and_then(Value::as_str) != Some("todo") {
        return false;
    }
    let checked = node.get("checked").and_then(Value::as_bool).unwrap_or(false);
    node["checked"] = Value::Bool(!checked);
    true
}

/// What typing a space after a short prefix at the start of a paragraph turns it into,
/// as Markdown would: `-` or `*` bullets, `1.` numbers, `[]` a checklist, `#` to `###`
/// headings, `>` a quote.
pub fn input_rule(prefix: &str) -> Option<(&'static str, Option<&'static str>)> {
    Some(match prefix {
        "-" | "*" | "+" => ("p", Some("disc")),
        "1." | "1)" => ("p", Some("decimal")),
        "[]" | "[ ]" => ("p", Some("todo")),
        "#" => ("h1", None),
        "##" => ("h2", None),
        "###" => ("h3", None),
        ">" => ("blockquote", None),
        _ => return None,
    })
}

/// Underleaf Markdown read into blocks with fresh ids, for paste.
pub fn parse_markdown(document: &Value, markdown: &str) -> Vec<Value> {
    let existing: Vec<String> = underleaf_markdown::expand::collect_element_ids(document.get("content").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])).into_iter().collect();
    let context = underleaf_markdown::parse::ParseContext { existing_ids: existing, regenerate_conflicts: true, known_bare_citations_only: true, ..Default::default() };
    underleaf_markdown::parse::parse_underleaf_markdown(markdown, &context).content
}

/// Puts blocks into the document after a top-level block. Returns their ids.
pub fn insert_after(document: &mut Value, after: &str, blocks: Vec<Value>) -> Vec<String> {
    let Some(index) = top_index(document, after) else { return Vec::new() };
    let ids = blocks.iter().filter_map(|b| b.get("id").and_then(Value::as_str).map(str::to_string)).collect();
    let content = document["content"].as_array_mut().unwrap();
    for (offset, block) in blocks.into_iter().enumerate() {
        content.insert(index + 1 + offset, block);
    }
    ids
}

/// The field a block's source text lives in, for blocks edited as text beside the page.
pub fn source_field(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "equation" => "texExpression",
        "mermaid" | "terminal" => "source",
        "code_block" => "lines",
        _ => return None,
    })
}

/// A block's source text: an equation's TeX, a diagram's Mermaid, a code block's lines.
pub fn source_of(document: &Value, id: &str) -> Option<String> {
    let node = block(document, id)?;
    match source_field(node.get("type")?.as_str()?)? {
        "lines" => Some(node.get("children")?.as_array()?.iter().map(|line| { let mut t = Vec::new(); collect_leaves(line, &mut t); t.concat() }).collect::<Vec<_>>().join("\n")),
        field => Some(node.get(field).and_then(Value::as_str).unwrap_or_default().to_string()),
    }
}

/// Sets a block's source text. A code block keeps the ids of the lines it still has.
pub fn set_source(document: &mut Value, id: &str, text: &str) -> bool {
    let Some(node) = block_mut(document, id) else { return false };
    let Some(field) = node.get("type").and_then(Value::as_str).and_then(source_field) else { return false };
    if field != "lines" {
        node[field] = Value::String(text.to_string());
        return true;
    }
    let old: Vec<Value> = node.get("children").and_then(Value::as_array).cloned().unwrap_or_default();
    let lines = text
        .split('\n')
        .enumerate()
        .map(|(i, line)| {
            let id = old.get(i).and_then(|l| l.get("id")).cloned().unwrap_or_else(|| Value::String(new_id()));
            serde_json::json!({ "id": id, "type": "code_line", "children": [{ "text": line }] })
        })
        .collect();
    node["children"] = Value::Array(lines);
    true
}

/// A new empty paragraph.
pub fn paragraph() -> Value {
    serde_json::json!({ "id": new_id(), "type": "p", "children": [{ "text": "" }] })
}

/// An image block showing a file's bytes inline (documents print offline).
pub fn image(bytes: &[u8], extension: &str) -> Value {
    use base64::Engine;
    let mime = match extension.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        _ => "image/png",
    };
    let url = format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes));
    serde_json::json!({ "id": new_id(), "type": "img", "url": url, "children": [{ "text": "" }] })
}

/// Every place `query` occurs in these elements' text, ignoring case: (element id, UTF-16 range).
pub fn find_all(document: &Value, ids: &[&str], query: &str, case: bool) -> Vec<(String, Range<usize>)> {
    let fold = |c: char| if case { c } else { c.to_lowercase().next().unwrap_or(c) };
    let needle: Vec<char> = query.chars().map(fold).collect();
    if needle.is_empty() {
        return Vec::new();
    }
    let mut found = Vec::new();
    for id in ids {
        let Some(text) = block_text(document, id) else { continue };
        // Lowercasing can change lengths, so compare char by char with UTF-16 offsets kept.
        let chars: Vec<(usize, char)> = {
            let mut units = 0;
            text.chars().map(|c| { let at = units; units += c.len_utf16(); (at, c) }).collect()
        };
        let lower: Vec<char> = chars.iter().map(|(_, c)| fold(*c)).collect();
        let mut i = 0;
        while i + needle.len() <= lower.len() {
            if lower[i..i + needle.len()] == needle[..] {
                let start = chars[i].0;
                let (last_at, last) = chars[i + needle.len() - 1];
                found.push((id.to_string(), start..last_at + last.len_utf16()));
                i += needle.len();
            } else {
                i += 1;
            }
        }
    }
    found
}

/// The document's headings in order: (id, level 1 to 6, text).
pub fn headings(document: &Value) -> Vec<(String, usize, String)> {
    document
        .get("content")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|b| {
            let kind = b.get("type")?.as_str()?;
            let level = kind.strip_prefix('h')?.parse::<usize>().ok().filter(|l| (1..=6).contains(l))?;
            let id = b.get("id")?.as_str()?.to_string();
            let text = block_text(document, &id)?;
            (!text.trim().is_empty()).then_some((id, level, text))
        })
        .collect()
}

/// Removes top-level blocks.
pub fn remove(document: &mut Value, ids: &[String]) {
    if let Some(content) = document.get_mut("content").and_then(Value::as_array_mut) {
        content.retain(|b| !b.get("id").and_then(Value::as_str).is_some_and(|id| ids.iter().any(|x| x == id)));
    }
}

/// Top-level block ids from `first` to `last`, inclusive, in document order.
pub fn top_range(document: &Value, first: &str, last: &str) -> Vec<String> {
    let (Some(a), Some(b)) = (top_index(document, first), top_index(document, last)) else { return Vec::new() };
    document["content"].as_array().unwrap()[a.min(b)..=a.max(b)]
        .iter()
        .filter_map(|n| n.get("id").and_then(Value::as_str).map(str::to_string))
        .collect()
}

/// A fresh block id, in the UUID form the editor writes.
pub fn new_id() -> String {
    use std::hash::{BuildHasher, Hasher};
    let mut bytes = [0u8; 16];
    for chunk in bytes.chunks_mut(8) {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos()));
        chunk.copy_from_slice(&h.finish().to_le_bytes());
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    format!("{}-{}-{}-{}-{}", &hex[..8], &hex[8..12], &hex[12..16], &hex[16..20], &hex[20..])
}

/// Ids of the top-level blocks that hold editable text, in order.
#[allow(dead_code)]
pub fn text_blocks(document: &Value) -> Vec<String> {
    document
        .get("content")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|b| {
            let mut leaves = Vec::new();
            collect_leaves(b, &mut leaves);
            !leaves.is_empty()
        })
        .filter_map(|b| b.get("id").and_then(Value::as_str).map(str::to_string))
        .collect()
}

fn collect_leaves<'a>(node: &'a Value, out: &mut Vec<&'a str>) {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        out.push(text);
        return;
    }
    if let Some(children) = node.get("children").and_then(Value::as_array) {
        for child in children {
            collect_leaves(child, out);
        }
    }
}

/// The block's text: its text leaves joined, as the page map counts offsets.
pub fn block_text(document: &Value, id: &str) -> Option<String> {
    let mut leaves = Vec::new();
    collect_leaves(block(document, id)?, &mut leaves);
    Some(leaves.concat())
}

pub fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

/// The byte offset of a UTF-16 offset, clamped to the text and to a character boundary.
pub fn byte_offset(text: &str, utf16: usize) -> usize {
    let mut units = 0;
    for (byte, ch) in text.char_indices() {
        if units >= utf16 {
            return byte;
        }
        units += ch.len_utf16();
    }
    text.len()
}

fn leaves_mut<'a>(node: &'a mut Value, out: &mut Vec<&'a mut Value>) {
    if node.get("text").is_some_and(Value::is_string) {
        out.push(node);
        return;
    }
    if let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) {
        for child in children {
            leaves_mut(child, out);
        }
    }
}

/// Replaces a UTF-16 range of a block's text. The new text takes the marks of
/// the leaf that holds the range's first character (the last leaf at the end).
/// Returns false when the block has no text leaves.
pub fn replace(document: &mut Value, id: &str, range: Range<usize>, new_text: &str) -> bool {
    let Some(block) = block_mut(document, id) else { return false };
    let mut leaves = Vec::new();
    leaves_mut(block, &mut leaves);
    if leaves.is_empty() {
        return false;
    }
    let (start, end) = (range.start.min(range.end), range.end.max(range.start));
    let mut inserted = false;
    let mut position = 0; // UTF-16 offset where the current leaf starts
    let count = leaves.len();
    for (index, leaf) in leaves.into_iter().enumerate() {
        let text = leaf["text"].as_str().unwrap_or_default().to_string();
        let length = utf16_len(&text);
        let (leaf_start, leaf_end) = (position, position + length);
        position = leaf_end;
        // The part of [start, end) inside this leaf, in the leaf's own offsets.
        let cut_from = start.clamp(leaf_start, leaf_end) - leaf_start;
        let cut_to = end.clamp(leaf_start, leaf_end) - leaf_start;
        let is_last = index + 1 == count;
        let insert_here = !inserted && (start < leaf_end || is_last);
        if cut_from == cut_to && !insert_here {
            continue;
        }
        let (a, b) = (byte_offset(&text, cut_from), byte_offset(&text, cut_to));
        let mut updated = String::with_capacity(text.len() + new_text.len());
        updated.push_str(&text[..a]);
        if insert_here {
            updated.push_str(new_text);
            inserted = true;
        }
        updated.push_str(&text[b..]);
        leaf["text"] = Value::String(updated);
    }
    inserted
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn doc() -> Value {
        json!({"content": [
            {"id": "a", "type": "p", "children": [{"text": "Hello "}, {"text": "world", "bold": true}, {"text": "!"}]},
            {"id": "b", "type": "img", "children": [{"text": ""}]},
            {"id": "c", "type": "p", "children": [{"text": "é𝒳z"}]}
        ]})
    }

    #[test]
    fn reads_block_text() {
        assert_eq!(block_text(&doc(), "a").as_deref(), Some("Hello world!"));
        assert_eq!(text_blocks(&doc()), vec!["a", "b", "c"]);
    }

    #[test]
    fn inserts_inside_and_at_leaf_edges() {
        let mut d = doc();
        assert!(replace(&mut d, "a", 2..2, "XY"));
        assert_eq!(block_text(&d, "a").as_deref(), Some("HeXYllo world!"));
        // At a leaf boundary the text joins the leaf that starts there.
        let mut d = doc();
        assert!(replace(&mut d, "a", 6..6, "big "));
        assert_eq!(d["content"][0]["children"][1]["text"], "big world");
        // At the very end.
        let mut d = doc();
        assert!(replace(&mut d, "a", 12..12, "?"));
        assert_eq!(block_text(&d, "a").as_deref(), Some("Hello world!?"));
    }

    #[test]
    fn deletes_across_leaves() {
        let mut d = doc();
        assert!(replace(&mut d, "a", 4..8, ""));
        assert_eq!(block_text(&d, "a").as_deref(), Some("Hellrld!"));
        // Backspace at the start of a leaf removes the previous leaf's last character.
        let mut d = doc();
        assert!(replace(&mut d, "a", 5..6, ""));
        assert_eq!(block_text(&d, "a").as_deref(), Some("Helloworld!"));
    }

    #[test]
    fn counts_utf16() {
        let mut d = doc();
        // "é" is 1 unit, "𝒳" is 2.
        assert!(replace(&mut d, "c", 3..3, "-"));
        assert_eq!(block_text(&d, "c").as_deref(), Some("é𝒳-z"));
        assert_eq!(byte_offset("é𝒳z", 1), 2);
        assert_eq!(byte_offset("é𝒳z", 3), 6);
        assert_eq!(byte_offset("é𝒳z", 9), 7);
    }

    #[test]
    fn replaces_a_selection_with_text() {
        let mut d = doc();
        assert!(replace(&mut d, "a", 6..11, "there"));
        assert_eq!(block_text(&d, "a").as_deref(), Some("Hello there!"));
        assert_eq!(d["content"][0]["children"][1]["text"], "there");
    }

    #[test]
    fn splits_and_joins_blocks() {
        let mut d = doc();
        assert!(split(&mut d, "a", 8, "n"));
        assert_eq!(block_text(&d, "a").as_deref(), Some("Hello wo"));
        assert_eq!(block_text(&d, "n").as_deref(), Some("rld!"));
        assert_eq!(d["content"][1]["children"][0]["bold"], true);
        assert!(!split(&mut d, "b", 0, "x"), "an image is not split");
        assert_eq!(join(&mut d, "a", "n"), Some(8));
        assert_eq!(block_text(&d, "a").as_deref(), Some("Hello world!"));
        assert!(block(&d, "n").is_none());
        // A heading split at its end continues as a paragraph.
        let mut d = json!({"content": [{"id": "h", "type": "h1", "children": [{"text": "Title"}]}]});
        assert!(split(&mut d, "h", 5, "p"));
        assert_eq!(d["content"][1]["type"], "p");
        assert_eq!(block_text(&d, "p").as_deref(), Some(""));
    }

    #[test]
    fn toggles_marks_on_ranges() {
        let mut d = doc();
        assert!(!has_mark(&d, "a", 0..5, "bold"));
        assert!(has_mark(&d, "a", 6..11, "bold"));
        // Bold across a leaf edge splits the first leaf and joins the bold ones.
        assert!(set_mark(&mut d, "a", 3..8, "bold", true));
        assert_eq!(block_text(&d, "a").as_deref(), Some("Hello world!"));
        assert!(has_mark(&d, "a", 3..11, "bold"));
        assert!(!has_mark(&d, "a", 0..3, "bold"));
        assert_eq!(d["content"][0]["children"].as_array().unwrap().len(), 3);
        // Clearing it all merges the leaves back into one.
        assert!(set_mark(&mut d, "a", 0..12, "bold", false));
        assert_eq!(d["content"][0]["children"], json!([{"text": "Hello world!"}]));
    }

    #[test]
    fn changes_text_style() {
        let mut d = json!({"content": [{"id": "l", "type": "p", "listStyleType": "disc", "indent": 1, "children": [{"text": "x"}]}]});
        assert!(set_style(&mut d, "l", "h2"));
        assert_eq!(d["content"][0], json!({"id": "l", "type": "h2", "children": [{"text": "x"}]}));
        assert_eq!(style_of(&d, "l").as_deref(), Some("h2"));
        assert!(!set_style(&mut d, "l", "table"));
    }

    #[test]
    fn makes_lists_and_reads_markdown() {
        let mut d = doc();
        assert!(set_list(&mut d, "a", Some("todo")));
        assert_eq!(list_of(&d, "a").as_deref(), Some("todo"));
        assert!(toggle_checked(&mut d, "a"));
        assert_eq!(d["content"][0]["checked"], true);
        assert!(shift_indent(&mut d, "a", 1));
        assert_eq!(d["content"][0]["indent"], 2);
        assert!(split(&mut d, "a", 12, "n"));
        assert_eq!(d["content"][1]["checked"], false, "a new item starts unticked");
        assert!(set_list(&mut d, "a", None));
        assert!(d["content"][0].get("indent").is_none());
        assert_eq!(input_rule("##"), Some(("h2", None)));
        let blocks = parse_markdown(&d, "# Title\n\n- one\n- two");
        assert_eq!(blocks.len(), 3);
        assert_eq!(blocks[0]["type"], "h1");
        assert_eq!(blocks[1]["listStyleType"], "disc");
        let ids = insert_after(&mut d, "a", blocks);
        assert_eq!(d["content"][1]["id"].as_str(), Some(ids[0].as_str()));
    }

    #[test]
    fn edits_block_sources() {
        let mut d = json!({"content": [
            {"id": "e", "type": "equation", "texExpression": "x", "children": [{"text": ""}]},
            {"id": "c", "type": "code_block", "children": [{"id": "l1", "type": "code_line", "children": [{"text": "a"}]}]}
        ]});
        assert_eq!(source_of(&d, "e").as_deref(), Some("x"));
        assert!(set_source(&mut d, "e", "y^2"));
        assert_eq!(d["content"][0]["texExpression"], "y^2");
        assert!(set_source(&mut d, "c", "a\nb"));
        assert_eq!(source_of(&d, "c").as_deref(), Some("a\nb"));
        assert_eq!(d["content"][1]["children"][0]["id"], "l1", "the first line keeps its id");
    }

    #[test]
    fn finds_text_and_headings() {
        let d = doc();
        assert_eq!(find_all(&d, &["a", "c"], "WORLD", false), vec![("a".to_string(), 6..11)]);
        assert!(find_all(&d, &["a", "c"], "WORLD", true).is_empty(), "case counts when asked");
        assert_eq!(find_all(&d, &["c"], "z", false), vec![("c".to_string(), 3..4)], "offsets count UTF-16 units");
        let d = json!({"content": [{"id": "h", "type": "h2", "children": [{"text": "Intro"}]}, {"id": "p", "type": "p", "children": [{"text": "x"}]}]});
        assert_eq!(headings(&d), vec![("h".to_string(), 2, "Intro".to_string())]);
    }

    #[test]
    fn finds_nested_paragraphs() {
        let d = json!({"content": [{"id": "t", "type": "table", "children": [{"type": "tr", "children": [{"type": "td", "children": [{"id": "cell", "type": "p", "children": [{"text": "x"}]}]}]}]}]});
        assert_eq!(block_text(&d, "cell").as_deref(), Some("x"));
        assert_eq!(top_level(&d, "cell").as_deref(), Some("t"));
        assert!(new_id().len() == 36 && new_id() != new_id());
    }

    #[test]
    fn links_wrap_and_unwrap_text() {
        let mut doc = serde_json::json!({"content": [{"type": "p", "id": "p", "children": [{"text": "see the docs now", "bold": true}]}]});
        assert!(set_link(&mut doc, "p", 4..12, Some("https://underleaf.xyz")));
        let kids = doc["content"][0]["children"].as_array().unwrap();
        assert_eq!(kids.len(), 3);
        assert_eq!(kids[1]["type"], "a");
        assert_eq!(kids[1]["url"], "https://underleaf.xyz");
        assert_eq!(kids[1]["children"][0], serde_json::json!({"text": "the docs", "bold": true}));
        assert_eq!(block_text(&doc, "p").as_deref(), Some("see the docs now"));
        assert_eq!(link_at(&doc, "p", 6), Some(("https://underleaf.xyz".to_string(), 4..12)));
        assert_eq!(link_at(&doc, "p", 1), None);
        assert!(set_link(&mut doc, "p", 5..7, Some("https://example.com")));
        assert_eq!(link_at(&doc, "p", 6).map(|l| l.0).as_deref(), Some("https://example.com"));
        assert!(set_link(&mut doc, "p", 4..12, None));
        assert!(doc["content"][0]["children"].as_array().unwrap().iter().all(|c| c.get("type").is_none()));
        assert!(!serde_json::to_string(&doc).unwrap().contains("__link"));
    }

    #[test]
    fn selections_become_inline_math() {
        let mut doc = serde_json::json!({"content": [{"type": "p", "id": "p", "children": [{"text": "so x^2 + 1 holds"}]}]});
        assert!(set_inline_math(&mut doc, "p", 3..10));
        let kids = doc["content"][0]["children"].as_array().unwrap();
        let eq = kids.iter().find(|c| c["type"] == "inline_equation").unwrap();
        assert_eq!(eq["texExpression"], "x^2 + 1");
        assert_eq!(block_text(&doc, "p").as_deref(), Some("so  holds"));
        assert!(!serde_json::to_string(&doc).unwrap().contains("__math"));
        assert!(!set_inline_math(&mut doc, "p", 2..2));
    }

    #[test]
    fn inline_elements_go_in_at_an_offset() {
        let mut doc = serde_json::json!({"content": [{"type": "p", "id": "p", "children": [{"text": "see  now"}]}]});
        assert!(insert_inline(&mut doc, "p", 4, serde_json::json!({"type": "ref", "target": "x", "children": [{"text": ""}]})));
        let kids = doc["content"][0]["children"].as_array().unwrap();
        assert_eq!(kids.len(), 3);
        assert_eq!(kids[0]["text"], "see ");
        assert_eq!(kids[1]["type"], "ref");
        assert_eq!(kids[2]["text"], " now");
        assert!(is_text_block(&doc, "p"));
    }
}

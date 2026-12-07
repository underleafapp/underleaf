//! Where a comment points now. A comment stores the block it was made in, the character range
//! inside that block (UTF-16 units, as the page counts them) and the words it covered. The
//! document can change under it (an agent rewrites the sentence, another editor moves a block),
//! so the anchor is read again each time: the stored range if it still holds the quoted words,
//! else the quote's nearest match in the block, else anywhere in the document, else the whole
//! block, else nowhere.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Anchor {
    /// The element the range sits in; offsets count the text of everything below it.
    pub block_id: String,
    pub start: usize,
    pub end: usize,
    /// The words the range covered when the comment was made; empty for a comment on the whole block.
    #[serde(default)]
    pub quote: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AnchorState {
    /// The stored range still holds the quoted words.
    Exact,
    /// The quoted words are elsewhere now: found again in this block or another.
    Moved,
    /// The block is there but the quoted words were rewritten: the comment covers the whole block.
    Edited,
    /// Neither the block nor the words are in the document.
    Lost,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Resolved {
    pub state: AnchorState,
    pub anchor: Anchor,
    /// What the anchor covers now.
    pub text: String,
    /// The block's whole text (empty when lost).
    pub block_text: String,
}

fn collect_text(node: &Value, out: &mut Vec<u16>) {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        out.extend(text.encode_utf16());
    }
    if let Some(children) = node.get("children").and_then(Value::as_array) {
        for child in children {
            collect_text(child, out);
        }
    }
}

fn find<'a>(nodes: &'a [Value], id: &str) -> Option<&'a Value> {
    for node in nodes {
        if node.get("id").and_then(Value::as_str) == Some(id) {
            return Some(node);
        }
        if let Some(found) = node.get("children").and_then(Value::as_array).and_then(|c| find(c, id)) {
            return Some(found);
        }
    }
    None
}

/// An element that holds text directly, with its id: where a comment can sit.
fn text_blocks<'a>(nodes: &'a [Value], out: &mut Vec<(&'a str, &'a Value)>) {
    for node in nodes {
        let Some(children) = node.get("children").and_then(Value::as_array) else { continue };
        if let Some(id) = node.get("id").and_then(Value::as_str)
            && children.iter().any(|c| c.get("text").is_some())
        {
            out.push((id, node));
        }
        text_blocks(children, out);
    }
}

/// The text under the element with this id, UTF-16, or `None` when there is no such element.
pub fn block_text(content: &[Value], id: &str) -> Option<String> {
    let node = find(content, id)?;
    let mut units = Vec::new();
    collect_text(node, &mut units);
    Some(String::from_utf16_lossy(&units))
}

fn units_of(node: &Value) -> Vec<u16> {
    let mut units = Vec::new();
    collect_text(node, &mut units);
    units
}

fn slice(units: &[u16], start: usize, end: usize) -> String {
    String::from_utf16_lossy(&units[start.min(units.len())..end.min(units.len())])
}

/// The match of `needle` closest to `near`, as a start offset.
fn nearest(haystack: &[u16], needle: &[u16], near: usize) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    (0..=haystack.len() - needle.len()).filter(|&at| haystack[at..at + needle.len()] == *needle).min_by_key(|&at| at.abs_diff(near))
}

pub fn resolve(content: &[Value], anchor: &Anchor) -> Resolved {
    let quote: Vec<u16> = anchor.quote.encode_utf16().collect();
    if let Some(node) = find(content, &anchor.block_id) {
        let units = units_of(node);
        let block = String::from_utf16_lossy(&units);
        if quote.is_empty() {
            // A comment on the whole block follows the block.
            let whole = Anchor { block_id: anchor.block_id.clone(), start: 0, end: units.len(), quote: String::new() };
            return Resolved { state: AnchorState::Exact, anchor: whole, text: block.clone(), block_text: block };
        }
        if anchor.end <= units.len() && anchor.start <= anchor.end && units[anchor.start..anchor.end] == quote[..] {
            return Resolved { state: AnchorState::Exact, anchor: anchor.clone(), text: anchor.quote.clone(), block_text: block };
        }
        if let Some(at) = nearest(&units, &quote, anchor.start) {
            let moved = Anchor { start: at, end: at + quote.len(), ..anchor.clone() };
            return Resolved { state: AnchorState::Moved, anchor: moved, text: anchor.quote.clone(), block_text: block };
        }
    }
    // Moved to another block, or the block went and the words did not.
    let mut blocks = Vec::new();
    text_blocks(content, &mut blocks);
    for (id, node) in blocks {
        let units = units_of(node);
        if let Some(at) = nearest(&units, &quote, 0) {
            let moved = Anchor { block_id: id.to_string(), start: at, end: at + quote.len(), quote: anchor.quote.clone() };
            return Resolved { state: AnchorState::Moved, anchor: moved, text: anchor.quote.clone(), block_text: String::from_utf16_lossy(&units) };
        }
    }
    if let Some(node) = find(content, &anchor.block_id) {
        let units = units_of(node);
        let whole = Anchor { block_id: anchor.block_id.clone(), start: 0, end: units.len(), quote: slice(&units, 0, units.len()) };
        let block = String::from_utf16_lossy(&units);
        return Resolved { state: AnchorState::Edited, anchor: whole, text: block.clone(), block_text: block };
    }
    Resolved { state: AnchorState::Lost, anchor: anchor.clone(), text: String::new(), block_text: String::new() }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn doc(first: &str) -> Vec<Value> {
        vec![
            json!({"id": "a", "type": "p", "children": [{"text": first}]}),
            json!({"id": "b", "type": "p", "children": [{"text": "Second "}, {"text": "paragraph", "bold": true}]}),
        ]
    }

    fn anchor(block: &str, start: usize, end: usize, quote: &str) -> Anchor {
        Anchor { block_id: block.into(), start, end, quote: quote.into() }
    }

    #[test]
    fn exact_then_moved_then_edited_then_lost() {
        let target = anchor("a", 4, 9, "quick");
        let exact = resolve(&doc("The quick fox"), &target);
        assert_eq!((exact.state, exact.anchor.start, exact.text.as_str()), (AnchorState::Exact, 4, "quick"));
        let moved = resolve(&doc("Oh, the quick fox"), &target);
        assert_eq!((moved.state, moved.anchor.start, moved.anchor.end), (AnchorState::Moved, 8, 13));
        let edited = resolve(&doc("A slow dog"), &target);
        assert_eq!((edited.state, edited.anchor.start, edited.anchor.end), (AnchorState::Edited, 0, 10));
        assert_eq!(resolve(&[], &target).state, AnchorState::Lost);
    }

    #[test]
    fn follows_text_into_another_block_and_across_marks() {
        let content = vec![json!({"id": "c", "type": "p", "children": [{"text": "the quick fox"}]})];
        let found = resolve(&content, &anchor("gone", 0, 5, "quick"));
        assert_eq!((found.state, found.anchor.block_id.as_str(), found.anchor.start), (AnchorState::Moved, "c", 4));
        let across = resolve(&doc("x"), &anchor("b", 7, 16, "paragraph"));
        assert_eq!((across.state, across.text.as_str()), (AnchorState::Exact, "paragraph"));
    }

    #[test]
    fn counts_utf16_and_follows_whole_blocks() {
        let emoji = resolve(&doc("😀 hello"), &anchor("a", 3, 8, "hello"));
        assert_eq!(emoji.state, AnchorState::Exact);
        let whole = resolve(&doc("anything"), &anchor("a", 0, 0, ""));
        assert_eq!((whole.state, whole.anchor.end), (AnchorState::Exact, 8));
    }
}

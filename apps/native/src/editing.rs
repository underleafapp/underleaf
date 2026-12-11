//! Text edits on the document model. A caret is a top-level block id plus a
//! UTF-16 offset into that block's plain text, the coordinates the platform's
//! text input (IME) and the Typst page map both use. Edits change the Plate
//! value in place, and the block's id goes to `Session::update_delta` as the
//! only dirty block.

use std::ops::Range;

use serde_json::Value;

/// The top-level block with this id.
pub fn block<'a>(document: &'a Value, id: &str) -> Option<&'a Value> {
    document.get("content")?.as_array()?.iter().find(|b| b.get("id").and_then(Value::as_str) == Some(id))
}

fn block_mut<'a>(document: &'a mut Value, id: &str) -> Option<&'a mut Value> {
    document.get_mut("content")?.as_array_mut()?.iter_mut().find(|b| b.get("id").and_then(Value::as_str) == Some(id))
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
}

//! Three-way merge of the editor's state with a change made to the file meanwhile, by top-level block:
//! `base` is what the editor last synced, `theirs` what the file holds now and `mine` what the editor
//! holds. A block only one side changed takes that side's version. In one both changed, edits to different
//! parts of its text are both kept (the person typing at the end of a paragraph an agent fixed a word in);
//! where they overlap, or the block's shape changed on both sides, the editor's version is kept.

use rustc_hash::{FxHashMap, FxHashSet};

use serde_json::{Map, Value};
use underleaf_document::canonical::canonical_json;
use underleaf_document::{DocumentState, state::Variable};

pub struct Merged {
    pub state: DocumentState,
    /// Blocks both sides changed, where the editor's version was kept.
    pub kept_editor_blocks: Vec<String>,
}

fn id(block: &Value) -> Option<&str> {
    block.get("id").and_then(Value::as_str)
}

fn key(block: &Value) -> String {
    canonical_json(block)
}

fn table(blocks: &[Value]) -> FxHashMap<&str, &Value> {
    blocks.iter().filter_map(|b| id(b).map(|i| (i, b))).collect()
}

fn pick<T: Clone + PartialEq>(base: &T, theirs: &T, mine: &T) -> T {
    if mine != base { mine.clone() } else { theirs.clone() }
}

fn merge_fields(base: &Map<String, Value>, theirs: &Map<String, Value>, mine: &Map<String, Value>) -> Map<String, Value> {
    mine.keys().chain(theirs.keys()).collect::<std::collections::BTreeSet<_>>().into_iter()
        .filter_map(|key| pick(&base.get(key), &theirs.get(key), &mine.get(key)).map(|value| (key.clone(), value.clone())))
        .collect()
}

fn merge_publishing(base: &Map<String, Value>, theirs: &Map<String, Value>, mine: &Map<String, Value>) -> Map<String, Value> {
    if mine == base || theirs == base {
        return pick(base, theirs, mine);
    }
    let mut merged = merge_fields(base, theirs, mine);
    let empty = Map::new();
    for key in ["frontMatter", "coverPage"] {
        if let (Some(mine), Some(theirs)) = (mine.get(key).and_then(Value::as_object), theirs.get(key).and_then(Value::as_object)) {
            let base = base.get(key).and_then(Value::as_object).unwrap_or(&empty);
            merged.insert(key.into(), Value::Object(merge_fields(base, theirs, mine)));
        }
    }
    // Overrides from a different theme cannot be carried onto the theme that won.
    if mine.get("theme") == theirs.get("theme") {
        let [base, theirs, mine] = [base, theirs, mine].map(|p| p.get("style").and_then(Value::as_object).unwrap_or(&empty));
        let style = merge_fields(base, theirs, mine);
        if style.is_empty() {
            merged.shift_remove("style");
        } else {
            merged.insert("style".into(), Value::Object(style));
        }
    } else {
        let themed = if mine.get("theme") == base.get("theme") { theirs } else { mine };
        for key in ["style", "styleRef"] {
            if let Some(value) = themed.get(key) {
                merged.insert(key.into(), value.clone());
            } else {
                merged.shift_remove(key);
            }
        }
    }
    merged
}

fn merge_variables(base: &[Variable], theirs: &[Variable], mine: &[Variable]) -> Vec<Variable> {
    if mine == base {
        return theirs.to_vec();
    }
    if theirs == base {
        return mine.to_vec();
    }
    fn by_key(variables: &[Variable]) -> FxHashMap<&str, &Variable> {
        variables.iter().map(|variable| (variable.key.as_str(), variable)).collect()
    }
    let (b, t, m) = (by_key(base), by_key(theirs), by_key(mine));
    if b.len() != base.len() || t.len() != theirs.len() || m.len() != mine.len() {
        return mine.to_vec();
    }
    let mut seen = FxHashSet::default();
    mine.iter().chain(theirs).map(|v| v.key.as_str()).filter(|key| seen.insert(*key))
        .filter_map(|key| pick(&b.get(key), &t.get(key), &m.get(key)).map(|v| (*v).clone()))
        .collect()
}

/// The block with every text leaf emptied: two blocks with the same shape differ only in their text.
fn shape(block: &Value) -> Value {
    match block {
        Value::Object(map) => Value::Object(map.iter().map(|(k, v)| (k.clone(), if k == "text" && v.is_string() { Value::String(String::new()) } else { shape(v) })).collect()),
        Value::Array(items) => Value::Array(items.iter().map(shape).collect()),
        other => other.clone(),
    }
}

fn texts<'a>(block: &'a Value, out: &mut Vec<&'a str>) {
    match block {
        Value::Object(map) => {
            for (k, v) in map {
                match (k.as_str(), v) {
                    ("text", Value::String(text)) => out.push(text),
                    _ => texts(v, out),
                }
            }
        }
        Value::Array(items) => items.iter().for_each(|v| texts(v, out)),
        _ => {}
    }
}

fn set_texts(block: &mut Value, next: &mut impl Iterator<Item = String>) {
    match block {
        Value::Object(map) => {
            for (k, v) in map.iter_mut() {
                if k == "text" && v.is_string() {
                    if let Some(text) = next.next() {
                        *v = Value::String(text);
                    }
                } else {
                    set_texts(v, next);
                }
            }
        }
        Value::Array(items) => items.iter_mut().for_each(|v| set_texts(v, next)),
        _ => {}
    }
}

/// The one stretch of `base` that `changed` replaced: (start, end in base, replacement), in characters.
fn edit(base: &[char], changed: &[char]) -> (usize, usize, Vec<char>) {
    let prefix = base.iter().zip(changed).take_while(|(a, b)| a == b).count();
    let room = base.len().min(changed.len()) - prefix;
    let suffix = base.iter().rev().zip(changed.iter().rev()).take(room).take_while(|(a, b)| a == b).count();
    (prefix, base.len() - suffix, changed[prefix..changed.len() - suffix].to_vec())
}

/// Both sides' edits to one text, when they touch different stretches of it.
fn merge_one(base: &str, theirs: &str, mine: &str) -> Option<String> {
    if theirs == base {
        return Some(mine.to_string());
    }
    if mine == base || mine == theirs {
        return Some(theirs.to_string());
    }
    let base: Vec<char> = base.chars().collect();
    let (t, m) = (edit(&base, &theirs.chars().collect::<Vec<_>>()), edit(&base, &mine.chars().collect::<Vec<_>>()));
    let (first, second) = if t.0 <= m.0 { (t, m) } else { (m, t) };
    // Overlapping, or both at one point (which goes first is a guess): not ours to decide.
    if first.1 > second.0 || first.0 == second.0 {
        return None;
    }
    let mut out: Vec<char> = base[..first.0].to_vec();
    out.extend(&first.2);
    out.extend(&base[first.1..second.0]);
    out.extend(&second.2);
    out.extend(&base[second.1..]);
    Some(out.into_iter().collect())
}

/// A block both sides changed, with both kept when only its text changed and in different places.
fn merge_text(base: &Value, theirs: &Value, mine: &Value) -> Option<Value> {
    let form = shape(base);
    if shape(theirs) != form || shape(mine) != form {
        return None;
    }
    let (mut b, mut t, mut m) = (Vec::new(), Vec::new(), Vec::new());
    texts(base, &mut b);
    texts(theirs, &mut t);
    texts(mine, &mut m);
    let joined: Option<Vec<String>> = b.iter().zip(&t).zip(&m).map(|((b, t), m)| merge_one(b, t, m)).collect();
    let mut block = mine.clone();
    set_texts(&mut block, &mut joined?.into_iter());
    Some(block)
}

pub fn merge(base: &DocumentState, theirs: &DocumentState, mine: &DocumentState) -> Merged {
    let (base_blocks, their_blocks, my_blocks) = (table(&base.content), table(&theirs.content), table(&mine.content));
    let mut kept = Vec::new();
    // Start from the file's order, with the editor's edits laid over it.
    let mut result: Vec<Value> = Vec::new();
    let mut placed: FxHashSet<String> = FxHashSet::default();
    for block in &theirs.content {
        let Some(block_id) = id(block) else { result.push(block.clone()); continue };
        let before = base_blocks.get(block_id).map(|b| key(b));
        let theirs_changed = before.as_deref() != Some(key(block).as_str());
        match my_blocks.get(block_id) {
            Some(mine_block) => {
                let mine_changed = before.as_deref() != Some(key(mine_block).as_str());
                if mine_changed && theirs_changed && key(mine_block) != key(block) {
                    if let Some(joined) = base_blocks.get(block_id).and_then(|b| merge_text(b, block, mine_block)) {
                        result.push(joined);
                        placed.insert(block_id.to_string());
                        continue;
                    }
                    kept.push(block_id.to_string());
                }
                result.push(if mine_changed { (*mine_block).clone() } else { block.clone() });
            }
            None => {
                // The editor removed it: it stays gone, and is listed in `kept` if the file had changed it meanwhile.
                if base_blocks.contains_key(block_id) {
                    if theirs_changed {
                        kept.push(block_id.to_string());
                    }
                    continue;
                }
                result.push(block.clone());
            }
        }
        placed.insert(block_id.to_string());
    }
    // Blocks only the editor has: new ones, or ones the file removed that the editor changed.
    for (index, block) in mine.content.iter().enumerate() {
        let Some(block_id) = id(block) else { continue };
        if placed.contains(block_id) || their_blocks.contains_key(block_id) {
            continue;
        }
        let was_in_base = base_blocks.get(block_id).map(|b| key(b));
        if let Some(before) = &was_in_base {
            if *before == key(block) {
                continue; // the file removed it and the editor left it alone
            }
            kept.push(block_id.to_string());
        }
        // Place it after the block that precedes it in the editor.
        let after = mine.content[..index].iter().rev().filter_map(id).find(|p| result.iter().any(|r| id(r) == Some(*p)));
        let position = after.and_then(|a| result.iter().position(|r| id(r) == Some(a)).map(|p| p + 1)).unwrap_or(0);
        result.insert(position, block.clone());
    }
    let state = DocumentState {
        content: result,
        title: pick(&base.title, &theirs.title, &mine.title),
        publishing: merge_publishing(&base.publishing, &theirs.publishing, &mine.publishing),
        variables: merge_variables(&base.variables, &theirs.variables, &mine.variables),
    };
    Merged { state, kept_editor_blocks: kept }
}

#[cfg(test)]
mod tests {
    use super::merge_one;

    #[test]
    fn edits_to_different_parts_of_a_text_are_both_kept() {
        assert_eq!(merge_one("Para B.", "Para B CLISIDE.", "Para B. APPSIDE").as_deref(), Some("Para B CLISIDE. APPSIDE"));
        assert_eq!(merge_one("one two three", "ONE two three", "one two THREE").as_deref(), Some("ONE two THREE"));
        assert_eq!(merge_one("abc", "abc", "abcd").as_deref(), Some("abcd"));
        assert_eq!(merge_one("abc", "xbc", "xbc").as_deref(), Some("xbc"));
    }

    #[test]
    fn overlapping_edits_are_not_merged() {
        assert_eq!(merge_one("mine 1", "theirs", "mine 2"), None);
        assert_eq!(merge_one("ab", "aXb", "aYb"), None);
        assert_eq!(merge_one("abc", "aXc", "abYc").as_deref(), Some("aXYc"));
    }
}

//! Three-way merge of the editor's state with a change made to the file meanwhile, by top-level block:
//! `base` is what the editor last synced, `theirs` what the file holds now and `mine` what the editor
//! holds. A block only one side changed takes that side's version; one both changed keeps the editor's.

use rustc_hash::{FxHashMap, FxHashSet};

use serde_json::Value;
use underleaf_document::canonical::canonical_json;
use underleaf_document::DocumentState;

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
                    kept.push(block_id.to_string());
                }
                result.push(if mine_changed { (*mine_block).clone() } else { block.clone() });
            }
            None => {
                // The editor removed it: gone unless the file changed it meanwhile.
                if base_blocks.contains_key(block_id) && !theirs_changed {
                    continue;
                }
                if base_blocks.contains_key(block_id) {
                    kept.push(block_id.to_string());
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
        publishing: if mine.publishing != base.publishing { mine.publishing.clone() } else { theirs.publishing.clone() },
        variables: if canonical_json(&serde_json::to_value(&mine.variables).unwrap_or_default()) != canonical_json(&serde_json::to_value(&base.variables).unwrap_or_default()) { mine.variables.clone() } else { theirs.variables.clone() },
    };
    Merged { state, kept_editor_blocks: kept }
}

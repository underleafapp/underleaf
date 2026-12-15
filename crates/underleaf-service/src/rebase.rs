//! A write made against revision B while the file has moved on to C (the person
//! kept typing in the editor) is applied only when that is provably what the
//! writer meant, never by guessing (`rebase.ts`):
//!
//! 1. The batch runs on B, the document the writer saw: that result is what they asked for.
//! 2. What the writer changed (B to B') and what everyone else changed (B to C) must not touch
//!    the same top-level block, publishing setting, the title or the variables.
//! 3. The batch runs again on C, every block and setting it changed must come out identical to
//!    B', everything the others changed must be left as they left it, and the blocks both
//!    versions share must keep their order.

use std::collections::HashSet;

use serde_json::{Value, json};
use underleaf_document::DocumentState;
use underleaf_document::canonical::canonical_json;
use underleaf_document::operations::apply_all;

use crate::apply::{Expander, MARKDOWN_OPERATIONS, run_expander};
use crate::contracts::OperationRequest;

pub enum Rebased {
    Ok { kept_blocks: usize },
    Conflict { message: String, blocks: Vec<String>, settings: Vec<String> },
    /// The batch is wrong in itself: it fails on the revision it was written against too.
    Invalid { message: String },
}

/// Ordered key to canonical text, the way a JavaScript Map keeps it.
#[derive(Default)]
struct Table {
    keys: Vec<String>,
    values: std::collections::HashMap<String, String>,
}

impl Table {
    fn set(&mut self, key: String, value: String) {
        if self.values.insert(key.clone(), value).is_none() {
            self.keys.push(key);
        }
    }
    fn get(&self, key: &str) -> Option<&String> {
        self.values.get(key)
    }
}

fn id_of(node: &Value) -> Option<&str> {
    node.get("id").and_then(Value::as_str)
}

fn block_map(state: &DocumentState) -> Table {
    let mut table = Table::default();
    for node in &state.content {
        if let Some(id) = id_of(node) {
            table.set(id.to_string(), canonical_json(node));
        }
    }
    table
}

fn settings(state: &DocumentState) -> Table {
    let mut table = Table::default();
    for (key, value) in &state.publishing {
        table.set(format!("publishing.{key}"), canonical_json(value));
    }
    table.set("title".into(), canonical_json(&json!(state.title)));
    table.set("variables".into(), canonical_json(&json!(state.variables)));
    table
}

/// Every key in either table whose value differs (added, removed or changed), in first-seen order.
fn differing(a: &Table, b: &Table) -> Vec<String> {
    let mut seen = HashSet::new();
    a.keys.iter().chain(b.keys.iter()).filter(|k| seen.insert((*k).clone())).filter(|k| a.get(k) != b.get(k)).cloned().collect()
}

struct Footprint {
    blocks: Vec<String>,
    settings: Vec<String>,
}

fn footprint(from: &DocumentState, to: &DocumentState) -> Footprint {
    Footprint { blocks: differing(&block_map(from), &block_map(to)), settings: differing(&settings(from), &settings(to)) }
}

fn stage(state: &DocumentState, operations: &[OperationRequest], operation_id: &str, expand: Option<&Expander>) -> Result<DocumentState, String> {
    let wants_expansion = operations.iter().any(|o| MARKDOWN_OPERATIONS.contains(&o.name.as_str()));
    let raw: Vec<(String, serde_json::Map<String, Value>)>;
    let final_operations: Vec<(String, serde_json::Map<String, Value>)> = if let (Some(expand), true) = (expand, wants_expansion) {
        match run_expander(expand, state, operations, operation_id) {
            Ok(expanded) => expanded.operations.into_iter().map(|o| (o.name, o.args)).collect(),
            Err(failure) => return Err(failure.error),
        }
    } else {
        raw = operations.iter().map(|o| (o.name.clone(), o.args.clone())).collect();
        raw
    };
    apply_all(state, &final_operations).map_err(|e| e.error)
}

fn order(state: &DocumentState, keep: &HashSet<&String>) -> Vec<String> {
    state.content.iter().filter_map(id_of).map(String::from).filter(|id| keep.contains(id)).collect()
}

pub fn rebase_batch(base: &DocumentState, current: &DocumentState, operations: &[OperationRequest], operation_id: &str, expand: Option<&Expander>) -> Rebased {
    let conflict = |message: &str, blocks: Vec<String>, settings: Vec<String>| Rebased::Conflict { message: message.to_string(), blocks, settings };
    let intended = match stage(base, operations, operation_id, expand) {
        Ok(state) => state,
        Err(error) => {
            // It fits the current document but not the revision it names: written after a later read (or the
            // writer's own last write) with an old revision. Say which blocks changed since that revision.
            if stage(current, operations, operation_id, expand).is_ok() {
                let theirs = footprint(base, current);
                return conflict(
                    &format!("The batch fails on the revision it names ({error}) but fits the current document, so it was probably written after a later read; send it with the current revision."),
                    theirs.blocks.into_iter().collect(),
                    theirs.settings.into_iter().collect(),
                );
            }
            return Rebased::Invalid { message: error.to_string() };
        }
    };
    let mine = footprint(base, &intended);
    let theirs = footprint(base, current);
    let blocks: Vec<String> = mine.blocks.iter().filter(|id| theirs.blocks.contains(id)).cloned().collect();
    let keys: Vec<String> = mine.settings.iter().filter(|key| theirs.settings.contains(key)).cloned().collect();
    if !blocks.is_empty() || !keys.is_empty() {
        return conflict("Someone else changed the same blocks or settings since your revision.", blocks, keys);
    }

    let replayed = match stage(current, operations, operation_id, expand) {
        Ok(state) => state,
        Err(error) => return conflict(&format!("The batch no longer applies to the current document: {error}"), vec![], vec![]),
    };
    let (want, got, now) = (block_map(&intended), block_map(&replayed), block_map(current));
    let differs: Vec<String> = mine.blocks.iter().filter(|id| want.get(id) != got.get(id)).cloned().collect();
    let disturbed: Vec<String> = theirs.blocks.iter().filter(|id| now.get(id) != got.get(id)).cloned().collect();
    if !differs.is_empty() || !disturbed.is_empty() {
        return conflict("On the current document the batch would change different blocks than on your revision.", differs.into_iter().chain(disturbed).collect(), vec![]);
    }
    let (want_settings, got_settings, now_settings) = (settings(&intended), settings(&replayed), settings(current));
    let setting_differs: Vec<String> = mine.settings.iter().filter(|key| want_settings.get(key) != got_settings.get(key)).cloned().collect();
    let setting_disturbed: Vec<String> = theirs.settings.iter().filter(|key| now_settings.get(key) != got_settings.get(key)).cloned().collect();
    if !setting_differs.is_empty() || !setting_disturbed.is_empty() {
        return conflict("On the current document the batch would change settings differently than on your revision.", vec![], setting_differs.into_iter().chain(setting_disturbed).collect());
    }
    // A block both results share must sit in the same order in both.
    let shared: HashSet<&String> = want.keys.iter().filter(|id| got.get(id).is_some()).collect();
    if order(&intended, &shared) != order(&replayed, &shared) {
        return conflict("On the current document the batch would put blocks in a different order than on your revision.", vec![], vec![]);
    }
    Rebased::Ok { kept_blocks: theirs.blocks.len() + theirs.settings.len() }
}

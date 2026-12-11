//! Accept / Undo for an agent turn, as the web Agent panel does it
//! (`src/features/local-agent/turn-changes.ts`): the top-level blocks are kept
//! before the run and after its last write; Undo puts back only the blocks that
//! still look as the turn left them.

use rustc_hash::FxHashMap;
use serde_json::Value;

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    Added,
    Removed,
    Changed,
}

/// What one turn did to one top-level block.
#[derive(Clone, Debug, PartialEq)]
pub struct Change {
    pub id: String,
    pub kind: Kind,
    pub before: Option<Value>,
    pub after: Option<Value>,
    /// The block above it (after the turn for an added block, before it otherwise).
    pub prev: Option<String>,
    pub index: usize,
}

/// Whether the person has dealt with the turn yet.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Review {
    Pending,
    Accepted,
    Undone,
    PartlyUndone,
}

fn id_of(node: &Value) -> Option<&str> {
    node.get("id").and_then(Value::as_str)
}

/// The blocks that differ, matched by id. Blocks without an id are not tracked.
pub fn diff(before: &[Value], after: &[Value]) -> Vec<Change> {
    let old: FxHashMap<&str, &Value> = before.iter().filter_map(|n| Some((id_of(n)?, n))).collect();
    let mut out = Vec::new();
    for (index, node) in after.iter().enumerate() {
        let Some(id) = id_of(node) else { continue };
        let prev = index.checked_sub(1).and_then(|i| id_of(&after[i])).map(str::to_string);
        match old.get(id) {
            None => out.push(Change { id: id.into(), kind: Kind::Added, before: None, after: Some(node.clone()), prev, index }),
            Some(was) if *was != node => out.push(Change { id: id.into(), kind: Kind::Changed, before: Some((*was).clone()), after: Some(node.clone()), prev: None, index }),
            _ => {}
        }
    }
    let now: rustc_hash::FxHashSet<&str> = after.iter().filter_map(id_of).collect();
    for (index, node) in before.iter().enumerate() {
        let Some(id) = id_of(node).filter(|id| !now.contains(id)) else { continue };
        let prev = index.checked_sub(1).and_then(|i| id_of(&before[i])).map(str::to_string);
        out.push(Change { id: id.into(), kind: Kind::Removed, before: Some(node.clone()), after: None, prev, index });
    }
    out
}

/// Rolls the turn back on `blocks`. Returns (blocks put back, blocks left because they were edited since).
pub fn undo(blocks: &mut Vec<Value>, changes: &[Change]) -> (usize, usize) {
    let (mut reverted, mut kept) = (0, 0);
    let position = |blocks: &Vec<Value>, id: &str| blocks.iter().position(|n| id_of(n) == Some(id));
    for change in changes {
        let at = position(blocks, &change.id);
        match change.kind {
            Kind::Added => match at {
                None => {}
                Some(at) if Some(&blocks[at]) == change.after.as_ref() => {
                    blocks.remove(at);
                    reverted += 1;
                }
                Some(_) => kept += 1,
            },
            Kind::Changed => match (at, &change.before) {
                (Some(at), Some(before)) if Some(&blocks[at]) == change.after.as_ref() => {
                    blocks[at] = before.clone();
                    reverted += 1;
                }
                _ => kept += 1,
            },
            Kind::Removed => {
                let Some(before) = change.before.clone().filter(|_| at.is_none()) else { continue };
                let anchor = change.prev.as_deref().and_then(|p| position(blocks, p));
                let at = anchor.map(|a| a + 1).unwrap_or(change.index.min(blocks.len()));
                blocks.insert(at, before);
                reverted += 1;
            }
        }
    }
    (reverted, kept)
}

/// "3 blocks", "1 block".
pub fn block_count(count: usize) -> String {
    if count == 1 { "1 block".into() } else { format!("{count} blocks") }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn p(id: &str, text: &str) -> Value {
        json!({"type": "p", "id": id, "children": [{"text": text}]})
    }

    #[test]
    fn undoes_only_what_still_looks_as_the_turn_left_it() {
        let before = vec![p("a", "one"), p("b", "two"), p("c", "three")];
        let after = vec![p("a", "one!"), p("n", "new"), p("c", "three"), p("m", "more")];
        let changes = diff(&before, &after);
        assert_eq!(changes.iter().map(|c| (c.id.as_str(), c.kind.clone())).collect::<Vec<_>>(), vec![
            ("a", Kind::Changed),
            ("n", Kind::Added),
            ("m", Kind::Added),
            ("b", Kind::Removed),
        ]);
        // The person edited "m" after the turn.
        let mut now = vec![p("a", "one!"), p("n", "new"), p("c", "three"), p("m", "more, edited")];
        assert_eq!(undo(&mut now, &changes), (3, 1));
        assert_eq!(now, vec![p("a", "one"), p("b", "two"), p("c", "three"), p("m", "more, edited")]);
        assert_eq!(block_count(1), "1 block");
    }
}

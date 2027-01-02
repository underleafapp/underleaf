use rustc_hash::FxHashMap;
use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::state::{node_id, Variable};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockPatch {
    pub index: usize,
    pub node: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentDelta {
    #[serde(default)]
    pub reset: bool,
    pub order: Option<Vec<String>>,
    #[serde(default)]
    pub updated: Vec<BlockPatch>,
    pub title: Option<String>,
    pub publishing: Option<Map<String, Value>>,
    pub variables: Option<Vec<Variable>>,
}

/// Canonical `{title, content, publishing, variables}` object held in memory by Rust
/// so keystroke layout and autosave apply O(changed) deltas without cloning or re-parsing
/// unchanged blocks.
#[derive(Debug, Clone)]
pub struct DeltaDocument {
    pub initialized: bool,
    pub value: Value,
}

impl Default for DeltaDocument {
    fn default() -> Self {
        Self {
            initialized: false,
            value: json!({
                "title": "",
                "content": [],
                "publishing": {},
                "variables": [],
            }),
        }
    }
}

impl DeltaDocument {
    pub fn content(&self) -> &[Value] {
        self.value
            .get("content")
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    pub fn replace_from_value(&mut self, value: Value) {
        self.value = value;
        self.initialized = true;
    }

    /// Applies an incremental block delta in place; returns `Err("RESET_REQUIRED")` if state
    /// cannot be reconciled (such as uninitialized session or missing unchanged block ids).
    pub fn apply_delta(&mut self, delta: DocumentDelta) -> Result<(), &'static str> {
        if !self.initialized && !delta.reset {
            return Err("RESET_REQUIRED");
        }

        let Some(root) = self.value.as_object_mut() else {
            return Err("RESET_REQUIRED");
        };

        // A reset starts from nothing: whatever the delta leaves out is empty.
        let reset = delta.reset;
        let mut empty = Vec::new();
        let content = if reset {
            &mut empty
        } else if let Some(Value::Array(content)) = root.get_mut("content") {
            content
        } else {
            return Err("RESET_REQUIRED");
        };

        if let Some(order) = delta.order {
            let len = order.len();
            let mut next: Vec<Option<Value>> = vec![None; len];
            for patch in delta.updated {
                if patch.index >= len {
                    return Err("RESET_REQUIRED");
                }
                next[patch.index] = Some(patch.node);
            }

            // Resolve every unchanged slot before moving any nodes out of the live document.
            let mut by_id: FxHashMap<&str, usize> = content.iter().enumerate()
                .filter_map(|(index, node)| node_id(node).map(|id| (id, index)))
                .collect();
            let mut unchanged = Vec::new();
            for (i, slot) in next.iter().enumerate() {
                if slot.is_none() {
                    let Some(existing) = by_id.remove(order[i].as_str()) else {
                        return Err("RESET_REQUIRED");
                    };
                    unchanged.push((i, existing));
                }
            }
            for (i, existing) in unchanged {
                next[i] = Some(std::mem::take(&mut content[existing]));
            }

            *content = next.into_iter().map(|slot| slot.expect("all slots filled")).collect();
        } else {
            if delta.updated.iter().any(|patch| patch.index >= content.len()) {
                return Err("RESET_REQUIRED");
            }
            for patch in delta.updated {
                content[patch.index] = patch.node;
            }
        }

        if reset {
            root.insert("content".into(), Value::Array(empty));
            self.initialized = true;
        }
        if let Some(title) = delta.title.or_else(|| reset.then(String::new)) {
            root.insert("title".into(), Value::String(title));
        }
        if let Some(publishing) = delta.publishing.or_else(|| reset.then(Map::new)) {
            root.insert("publishing".into(), Value::Object(publishing));
        }
        if let Some(variables) = delta.variables.or_else(|| reset.then(Vec::new)) {
            root.insert("variables".into(), json!(variables));
        }

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn block(id: &str, text: &str) -> Value {
        json!({ "id": id, "type": "p", "children": [{ "text": text }] })
    }

    #[test]
    fn rejected_deltas_leave_the_live_document_intact() {
        let mut doc = DeltaDocument::default();
        doc.replace_from_value(json!({ "title": "Draft", "content": [block("a", "original")] }));
        let before = doc.value.clone();
        for delta in [
            json!({ "title": "Changed", "updated": [{ "index": 0, "node": block("a", "patched") }, { "index": 1, "node": block("b", "invalid") }] }),
            json!({ "title": "Changed", "order": ["a", "a"] }),
            json!({ "title": "Changed", "reset": true, "order": ["missing"] }),
        ] {
            assert_eq!(doc.apply_delta(serde_json::from_value(delta).unwrap()), Err("RESET_REQUIRED"));
            assert_eq!(doc.value, before);
        }
    }

    #[test]
    fn incremental_updates_match_full_order() {
        let mut doc = DeltaDocument::default();
        assert_eq!(
            doc.apply_delta(DocumentDelta {
                reset: false,
                order: None,
                updated: vec![],
                title: None,
                publishing: None,
                variables: None,
            }),
            Err("RESET_REQUIRED")
        );

        doc.apply_delta(DocumentDelta {
            reset: true,
            order: Some(vec!["a".into(), "b".into()]),
            updated: vec![
                BlockPatch { index: 0, node: block("a", "alpha") },
                BlockPatch { index: 1, node: block("b", "beta") },
            ],
            title: Some("Draft".into()),
            publishing: None,
            variables: None,
        })
        .unwrap();

        // Single block content edit without order array
        doc.apply_delta(DocumentDelta {
            reset: false,
            order: None,
            updated: vec![BlockPatch { index: 0, node: block("a", "alpha!") }],
            title: None,
            publishing: None,
            variables: None,
        })
        .unwrap();
        assert_eq!(doc.content(), &[block("a", "alpha!"), block("b", "beta")]);

        // Insertion shifts existing block without resending unchanged "b"
        doc.apply_delta(DocumentDelta {
            reset: false,
            order: Some(vec!["a".into(), "m".into(), "b".into()]),
            updated: vec![BlockPatch { index: 1, node: block("m", "mid") }],
            title: None,
            publishing: None,
            variables: None,
        })
        .unwrap();
        assert_eq!(doc.content(), &[block("a", "alpha!"), block("m", "mid"), block("b", "beta")]);
    }
}

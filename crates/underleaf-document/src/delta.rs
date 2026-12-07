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

    pub fn publishing_map(&self) -> Option<&Map<String, Value>> {
        self.value.get("publishing").and_then(Value::as_object)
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

        if delta.reset {
            root.insert("title".into(), Value::String(delta.title.unwrap_or_default()));
            root.insert("publishing".into(), Value::Object(delta.publishing.unwrap_or_default()));
            let vars = delta.variables.unwrap_or_default();
            root.insert(
                "variables".into(),
                serde_json::to_value(vars).unwrap_or_else(|_| Value::Array(vec![])),
            );
            root.insert("content".into(), Value::Array(vec![]));
            self.initialized = true;
        } else {
            if let Some(title) = delta.title {
                root.insert("title".into(), Value::String(title));
            }
            if let Some(publishing) = delta.publishing {
                root.insert("publishing".into(), Value::Object(publishing));
            }
            if let Some(variables) = delta.variables {
                root.insert(
                    "variables".into(),
                    serde_json::to_value(variables).unwrap_or_else(|_| Value::Array(vec![])),
                );
            }
        }

        let Some(Value::Array(content)) = root.get_mut("content") else {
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

            let mut by_id: FxHashMap<String, Value> =
                FxHashMap::with_capacity_and_hasher(content.len(), Default::default());
            for node in content.drain(..) {
                if let Some(id) = node_id(&node) {
                    by_id.insert(id.to_string(), node);
                }
            }

            for (i, slot) in next.iter_mut().enumerate() {
                if slot.is_none() {
                    let Some(existing) = by_id.remove(&order[i]) else {
                        return Err("RESET_REQUIRED");
                    };
                    *slot = Some(existing);
                }
            }

            *content = next.into_iter().map(|slot| slot.expect("all slots filled")).collect();
        } else {
            for patch in delta.updated {
                if patch.index >= content.len() {
                    return Err("RESET_REQUIRED");
                }
                content[patch.index] = patch.node;
            }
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

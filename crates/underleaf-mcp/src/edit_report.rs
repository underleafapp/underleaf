//! What a write did, in the Markdown the agent reads and writes: each top-level block it changed,
//! before and after, plus every setting that changed.

use serde_json::{json, Map, Value};
use underleaf_document::canonical::canonical_json;
use underleaf_document::UnderleafDocument;
use underleaf_markdown::expand::collect_element_ids;
use underleaf_markdown::codec::{serialize_blocks, SerializeOptions};
use underleaf_markdown::front_matter::{publishing_yaml, YAML_SETTINGS};

const MAX_BLOCKS: usize = 16;
const MAX_CHARS: usize = 8_000;

fn id_of(node: &Value) -> Option<&str> {
    node.get("id").and_then(Value::as_str)
}

fn markdown_of(node: &Value, ids: &[String]) -> String {
    serialize_blocks(std::slice::from_ref(node), &SerializeOptions { document_ids: ids.to_vec() }).iter().map(|b| b.markdown.as_str()).collect::<Vec<_>>().join("\n\n")
}

pub fn edit_report(before: &UnderleafDocument, after: &UnderleafDocument) -> Option<Value> {
    let was = |id: &str| before.content.iter().find(|n| id_of(n) == Some(id));
    let now = |id: &str| after.content.iter().find(|n| id_of(n) == Some(id));
    let mut changed: Vec<&str> = Vec::new();
    // Document order: blocks as they now stand, then the removed ones where they were.
    for node in &after.content {
        if let Some(id) = id_of(node) {
            if was(id).map(canonical_json) != Some(canonical_json(node)) {
                changed.push(id);
            }
        }
    }
    for node in &before.content {
        if let Some(id) = id_of(node) {
            if now(id).is_none() {
                changed.push(id);
            }
        }
    }
    let (ids_before, ids_after) = (collect_element_ids(&before.content).into_iter().collect::<Vec<_>>(), collect_element_ids(&after.content).into_iter().collect::<Vec<_>>());
    let mut blocks = Vec::new();
    let mut chars = 0usize;
    for id in &changed {
        if blocks.len() >= MAX_BLOCKS || chars >= MAX_CHARS {
            break;
        }
        let mut entry = Map::new();
        entry.insert("id".into(), (*id).into());
        let old = was(id);
        let cur = now(id);
        if let Some(node) = old {
            let markdown = markdown_of(node, &ids_before);
            chars += markdown.encode_utf16().count();
            entry.insert("before".into(), markdown.into());
        }
        if let Some(node) = cur {
            let markdown = markdown_of(node, &ids_after);
            let len = markdown.encode_utf16().count();
            if old.is_none() && len > 240 {
                let first_line = markdown.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
                let preview: String = first_line.chars().take(120).collect();
                chars += preview.encode_utf16().count();
                entry.insert("inserted".into(), true.into());
                if let Some(kind) = node.get("type").and_then(Value::as_str) {
                    entry.insert("type".into(), kind.into());
                }
                entry.insert("summary".into(), preview.into());
                entry.insert("chars".into(), json!(len));
            } else {
                chars += len;
                entry.insert("after".into(), markdown.into());
            }
        }
        blocks.push(Value::Object(entry));
    }
    let mut report = Map::new();
    report.insert("blocks".into(), Value::Array(blocks.clone()));
    let (a, b) = (&before.publishing, &after.publishing);
    let (ya, yb) = (publishing_yaml(a, false), publishing_yaml(b, false));
    if ya != yb {
        report.insert("frontMatter".into(), json!({ "before": ya, "after": yb }));
    }
    let mut settings = Map::new();
    let mut keys: Vec<&String> = a.keys().collect();
    for key in b.keys() {
        if !keys.contains(&key) {
            keys.push(key);
        }
    }
    for key in keys {
        if YAML_SETTINGS.contains(&key.as_str()) {
            continue;
        }
        let (x, y) = (a.get(key).cloned().unwrap_or(Value::Null), b.get(key).cloned().unwrap_or(Value::Null));
        if canonical_json(&x) != canonical_json(&y) {
            settings.insert(key.clone(), json!({ "before": x, "after": y }));
        }
    }
    if before.title != after.title {
        settings.insert("title".into(), json!({ "before": before.title, "after": after.title }));
    }
    if !settings.is_empty() {
        report.insert("settings".into(), Value::Object(settings));
    }
    if changed.len() > blocks.len() {
        report.insert("more".into(), format!("{} more changed blocks are not shown; read them with document_read if you need to check them.", changed.len() - blocks.len()).into());
    }
    let nonempty = !blocks.is_empty() || report.contains_key("settings") || report.contains_key("frontMatter");
    nonempty.then(|| Value::Object(report))
}

//! Comments for agents: list the open ones with the words they point at, then reply, resolve
//! or add. Editing the words themselves is an ordinary `underleaf_apply` call.

use serde_json::{json, Map, Value};
use underleaf_service::contracts::AgentError;
use underleaf_store::comment_anchor::{block_text, resolve, Anchor, AnchorState};
use underleaf_store::comments::{apply_change, now_iso, read_comments, update_comments, Author, Comment};

use crate::runtime::Runtime;

type Input = Map<String, Value>;

const CONTEXT_CHARS: usize = 600;

fn path_of(input: &Input) -> String {
    input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str).unwrap_or_default().to_string()
}

fn agent() -> Author {
    Author { name: "Agent".into(), kind: "agent".into() }
}

fn storage(e: underleaf_store::StoreError) -> AgentError {
    match e {
        underleaf_store::StoreError::InvalidInput(m) => AgentError::new("INVALID_INPUT", m),
        other => AgentError::new("STORAGE_UNAVAILABLE", other.to_string()),
    }
}

fn state_name(state: AnchorState) -> &'static str {
    match state {
        AnchorState::Exact => "exact",
        AnchorState::Moved => "moved",
        AnchorState::Edited => "edited",
        AnchorState::Lost => "lost",
    }
}

fn describe(comment: &Comment, content: &[Value]) -> Value {
    let found = resolve(content, &comment.anchor);
    let context: String = found.block_text.chars().take(CONTEXT_CHARS).collect();
    json!({
        "id": comment.id,
        "status": if comment.resolved { "resolved" } else { "open" },
        "author": comment.author,
        "body": comment.body,
        "createdAt": comment.created_at,
        "replies": comment.replies,
        "anchor": {
            "nodeId": found.anchor.block_id,
            "text": found.text,
            "state": state_name(found.state),
            "start": found.anchor.start,
            "end": found.anchor.end,
        },
        "blockText": context,
    })
}

/// `underleaf_read` `comments {target, status?}`.
pub fn list(rt: &Runtime, input: Input) -> Result<Value, AgentError> {
    let path = path_of(&input);
    let snapshot = rt.capture(&path)?;
    let file = rt.resolve(&path)?;
    let status = input.get("status").and_then(Value::as_str).unwrap_or("open");
    let all = read_comments(&file).comments;
    let open = all.iter().filter(|c| !c.resolved).count();
    let listed: Vec<Value> = all.iter().filter(|c| status == "all" || (status == "resolved") == c.resolved).map(|c| describe(c, &snapshot.document.content)).collect();
    Ok(json!({
        "target": input["target"],
        "revision": snapshot.revision,
        "open": open,
        "resolved": all.len() - open,
        "comments": listed,
        "next": "To act on a comment, change its anchor text with underleaf_apply (replaceText or replaceWithMarkdown on anchor.nodeId), then underleaf_comments reply {commentId, body: what you changed, resolve: true}. A state of edited means the words were rewritten; the comment covers the whole block.",
    }))
}

/// `underleaf_comments` `add`, `reply` and `reopen`.
pub fn change(rt: &Runtime, input: Input, action: &str) -> Result<Value, AgentError> {
    let path = path_of(&input);
    let snapshot = rt.capture(&path)?;
    let file = rt.resolve(&path)?;
    let content = &snapshot.document.content;
    let mut op = Map::new();
    op.insert("op".into(), action.into());
    for key in ["commentId", "body", "resolve"] {
        if let Some(v) = input.get(key) {
            op.insert(key.into(), v.clone());
        }
    }
    if action == "add" {
        let node = input.get("nodeId").and_then(Value::as_str).unwrap_or_default();
        let Some(text) = block_text(content, node) else {
            return Err(AgentError::new("INVALID_INPUT", format!("There is no block {node}. Use an id from document_read.")));
        };
        let quote = input.get("text").and_then(Value::as_str).unwrap_or_default();
        let anchor = if quote.is_empty() {
            Anchor { block_id: node.into(), start: 0, end: 0, quote: String::new() }
        } else {
            let units: Vec<u16> = text.encode_utf16().collect();
            let wanted: Vec<u16> = quote.encode_utf16().collect();
            let Some(at) = (0..=units.len().saturating_sub(wanted.len())).find(|&i| units[i..].starts_with(&wanted)) else {
                return Err(AgentError::new("INVALID_INPUT", "The text is not in that block. Quote it exactly as document_read shows it."));
            };
            Anchor { block_id: node.into(), start: at, end: at + wanted.len(), quote: quote.into() }
        };
        op.insert("anchor".into(), serde_json::to_value(anchor).unwrap_or_default());
    }
    let op = Value::Object(op);
    let now = now_iso();
    let (id, comments) = update_comments(&file, |file| {
        let id = apply_change(file, &op, &agent(), &now)?;
        // Keep the anchor where the words are now, so the thread follows an edit the agent just made.
        for comment in file.comments.iter_mut().filter(|c| Some(&c.id) == id.as_ref()) {
            let found = resolve(content, &comment.anchor);
            if found.state != AnchorState::Lost {
                comment.anchor = found.anchor;
            }
        }
        Ok(id)
    })
    .map_err(storage)?;
    let touched = comments.comments.iter().find(|c| Some(&c.id) == id.as_ref()).map(|c| describe(c, content));
    Ok(json!({ "target": input["target"], "ok": true, "comment": touched }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn runtime_with_document() -> (tempfile::TempDir, Runtime) {
        let dir = tempfile::tempdir().unwrap();
        let document = json!({
            "version": 2, "schemaRevision": 2, "id": "doc", "title": "T",
            "content": [{ "id": "a", "type": "p", "children": [{ "text": "The quick brown fox" }] }],
            "variables": [], "publishing": {}, "createdAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z"
        });
        std::fs::write(dir.path().join("T.underleaf"), serde_json::to_vec(&document).unwrap()).unwrap();
        let runtime = Runtime::new(dir.path());
        (dir, runtime)
    }

    fn input(value: Value) -> Input {
        value.as_object().cloned().unwrap()
    }

    #[test]
    fn an_agent_lists_replies_and_resolves() {
        let (_dir, rt) = runtime_with_document();
        let target = json!({ "kind": "local", "path": "T.underleaf" });
        let added = change(&rt, input(json!({ "target": target, "nodeId": "a", "text": "quick", "body": "Tighten" })), "add").unwrap();
        let id = added["comment"]["id"].as_str().unwrap().to_string();
        assert_eq!(added["comment"]["anchor"]["text"], "quick");
        assert!(change(&rt, input(json!({ "target": target, "nodeId": "a", "text": "slow", "body": "x" })), "add").is_err());
        let listed = list(&rt, input(json!({ "target": target }))).unwrap();
        assert_eq!(listed["open"], 1);
        assert!(listed["revision"].is_object() || listed["revision"].is_string());
        change(&rt, input(json!({ "target": target, "commentId": id, "body": "Cut two words", "resolve": true })), "reply").unwrap();
        assert_eq!(list(&rt, input(json!({ "target": target }))).unwrap()["comments"].as_array().unwrap().len(), 0);
        let all = list(&rt, input(json!({ "target": target, "status": "all" }))).unwrap();
        assert_eq!(all["comments"][0]["status"], "resolved");
        assert_eq!(all["comments"][0]["replies"][0]["author"]["kind"], "agent");
        change(&rt, input(json!({ "target": target, "commentId": id })), "reopen").unwrap();
        assert_eq!(list(&rt, input(json!({ "target": target }))).unwrap()["open"], 1);
    }
}

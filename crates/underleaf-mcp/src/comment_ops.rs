//! Comments for agents: a comment is a note on one block, a prompt left for the agent
//! ("tighten this"). The agent reads the open ones, edits the block with `underleaf_apply`,
//! then marks the comment done.

use serde_json::{json, Map, Value};
use underleaf_service::contracts::AgentError;
use underleaf_store::comments::{apply_change, block_text, now_iso, read_comments, update_comments};

use crate::runtime::Runtime;

type Input = Map<String, Value>;

fn path_of(input: &Input) -> String {
    input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str).unwrap_or_default().to_string()
}

/// `underleaf_read` `comments {target}`: the open comments, each with its block's id and text.
pub fn list(rt: &Runtime, input: Input) -> Result<Value, AgentError> {
    let path = path_of(&input);
    let snapshot = rt.capture(&path)?;
    let file = rt.resolve(&path)?;
    let open: Vec<Value> = read_comments(&file)
        .comments
        .iter()
        .filter(|c| !c.done)
        .map(|c| match block_text(&snapshot.document.content, &c.block_id) {
            Some(text) => json!({ "id": c.id, "nodeId": c.block_id, "comment": c.body, "blockText": text, "createdAt": c.created_at }),
            None => json!({ "id": c.id, "nodeId": c.block_id, "comment": c.body, "blockRemoved": true, "createdAt": c.created_at }),
        })
        .collect();
    Ok(json!({
        "target": input["target"],
        "revision": snapshot.revision,
        "comments": open,
        "next": "Do what each comment asks to its block with underleaf_apply, then underleaf_apply resolve_comment {target, commentId} for each one you handled. Leave a comment you cannot act on open and tell the person why.",
    }))
}

/// `underleaf_apply` `resolve_comment {target, commentId}`: marks one comment done.
pub fn resolve(rt: &Runtime, input: Input) -> Result<Value, AgentError> {
    let file = rt.resolve(&path_of(&input))?;
    let op = json!({ "op": "done", "commentId": input["commentId"] });
    update_comments(&file, |comments| apply_change(comments, &op, &now_iso()))
        .map_err(|e| match e {
            underleaf_store::StoreError::InvalidInput(m) => AgentError::new("INVALID_INPUT", m),
            other => AgentError::new("STORAGE_UNAVAILABLE", other.to_string()),
        })
        .map(|(id, _)| json!({ "target": input["target"], "ok": true, "resolved": id }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_agent_lists_the_open_comments_and_marks_them_done() {
        let dir = tempfile::tempdir().unwrap();
        let document = json!({
            "version": 2, "schemaRevision": 2, "id": "doc", "title": "T",
            "content": [{ "id": "a", "type": "p", "children": [{ "text": "The quick brown fox" }] }],
            "variables": [], "publishing": {}, "createdAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z"
        });
        let file = dir.path().join("T.underleaf");
        std::fs::write(&file, serde_json::to_vec(&document).unwrap()).unwrap();
        let (id, _) = update_comments(&file, |c| apply_change(c, &json!({ "op": "add", "blockId": "a", "body": "Tighten" }), "t")).unwrap();
        let rt = Runtime::new(dir.path());
        let target = json!({ "kind": "local", "path": "T.underleaf" });
        let listed = list(&rt, json!({ "target": target }).as_object().cloned().unwrap()).unwrap();
        assert_eq!(listed["comments"][0]["blockText"], "The quick brown fox");
        assert_eq!(listed["comments"][0]["comment"], "Tighten");
        resolve(&rt, json!({ "target": target, "commentId": id }).as_object().cloned().unwrap()).unwrap();
        assert_eq!(list(&rt, json!({ "target": target }).as_object().cloned().unwrap()).unwrap()["comments"].as_array().unwrap().len(), 0);
        assert!(resolve(&rt, json!({ "target": target, "commentId": "nope" }).as_object().cloned().unwrap()).is_err());
    }
}

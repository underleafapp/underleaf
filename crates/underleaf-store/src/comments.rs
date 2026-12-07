//! A document's comments. A comment is a note on one block: a prompt for the agent, or a reminder
//! for the writer ("tighten this", "cite a source"). There is no collaboration, so there are no
//! authors, replies or threads: a comment is open until it is done. They live beside the file as
//! `.<name>.comments.json`, travel with it (rename, duplicate, delete) and are packed into `.uleaf`
//! as `comments.json`. The page and the MCP server both change the file through `update_comments`,
//! which applies the change to what is on disk under the file's lock, so neither overwrites the other.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::io::{publish_under_lock, read_bounded, FileLock, WriteOptions};
use crate::{Result, StoreError};

pub const MAX_COMMENTS_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_COMMENTS: usize = 500;
pub const MAX_BODY_CHARS: usize = 5_000;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: String,
    /// The block (an element id) the comment is about.
    pub block_id: String,
    pub body: String,
    pub created_at: String,
    #[serde(default)]
    pub done: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommentFile {
    pub version: u32,
    pub comments: Vec<Comment>,
}

impl Default for CommentFile {
    fn default() -> Self {
        CommentFile { version: 1, comments: vec![] }
    }
}

pub fn comments_file(file: &Path) -> PathBuf {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    file.with_file_name(format!(".{name}.comments.json"))
}

fn parse(bytes: &[u8]) -> Option<CommentFile> {
    let mut parsed: CommentFile = serde_json::from_slice(bytes).ok()?;
    parsed.comments.truncate(MAX_COMMENTS);
    Some(parsed)
}

/// The comments, or none when there are none (or the file is unreadable).
pub fn read_comments(file: &Path) -> CommentFile {
    read_bounded(&comments_file(file), MAX_COMMENTS_BYTES).ok().and_then(|b| parse(&b)).unwrap_or_default()
}

fn write_locked(file: &Path, comments: &CommentFile) -> Result<()> {
    let target = comments_file(file);
    if comments.comments.is_empty() {
        let _ = fs::remove_file(&target);
        return Ok(());
    }
    publish_under_lock(&target, &pack_bytes(comments)?, &WriteOptions { overwrite: true, ..Default::default() })?;
    Ok(())
}

/// Replaces the comments (an import or a copy). An empty list leaves no file behind.
pub fn write_comments(file: &Path, comments: &CommentFile) -> Result<()> {
    let _lock = FileLock::acquire(&comments_file(file))?;
    write_locked(file, comments)
}

/// Runs `change` on what is on disk now, under the file's lock, and writes the result when it changed.
pub fn update_comments<T>(file: &Path, change: impl FnOnce(&mut CommentFile) -> Result<T>) -> Result<(T, CommentFile)> {
    let _lock = FileLock::acquire(&comments_file(file))?;
    let mut comments = read_comments(file);
    let before = comments.clone();
    let out = change(&mut comments)?;
    if comments != before {
        write_locked(file, &comments)?;
    }
    Ok((out, comments))
}

/// Validates bytes taken from a `.uleaf`.
pub fn parse_packed(bytes: &[u8]) -> Option<CommentFile> {
    if bytes.len() as u64 > MAX_COMMENTS_BYTES {
        return None;
    }
    parse(bytes).filter(|c| !c.comments.is_empty())
}

pub fn pack_bytes(comments: &CommentFile) -> Result<Vec<u8>> {
    let bytes = serde_json::to_vec(comments).map_err(|e| StoreError::InvalidInput(e.to_string()))?;
    if bytes.len() as u64 > MAX_COMMENTS_BYTES {
        return Err(StoreError::InvalidInput("The comments are too large.".into()));
    }
    Ok(bytes)
}

pub fn remove_comments(file: &Path) {
    let _ = fs::remove_file(comments_file(file));
}

fn invalid<T>(message: &str) -> Result<T> {
    Err(StoreError::InvalidInput(message.into()))
}

/// One change, as the page and the MCP server send it: `add {id?, blockId, body}`,
/// `edit {commentId, body}`, `done {commentId}`, `reopen {commentId}`, `delete {commentId}`.
/// `now` is an ISO time. Returns the id of the comment the change touched.
pub fn apply_change(file: &mut CommentFile, op: &Value, now: &str) -> Result<String> {
    let kind = op.get("op").and_then(Value::as_str).unwrap_or_default();
    let text = |key: &str| op.get(key).and_then(Value::as_str).unwrap_or_default();
    let body = || -> Result<String> {
        let body = text("body").trim().to_string();
        if body.is_empty() {
            return invalid("A comment needs some text.");
        }
        if body.chars().count() > MAX_BODY_CHARS {
            return invalid("That comment is too long.");
        }
        Ok(body)
    };
    if kind == "add" {
        if file.comments.len() >= MAX_COMMENTS {
            return invalid("This document has too many comments.");
        }
        let block_id = text("blockId");
        if block_id.is_empty() {
            return invalid("A comment belongs to a block.");
        }
        let id = Some(text("id")).filter(|i| !i.is_empty() && i.len() <= 64).map(String::from).unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        if file.comments.iter().any(|c| c.id == id) {
            return invalid("A comment with that id exists.");
        }
        file.comments.push(Comment { id: id.clone(), block_id: block_id.into(), body: body()?, created_at: now.into(), done: false });
        return Ok(id);
    }
    let id = text("commentId").to_string();
    if kind == "delete" {
        let before = file.comments.len();
        file.comments.retain(|c| c.id != id);
        return if file.comments.len() == before { invalid("There is no such comment.") } else { Ok(id) };
    }
    let Some(comment) = file.comments.iter_mut().find(|c| c.id == id) else { return invalid("There is no such comment.") };
    match kind {
        "edit" => comment.body = body()?,
        "done" => comment.done = true,
        "reopen" => comment.done = false,
        _ => return invalid("Unknown comment change."),
    }
    Ok(id)
}

/// Now, as the ISO time comments carry (milliseconds, as the page's dates have them).
pub fn now_iso() -> String {
    let now = time::OffsetDateTime::now_utc();
    let now = now.replace_nanosecond(now.nanosecond() / 1_000_000 * 1_000_000).unwrap_or(now);
    now.format(&time::format_description::well_known::Rfc3339).unwrap_or_default()
}

/// The page's view of the file: plain JSON.
pub fn to_json(file: &CommentFile) -> Value {
    serde_json::to_value(file).unwrap_or_else(|_| json!({ "version": 1, "comments": [] }))
}

/// The text of the element with this id (what the comment is about), or `None` when it is gone.
pub fn block_text(content: &[Value], id: &str) -> Option<String> {
    fn text(node: &Value, out: &mut String) {
        if let Some(t) = node.get("text").and_then(Value::as_str) {
            out.push_str(t);
        }
        for child in node.get("children").and_then(Value::as_array).into_iter().flatten() {
            text(child, out);
        }
    }
    fn find<'a>(nodes: &'a [Value], id: &str) -> Option<&'a Value> {
        nodes.iter().find_map(|n| if n.get("id").and_then(Value::as_str) == Some(id) { Some(n) } else { n.get("children").and_then(Value::as_array).and_then(|c| find(c, id)) })
    }
    let mut out = String::new();
    text(find(content, id)?, &mut out);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn add(body: &str) -> Value {
        json!({ "op": "add", "blockId": "a", "body": body })
    }

    #[test]
    fn a_comment_is_added_done_reopened_and_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("A.underleaf");
        assert!(read_comments(&file).comments.is_empty());
        let (id, _) = update_comments(&file, |c| apply_change(c, &add("Tighten this"), "t1")).unwrap();
        assert_eq!(read_comments(&file).comments[0].block_id, "a");
        update_comments(&file, |c| apply_change(c, &json!({ "op": "done", "commentId": id }), "t2")).unwrap();
        assert!(read_comments(&file).comments[0].done);
        update_comments(&file, |c| apply_change(c, &json!({ "op": "reopen", "commentId": id }), "t3")).unwrap();
        assert!(!read_comments(&file).comments[0].done);
        update_comments(&file, |c| apply_change(c, &json!({ "op": "delete", "commentId": id }), "t4")).unwrap();
        assert!(!comments_file(&file).exists());
    }

    #[test]
    fn refuses_empty_unknown_and_oversized() {
        let mut file = CommentFile::default();
        assert!(apply_change(&mut file, &add("  "), "t").is_err());
        assert!(apply_change(&mut file, &json!({ "op": "done", "commentId": "x" }), "t").is_err());
        assert!(apply_change(&mut file, &add(&"x".repeat(MAX_BODY_CHARS + 1)), "t").is_err());
        assert!(apply_change(&mut file, &json!({ "op": "add", "body": "x" }), "t").is_err());
        assert!(parse_packed(b"{\"version\":1,\"comments\":[]}").is_none());
    }

    #[test]
    fn reads_the_text_under_a_block() {
        let content = vec![json!({"id": "a", "type": "p", "children": [{"text": "Hello "}, {"text": "there", "bold": true}]})];
        assert_eq!(block_text(&content, "a").as_deref(), Some("Hello there"));
        assert_eq!(block_text(&content, "gone"), None);
    }
}

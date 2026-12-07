//! A document's comments. They live beside the file as `.<name>.comments.json`, travel with it
//! (rename, duplicate, delete) and are packed into `.uleaf` as `comments.json`. Anchors point at
//! a block and a character range (see `comment_anchor`), so a comment follows its words through
//! edits made anywhere. The page and the MCP server both change the file through
//! `update_comments`, which holds the file's lock and applies the change to what is on disk, so
//! neither overwrites the other.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::comment_anchor::Anchor;
use crate::io::{publish_under_lock, read_bounded, FileLock, WriteOptions};
use crate::{Result, StoreError};

pub const MAX_COMMENTS_BYTES: u64 = 8 * 1024 * 1024;
pub const MAX_COMMENTS: usize = 500;
pub const MAX_REPLIES: usize = 200;
pub const MAX_BODY_CHARS: usize = 10_000;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Author {
    pub name: String,
    /// `person` or `agent`.
    pub kind: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub id: String,
    pub author: Author,
    pub body: String,
    pub created_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: String,
    pub anchor: Anchor,
    pub author: Author,
    pub body: String,
    pub created_at: String,
    #[serde(default)]
    pub resolved: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_by: Option<Author>,
    #[serde(default)]
    pub replies: Vec<Reply>,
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

fn encode(comments: &CommentFile) -> Result<Vec<u8>> {
    let bytes = serde_json::to_vec(comments).map_err(|e| StoreError::InvalidInput(e.to_string()))?;
    if bytes.len() as u64 > MAX_COMMENTS_BYTES {
        return Err(StoreError::InvalidInput("The comments are too large.".into()));
    }
    Ok(bytes)
}

fn write_locked(file: &Path, comments: &CommentFile) -> Result<()> {
    let target = comments_file(file);
    if comments.comments.is_empty() {
        let _ = fs::remove_file(&target);
        return Ok(());
    }
    publish_under_lock(&target, &encode(comments)?, &WriteOptions { overwrite: true, ..Default::default() })?;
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
    encode(comments)
}

pub fn remove_comments(file: &Path) {
    let _ = fs::remove_file(comments_file(file));
}

fn invalid<T>(message: &str) -> Result<T> {
    Err(StoreError::InvalidInput(message.into()))
}

fn clean_body(value: Option<&Value>, required: bool) -> Result<String> {
    let body = value.and_then(Value::as_str).unwrap_or_default().trim().to_string();
    if body.is_empty() && required {
        return invalid("A comment needs some text.");
    }
    if body.chars().count() > MAX_BODY_CHARS {
        return invalid("That comment is too long.");
    }
    Ok(body)
}

fn find_mut<'a>(file: &'a mut CommentFile, id: &str) -> Result<&'a mut Comment> {
    file.comments.iter_mut().find(|c| c.id == id).ok_or_else(|| StoreError::InvalidInput(format!("There is no comment {id}.")))
}

fn author_of(op: &Value, fallback: &Author) -> Author {
    match op.get("author") {
        Some(a) => serde_json::from_value(a.clone()).unwrap_or_else(|_| fallback.clone()),
        None => fallback.clone(),
    }
}

/// One change to the comments, as the page and the MCP server send it:
/// `add {id?, anchor, body}`, `reply {commentId, body?, resolve?}`, `resolve {commentId}`,
/// `reopen {commentId}`, `edit {commentId, body}`, `delete {commentId}`, `anchors {updates: [{commentId, anchor}]}`.
/// `now` is an ISO time and `actor` who is acting (an `author` in the change wins).
/// Returns the id of the comment the change touched.
pub fn apply_change(file: &mut CommentFile, op: &Value, actor: &Author, now: &str) -> Result<Option<String>> {
    let kind = op.get("op").and_then(Value::as_str).unwrap_or_default();
    let comment_id = op.get("commentId").and_then(Value::as_str).unwrap_or_default().to_string();
    match kind {
        "add" => {
            if file.comments.len() >= MAX_COMMENTS {
                return invalid("This document has too many comments.");
            }
            let anchor: Anchor = serde_json::from_value(op.get("anchor").cloned().unwrap_or(Value::Null)).map_err(|_| StoreError::InvalidInput("The comment has no place in the document.".into()))?;
            let id = op.get("id").and_then(Value::as_str).filter(|i| !i.is_empty() && i.len() <= 64).map(String::from).unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
            if file.comments.iter().any(|c| c.id == id) {
                return invalid("A comment with that id exists.");
            }
            file.comments.push(Comment { id: id.clone(), anchor, author: author_of(op, actor), body: clean_body(op.get("body"), true)?, created_at: now.into(), resolved: false, resolved_at: None, resolved_by: None, replies: vec![] });
            Ok(Some(id))
        }
        "reply" => {
            let comment = find_mut(file, &comment_id)?;
            let resolve = op.get("resolve").and_then(Value::as_bool).unwrap_or(false);
            let body = clean_body(op.get("body"), !resolve)?;
            let author = author_of(op, actor);
            if !body.is_empty() {
                if comment.replies.len() >= MAX_REPLIES {
                    return invalid("This thread has too many replies.");
                }
                comment.replies.push(Reply { id: uuid::Uuid::new_v4().to_string(), author: author.clone(), body, created_at: now.into() });
            }
            if resolve {
                set_resolved(comment, true, &author, now);
            }
            Ok(Some(comment_id))
        }
        "resolve" | "reopen" => {
            let comment = find_mut(file, &comment_id)?;
            set_resolved(comment, kind == "resolve", &author_of(op, actor), now);
            Ok(Some(comment_id))
        }
        "edit" => {
            let comment = find_mut(file, &comment_id)?;
            comment.body = clean_body(op.get("body"), true)?;
            Ok(Some(comment_id))
        }
        "delete" => {
            let before = file.comments.len();
            file.comments.retain(|c| c.id != comment_id);
            if file.comments.len() == before {
                return invalid("There is no such comment.");
            }
            Ok(None)
        }
        "anchors" => {
            for update in op.get("updates").and_then(Value::as_array).into_iter().flatten() {
                let id = update.get("commentId").and_then(Value::as_str).unwrap_or_default();
                if let (Some(comment), Ok(anchor)) = (file.comments.iter_mut().find(|c| c.id == id), serde_json::from_value::<Anchor>(update.get("anchor").cloned().unwrap_or(Value::Null))) {
                    comment.anchor = anchor;
                }
            }
            Ok(None)
        }
        _ => invalid("Unknown comment change."),
    }
}

fn set_resolved(comment: &mut Comment, resolved: bool, author: &Author, now: &str) {
    comment.resolved = resolved;
    comment.resolved_at = resolved.then(|| now.to_string());
    comment.resolved_by = resolved.then(|| author.clone());
}

/// Now, as the ISO time comments carry.
pub fn now_iso() -> String {
    let now = time::OffsetDateTime::now_utc();
    // Milliseconds, as the page's dates have them.
    let now = now.replace_nanosecond(now.nanosecond() / 1_000_000 * 1_000_000).unwrap_or(now);
    now.format(&time::format_description::well_known::Rfc3339).unwrap_or_default()
}

/// The page's view of the file: plain JSON.
pub fn to_json(file: &CommentFile) -> Value {
    serde_json::to_value(file).unwrap_or_else(|_| json!({ "version": 1, "comments": [] }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn person() -> Author {
        Author { name: "Ayush".into(), kind: "person".into() }
    }

    fn add(body: &str) -> Value {
        json!({ "op": "add", "anchor": { "blockId": "a", "start": 0, "end": 3, "quote": "The" }, "body": body })
    }

    #[test]
    fn threads_resolve_reopen_and_persist() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("A.underleaf");
        assert!(read_comments(&file).comments.is_empty());
        let (id, _) = update_comments(&file, |c| apply_change(c, &add("Tighten this"), &person(), "t1")).unwrap();
        let id = id.unwrap();
        let agent = json!({ "name": "Agent", "kind": "agent" });
        let reply = json!({ "op": "reply", "commentId": id, "body": "Done", "resolve": true, "author": agent });
        let (_, after) = update_comments(&file, |c| apply_change(c, &reply, &person(), "t2")).unwrap();
        let thread = &after.comments[0];
        assert!(thread.resolved && thread.resolved_by.as_ref().unwrap().kind == "agent");
        assert_eq!(thread.replies.len(), 1);
        assert_eq!(read_comments(&file), after);
        update_comments(&file, |c| apply_change(c, &json!({ "op": "reopen", "commentId": id }), &person(), "t3")).unwrap();
        assert!(!read_comments(&file).comments[0].resolved);
        update_comments(&file, |c| apply_change(c, &json!({ "op": "delete", "commentId": id }), &person(), "t4")).unwrap();
        assert!(!comments_file(&file).exists());
    }

    #[test]
    fn refuses_empty_unknown_and_oversized() {
        let mut file = CommentFile::default();
        assert!(apply_change(&mut file, &add("  "), &person(), "t").is_err());
        assert!(apply_change(&mut file, &json!({ "op": "resolve", "commentId": "x" }), &person(), "t").is_err());
        assert!(apply_change(&mut file, &add(&"x".repeat(MAX_BODY_CHARS + 1)), &person(), "t").is_err());
        assert!(apply_change(&mut file, &json!({ "op": "nope" }), &person(), "t").is_err());
        assert!(parse_packed(b"{\"version\":1,\"comments\":[]}").is_none());
    }
}

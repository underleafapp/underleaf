//! Private local review notes. Never included in the document, exports or shared copies.
use crate::locations::config_dir;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use underleaf_service::{
    apply::OperationService,
    contracts::{Actor, Source},
    repository::{LocalRepository, Snapshot},
};
use underleaf_store::io::{FileLock, WriteOptions, publish_under_lock};
use uuid::Uuid;

fn location(path: &Path) -> Result<PathBuf, String> {
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    let key = Sha256::digest(path.as_os_str().as_encoded_bytes());
    Ok(config_dir().join("reviews").join(format!("{key:x}.json")))
}

fn load(file: &Path) -> Result<Value, String> {
    match std::fs::read(file) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({"threads":[],"groups":[]})),
        Err(e) => Err(e.to_string()),
    }
}

pub(crate) fn update(
    path: &Path,
    id: &str,
    edit: impl FnOnce(&mut Value) -> Result<(), String>,
) -> Result<(), String> {
    let file = location(path)?;
    let _lock = FileLock::acquire(&file).map_err(|e| e.to_string())?;
    let mut data = load(&file)?;
    if data["documentId"] != id {
        data = json!({"documentId":id,"threads":[],"groups":[]});
    }
    edit(&mut data)?;
    let bytes = serde_json::to_vec(&data).map_err(|e| e.to_string())?;
    if bytes.len() > 16_000_000 {
        return Err("Review storage is full. Resolve old reviews first.".into());
    }
    publish_under_lock(
        &file,
        &bytes,
        &WriteOptions {
            overwrite: true,
            ..Default::default()
        },
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn plain(node: &Value) -> String {
    if let Some(text) = node["text"].as_str() {
        return text.into();
    }
    node["children"]
        .as_array()
        .into_iter()
        .flatten()
        .map(plain)
        .collect()
}

/// A bounded view of the same saved revision used for optimistic writes.
/// Only an exact, unique match in one block can skip the verification read.
pub fn selection_context(snapshot: &Snapshot, selection: &Value) -> Value {
    let ids = selection["blockIds"].as_array().map(Vec::as_slice).unwrap_or_default();
    let quote = selection["text"].as_str().unwrap_or_default();
    let blocks = &snapshot.document.content;
    let Some(i) = blocks.iter().position(|block| ids.first() == block.get("id")) else {
        return json!({"verified":false});
    };
    let text = plain(&blocks[i]);
    let verified = ids.len() == 1 && selection["truncated"] == false && !quote.trim().is_empty()
        && text.find(quote).is_some() && text.find(quote) == text.rfind(quote);
    let context: Vec<_> = blocks[i.saturating_sub(1)..(i+2).min(blocks.len())].iter().map(|block| {
        let body = plain(block);
        json!({"id":block["id"], "type":block["type"], "text":body.chars().take(1200).collect::<String>(),
               "truncated":body.chars().nth(1200).is_some()})
    }).collect();
    json!({"verified":verified,"blocks":context})
}

fn anchored(snapshot: &Snapshot, thread: &Value) -> bool {
    let quote = thread["quote"].as_str().unwrap_or_default();
    snapshot.document.content.iter().any(|b| {
        b["id"] == thread["blockId"]
            && (quote.is_empty() || plain(b).match_indices(quote).take(2).count() == 1)
    })
}

fn field<'a>(input: &'a Value, key: &str) -> Result<&'a str, String> {
    input[key]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.len() <= 32000)
        .ok_or_else(|| format!("Missing or too long: {key}."))
}

pub(crate) fn apply(path: &Path, snapshot: &Snapshot, ops: Value) -> Result<(), String> {
    let repo = LocalRepository::new(path.parent().ok_or("Missing folder.")?);
    let result=OperationService::new(&repo).apply(&json!({"apiVersion":1,"target":{"kind":"local","path":path},
        "operationId":Uuid::new_v4().to_string(),"expectedRevision":{"fileDigest":snapshot.file_digest},
        "operations":ops}),&Actor::new(Source::Website));
    if result["ok"] != true {
        return Err(result["error"]["message"]
            .as_str()
            .unwrap_or("The edit failed.")
            .into());
    }
    Ok(())
}

pub fn command(path: &Path, input: &Value, agent: bool) -> Result<Value, String> {
    let action = field(input, "action")?;
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    let file = location(&path)?;
    // An idle tab checks only file metadata. Re-read the document and notes when
    // either file changes, including after an external write detaches a quote.
    let stamp = |p: &Path| {
        std::fs::metadata(p)
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|t| t.as_nanos().to_string())
    };
    let version = json!([stamp(&path), stamp(&file)]);
    if !agent && action == "comment_list" && input["version"] == version {
        return Ok(json!({"unchanged":true}));
    }
    if action == "comment_list" && !file.exists() {
        return Ok(json!({"threads":[],"groups":[],"version":version}));
    }
    let repo = LocalRepository::new(path.parent().ok_or("Missing folder.")?);
    let snapshot = repo
        .read(&path.to_string_lossy())
        .map_err(|e| e.message)?
        .ok_or("Missing document.")?;
    let id = &snapshot.document.id;
    if action == "comment_list" {
        let mut data = load(&file)?;
        if data["documentId"] != *id {
            return Ok(json!({"threads":[],"groups":[],"version":version}));
        }
        for thread in data["threads"].as_array_mut().ok_or("Invalid threads.")? {
            thread["detached"] = json!(!anchored(&snapshot, thread));
        }
        for group in data["groups"].as_array_mut().ok_or("Invalid reviews.")? {
            group
                .as_object_mut()
                .ok_or("Invalid group.")?
                .remove("steps");
        }
        if !agent {
            data["version"] = version;
        }
        return Ok(data);
    }
    if !agent && action == "review_originals" {
        let data = load(&file)?;
        return Ok(crate::review_changes::originals(&path, &snapshot, &data, &input["reviewId"]));
    }
    let mut result = json!({"ok":true});
    update(&path, id, |data| {
        if !agent && matches!(action, "review_accept" | "review_undo") {
            let kept = crate::review_changes::decide(&path, &snapshot, data, input)?;
            result["kept"] = json!(kept);
            return Ok(());
        }
        let threads = data["threads"].as_array_mut().ok_or("Invalid threads.")?;
        // The app's own assistant signs as Chipi; an agent in another app is just an agent.
        let author = match (agent, input["chipi"] == true) {
            (true, true) => "Chipi",
            (true, false) => "Agent",
            _ => "You",
        };
        match action {
            "comment_add" | "suggest_change" => {
                let thread_id = Uuid::new_v4().to_string();
                let mut thread = json!({"threadId":thread_id,"blockId":field(input,"blockId")?,
                    "quote":input["quote"].as_str().unwrap_or_default(),"resolved":false,
                    "messages":[{"author":author,"text":field(input,"text")?}]});
                if action == "suggest_change" {
                    field(input, "quote")?;
                    thread["replacement"] = json!(
                        input["replacement"]
                            .as_str()
                            .filter(|s| s.len() <= 32000)
                            .ok_or("Missing replacement.")?
                    );
                }
                if !anchored(&snapshot, &thread) {
                    return Err("Select a unique passage in one existing block.".into());
                }
                result["threadId"] = json!(thread_id);
                threads.push(thread);
            }
            "comment_reply" | "comment_resolve" | "accept_suggestion" | "reject_suggestion" => {
                let thread = threads
                    .iter_mut()
                    .find(|t| t["threadId"] == input["threadId"])
                    .ok_or("Unknown thread.")?;
                if thread["resolved"] == true {
                    return Err("This thread is already resolved.".into());
                }
                if action == "comment_reply" {
                    thread["messages"]
                        .as_array_mut()
                        .ok_or("Invalid thread.")?
                        .push(json!({"author":author,"text":field(input,"text")?}));
                } else {
                    if action == "accept_suggestion" {
                        if agent
                            || !thread["replacement"].is_string()
                            || !anchored(&snapshot, thread)
                        {
                            return Err("The passage changed. Review it again.".into());
                        }
                        apply(
                            &path,
                            &snapshot,
                            json!([{"name":"replaceText","args":{"nodeId":thread["blockId"],"find":thread["quote"],"replace":thread["replacement"]}}]),
                        )?;
                    }
                    thread["resolved"] = json!(true);
                    thread["resolution"] = json!(action);
                }
            }
            _ => return Err("Unknown review action.".into()),
        }
        Ok(())
    })?;
    Ok(result)
}

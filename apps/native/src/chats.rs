//! The Agent tab's saved conversations, in the file main's Agent panel keeps beside the
//! document (`.<name>.chats.json`, `src/features/local-agent/chat-history.ts`): either app
//! reopens the other's chats. A chat is its turns; each turn is the request, what the agent
//! said and did (`items`), how it ended, and the blocks it changed for Accept / Undo.

use std::path::Path;

use serde_json::{Map, Value, json};
use underleaf_agents::Agent;

use crate::agent::Entry;
use crate::turn::{Change, Kind, Review};

pub const MAX_SAVED_CHATS: usize = 50;
pub const MAX_SAVED_TURNS: usize = 200;
const TITLE_MAX: usize = 48;

/// One turn as the panel keeps it, beside its entries.
#[derive(Clone, Debug)]
pub struct TurnInfo {
    pub id: String,
    pub agent: Agent,
    pub started: u64,
    pub ended: Option<u64>,
    pub changes: Vec<Change>,
    pub review: Review,
}

/// A saved chat in the list: enough to show it.
#[derive(Clone, Debug)]
pub struct Summary {
    pub id: String,
    pub title: String,
    pub agent: Agent,
    pub updated: u64,
}

pub fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// The chat's name: the first request, on one line, cut at a word (main's `chatTitle`).
pub fn title(prompt: &str) -> String {
    let line = prompt.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= TITLE_MAX {
        return if line.is_empty() { "New chat".into() } else { line };
    }
    let cut: String = line.chars().take(TITLE_MAX).collect();
    let kept = match cut.rfind(' ') {
        Some(space) if cut[..space].chars().count() > TITLE_MAX / 2 => cut[..space].to_string(),
        _ => cut,
    };
    format!("{}…", kept.trim_end_matches([' ', ',', '.', ';', ':']))
}

fn kind_name(kind: &Kind) -> &'static str {
    match kind {
        Kind::Added => "added",
        Kind::Removed => "removed",
        Kind::Changed => "changed",
    }
}

fn review_name(review: Review) -> &'static str {
    match review {
        Review::Pending => "pending",
        Review::Accepted => "accepted",
        Review::Undone => "undone",
        Review::PartlyUndone => "partly-undone",
    }
}

/// The conversation as main's turns.
pub fn to_turns(entries: &[Entry], infos: &[TurnInfo]) -> Vec<Value> {
    let mut turns: Vec<Map<String, Value>> = Vec::new();
    let mut index = 0usize;
    for entry in entries {
        match entry {
            Entry::You(prompt) => {
                let Some(info) = infos.get(index) else { break };
                index += 1;
                let mut turn = Map::new();
                turn.insert("id".into(), json!(info.id));
                turn.insert("agent".into(), json!(info.agent.id()));
                turn.insert("prompt".into(), json!(prompt));
                turn.insert("status".into(), json!(if info.ended.is_some() { "done" } else { "cancelled" }));
                turn.insert("items".into(), json!([]));
                turn.insert("startedAt".into(), json!(info.started));
                if let Some(ended) = info.ended {
                    turn.insert("endedAt".into(), json!(ended));
                }
                if !info.changes.is_empty() {
                    let changes: Vec<Value> = info
                        .changes
                        .iter()
                        .map(|c| {
                            let mut change = json!({ "id": c.id, "kind": kind_name(&c.kind), "index": c.index });
                            if let Some(before) = &c.before {
                                change["before"] = before.clone();
                            }
                            if let Some(after) = &c.after {
                                change["after"] = after.clone();
                            }
                            if let Some(prev) = &c.prev {
                                change["prev"] = json!(prev);
                            }
                            change
                        })
                        .collect();
                    turn.insert("changes".into(), Value::Array(changes));
                    turn.insert("review".into(), json!(review_name(info.review)));
                }
                turns.push(turn);
            }
            Entry::Text(text) => {
                if let Some(items) = turns.last_mut().and_then(|t| t.get_mut("items")).and_then(Value::as_array_mut) {
                    match items.last_mut() {
                        Some(last) if last["kind"] == "text" => {
                            let joined = format!("{}{}", last["text"].as_str().unwrap_or_default(), text);
                            last["text"] = json!(joined);
                        }
                        _ => items.push(json!({ "kind": "text", "text": text })),
                    }
                }
            }
            Entry::Tool { id, name, action, ok, .. } => {
                if let Some(items) = turns.last_mut().and_then(|t| t.get_mut("items")).and_then(Value::as_array_mut) {
                    let mut step = json!({ "id": id, "name": name, "status": if *ok == Some(true) { "done" } else { "failed" } });
                    if let Some(action) = action {
                        step["action"] = json!(action);
                    }
                    items.push(json!({ "kind": "step", "step": step }));
                }
            }
            Entry::Error(error) => {
                if let Some(turn) = turns.last_mut() {
                    if error == "Stopped." {
                        turn.insert("status".into(), json!("cancelled"));
                    } else {
                        turn.insert("status".into(), json!("failed"));
                        turn.insert("error".into(), json!(error));
                    }
                }
            }
            Entry::Changes(_) | Entry::Approval { .. } => {}
        }
    }
    let skip = turns.len().saturating_sub(MAX_SAVED_TURNS);
    turns.into_iter().skip(skip).map(Value::Object).collect()
}

fn parse_change(raw: &Value) -> Option<Change> {
    let kind = match raw.get("kind")?.as_str()? {
        "added" => Kind::Added,
        "removed" => Kind::Removed,
        "changed" => Kind::Changed,
        _ => return None,
    };
    let node = |key: &str| raw.get(key).filter(|v| v.is_object()).cloned();
    let (before, after) = (node("before"), node("after"));
    if (kind != Kind::Added && before.is_none()) || (kind != Kind::Removed && after.is_none()) {
        return None;
    }
    Some(Change {
        id: raw.get("id")?.as_str()?.to_string(),
        kind,
        before,
        after,
        prev: raw.get("prev").and_then(Value::as_str).map(str::to_string),
        index: raw.get("index")?.as_u64()? as usize,
    })
}

/// A saved chat's turns back as the panel's entries and turn records.
pub fn from_turns(turns: &[Value]) -> (Vec<Entry>, Vec<TurnInfo>) {
    let mut entries = Vec::new();
    let mut infos = Vec::new();
    for turn in turns {
        let (Some(id), Some(prompt), Some(agent)) = (
            turn.get("id").and_then(Value::as_str),
            turn.get("prompt").and_then(Value::as_str),
            turn.get("agent").and_then(Value::as_str).and_then(Agent::parse),
        ) else {
            continue;
        };
        entries.push(Entry::You(prompt.to_string()));
        for item in turn.get("items").and_then(Value::as_array).into_iter().flatten() {
            match item.get("kind").and_then(Value::as_str) {
                Some("text") => entries.push(Entry::Text(item["text"].as_str().unwrap_or_default().to_string())),
                Some("step") => {
                    let step = &item["step"];
                    let name = step["name"].as_str().unwrap_or_default().to_string();
                    let action = step.get("action").and_then(Value::as_str).map(str::to_string);
                    entries.push(Entry::tool(step["id"].as_str().unwrap_or_default().to_string(), name, action, Some(step["status"] == "done")));
                }
                _ => {}
            }
        }
        match turn.get("status").and_then(Value::as_str) {
            Some("failed") => entries.push(Entry::Error(turn.get("error").and_then(Value::as_str).unwrap_or("The agent stopped with an error.").to_string())),
            Some("cancelled") | Some("running") => entries.push(Entry::Error("Stopped.".into())),
            _ => {}
        }
        let changes: Vec<Change> = turn.get("changes").and_then(Value::as_array).into_iter().flatten().filter_map(parse_change).collect();
        let review = match turn.get("review").and_then(Value::as_str) {
            Some("accepted") => Review::Accepted,
            Some("undone") => Review::Undone,
            Some("partly-undone") => Review::PartlyUndone,
            _ => Review::Pending,
        };
        if !changes.is_empty() {
            entries.push(Entry::Changes(infos.len()));
        }
        infos.push(TurnInfo {
            id: id.to_string(),
            agent,
            started: turn.get("startedAt").and_then(Value::as_u64).unwrap_or(0),
            ended: turn.get("endedAt").and_then(Value::as_u64),
            changes,
            review,
        });
    }
    (entries, infos)
}

/// The chats saved for a document, newest first.
pub fn load(file: &Path) -> Vec<Value> {
    let mut chats: Vec<Value> = underleaf_store::chats::read_chats(file)
        .and_then(|v| v.get("chats").and_then(Value::as_array).cloned())
        .unwrap_or_default()
        .into_iter()
        .filter(|c| c.get("id").and_then(Value::as_str).is_some() && c.get("turns").and_then(Value::as_array).is_some_and(|t| !t.is_empty()))
        .collect();
    chats.sort_by_key(|c| std::cmp::Reverse(updated(c)));
    chats.truncate(MAX_SAVED_CHATS);
    chats
}

fn updated(chat: &Value) -> u64 {
    chat.get("updatedAt").and_then(Value::as_u64).unwrap_or(0)
}

pub fn summaries(chats: &[Value]) -> Vec<Summary> {
    chats
        .iter()
        .filter_map(|c| {
            let turns = c.get("turns")?.as_array()?;
            let agent = c.get("agent").and_then(Value::as_str).and_then(Agent::parse)?;
            let fallback = turns.first().and_then(|t| t.get("prompt")).and_then(Value::as_str).map(title).unwrap_or_else(|| "New chat".into());
            Some(Summary {
                id: c.get("id")?.as_str()?.to_string(),
                title: c.get("title").and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty()).map(str::to_string).unwrap_or(fallback),
                agent,
                updated: updated(c),
            })
        })
        .collect()
}

/// Puts `chat` in the file in place of the saved one with its id (or adds it), or removes
/// the chat with `remove`'s id.
pub fn save(file: &Path, chat: Option<Value>, remove: Option<&str>) -> Result<(), String> {
    let mut chats = load(file);
    if let Some(chat) = &chat {
        let id = chat["id"].as_str().unwrap_or_default();
        chats.retain(|c| c["id"].as_str() != Some(id));
    }
    if let Some(remove) = remove {
        chats.retain(|c| c["id"].as_str() != Some(remove));
    }
    chats.extend(chat);
    chats.sort_by_key(|c| std::cmp::Reverse(updated(c)));
    chats.truncate(MAX_SAVED_CHATS);
    underleaf_store::chats::write_chats(file, &json!({ "version": 1, "chats": chats })).map_err(|e| e.to_string())
}

/// An earlier conversation as plain text for an agent that cannot pick its own thread back
/// up (main's `replayContext`): what was asked and what it answered, newest turns last.
pub fn replay(turns: &[Value]) -> String {
    const TURNS: usize = 12;
    const REPLY_MAX: usize = 1000;
    const MAX: usize = 8000;
    let clip = |text: &str, max: usize| if text.chars().count() > max { format!("{}…", text.chars().take(max).collect::<String>()) } else { text.to_string() };
    let mut pairs: Vec<String> = turns[turns.len().saturating_sub(TURNS)..]
        .iter()
        .map(|turn| {
            let reply: String = turn["items"].as_array().into_iter().flatten().filter(|i| i["kind"] == "text").filter_map(|i| i["text"].as_str()).collect::<Vec<_>>().join("\n");
            let reply = reply.trim();
            let name = turn["agent"].as_str().and_then(Agent::parse).map_or("Agent", Agent::name);
            let prompt: String = turn["prompt"].as_str().unwrap_or_default().chars().take(1000).collect();
            format!("Request: {prompt}\n\n{name}: {}", if reply.is_empty() { "(made changes to the document)".to_string() } else { clip(reply, REPLY_MAX) })
        })
        .collect();
    while pairs.len() > 1 && pairs.join("\n\n").len() > MAX {
        pairs.remove(0);
    }
    if pairs.is_empty() {
        return String::new();
    }
    format!("This continues an earlier conversation about this document. What was said so far:\n\n{}\n\nThe document may have changed since; read it again before editing.\n\nNew request: ", pairs.join("\n\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_cut_at_a_word() {
        assert_eq!(title("  Tighten   the intro "), "Tighten the intro");
        assert_eq!(title(""), "New chat");
        let long = title("Rewrite the second section so that it reads more clearly for a general audience please");
        assert!(long.ends_with('…') && long.chars().count() <= TITLE_MAX + 1, "{long}");
    }

    #[test]
    fn turns_round_trip_through_main_shape() {
        let entries = vec![
            Entry::You("Tighten the intro".into()),
            Entry::tool("t1".into(), "mcp__underleaf__underleaf_read".into(), None, Some(true)),
            Entry::Text("Done, ".into()),
            Entry::Text("see above.".into()),
            Entry::Changes(0),
            Entry::You("And the end".into()),
            Entry::Error("Stopped.".into()),
        ];
        let change = Change { id: "b1".into(), kind: Kind::Changed, before: Some(json!({"id": "b1"})), after: Some(json!({"id": "b1", "x": 1})), prev: None, index: 0 };
        let infos = vec![
            TurnInfo { id: "1".into(), agent: Agent::Claude, started: 5, ended: Some(9), changes: vec![change], review: Review::Accepted },
            TurnInfo { id: "2".into(), agent: Agent::Claude, started: 10, ended: Some(11), changes: vec![], review: Review::Pending },
        ];
        let turns = to_turns(&entries, &infos);
        assert_eq!(turns.len(), 2);
        assert_eq!(turns[0]["items"][1]["text"], "Done, see above.");
        assert_eq!(turns[0]["review"], "accepted");
        assert_eq!(turns[1]["status"], "cancelled");
        let (back, infos) = from_turns(&turns);
        assert_eq!(back.len(), 6);
        assert_eq!(back[1], Entry::tool("t1".into(), "mcp__underleaf__underleaf_read".into(), None, Some(true)));
        assert_eq!(infos[0].review, Review::Accepted);
        assert_eq!(infos[0].changes.len(), 1);
    }
}

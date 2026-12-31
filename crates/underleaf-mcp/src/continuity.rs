use crate::{Runtime, editor_lasting::Kept};
use serde_json::{Map, Value, json};
use std::sync::LazyLock;
use underleaf_service::contracts::AgentError;

static STARTERS: LazyLock<Vec<Value>> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../underleaf-editor/assets/local-templates.json"
    ))
    .expect("valid built-in document starters")
});

pub fn starter_ids() -> Vec<&'static str> {
    STARTERS.iter().filter_map(|s| s["id"].as_str()).collect()
}

pub fn starter(id: &str) -> Result<&'static Value, AgentError> {
    STARTERS
        .iter()
        .find(|s| s["id"] == id)
        .ok_or_else(|| AgentError::new("INVALID_INPUT", "Choose a starter from template_list with source=bundled."))
}

pub fn starters(input: Map<String, Value>) -> Result<Value, AgentError> {
    if let Some(id) = input.get("starter").and_then(Value::as_str) {
        return starter(id).cloned();
    }
    let query = input
        .get("query")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_lowercase();
    let mut list = STARTERS
        .iter()
        .map(|s| {
            let mut summary = s.clone();
            if let Some(obj) = summary.as_object_mut() {
                obj.remove("markdown");
            }
            summary
        })
        .collect::<Vec<_>>();
    list.sort_by_cached_key(|s| {
        let description = format!("{} {}", s["name"], s["description"]).to_lowercase();
        let score = query
            .split_whitespace()
            .filter(|term| term.len() > 2 && description.contains(term))
            .count();
        std::cmp::Reverse(score)
    });
    Ok(json!({"starters":list}))
}

pub fn recent(rt: &Runtime, input: Map<String, Value>) -> Result<Value, AgentError> {
    let query = input.get("query").and_then(Value::as_str).unwrap_or_default().to_lowercase();
    let kept = Kept::load();
    let mut candidates = kept.recent_documents();
    candidates.sort_by_key(|path| std::cmp::Reverse(kept.documents[path]));
    let docs=candidates.iter().filter_map(|path|{
        let resolved=rt.resolve(path).ok()?;
        if rt.only.as_ref().is_some_and(|only|only!=&resolved){return None;}
        let snapshot=rt.capture(path).ok()?;
        if !snapshot.document.title.to_lowercase().contains(&query) { return None; }
        Some(json!({"title":snapshot.document.title,"target":{"kind":"local","path":path},"openedAtUnix":kept.documents[path]}))
    }).take(input["limit"].as_u64().unwrap_or(10) as usize).collect::<Vec<_>>();
    Ok(json!({"documents":docs}))
}

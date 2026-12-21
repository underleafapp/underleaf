//! Undo a group backwards against the current file. Each pair is the exact
//! before/after of one committed write, including any intervening human edits.
use crate::review;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};
use underleaf_document::DocumentState;
use underleaf_service::repository::{LocalRepository, Snapshot};

pub fn record(
    path: &Path,
    id: &str,
    group_id: &str,
    op: &str,
    pair: (&str, &str),
    label: &str,
    summary: &Value,
) -> Result<(), String> {
    review::update(path, id, |data| {
        let groups = data["groups"].as_array_mut().ok_or("Invalid groups.")?;
        if groups.iter().any(|g| {
            g["steps"]
                .as_array()
                .is_some_and(|s| s.iter().any(|v| v["operationId"] == op))
        }) {
            return Ok(());
        }
        let at = groups.iter().position(|g| g["reviewId"] == group_id);
        let mut group = match at {
            Some(i) => groups.remove(i),
            None => json!({"reviewId":group_id,"label":label,"steps":[],"changes":[]}),
        };
        group["steps"]
            .as_array_mut()
            .ok_or("Invalid review.")?
            .push(json!({"operationId":op,"before":pair.0,"after":pair.1}));
        group["commits"] = json!(group["steps"].as_array().map(Vec::len));
        group["latest"] = json!(
            summary["blocks"]
                .as_array()
                .into_iter()
                .flatten()
                .take(32)
                .map(|b| &b["id"])
                .collect::<Vec<_>>()
        );
        let changes = group["changes"].as_array_mut().ok_or("Invalid changes.")?;
        for block in summary["blocks"].as_array().into_iter().flatten() {
            let excerpt = |k: &str| {
                block[k]
                    .as_str()
                    .map(|s| s.chars().take(250).collect::<String>())
            };
            if changes.len() < 32 {
                changes.push(
                    json!({"id":block["id"],"before":excerpt("before"),"after":excerpt("after")}),
                );
            } else {
                group["truncated"] = json!(true);
                break;
            }
        }
        if summary.get("more").is_some() {
            group["truncated"] = json!(true);
        }
        if summary.get("settings").is_some() || summary.get("frontMatter").is_some() {
            group["settings"] = json!(true);
        }
        groups.insert(0, group);
        groups.truncate(50);
        Ok(())
    })
}

fn blocks(state: &DocumentState) -> HashMap<&str, &Value> {
    state
        .content
        .iter()
        .filter_map(|b| Some((b["id"].as_str()?, b)))
        .collect()
}

fn reverse(
    current: &mut DocumentState,
    before: &DocumentState,
    after: &DocumentState,
    only: Option<&str>,
    decided: &Value,
    index: usize,
) -> usize {
    let include = |id: &str| {
        only.is_none_or(|wanted| wanted == id) && decided[id].as_u64().unwrap_or(0) <= index as u64
    };
    if only.is_none() && decided.is_null() && current == after {
        *current = before.clone();
        return 0;
    }
    let mut kept = 0;
    let old = blocks(before);
    let new = blocks(after);
    let mut retained = Vec::new();
    for mut node in current.content.drain(..) {
        let id = node["id"].as_str().unwrap_or_default();
        let (a, b) = (old.get(id), new.get(id));
        if include(id) && a != b && b.is_some() {
            if b.copied() != Some(&node) {
                kept += 1;
            } else if let Some(was) = a {
                node = (**was).clone();
            } else {
                continue;
            }
        }
        retained.push(node);
    }
    let mut present: HashSet<String> = retained
        .iter()
        .filter_map(|b| b["id"].as_str().map(String::from))
        .collect();
    let mut prev = None;
    for node in &before.content {
        let id = node["id"].as_str().unwrap_or_default();
        if include(id) && !new.contains_key(id) {
            if present.insert(id.into()) {
                let at = prev
                    .and_then(|p: &str| retained.iter().position(|b| b["id"] == p))
                    .map_or(0, |i| i + 1);
                retained.insert(at, node.clone());
            } else {
                kept += 1;
            }
        } else if include(id) && !present.contains(id) && old[id] != new[id] {
            kept += 1;
        }
        if present.contains(id) {
            prev = Some(id);
        }
    }
    if only.is_some() {
        current.content = retained;
        return kept;
    }
    let common = |s: &DocumentState| {
        s.content
            .iter()
            .filter_map(|b| b["id"].as_str())
            .filter(|id| old.contains_key(id) && new.contains_key(id))
            .map(String::from)
            .collect::<Vec<_>>()
    };
    if common(before) != common(after) {
        kept += 1;
    }
    current.content = retained;
    macro_rules! restore {
        ($field:ident) => {
            if before.$field != after.$field {
                if current.$field == after.$field {
                    current.$field = before.$field.clone();
                } else {
                    kept += 1;
                }
            }
        };
    }
    let keys: HashSet<_> = before
        .publishing
        .keys()
        .chain(after.publishing.keys())
        .collect();
    for key in keys {
        let (a, b) = (before.publishing.get(key), after.publishing.get(key));
        if a == b {
            continue;
        }
        if current.publishing.get(key) != b {
            kept += 1;
            continue;
        }
        match a {
            Some(value) => {
                current.publishing.insert(key.clone(), value.clone());
            }
            None => {
                current.publishing.remove(key);
            }
        }
    }
    restore!(variables);
    restore!(title);
    kept
}

pub fn decide(
    path: &Path,
    snapshot: &Snapshot,
    data: &mut Value,
    input: &Value,
) -> Result<usize, String> {
    let groups = data["groups"].as_array_mut().ok_or("Invalid groups.")?;
    let at = groups
        .iter()
        .position(|g| g["reviewId"] == input["reviewId"])
        .ok_or("Review already closed.")?;
    let group = groups.remove(at);
    let only = input
        .get("blockId")
        .map(|b| b.as_str().ok_or("Invalid block."))
        .transpose()?;
    if let Some(id) = only {
        let mut rest = group.clone();
        let changes = rest["changes"].as_array_mut().ok_or("Invalid group.")?;
        if !changes.iter().any(|c| c["id"] == id) {
            return Err("Change already reviewed.".into());
        }
        changes.retain(|c| c["id"] != id);
        if !changes.is_empty() || rest["settings"] == true || rest["truncated"] == true {
            rest["decided"][id] = json!(group["steps"].as_array().ok_or("Missing changes.")?.len());
            groups.insert(at, rest);
        }
    }
    if input["action"] == "review_accept" {
        return Ok(0);
    }
    let repo = LocalRepository::new(path.parent().ok_or("Missing folder.")?);
    let mut current = snapshot.document.state();
    let mut kept = 0;
    for (index, step) in group["steps"]
        .as_array()
        .ok_or("Missing changes.")?
        .iter()
        .enumerate()
        .rev()
    {
        let read = |key: &str| {
            repo.read_revision(
                &path.to_string_lossy(),
                step[key].as_str().unwrap_or_default(),
            )
            .filter(|d| d.id == snapshot.document.id)
            .map(|d| d.state())
            .ok_or("This version is no longer available. Check History.")
        };
        kept += reverse(
            &mut current,
            &read("before")?,
            &read("after")?,
            only,
            &group["decided"],
            index,
        );
    }
    if current != snapshot.document.state() {
        review::apply(
            path,
            snapshot,
            json!([{"name":"replaceDocumentState","args":{"state":current}}]),
        )?;
    }
    Ok(kept)
}

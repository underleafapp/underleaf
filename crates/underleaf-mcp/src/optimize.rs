//! Bounded trials on copies of one snapshot. Only save the exact state Chromium
//! measured, through the same validation, history and review path as other edits.
use crate::{Runtime, actions, export_pdf::{Printed, RenderOptions}, inspect};
use serde_json::{Map, Value, json};
use underleaf_document::{UnderleafDocument, operations::apply_batch};
use underleaf_service::contracts::AgentError;

fn summary(print: &Printed) -> Value {
    let q = &print.layout["quality"];
    json!({"pageCount":print.page_count, "errors":q["errors"], "warnings":q["warnings"],
        "reviewPages":q["reviewPages"], "truncated":q["truncated"]})
}

fn improves(before: &Printed, after: &Printed, target: Option<u64>) -> bool {
    let a = &before.layout["quality"];
    let b = &after.layout["quality"];
    if a["truncated"] == true || b["truncated"] == true || !after.problems.is_empty()
        || b["errors"].as_u64() > a["errors"].as_u64() || b["warnings"].as_u64() > a["warnings"].as_u64()
        || after.page_count > before.page_count { return false; }
    // A reduction in total warnings must never hide a new problem on another block.
    let mut remaining: Vec<_> = a["issues"].as_array().map(Vec::as_slice).unwrap_or_default().iter().collect();
    for issue in b["issues"].as_array().map(Vec::as_slice).unwrap_or_default() {
        let Some(index) = remaining.iter().position(|old| old["code"] == issue["code"]
            && old["blockId"] == issue["blockId"] && old["severity"] == issue["severity"]) else { return false };
        remaining.swap_remove(index);
    }
    !remaining.is_empty() || (target.is_some_and(|n| before.page_count > n) && after.page_count < before.page_count)
}

fn proposals(doc: &UnderleafDocument, print: &Printed, target: Option<u64>) -> Vec<Vec<Value>> {
    let mut local = Vec::new();
    let mut compact = target.is_some_and(|n| print.page_count > n);
    let issues = print.layout["quality"]["issues"].as_array().map(Vec::as_slice).unwrap_or_default();
    for issue in issues {
        let code = issue["code"].as_str().unwrap_or_default();
        compact |= matches!(code, "sparse-last-page" | "blank-page" | "large-gap" | "excessive-whitespace"
            | "stranded-heading" | "isolated-line" | "detached-caption");
        let Some(id) = issue["blockId"].as_str() else { continue };
        let Some(node) = doc.content.iter().find(|n| n["id"] == id) else { continue };
        let props = match node["type"].as_str() {
            Some("table") if code == "cramped-column" && issue["colSizes"].is_array()
                && node.get("colSizes").is_none() && node.get("columnWidths").is_none() =>
                json!({"colSizes": issue["colSizes"]}),
            Some("img" | "drawing" | "mermaid" | "terminal" | "barchart" | "plot")
                if matches!(code, "oversized-figure" | "detached-caption" | "excessive-whitespace")
                && node.get("width").is_none() && node.get("height").is_none()
                && issue["suggestedWidth"].as_u64().is_some_and(|w| (50..100).contains(&w))
                && !issues.iter().any(|i| i["blockId"] == id && i["code"] == "small-diagram-text") =>
                json!({"width":format!("{}%",issue["suggestedWidth"])}),
            _ => continue,
        };
        let op = json!({"name":"setElementProperties","args":{"nodeId":id,"properties":props}});
        if !local.iter().any(|existing: &Value| existing["args"]["nodeId"] == id) { local.push(op); }
        if local.len() >= 24 { break; }
    }
    let mut trials = Vec::new();
    if !local.is_empty() { trials.push(local.clone()); }
    // Leave explicit spacing alone. Only adjust the theme's paragraph and heading
    // gaps; never reduce font sizes, line heights, margins or paper dimensions.
    let mut style = doc.publishing.get("style").and_then(Value::as_object).cloned().unwrap_or_default();
    let theme = underleaf_document::theme::preset(doc.publishing.get("theme"));
    if compact && !style.contains_key("spacing") && theme.tokens[9] != "tight" {
        style.insert("spacing".into(), json!(if theme.tokens[9] == "airy" { "normal" } else { "tight" }));
        let gap = json!({"name":"setPublishing","args":{"publishing":{"style":style}}});
        trials.push(vec![gap.clone()]);
        if !local.is_empty() {
            local.push(gap);
            trials.push(local);
        }
    }
    trials
}

fn simulate(doc: &UnderleafDocument, ops: &[Value]) -> Option<UnderleafDocument> {
    let operations: Vec<_> = ops
        .iter()
        .filter_map(|o| Some((o["name"].as_str()?.to_owned(), o["args"].as_object()?.clone())))
        .collect();
    let before = doc.state();
    let next = apply_batch(&before, &operations).ok()?.state;
    if next == before || underleaf_document::design_policy::enforce_agent_design_policy(&before, &next).state != next { return None; }
    let mut result = doc.clone();
    result.content = next.content;
    result.publishing = next.publishing;
    UnderleafDocument::parse(json!(result)).ok()
}

pub fn run(rt: &Runtime, mut input: Map<String, Value>) -> Result<Value, AgentError> {
    let path = actions::path_of(&input);
    let snapshot = rt.capture(&path)?;
    underleaf_service::read::check_read_revision(&snapshot, input.get("expectedRevision"))?;
    let dry = input["dryRun"] == true;
    let target = input.get("targetPages").and_then(Value::as_u64);
    let file = rt.resolve(&path)?;
    let images = || crate::asset_ops::image_dependencies(rt, &file, &snapshot.document.content);
    let dependencies = images();
    let inspect = |doc: &UnderleafDocument| inspect::measure(rt, &path, doc, RenderOptions {
        quality: true, layout_only: true, skip_pdf: true, use_warm: true, ..Default::default()
    });
    let baseline = inspect(&snapshot.document)?;
    let problems = &baseline.problems;
    let mut best = None;
    let mut selected = vec![];
    let mut trials = 0;
    let mut measured = None;
    let blocked = !problems.is_empty() || baseline.layout["quality"]["truncated"] == true || dependencies.is_none();
    if !blocked {
        for ops in proposals(&snapshot.document, &baseline, target) {
            let Some(copy) = simulate(&snapshot.document, &ops) else { continue };
            let trial = inspect(&copy)?;
            trials += 1;
            if improves(best.as_ref().unwrap_or(&baseline), &trial, target) {
                selected = ops;
                measured = Some(copy.state());
                best = Some(trial);
            }
        }
    }
    let after = best.as_ref().unwrap_or(&baseline);
    if best.is_some() && images() != dependencies {
        return Err(AgentError::new("STALE_REVISION", "A local image changed during optimization. Measure again before applying."));
    }
    let revision = json!({"fileDigest":snapshot.file_digest});
    input.insert("expectedRevision".into(), revision.clone());
    input.entry("reason").or_insert(json!("Optimize printed layout"));
    let mut answer = if !dry && measured.is_some() {
        actions::apply_with_measurement(rt, &input, json!(selected), measured.as_ref())?
    } else {
        underleaf_service::read::check_read_revision(&rt.capture(&path)?, Some(&revision))?;
        json!({"ok":true,"applied":false,"expectedRevision":revision})
    };
    if answer["ok"] != true { return Ok(answer); }
    answer["applied"] = json!(!dry && best.is_some());
    answer["dryRun"] = json!(dry);
    answer["trials"] = json!(trials);
    answer["before"] = summary(&baseline);
    answer["after"] = summary(after);
    answer["proposedOperations"] = json!(selected);
    answer["issues"] = after.layout["quality"]["issues"].clone();
    answer["problems"] = json!(problems);
    if let Some(n) = target { answer["targetMet"] = json!(after.page_count <= n); }
    if dependencies.is_none() { answer["message"] = json!("Could not verify image dependencies. Check local image paths and keep external images within 100 files and 25 MiB total for optimization."); }
    else if blocked { answer["message"] = json!("Resolve print errors or the truncated issue list before optimizing."); }
    else if best.is_none() { answer["message"] = json!("No safe improvement measured. Explicit dimensions, spacing and page breaks were preserved."); }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sizing_trials_preserve_text_and_explicit_formatting() {
        let temp = tempfile::tempdir().unwrap();
        let rt = Runtime::new(temp.path());
        let response = rt.call("underleaf_document", &json!({
            "action":"create", "open":false, "fileName":"demo", "title":"Demo",
            "markdown":"| Name | Detail |\n|---|---|\n| A | Longer detail |\n\n```terminal\n$ echo hello\n```"
        }));
        assert!(!response.is_error, "{}", response.text);
        let mut doc = rt.capture("demo.underleaf").unwrap().document;
        let table = doc.content.iter().position(|n| n["type"] == "table").unwrap();
        let figure = doc.content.iter().position(|n| n["type"] == "terminal").unwrap();
        let mut print = Printed {
            output: Default::default(), page_count: 2, byte_length: 0, preview: None,
            previews: vec![], contact_sheet: None, problems: vec![],
            layout: json!({"quality":{"issues":[
                {"code":"cramped-column", "blockId":doc.content[table]["id"], "colSizes":[300,700]},
                {"code":"oversized-figure", "blockId":doc.content[figure]["id"], "suggestedWidth":86}
            ]}})
        };
        let trials = proposals(&doc, &print, None);
        let next = simulate(&doc, &trials[0]).unwrap();
        assert_eq!(next.content[figure]["width"], "86%");
        assert_eq!(next.content[table]["colSizes"], json!([300,700]));
        assert_eq!(next.content[table]["children"],doc.content[table]["children"]);
        assert_eq!(next.content[figure]["source"],doc.content[figure]["source"]);
        assert!(proposals(&next, &print, None).is_empty());
        doc.publishing.insert("style".into(),json!({"spacing":"airy"}));
        print.layout["quality"]["issues"][0]["colSizes"] = Value::Null;
        print.layout["quality"]["issues"][1]["suggestedWidth"] = json!(30);
        assert!(proposals(&doc, &print, Some(1)).is_empty());
    }
}

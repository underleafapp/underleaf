//! Build and project the advertised tool schemas from `actions.rs` and `assets/tools.json` metadata.
//! Runtime validation still checks every call, including clients with cached schemas.
use crate::{Runtime, actions::ActionDef, assets, input::Ty};
use serde_json::{Map, Value, json};

// Administrative actions stay in the local CLI. Never dispatch them from MCP.
pub(crate) fn cli_only(name: &str) -> bool {
    matches!(
        name,
        "star" | "delete" | "template_delete" | "close_session" | "receipt"
    )
}

pub(crate) fn available_in_app(action: &ActionDef) -> bool {
    matches!(
        action.name,
        "document_read"
            | "document_check"
            | "document_preview"
            | "drawing_preview"
            | "document_layout"
            | "reference"
            | "comment_list"
            | "asset_list"
            | "history_list"
            | "history_read"
            | "history_diff"
            | "operations"
            | "compose_brief"
            | "optimize_layout"
            | "insert_markdown"
            | "replace_markdown"
            | "comment"
            | "comment_resolve"
            | "suggest_change"
            | "export_pdf"
            | "snapshot"
            | "undo"
            | "read"
            | "put"
            | "remove"
    )
}

// Keep a flat object for clients that cannot consume conditional schemas. Put
// each action's required fields beside the enum where agents choose the action.
fn build_tool(meta: &Value, common_descs: &Map<String, Value>, actions: &[&ActionDef], scoped: bool) -> Value {
    let name = meta["name"].as_str().expect("tool name");
    let implicit_target = scoped && name != "underleaf_read";
    let field_descs = meta.get("fieldDescriptions").and_then(Value::as_object);
    let field_schemas = meta.get("fieldSchemas").and_then(Value::as_object);
    let mut props = Map::new();
    let action_names: Vec<&str> = actions.iter().map(|a| a.name).collect();
    props.insert("action".into(), json!({ "type": "string", "enum": action_names }));

    let mut seen_revision = false;
    for field in actions.iter().flat_map(|a| &a.fields) {
        if scoped
            && (matches!(field.name, "reviewId" | "overwrite")
                || (field.name == "target" && implicit_target))
        {
            continue;
        }
        let is_revision = matches!(field.ty, Ty::Revision);
        if props.contains_key(field.name) && !(is_revision && !seen_revision) {
            continue;
        }
        if is_revision {
            seen_revision = true;
        }
        let mut schema = field_schemas
            .and_then(|m| m.get(field.name))
            .cloned()
            .unwrap_or_else(|| field.ty.json_schema());
        if name == "underleaf_document" && field.name == "starter" {
            schema["enum"] = json!(crate::continuity::starter_ids());
        }
        if let Some(desc) = field_descs
            .and_then(|m| m.get(field.name))
            .or_else(|| common_descs.get(field.name))
            .and_then(Value::as_str)
        {
            schema["description"] = json!(desc);
        }
        props.insert(field.name.into(), schema);
    }

    let required_field = |field: &crate::input::Field| {
        field.required && !(scoped && field.name == "target") && props.contains_key(field.name)
    };
    let signatures = action_names
        .iter()
        .map(|action_name| {
            let action = actions.iter().find(|a| a.name == *action_name).unwrap();
            let mut fields = action
                .fields
                .iter()
                .filter(|f| required_field(f))
                .map(|f| f.name)
                .collect::<Vec<_>>();
            // These alternatives are checked together by the action handlers.
            match (action.tool, action.name) {
                ("underleaf_apply", "comment") => fields.push("blockId or threadId"),
                ("underleaf_asset", "put") => fields.push("nodeId or assetId"),
                _ => {}
            }
            format!("{}({})", action.name, fields.join(", "))
        })
        .collect::<Vec<_>>()
        .join(", ");
    // Only the intersection belongs in a flat MCP schema. Each action checks its remaining fields.
    let required: Vec<String> = props
        .keys()
        .filter(|key| {
            key.as_str() == "action"
                || actions.iter().all(|a| {
                    a.fields
                        .iter()
                        .any(|f| f.name == key.as_str() && required_field(f))
                })
        })
        .cloned()
        .collect();
    props["action"]["description"] = json!(format!(
        "Required fields by action (pass as sibling properties): {signatures}."
    ));
    json!({
        "name": name,
        "description": meta["description"],
        "inputSchema": {
            "type": "object",
            "properties": props,
            "required": required,
            "additionalProperties": false,
        },
    })
}

pub(crate) fn tools(runtime: &Runtime) -> Value {
    let scoped = runtime.only.is_some();
    let common_descs = assets::TOOLS["fieldDescriptions"].as_object().expect("fieldDescriptions");
    let mut out = Vec::new();
    for meta in assets::TOOLS["tools"].as_array().expect("tool list") {
        let name = meta["name"].as_str().expect("tool name");
        let actions: Vec<_> = runtime
            .actions
            .iter()
            .filter(|a| {
                a.tool == name && !cli_only(a.name) && (!scoped || available_in_app(a))
            })
            .collect();
        let mut tool = build_tool(meta, common_descs, &actions, scoped);
        if scoped {
            match name {
                "underleaf_document" => {
                    tool["description"] = json!("Export the open document as PDF. Optional outputPath.")
                }
                "underleaf_asset" => {
                    tool["description"] = json!(
                        "read(assetId,destinationPath) saves a new local copy. With expectedRevision: put(sourcePath,nodeId) adds media, put(sourcePath,assetId) replaces it, remove(assetId) also deletes the owning element."
                    )
                }
                "underleaf_history" => {
                    tool["description"] = json!(
                        "snapshot(reason?) names a checkpoint. undo(steps?) rolls back edits. Supply expectedRevision."
                    )
                }
                "underleaf_read" => {
                    tool["description"] = json!(
                        "Read the open document. document_read returns Markdown and expectedRevision. Use mode outline, section with headingId, or metadata. Inspect with document_check, document_layout(quality?, contactSheet?), drawing_preview(nodeId) or document_preview(page? or pages?, contactSheet?). Lists: comment_list, asset_list, history_list. history_read(snapshotId), history_diff(fromSnapshotId,toSnapshotId?). Use reference with topic quick for examples."
                    )
                }
                _ => {}
            }
        }
        out.push(tool);
    }
    Value::Array(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    #[test]
    fn recorded_tools_match_action_fields_and_requirements() {
        let rt = Runtime::new(".");
        let advertised = tools(&rt);
        assert_eq!(advertised.as_array().unwrap().len(), 5);
        let mut recorded = BTreeSet::new();
        for tool in advertised.as_array().unwrap() {
            let name = tool["name"].as_str().unwrap();
            let actions: Vec<_> = rt
                .actions
                .iter()
                .filter(|a| a.tool == name && !cli_only(a.name))
                .collect();
            assert!(!actions.is_empty());
            for action in tool["inputSchema"]["properties"]["action"]["enum"]
                .as_array()
                .unwrap()
            {
                assert!(recorded.insert((name, action.as_str().unwrap())));
            }
            for field in actions.iter().flat_map(|a| &a.fields) {
                let property = &tool["inputSchema"]["properties"][field.name];
                if let (crate::input::Ty::Enum(values), Some(advertised)) =
                    (field.ty, property["enum"].as_array())
                {
                    for value in values {
                        assert!(
                            advertised.iter().any(|item| item == *value),
                            "{name}.{} omits {value}",
                            field.name
                        );
                    }
                }
                assert!(
                    tool["inputSchema"]["properties"].get(field.name).is_some(),
                    "{name}: {}",
                    field.name
                );
            }
        }
        assert_eq!(recorded.len(), 40);
        assert_eq!(
            recorded,
            rt.actions
                .iter()
                .filter(|a| !cli_only(a.name))
                .map(|a| (a.tool, a.name))
                .collect()
        );
    }

    #[test]
    fn scoped_tools_advertise_only_relevant_inputs() {
        let rt = Runtime::new(".").scoped(Some("open.underleaf".into()));
        let tools = tools(&rt);
        assert_eq!(
            tools
                .as_array()
                .unwrap()
                .iter()
                .map(|t| t["inputSchema"]["properties"]["action"]["enum"]
                    .as_array()
                    .unwrap()
                    .len())
                .sum::<usize>(),
            25
        );
        for tool in tools.as_array().unwrap() {
            let actions = &tool["inputSchema"]["properties"]["action"]["enum"];
            for a in rt.actions.iter().filter(|a| tool["name"] == a.tool) {
                assert_eq!(
                    actions.as_array().unwrap().iter().any(|v| v == a.name),
                    available_in_app(a)
                );
            }
        }
        let document = tools
            .as_array()
            .unwrap()
            .iter()
            .find(|t| t["name"] == "underleaf_document")
            .unwrap();
        assert!(document["inputSchema"]["properties"].get("scope").is_none());
        assert!(!document["description"].as_str().unwrap().contains("share"));
    }

    #[test]
    fn hints_follow_the_active_document_and_keep_alternatives() {
        let workspace = Runtime::new(".");
        let scoped = Runtime::new(".").scoped(Some("open.underleaf".into()));
        let hints = |runtime: &Runtime, name: &str| {
            let tools = tools(runtime);
            let tool = tools
                .as_array()
                .unwrap()
                .iter()
                .find(|t| t["name"] == name)
                .unwrap();
            tool["inputSchema"]["properties"]["action"]["description"]
                .as_str()
                .unwrap()
                .to_owned()
        };
        assert!(hints(&workspace, "underleaf_read").contains("document_read(target)"));
        assert!(hints(&workspace, "underleaf_document").contains("share(target, enabled)"));
        assert!(!hints(&scoped, "underleaf_document").contains("share"));
        assert!(hints(&scoped, "underleaf_read").contains("document_read()"));
        let apply = hints(&scoped, "underleaf_apply");
        assert!(apply.contains("operations(expectedRevision, operations)"));
        assert!(apply.contains("comment(text, blockId or threadId)"));
        assert!(hints(&scoped, "underleaf_asset").contains("nodeId or assetId"));
    }

    #[test]
    fn invalid_actions_point_to_the_right_tool_without_offering_forbidden_actions() {
        let rt = Runtime::new(".");
        let result = rt.call("underleaf_document", &json!({"action":"suggest_change"}));
        assert!(result.is_error && result.text.contains("underleaf_apply suggest_change{"));
        let result = rt.call("underleaf_apply", &json!({"action":"restore"}));
        assert!(result.text.contains("underleaf_history restore{"));
        assert!(result.text.contains("underleaf_document restore{"));
        let scoped = rt.scoped(Some("paper.underleaf".into()));
        let result = scoped.call("underleaf_document", &json!({}));
        assert!(result.text.contains("export_pdf") && !result.text.contains("share"));
        let result = scoped.call("underleaf_document", &json!({"action":"share"}));
        assert!(result.is_error && result.text.contains("FORBIDDEN"));
    }

    #[test]
    fn scoped_edits_chain_revisions_without_extra_reads() {
        let dir = tempfile::tempdir().unwrap();
        let rt = Runtime::new(dir.path().canonicalize().unwrap());
        let forbidden = rt.call_mcp("underleaf_document", &json!({"action":"delete"}));
        assert!(forbidden.is_error && forbidden.text.contains("FORBIDDEN"));
        let created = rt.call_mcp(
            "underleaf_document",
            &json!({"action":"create","markdown":"First draft"}),
        );
        assert!(!created.is_error, "{}", created.text);
        let doc = created.structured.unwrap();
        let scoped = rt.scoped(Some(doc["target"]["path"].as_str().unwrap().into()));
        let edit = |revision: &Value, from: &str, to: &str| {
            scoped.call_mcp(
                "underleaf_apply",
                &json!({
                    "action":"operations","expectedRevision":revision,
                    "operations":[{"name":"replaceText","args":{"find":from,"replace":to}}]
                }),
            )
        };
        let first = edit(&doc["expectedRevision"], "First", "Second");
        assert!(!first.is_error, "{}", first.text);
        let report = first.structured.unwrap();
        assert!(report["edited"].to_string().contains("Second"));
        let stale = edit(&doc["expectedRevision"], "Second", "Stale");
        assert!(
            stale.is_error && stale.text.contains("STALE_REVISION"),
            "{}",
            stale.text
        );
        let second = edit(&report["expectedRevision"], "Second", "Final");
        assert!(
            !second.is_error && second.text.contains("Final"),
            "{}",
            second.text
        );
    }
}

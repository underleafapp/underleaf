//! Actions beyond the document services: history, assets and templates.

use serde_json::{json, Map, Value};

use crate::actions::{def, operation_id, write, ActionDef};
use crate::{asset_ops, template_ops};
use underleaf_service::history::History;
use crate::input::{opt, req, with_default, Ty, TARGET};

type Input = Map<String, Value>;

const READ: &str = "underleaf_read";
const HISTORY: &str = "underleaf_history";
const ASSET: &str = "underleaf_asset";
const DOCUMENT: &str = "underleaf_document";

fn path_of(input: &Input) -> String {
    input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str).unwrap_or_default().to_string()
}

fn number(input: &Input, key: &str, default: u64) -> u64 {
    input.get(key).and_then(Value::as_u64).unwrap_or(default)
}

fn string(input: &Input, key: &str) -> String {
    input.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

pub fn actions() -> Vec<ActionDef> {
    vec![
        def(READ, "history_list", vec![req("target", TARGET), opt("cursor", Ty::Str { min: 0, max: 1024 }), with_default("limit", Ty::Int { min: 1, max: 100 }, json!(20))], |rt, i| {
            History::new(&rt.repository).list(&path_of(&i), i.get("cursor").and_then(Value::as_str), number(&i, "limit", 20))
        }),
        def(
            READ,
            "history_read",
            vec![req("target", TARGET), req("snapshotId", Ty::Str { min: 1, max: 256 }), with_default("offset", Ty::Int { min: 0, max: 1_000_000 }, json!(0)), with_default("limit", Ty::Int { min: 1, max: 100 }, json!(20)), with_default("maxBytes", Ty::Int { min: 1024, max: 2_000_000 }, json!(250_000))],
            |rt, i| History::new(&rt.repository).read(&path_of(&i), &string(&i, "snapshotId"), number(&i, "offset", 0), number(&i, "limit", 20), number(&i, "maxBytes", 250_000)),
        ),
        def(READ, "history_diff", vec![req("target", TARGET), req("fromSnapshotId", Ty::Str { min: 1, max: 256 }), opt("toSnapshotId", Ty::Str { min: 1, max: 256 })], |rt, i| {
            History::new(&rt.repository).diff(&path_of(&i), &string(&i, "fromSnapshotId"), i.get("toSnapshotId").and_then(Value::as_str))
        }),
        write(
            HISTORY,
            "snapshot",
            vec![req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", Ty::Str { min: 1, max: 128 }), opt("reason", Ty::Str { min: 0, max: 500 })],
            |rt, i| History::new(&rt.repository).create(&path_of(&i), &i["expectedRevision"], &operation_id(&i), i.get("reason").and_then(Value::as_str), &rt.actor()),
        ),
        write(
            HISTORY,
            "undo",
            vec![req("target", TARGET), req("expectedRevision", Ty::Revision), with_default("steps", Ty::Int { min: 1, max: 50 }, json!(1)), opt("operationId", Ty::Str { min: 1, max: 128 }), opt("reason", Ty::Str { min: 0, max: 500 })],
            |rt, i| History::new(&rt.repository).undo(&path_of(&i), &i["expectedRevision"], number(&i, "steps", 1), &operation_id(&i), &rt.actor()),
        ),
        write(
            HISTORY,
            "restore",
            vec![req("target", TARGET), req("snapshotId", Ty::Str { min: 1, max: 256 }), req("expectedRevision", Ty::Revision), opt("operationId", Ty::Str { min: 1, max: 128 }), opt("reason", Ty::Str { min: 0, max: 500 })],
            |rt, i| History::new(&rt.repository).restore(&path_of(&i), &string(&i, "snapshotId"), &i["expectedRevision"], &operation_id(&i), &rt.actor()),
        ),
        def(READ, "asset_list", vec![req("target", TARGET), opt("cursor", Ty::Str { min: 0, max: 1024 }), with_default("limit", Ty::Int { min: 1, max: 100 }, json!(50))], |rt, i| {
            asset_ops::list(rt, &path_of(&i), i.get("cursor").and_then(Value::as_str), number(&i, "limit", 50) as usize)
        }),
        def(
            ASSET,
            "read",
            vec![req("target", TARGET), req("assetId", Ty::Str { min: 1, max: 512 }), req("destinationPath", Ty::Str { min: 1, max: 4096 }), with_default("overwrite", Ty::Bool, json!(false))],
            |rt, i| asset_ops::save(rt, &path_of(&i), &string(&i, "assetId"), &string(&i, "destinationPath"), i.get("overwrite").and_then(Value::as_bool).unwrap_or(false)),
        ),
        write(ASSET, "put", vec![
            req("target", TARGET), req("expectedRevision",Ty::Revision), opt("operationId",crate::input::OPERATION_ID),
            opt("nodeId", Ty::Str {min:1,max:256}),opt("assetId", Ty::Str {min:1,max:512}),
            req("sourcePath",Ty::Str {min:1,max:4096}), opt("mimeType", Ty::Str {min:1,max:256}), opt("fileName",Ty::Str {min:1,max:512}),
        ], |rt,i| {
            let path = path_of(&i);
            let source = string(&i,"sourcePath");
            let mime = i.get("mimeType").and_then(Value::as_str);
            match (i.get("nodeId"),i.get("assetId"),i.get("fileName")) {
                (Some(_), None, name) => asset_ops::add(rt,&path,&i["expectedRevision"],&operation_id(&i),&string(&i,"nodeId"),&source,mime,name.and_then(Value::as_str)),
                (None, Some(_), None) => asset_ops::replace(rt,&path,&i["expectedRevision"],&operation_id(&i),&string(&i,"assetId"),&source,mime),
                _ => Err(underleaf_service::contracts::AgentError::new("INVALID_INPUT","Use nodeId and optional fileName to add, or assetId to replace.")),
            }
        }),
        write(
            ASSET,
            "remove",
            vec![req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", Ty::Str { min: 1, max: 128 }), req("assetId", Ty::Str { min: 1, max: 512 })],
            |rt, i| asset_ops::remove(rt, &path_of(&i), &i["expectedRevision"], &operation_id(&i), &string(&i, "assetId")),
        ),
        def(READ, "template_list", vec![opt("source",Ty::Enum(&["personal","bundled"])),opt("starter", Ty::Str {min:1,max:80}),opt("query", Ty::Str { min: 0, max: 200 }), opt("cursor", Ty::Str { min: 0, max: 1024 }), with_default("limit", Ty::Int { min: 1, max: 100 }, json!(20))], |rt, i| {
            if i.get("source").is_some_and(|v| v == "bundled") || i.contains_key("starter") { return crate::continuity::starters(rt,i); }
            template_ops::list(i.get("query").and_then(Value::as_str).filter(|q| !q.is_empty()), i.get("cursor").and_then(Value::as_str), number(&i, "limit", 20) as usize)
        }),
        def(READ, "template_read", vec![req("templateId", Ty::Str { min: 1, max: 256 })], |_, i| template_ops::read(&string(&i, "templateId"))),
        def(
            DOCUMENT,
            "template_save",
            vec![opt("templateId", Ty::Str { min: 1, max: 256 }), opt("expectedRevision", Ty::Str { min: 1, max: 1000 }), opt("operationId", Ty::Str { min: 1, max: 128 }), req("definition", Ty::Obj)],
            |_, i| template_ops::save(i.get("templateId").and_then(Value::as_str), i.get("expectedRevision").and_then(Value::as_str), &operation_id(&i), &i["definition"]),
        ),
        write(
            DOCUMENT,
            "template_apply",
            vec![req("templateId", Ty::Str { min: 1, max: 256 }), req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", Ty::Str { min: 1, max: 128 })],
            |rt, i| template_ops::apply(rt, &string(&i, "templateId"), &path_of(&i), &i["expectedRevision"], &operation_id(&i)),
        ),
        def(
            DOCUMENT,
            "template_delete",
            vec![req("templateId", Ty::Str { min: 1, max: 256 }), req("expectedRevision", Ty::Str { min: 1, max: 1000 }), opt("operationId", Ty::Str { min: 1, max: 128 })],
            |_, i| template_ops::delete(&string(&i, "templateId"), &string(&i, "expectedRevision"), &operation_id(&i)),
        ),
    ]
}

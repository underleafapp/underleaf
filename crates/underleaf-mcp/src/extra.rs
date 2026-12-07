//! Actions beyond the document services: rendering, jobs and artifacts.

use std::path::Path;

use serde_json::{json, Map, Value};
use underleaf_render::{engine_version, filename_stem, page_spill_diagnostics, render, zip_pages, Format};
use underleaf_service::contracts::AgentError;
use underleaf_store::io::{write_atomic, WriteOptions};

use crate::actions::{def, operation_id, write, ActionDef};
use crate::{asset_ops, template_ops};
use underleaf_service::history::History;
use crate::input::{opt, req, with_default, Ty, TARGET};
use crate::jobs::{state_directory, Artifact, Jobs};
use crate::runtime::Runtime;

type Input = Map<String, Value>;

const PRINT_ENGINE_VERSION: &str = "underleaf-typst/v1";
const READ: &str = "underleaf_read";
const JOB: &str = "underleaf_job";
const ARTIFACT: &str = "underleaf_artifact";
const HISTORY: &str = "underleaf_history";
const ASSET: &str = "underleaf_asset";
const TEMPLATE: &str = "underleaf_template";
const COMMENTS: &str = "underleaf_comments";

fn path_of(input: &Input) -> String {
    input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str).unwrap_or_default().to_string()
}

fn number(input: &Input, key: &str, default: u64) -> u64 {
    input.get(key).and_then(Value::as_u64).unwrap_or(default)
}

fn jobs() -> Jobs {
    Jobs::new(state_directory())
}

fn string(input: &Input, key: &str) -> String {
    input.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

fn write_to_project(rt: &Runtime, destination: &str, bytes: &[u8], overwrite: bool) -> Result<String, AgentError> {
    let file = rt.repository.resolve(destination, true)?;
    if !overwrite && file.exists() {
        return Err(AgentError::new("ALREADY_EXISTS", "The destination already exists; pass overwrite: true to replace it."));
    }
    write_atomic(&file, bytes, &WriteOptions { overwrite: true, ..Default::default() }).map_err(|e| AgentError::new("STORAGE_UNAVAILABLE", format!("The artifact could not be saved: {e}")))?;
    Ok(rt.relative(&file))
}

fn render_action(rt: &Runtime, input: Input) -> Result<Value, AgentError> {
    let path = string(&input, "target_path");
    let snapshot = rt.capture(&path)?;
    let file = rt.resolve(&path)?;
    let directory = file.parent().map(Path::to_path_buf).unwrap_or_default();
    let format = string(&input, "format");
    let pages: Vec<u32> = match input.get("pages").and_then(Value::as_array) {
        Some(items) => {
            let mut out = Vec::new();
            for item in items {
                match item.as_u64().filter(|n| *n >= 1 && *n <= u32::MAX as u64) {
                    Some(n) if !out.contains(&(n as u32)) => out.push(n as u32),
                    Some(_) => return Err(AgentError::new("INVALID_INPUT", "The tool input does not match its schema (pages: Page numbers must be unique).")),
                    None => return Err(AgentError::new("INVALID_INPUT", "The tool input does not match its schema (pages: expected positive integers).")),
                }
            }
            out
        }
        None => vec![],
    };
    let ppi = input.get("ppi").and_then(Value::as_f64).unwrap_or(144.0);
    let wanted = if format == "png" { Format::Png { pages, ppi } } else { Format::Pdf };
    let rendered = render(&snapshot.document, &directory, &rt.root, &wanted).map_err(|e| AgentError::new(e.code, e.message))?;
    let mut diagnostics = rendered.diagnostics.clone();
    diagnostics.extend(page_spill_diagnostics(&snapshot.document, rendered.page_count));
    let stem = filename_stem(&snapshot.document.title);
    let artifact = if let Some(pdf) = rendered.pdf {
        Artifact { file_name: format!("{stem}.pdf"), mime_type: "application/pdf".into(), bytes: pdf }
    } else if rendered.pages.len() == 1 {
        let page = &rendered.pages[0];
        Artifact { file_name: format!("{stem}-page-{:03}.png", page.page_number), mime_type: "image/png".into(), bytes: page.png.clone() }
    } else {
        let files: Vec<(String, Vec<u8>)> = rendered.pages.iter().map(|p| (format!("{stem}-page-{:03}.png", p.page_number), p.png.clone())).collect();
        let bytes = zip_pages(&files).map_err(|e| AgentError::new(e.code, e.message))?;
        Artifact { file_name: format!("{stem}-pages.zip"), mime_type: "application/zip".into(), bytes }
    };
    let provenance = json!({
        "documentId": snapshot.document.id,
        "revision": snapshot.revision,
        "rendererVersion": format!("underleaf-export/v1; {PRINT_ENGINE_VERSION}; {}", engine_version()),
        "assets": [],
        "templateVersion": PRINT_ENGINE_VERSION,
    });
    let byte_length = artifact.bytes.len();
    let bytes = artifact.bytes.clone();
    let job = jobs().finish(artifact, diagnostics, provenance)?;
    let Some(out) = input.get("out").and_then(Value::as_str) else { return Ok(job) };
    let first = job["artifacts"][0].clone();
    let saved = write_to_project(rt, out, &bytes, true)?;
    let mut result = json!({ "jobId": job["jobId"], "status": job["status"], "diagnostics": job["diagnostics"], "path": saved, "byteLength": byte_length });
    let _ = first;
    result["byteLength"] = json!(byte_length);
    Ok(result)
}

fn check_against(rt: &Runtime, input: Input) -> Result<Value, AgentError> {
    let path = input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str).unwrap_or_default().to_string();
    let spec = crate::format_spec::resolve_spec(&input["spec"])?;
    let snapshot = rt.capture(&path)?;
    let needs_render = spec["length"].get("maxPages").is_some() || spec["integrity"]["noLayoutOverflow"] == true;
    let measure = input.get("measure").and_then(Value::as_bool) != Some(false);
    let mut options = crate::format_spec::Options { measured: None, skip_reason: Some("rendering was turned off".into()) };
    if needs_render && measure {
        let file = rt.resolve(&path)?;
        let directory = file.parent().map(Path::to_path_buf).unwrap_or_default();
        match render(&snapshot.document, &directory, &rt.root, &Format::Pdf) {
            Ok(rendered) => {
                let mut diagnostics = rendered.diagnostics.clone();
                diagnostics.extend(page_spill_diagnostics(&snapshot.document, rendered.page_count));
                options = crate::format_spec::Options { measured: Some(crate::format_spec::Measured { page_count: rendered.page_count, diagnostics }), skip_reason: None };
            }
            Err(error) => options.skip_reason = Some(format!("the render failed ({})", error.message)),
        }
    }
    let mut report = crate::format_spec::evaluate(&snapshot.document.content, &snapshot.document.publishing, &spec, &options);
    if let Some(map) = report.as_object_mut() {
        map.insert("target".into(), json!({ "kind": "local", "path": path }));
        map.insert("revision".into(), json!(snapshot.revision));
        map.insert("spec".into(), json!({ "id": spec["id"], "name": spec["name"] }));
        if let Some(m) = &options.measured {
            map.insert("pageCount".into(), json!(m.page_count));
        }
    }
    Ok(report)
}

pub fn actions() -> Vec<ActionDef> {
    let job_id = || req("jobId", Ty::Str { min: 1, max: 256 });
    vec![
        ActionDef {
            tool: "underleaf_render",
            name: "",
            fields: vec![
                req("target", TARGET),
                opt("operationId", Ty::Str { min: 1, max: 128 }),
                req("format", Ty::Enum(&["pdf", "png"])),
                opt("out", Ty::Str { min: 1, max: 4096 }),
                opt("options", Ty::Obj),
                opt("pages", Ty::Arr { max: 100 }),
                opt("ppi", Ty::Int { min: 72, max: 600 }),
            ],
            resolve_revision: false,
            run: |rt, mut input| {
                let path = input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str).unwrap_or_default().to_string();
                input.insert("target_path".into(), json!(path));
                render_action(rt, input)
            },
        },
        def(
            READ,
            "document_check_against",
            vec![req("target", TARGET), req("spec", Ty::StrOrObj { max: 64 }), with_default("measure", Ty::Bool, json!(true))],
            check_against,
        ),
        ActionDef { tool: READ, name: "job_status", fields: vec![job_id()], resolve_revision: false, run: |_, i| jobs().status(&string(&i, "jobId")) },
        ActionDef {
            tool: READ,
            name: "job_wait",
            fields: vec![job_id(), with_default("timeoutMs", Ty::Int { min: 1, max: 600_000 }, json!(60_000))],
            resolve_revision: false,
            run: |_, i| jobs().wait(&string(&i, "jobId")),
        },
        ActionDef { tool: JOB, name: "cancel", fields: vec![job_id()], resolve_revision: false, run: |_, i| jobs().cancel(&string(&i, "jobId")) },
        ActionDef {
            tool: READ,
            name: "artifact_read",
            fields: vec![req("artifactId", Ty::Str { min: 1, max: 256 })],
            resolve_revision: false,
            run: |_, i| jobs().artifact(&string(&i, "artifactId")).map(|(metadata, _)| metadata),
        },
        ActionDef {
            tool: ARTIFACT,
            name: "export",
            fields: vec![req("artifactId", Ty::Str { min: 1, max: 256 }), req("destinationPath", Ty::Str { min: 1, max: 4096 }), with_default("overwrite", Ty::Bool, json!(false))],
            resolve_revision: false,
            run: |rt, i| {
                let (metadata, bytes) = jobs().artifact(&string(&i, "artifactId"))?;
                let overwrite = i.get("overwrite").and_then(Value::as_bool).unwrap_or(false);
                let path = write_to_project(rt, &string(&i, "destinationPath"), &bytes, overwrite)?;
                Ok(json!({ "path": path, "byteLength": bytes.len(), "sha256": metadata["sha256"], "artifactId": metadata["id"] }))
            },
        },
        def(READ, "history_list", vec![req("target", TARGET), opt("cursor", Ty::Str { min: 0, max: 1024 }), with_default("limit", Ty::Int { min: 1, max: 100 }, json!(20))], |rt, i| {
            History::new(&rt.repository).list(&path_of(&i), i.get("cursor").and_then(Value::as_str), number(&i, "limit", 20))
        }),
        def(
            READ,
            "history_read",
            vec![req("target", TARGET), req("snapshotId", Ty::Str { min: 1, max: 256 }), with_default("offset", Ty::Int { min: 0, max: 1_000_000 }, json!(0)), with_default("limit", Ty::Int { min: 1, max: 100 }, json!(20)), with_default("maxBytes", Ty::Int { min: 1024, max: 512_000 }, json!(250_000))],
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
            vec![req("target", TARGET), req("expectedRevision", Ty::Revision), with_default("steps", Ty::Int { min: 1, max: 50 }, json!(1)), opt("operationId", Ty::Str { min: 1, max: 128 })],
            |rt, i| History::new(&rt.repository).undo(&path_of(&i), &i["expectedRevision"], number(&i, "steps", 1), &operation_id(&i), &rt.actor()),
        ),
        write(
            HISTORY,
            "restore",
            vec![req("target", TARGET), req("snapshotId", Ty::Str { min: 1, max: 256 }), req("expectedRevision", Ty::Revision), opt("operationId", Ty::Str { min: 1, max: 128 })],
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
        write(
            ASSET,
            "add",
            vec![req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", Ty::Str { min: 1, max: 128 }), req("nodeId", Ty::Str { min: 1, max: 256 }), req("sourcePath", Ty::Str { min: 1, max: 4096 }), opt("mimeType", Ty::Str { min: 1, max: 256 }), opt("fileName", Ty::Str { min: 1, max: 512 })],
            |rt, i| asset_ops::add(rt, &path_of(&i), &i["expectedRevision"], &operation_id(&i), &string(&i, "nodeId"), &string(&i, "sourcePath"), i.get("mimeType").and_then(Value::as_str), i.get("fileName").and_then(Value::as_str)),
        ),
        write(
            ASSET,
            "replace",
            vec![req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", Ty::Str { min: 1, max: 128 }), req("assetId", Ty::Str { min: 1, max: 512 }), req("sourcePath", Ty::Str { min: 1, max: 4096 }), opt("mimeType", Ty::Str { min: 1, max: 256 }), opt("fileName", Ty::Str { min: 1, max: 512 })],
            |rt, i| asset_ops::replace(rt, &path_of(&i), &i["expectedRevision"], &operation_id(&i), &string(&i, "assetId"), &string(&i, "sourcePath"), i.get("mimeType").and_then(Value::as_str)),
        ),
        write(
            ASSET,
            "remove",
            vec![req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", Ty::Str { min: 1, max: 128 }), req("assetId", Ty::Str { min: 1, max: 512 })],
            |rt, i| asset_ops::remove(rt, &path_of(&i), &i["expectedRevision"], &operation_id(&i), &string(&i, "assetId")),
        ),
        def(READ, "comments", vec![req("target", TARGET), opt("status", Ty::Enum(&["open", "resolved", "all"]))], crate::comment_ops::list),
        def(
            COMMENTS,
            "add",
            vec![req("target", TARGET), req("nodeId", Ty::Str { min: 1, max: 256 }), opt("text", Ty::Str { min: 0, max: 2000 }), req("body", Ty::Str { min: 1, max: 10_000 })],
            |rt, i| crate::comment_ops::change(rt, i, "add"),
        ),
        def(
            COMMENTS,
            "reply",
            vec![req("target", TARGET), req("commentId", Ty::Str { min: 1, max: 64 }), opt("body", Ty::Str { min: 0, max: 10_000 }), opt("resolve", Ty::Bool)],
            |rt, i| crate::comment_ops::change(rt, i, "reply"),
        ),
        def(COMMENTS, "reopen", vec![req("target", TARGET), req("commentId", Ty::Str { min: 1, max: 64 })], |rt, i| crate::comment_ops::change(rt, i, "reopen")),
        def(READ, "template_list", vec![opt("query", Ty::Str { min: 0, max: 200 }), opt("cursor", Ty::Str { min: 0, max: 1024 }), with_default("limit", Ty::Int { min: 1, max: 100 }, json!(20))], |_, i| {
            template_ops::list(i.get("query").and_then(Value::as_str).filter(|q| !q.is_empty()), i.get("cursor").and_then(Value::as_str), number(&i, "limit", 20) as usize)
        }),
        def(READ, "template_read", vec![req("templateId", Ty::Str { min: 1, max: 256 })], |_, i| template_ops::read(&string(&i, "templateId"))),
        def(
            TEMPLATE,
            "save",
            vec![opt("templateId", Ty::Str { min: 1, max: 256 }), opt("expectedRevision", Ty::Str { min: 1, max: 1000 }), opt("operationId", Ty::Str { min: 1, max: 128 }), req("definition", Ty::Obj)],
            |_, i| template_ops::save(i.get("templateId").and_then(Value::as_str), i.get("expectedRevision").and_then(Value::as_str), &operation_id(&i), &i["definition"]),
        ),
        write(
            TEMPLATE,
            "apply",
            vec![req("templateId", Ty::Str { min: 1, max: 256 }), req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", Ty::Str { min: 1, max: 128 })],
            |rt, i| template_ops::apply(rt, &string(&i, "templateId"), &path_of(&i), &i["expectedRevision"], &operation_id(&i)),
        ),
        def(
            TEMPLATE,
            "delete",
            vec![req("templateId", Ty::Str { min: 1, max: 256 }), req("expectedRevision", Ty::Str { min: 1, max: 1000 }), opt("operationId", Ty::Str { min: 1, max: 128 })],
            |_, i| template_ops::delete(&string(&i, "templateId"), &string(&i, "expectedRevision"), &operation_id(&i)),
        ),
    ]
}

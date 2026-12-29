//! The tool actions: what each accepts and what it does.

use serde_json::{json, Map, Value};
use underleaf_service::contracts::AgentError;
use uuid::Uuid;

use crate::assets;
use crate::input::{opt, req, with_default, Field, Ty, OPERATION_ID, TARGET};
use crate::runtime::Runtime;

type Input = Map<String, Value>;
type Run = fn(&Runtime, Input) -> Result<Value, AgentError>;

/// Each action explicitly opts into the surfaces that can dispatch it.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Access {
    CliOnly,
    Library,
    Scoped, // Also available to the agent restricted to the open document.
}
use Access::*;

impl ActionDef {
    pub(crate) fn cli_only(&self) -> bool { self.access == CliOnly }
    pub(crate) fn available_in_app(&self) -> bool { self.access == Scoped }

    /// The advertised schema and the error hints must describe the same arguments.
    pub(crate) fn public_fields(&self, scoped: bool) -> impl Iterator<Item = Field> + '_ {
        self.fields.iter().filter(move |f| {
            !scoped || (!matches!(f.name, "reviewId" | "overwrite") && (f.name != "target" || self.tool == READ))
        }).cloned().map(move |mut field| {
            if scoped && field.name == "target" { field.required = false; }
            field
        })
    }

    pub(crate) fn requires_choice(mut self, first: &'static str, second: &'static str) -> Self {
        self.choice = Some([first, second]);
        self
    }
}

pub struct ActionDef {
    access: Access,
    pub(crate) choice: Option<[&'static str; 2]>,
    pub tool: &'static str,
    pub name: &'static str,
    pub fields: Vec<Field>,
    /// The `expectedRevision` may arrive as a digest string and is resolved before validation.
    pub resolve_revision: bool,
    pub run: Run,
}

const READ: &str = "underleaf_read";
const DOCUMENT: &str = "underleaf_document";
const APPLY: &str = "underleaf_apply";

pub(crate) fn def(access: Access, tool: &'static str, name: &'static str, fields: Vec<Field>, run: Run) -> ActionDef {
    ActionDef { access, choice: None, tool, name, fields, resolve_revision: false, run }
}

pub(crate) fn write(access: Access, tool: &'static str, name: &'static str, fields: Vec<Field>, run: Run) -> ActionDef {
    ActionDef { resolve_revision: true, ..def(access, tool, name, fields, run) }
}

fn lifecycle_fields() -> Vec<Field> {
    vec![req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", OPERATION_ID)]
}

fn text<'a>(input: &'a Input, key: &str) -> Option<&'a str> {
    input.get(key).and_then(Value::as_str)
}

pub(crate) fn path_of(input: &Input) -> String {
    input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str).unwrap_or_default().to_string()
}

pub(crate) fn operation_id(input: &Input) -> String {
    text(input, "operationId").map(String::from).unwrap_or_else(|| Uuid::new_v4().to_string())
}

fn page(input: &Input) -> Input {
    let mut page = Input::new();
    for key in ["target", "expectedRevision", "offset", "limit", "maxBytes", "format"] {
        if let Some(v) = input.get(key) {
            page.insert(key.into(), v.clone());
        }
    }
    page
}

pub fn all() -> Vec<ActionDef> {
    let mut actions = vec![
        def(Scoped, READ, "document_preview", vec![
            req("target", TARGET),
            opt("expectedRevision", Ty::Revision),
            opt("page", Ty::Int { min: 1, max: 100000 }),
            opt("pages", Ty::Arr { max: 24 }),
            opt("contactSheet", Ty::Bool),
        ], crate::inspect::preview),
        def(Scoped, READ, "drawing_preview", vec![req("target", TARGET), req("nodeId", OPERATION_ID)], crate::inspect::drawing_preview),
        def(Scoped, READ, "document_layout", vec![req("target", TARGET), opt("expectedRevision", Ty::Revision),
            opt("quality", Ty::Bool), opt("contactSheet", Ty::Bool),
            with_default("offset", Ty::Int { min: 0, max: 1000000 }, json!(0)),
            with_default("limit", Ty::Int { min: 1, max: 1000 }, json!(200))], |rt, mut input| {
                if input.get("contactSheet") == Some(&Value::Bool(true)) { input.insert("quality".into(), json!(true)); }
                crate::inspect::render(rt, input)
            }),
        def(Scoped, READ, "reference", vec![
            with_default("topic", Ty::Enum(&["capabilities","operation","node_schema","fonts","formats","quick"]), json!("capabilities")),
            opt("operationId", OPERATION_ID), opt("nodeType", OPERATION_ID),
        ], |rt, input| match text(&input, "topic") {
            Some("operation") => {
                let id = text(&input,"operationId").ok_or_else(|| AgentError::new("INVALID_INPUT","Supply operationId."))?;
                let found = assets::CAPABILITIES["operations"].as_array().into_iter().flatten().find(|op| op["id"] == id);
                Ok(found.cloned().unwrap_or_else(|| json!({"available":false,"operationId":id})))
            }
            Some("node_schema") => {
                let node = text(&input,"nodeType").ok_or_else(|| AgentError::new("INVALID_INPUT","Supply nodeType."))?;
                Ok(assets::NODE_SCHEMAS.get(node).cloned().unwrap_or_else(|| json!({"available":false,"nodeType":node})))
            }
            Some("fonts") => Ok(assets::FONTS.clone()),
            Some("formats") => Ok(assets::FORMATS.clone()),
            Some("quick") => Ok(assets::quick_reference(rt.only.is_some())),
            _ => Ok(rt.capabilities_summary()),
        }),
        // --- documents: reading ---
        def(Library, READ,
            "document_list",
            vec![
                opt("scope", Ty::Scope),
                opt("sort", Ty::Enum(&["recent"])),
                opt("query", Ty::Str { min: 0, max: 200 }),
                opt("cursor", Ty::Str { min: 0, max: 1024 }),
                with_default("limit", Ty::Int { min: 1, max: 100 }, json!(20)),
                with_default("includeTrashed", Ty::Bool, json!(false)),
            ],
            |rt, mut input| {
                if input.remove("sort").is_some() { return crate::continuity::recent(rt, input); }
                input.entry("scope").or_insert_with(|| json!({"kind":"local","rootPath":rt.root}));
                rt.lifecycle().list(&Value::Object(input), &rt.actor()).map_err(Into::into)
            },
        ),
        def(Scoped, READ,
            "document_read",
            vec![
                req("target", TARGET),
                opt("mode", Ty::Enum(&["content","outline","section","metadata"])),
                opt("headingId", OPERATION_ID),
                opt("expectedRevision", Ty::Revision),
                with_default("offset", Ty::Int { min: 0, max: 1_000_000 }, json!(0)),
                opt("limit", Ty::ClampedInt { min: 1, max: 100_000 }),
                with_default("maxBytes", Ty::Int { min: 1024, max: 2_000_000 }, json!(250_000)),
                with_default("format", Ty::Enum(&["json", "markdown", "compact"]), json!("json")),
            ],
            |rt, input| {
                match text(&input,"mode") {
                    Some("outline") => return crate::outline::outline(rt,input),
                    Some("section") => return crate::outline::section(rt,input),
                    Some("metadata") => {
                        let path = path_of(&input);
                        let snapshot = rt.capture(&path)?;
                        underleaf_service::read::check_read_revision(&snapshot, input.get("expectedRevision"))?;
                        return Ok(json!({"target":input["target"], "path":rt.resolve(&path)?, "title":snapshot.document.title,
                            "publishing":snapshot.document.publishing,"variables":snapshot.document.variables,
                            "expectedRevision":{"fileDigest":snapshot.file_digest}}));
                    }
                    _ if input.contains_key("headingId") => return crate::outline::section(rt,input),
                    _ => {}
                }
                let compact = matches!(text(&input, "format"), Some("markdown" | "compact"));
                let mut request = page(&input);
                if compact { request.insert("format".into(), "compact".into()); }
                let limit = input.get("limit").and_then(Value::as_u64).map(|l| l.min(1000)).unwrap_or(if compact { 1000 } else { 20 });
                request.insert("limit".into(), json!(limit));
                let read = rt.read(&Value::Object(request))?;
                Ok(rt.shape_read(read, compact))
            },
        ),
        def(Scoped, READ, "document_check", vec![req("target", TARGET)], |rt, input| rt.check(&path_of(&input))),
        def(Library, READ, "editor_context", vec![opt("target", TARGET)], |rt, input| {
            let path = input.contains_key("target").then(|| rt.resolve(&path_of(&input))).transpose()?;
            crate::editor_server::context(rt, path.as_deref())
        }),
        def(CliOnly, READ, "receipt", vec![req("target", TARGET), req("operationId", Ty::Str { min: 1, max: 128 })], |rt, input| {
            let (path, id) = (path_of(&input), text(&input, "operationId").unwrap_or_default().to_string());
            if let Some(receipt) = rt.repository.find_mutation_receipt(&path, &id)? {
                return Ok(json!({ "operationId": receipt.operation_id, "requestHash": receipt.request_hash, "result": receipt.result, "recordedAt": receipt.recorded_at }));
            }
            match rt.lifecycle().find_mutation_receipt(&path, &id)? {
                Some(receipt) => Ok(receipt),
                None => Err(AgentError::new("TARGET_NOT_FOUND", format!("No change to this document was made under operationId {id}, so it is safe to send that change again."))),
            }
        }),
        // --- documents: lifecycle ---
        def(Library, DOCUMENT, "create", create_fields(), |rt, mut input| {
            input.entry("scope").or_insert_with(|| json!({"kind":"local","rootPath":rt.root}));
            let output = input.remove("outputPath");
            if let Some(path) = output.as_ref().and_then(Value::as_str) {
                let path = rt.repository.resolve(path, true)?;
                if !path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("pdf")) {
                    return Err(AgentError::new("INVALID_INPUT", "Choose a .pdf outputPath."));
                }
            }
            let mut result = if input["open"] == true { draft(rt,input) } else { create_document(rt,input) }?;
            if let Some(output) = output && result["ok"] != false && result["target"].is_object() {
                let mut export = Input::new();
                export.insert("target".into(), result["target"].clone());
                export.insert("outputPath".into(), output);
                match export_pdf(rt, export) {
                    Ok(pdf) => result["pdf"] = pdf,
                    Err(error) => result["pdfError"] = json!(format!("Document saved. Retry only export_pdf. {}", error.message)),
                }
            }
            Ok(result)
        }),
        def(Library, DOCUMENT, "open", vec![req("target", TARGET), with_default("view", Ty::Enum(&["pages", "continuous"]), json!("continuous"))], open_editor),
        def(CliOnly, DOCUMENT, "close_session", vec![req("sessionId", Ty::Uuid)], |_, input| {
            let id = input["sessionId"].as_str().unwrap_or_default();
            if !crate::editor_server::close(id) {
                return Err(AgentError::new("TARGET_NOT_FOUND", "No editor was opened with this sessionId: use the sessionId that open returned."));
            }
            Ok(json!({ "sessionId": id, "closed": true }))
        }),
        def(Library, DOCUMENT, "share_status", vec![req("target", TARGET)], |rt, input| {
            let path = rt.resolve(&path_of(&input))?;
            let status = underleaf_engine::share::share_status(&path);
            Ok(json!({
                "target": input["target"],
                "shared": status["shared"],
                "shareUrl": status["url"],
                "signedIn": underleaf_engine::share::status()["signedIn"],
                "source": "local",
            }))
        }),
        def(Library, DOCUMENT, "share", vec![req("target", TARGET), req("enabled", Ty::Bool)], |rt, input| {
            if input["enabled"] == false {
                let mut off = underleaf_engine::share::unpublish(&rt.resolve(&path_of(&input))?).map_err(share_error)?;
                off["target"] = input["target"].clone();
                return Ok(off);
            }
            let resolved = rt.resolve(&path_of(&input))?;
            let shared = underleaf_engine::share::publish(&resolved).map_err(share_error)?;
            Ok(json!({
                "target": input["target"],
                "shared": true,
                "shareUrl": shared["url"],
                "updated": shared["updated"],
                "note": "Give shareUrl to the person: anyone with it can read the document as it is now, as one continuous page, without signing in; nobody can edit it. Share again after changes to update the same link; share with enabled=false turns it off.",
            }))
        }),
        def(Scoped, DOCUMENT, "export_pdf", vec![req("target", TARGET), opt("outputPath", Ty::Str { min: 1, max: 1024 })], export_pdf),
        write(Library, DOCUMENT, "rename", { let mut f = lifecycle_fields(); f.push(req("title", Ty::Str { min: 0, max: 500 })); f }, |rt, input| {
            let mut request = lifecycle_request(&input);
            request.insert("title".into(), input["title"].clone());
            Ok(rt.lifecycle().rename(&Value::Object(request), &rt.actor())?)
        }),
        write(Library, DOCUMENT, "duplicate", lifecycle_fields(), |rt, input| Ok(rt.lifecycle().duplicate(&Value::Object(lifecycle_request(&input)), &rt.actor())?)),
        write(CliOnly, DOCUMENT, "star", { let mut f = lifecycle_fields(); f.push(req("starred", Ty::Bool)); f }, |rt, input| {
            let mut request = lifecycle_request(&input);
            request.insert("starred".into(), input["starred"].clone());
            Ok(rt.lifecycle().set_starred(&Value::Object(request), &rt.actor())?)
        }),
        write(Library, DOCUMENT, "trash", lifecycle_fields(), |rt, input| Ok(rt.lifecycle().trash(&Value::Object(lifecycle_request(&input)), &rt.actor())?)),
        write(Library, DOCUMENT, "restore", lifecycle_fields(), |rt, input| Ok(rt.lifecycle().restore(&Value::Object(lifecycle_request(&input)), &rt.actor())?)),
        write(CliOnly, DOCUMENT, "delete", { let mut f = lifecycle_fields(); f.push(req("confirmPermanent", Ty::True)); f }, |rt, input| Ok(rt.lifecycle().delete(&Value::Object(lifecycle_request(&input)), &rt.actor())?)),
        // --- applying operations ---
        write(Scoped, APPLY, "compose_brief", vec![req("target", TARGET), req("expectedRevision", Ty::Revision),
            req("brief", Ty::Obj), opt("reviewId", OPERATION_ID), opt("reason", Ty::Str { min: 1, max: 200 })], crate::brief::apply),
        write(Scoped, APPLY, "optimize_layout", vec![req("target", TARGET), req("expectedRevision", Ty::Revision),
            with_default("dryRun", Ty::Bool, json!(true)), opt("targetPages", Ty::Int { min: 1, max: 100000 }),
            opt("reviewId", OPERATION_ID), opt("reason", Ty::Str { min: 1, max: 200 })], crate::optimize::run),
        write(Scoped, APPLY,
            "operations",
            vec![
                with_default("apiVersion", Ty::Int { min: 1, max: 1 }, json!(1)),
                opt("operationId", OPERATION_ID),
                req("target", TARGET),
                req("expectedRevision", Ty::Revision),
                req("operations", Ty::Arr { max: 100 }),
                opt("reason", Ty::Str { min: 1, max: 200 }),
                opt("reviewId", OPERATION_ID),
            ],
            |rt, input| {
                let operations = input["operations"].clone();
                if lost_content(&operations) {
                    return Err(AgentError::new("INVALID_INPUT", LOST_CONTENT));
                }
                apply(rt, &input, operations)
            },
        ),
        write(Scoped, APPLY, "insert_markdown", markdown_fields(&["afterId", "beforeId"]), |rt, input| {
            apply_markdown(rt, &input, "insertMarkdown", &["markdown", "afterId", "beforeId"])
        }),
        write(Scoped, APPLY, "replace_markdown", markdown_fields(&["nodeIds"]), |rt, input| {
            apply_markdown(rt, &input, "replaceWithMarkdown", &["markdown", "nodeIds"])
        }),
    ];
    actions.push(def(Scoped, READ, "comment_list", vec![req("target", TARGET)], comment));
    let string = Ty::Str {min:1,max:8000};
    actions.push(def(Scoped, APPLY, "comment", vec![req("target",TARGET), opt("blockId",string),
        opt("quote",string),opt("threadId",Ty::Uuid),req("text",string)], comment).requires_choice("blockId", "threadId"));
    actions.push(def(Scoped, APPLY, "comment_resolve", vec![req("target",TARGET),req("threadId",Ty::Uuid)], comment));
    actions.push(def(Scoped, APPLY, "suggest_change", vec![req("target",TARGET),req("blockId",string),
        req("quote",string),req("replacement",Ty::Str {min:0,max:8000}),req("text",string)], comment));
    actions.extend(crate::extra::actions());
    actions
}

/// Prints the document as Export in the app does (export_pdf.rs); the PDF is written inside the root.
fn export_pdf(rt: &Runtime, input: Input) -> Result<Value, AgentError> {
    let document = rt.resolve(&path_of(&input))?;
    let output = match text(&input, "outputPath") {
        Some(path) => rt.repository.resolve(path, true)?,
        None => crate::export_pdf::default_output(&document),
    };
    // The PDF's name must work on every system the document may travel to, as a document's does.
    if let Some(problem) = output.file_name().and_then(|n| n.to_str()).and_then(underleaf_service::lifecycle::file_name_problem) {
        return Err(AgentError::new("INVALID_INPUT", problem.replacen("fileName", "outputPath's file name", 1)));
    }
    let printed = crate::export_pdf::print(&document, &output, &|_| {})?;
    Ok(json!({
        "problems": printed.problems,
        "target": input["target"],
        "outputPath": rt.relative(&printed.output),
        "path": printed.output.to_string_lossy(),
        "pageCount": printed.page_count,
        "byteLength": printed.byte_length,
    }))
}

fn share_error(message: String) -> AgentError {
    if message.starts_with("Sign in to Underleaf") || message.starts_with("Your Underleaf sign-in has ended") {
        return AgentError::new("NOT_SIGNED_IN", message).retryable()
            .recovery("Ask the person to sign in using Share in the app or underleaf login, then retry.");
    }
    AgentError::new("SHARE_FAILED", message)
}

fn lifecycle_request(input: &Input) -> Input {
    let mut request = Input::new();
    request.insert("target".into(), input["target"].clone());
    request.insert("expectedRevision".into(), input["expectedRevision"].clone());
    request.insert("operationId".into(), operation_id(input).into());
    request
}

/// Operations that arrived empty or as a bare null, number or boolean: the agent's program dropped what the model
/// wrote (Gemini through Antigravity does this with long nested writes). The same call again loses it again, so the
/// error says what happened and which call to send instead.
fn lost_content(operations: &Value) -> bool {
    operations.as_array().is_some_and(|list| list.is_empty() || list.iter().any(|o| o.is_null() || o.is_number() || o.is_boolean()))
}

const LOST_CONTENT: &str = "The operations arrived without their content, so nothing was changed. The content was lost before it reached Underleaf; its wording and characters are not the problem. To write text, call underleaf_apply action insert_markdown {expectedRevision, markdown, afterId?} or replace_markdown {expectedRevision, nodeIds, markdown}, one section per call. Send other operations one per call as operations:[{\"name\":…,\"args\":{…}}].";

/// One Markdown write with its arguments beside `action`. Gemini through Antigravity often loses the content of a
/// long write nested in `operations` (it arrives as `[null]`); plain text fields have nothing nested to lose.
fn markdown_fields(place: &[&'static str]) -> Vec<Field> {
    let mut fields = vec![
        req("target", TARGET),
        req("expectedRevision", Ty::Revision),
        req("markdown", Ty::Str { min: 1, max: underleaf_markdown::expand::MAX_CHARACTERS }),
        opt("operationId", OPERATION_ID),
        opt("reason", Ty::Str { min: 1, max: 200 }),
        opt("reviewId", OPERATION_ID),
    ];
    fields.extend(place.iter().map(|&name| match name {
        "nodeIds" => req(name, Ty::Arr { max: 100 }),
        _ => opt(name, Ty::Str { min: 1, max: 256 }),
    }));
    fields
}

fn apply_markdown(rt: &Runtime, input: &Input, name: &str, keys: &[&str]) -> Result<Value, AgentError> {
    let args: Input = keys.iter().filter_map(|&key| input.get(key).map(|value| (key.to_string(), value.clone()))).collect();
    apply(rt, input, json!([{ "name": name, "args": args }]))
}

fn apply(rt: &Runtime, input: &Input, operations: Value) -> Result<Value, AgentError> {
    apply_with_measurement(rt, input, operations, None)
}

pub(crate) fn apply_with_measurement(rt: &Runtime, input: &Input, operations: Value, measured: Option<&underleaf_document::DocumentState>) -> Result<Value, AgentError> {
    let path = path_of(input);
    let mut envelope = json!({
        "apiVersion": 1,
        "target": input["target"],
        "expectedRevision": input["expectedRevision"],
        "operationId": operation_id(input),
        "operations": operations,
    });
    if let Some(reason) = text(input, "reason").map(str::trim).filter(|r| !r.is_empty()) {
        envelope["reason"] = reason.into();
    }
    let mut result = rt.with_edit_report(&path, || match measured {
        Some(state) => rt.service().apply_measured(&envelope, &rt.actor(), state),
        None => rt.apply(&envelope),
    });
    // The desktop Agent tab already owns review for its scoped process.
    if rt.only.is_none() && result["ok"] == true && result.get("edited").is_some() {
        let op = envelope["operationId"].as_str().unwrap_or_default();
        let group = text(input, "reviewId").unwrap_or(op);
        let label = text(input,"reason").unwrap_or("Agent edits");
        if let Some((a,b)) = rt.repository.mutation_versions(&path,op)
            && let Ok(file) = rt.resolve(&path)
            && let Some(after) = rt.repository.read_revision(&path,&b) {
            match underleaf_engine::review_changes::record(&file,&after.id,group,op,(&a,&b),label,&result["edited"]) {
                Ok(()) => result["reviewId"] = json!(group),
                Err(error) => result["reviewWarning"] = json!(error),
            }
        }
    }
    Ok(result)
}

/// A document given to create, with what only a file needs filled in when left out: the version, schema
/// revision, a fresh id, the dates, and empty variables and publishing.
pub(crate) fn complete_document(document: &Value) -> Value {
    let Some(map) = document.as_object() else { return document.clone() };
    let mut map = map.clone();
    let now = time::OffsetDateTime::now_utc().format(&time::format_description::well_known::Rfc3339).unwrap_or_default();
    let defaults = [
        ("version", json!(2)),
        ("schemaRevision", json!(2)),
        ("id", json!(uuid::Uuid::new_v4().to_string())),
        ("title", json!("Untitled document")),
        ("variables", json!([])),
        ("publishing", json!({})),
        ("createdAt", json!(now)),
        ("updatedAt", json!(now)),
    ];
    for (key, value) in defaults {
        map.entry(key).or_insert(value);
    }
    // The file's own marker is not part of the document a create takes.
    map.remove("format");
    Value::Object(map)
}

fn create_document(rt: &Runtime, input: Input) -> Result<Value, AgentError> {
    let id = operation_id(&input);
    let mut request = Input::new();
    request.insert("scope".into(), input["scope"].clone());
    request.insert("operationId".into(), id.clone().into());
    if let Some(name) = input.get("fileName") {
        request.insert("fileName".into(), name.clone());
    }
    let starter = text(&input,"starter").map(crate::continuity::starter).transpose()?;
    let mut layout = Value::Null;
    if let Some(brief) = input.get("brief") {
        if ["starter","document","publishing","markdown"].iter().any(|key| input.contains_key(*key)) {
            return Err(AgentError::new("INVALID_INPUT", "Supply brief on its own, without starter, document, publishing or markdown."));
        }
        let (doc, measured) = crate::brief::prepare(brief)?;
        layout = measured;
        request.insert("document".into(), doc);
    } else {
        match (starter, input.get("document")) {
            (Some(_), Some(_)) => return Err(AgentError::new("INVALID_INPUT", "Use a starter with Markdown or supply a complete document.")),
            (starter, None) => {
                let publishing = starter.map(|s| s["publishing"].clone())
                    .unwrap_or_else(|| Value::Object(underleaf_engine::new_document_publishing()));
                let doc = json!({"title":input["title"],"publishing":publishing,
                    "content":[{"id":Uuid::new_v4().to_string(),"type":"p","children":[{"text":""}]}]});
                request.insert("document".into(), complete_document(&doc))
            }
            (None, Some(document)) => request.insert("document".into(), complete_document(document)),
        };
    }
    let mut intent = json!({
        "title": input.get("title"), "fileName": input.get("fileName"), "document": input.get("document"),
        "starter": input.get("starter"), "publishing": input.get("publishing"), "markdown": input.get("markdown"),
    });
    if let Some(brief) = input.get("brief") { intent["brief"] = brief.clone(); }
    let creation = rt.lifecycle().create_for_authoring(&Value::Object(request), &intent)?;
    let created = &creation.result;
    let path = created["target"]["path"].as_str().unwrap_or_default().to_string();
    let snapshot = rt.capture(&path)?;
    let markdown = text(&input, "markdown").filter(|m| !m.trim().is_empty());
    let publishing = input.get("publishing").and_then(Value::as_object).filter(|p| !p.is_empty()).cloned();
    if markdown.is_none() && publishing.is_none() {
        let mut result = created.as_object().cloned().unwrap_or_default();
        result.insert("fileDigest".into(), snapshot.file_digest.into());
        let mut shaped = crate::shape::shape_write_result(Value::Object(result));
        if input.contains_key("brief") {
            shaped["diagnostics"] = json!(rt.document_diagnostics(&path, &snapshot.document));
        }
        if creation.fresh && !layout.is_null() { shaped["layout"] = layout; }
        return Ok(shaped);
    }
    let content_id = format!("content:{}", underleaf_document::canonical::digest(&json!(id)));
    // A successful fill replaced the blank paragraph. Rebuilding the operations
    // from today's text would append a second draft or conflict with the receipt.
    if !creation.fresh && let Some(receipt) = rt.repository.find_mutation_receipt(&path, &content_id)? {
        let mut result = crate::shape::shape_write_result(receipt.result);
        result["target"] = created["target"].clone();
        return Ok(result);
    }
    if snapshot.file_digest != creation.initial_digest {
        return Err(AgentError::new("STALE_REVISION", "The created document has changed. Read it with underleaf_read document_read before editing it."));
    }
    let mut ops = Vec::new();
    if let Some(pub_patch) = publishing {
        ops.push(json!({ "name": "updatePublishing", "args": pub_patch }));
    }
    if let Some(markdown) = markdown {
        // A blank document holds one empty paragraph: replace it, so the paper starts at the top.
        let content = &snapshot.document.content;
        let blank = (content.len() == 1 && content[0]["type"] == "p" && content[0]["children"] == json!([{ "text": "" }])).then(|| content[0]["id"].clone());
        let operation = match blank {
            Some(blank) => json!({ "name": "replaceWithMarkdown", "args": { "nodeIds": [blank], "markdown": markdown } }),
            None => json!({ "name": "insertMarkdown", "args": { "markdown": markdown } }),
        };
        ops.push(operation);
    }
    let envelope = json!({
        "apiVersion": 1,
        "target": created["target"],
        "expectedRevision": { "fileDigest": snapshot.file_digest },
        "operationId": content_id,
        "operations": ops,
    });
    let result = rt.apply(&envelope);
    if result["ok"] != true {
        // The content was refused: take the blank document away again, so a corrected retry
        // with the same fileName doesn't meet a conflict with an empty file.
        let removed = result["error"]["code"] != "COMMIT_UNKNOWN" && rt.lifecycle().discard_created(&creation, &id);
        let mut result = result;
        if let Some(message) = result["error"]["message"].as_str() {
            let stop = if message.trim_end().ends_with(['.', '!', '?']) { "" } else { "." };
            let outcome = if removed { "Nothing was created." } else { "Read the existing document before retrying." };
            result["error"]["message"] = format!("{}{stop} {outcome}", message.trim_end()).into();
        }
        return Ok(crate::shape::shape_write_result(result));
    }
    // Answer like a create without Markdown: where the document is and which revision it is at.
    let mut shaped = crate::shape::shape_write_result(result);
    if let Some(map) = shaped.as_object_mut() {
        map.entry("target").or_insert_with(|| created["target"].clone());
        if let Some(document_id) = created.get("documentId") {
            map.entry("documentId").or_insert_with(|| document_id.clone());
        }
    }
    Ok(shaped)
}

fn create_fields() -> Vec<Field> {
    vec![
        opt("scope", Ty::Scope),
        with_default("open", Ty::Bool, json!(false)),
        opt("view", Ty::Enum(&["pages","continuous"])),
        with_default("title", Ty::Str { min: 0, max: 500 }, json!("Untitled document")),
        opt("operationId", OPERATION_ID),
        opt("starter", Ty::Str { min: 1, max: 80 }),
        opt("publishing", Ty::Obj),
        opt("document", Ty::Obj),
        opt("brief", Ty::Obj),
        opt("outputPath", Ty::Str { min: 1, max: 1024 }),
        opt("fileName", Ty::Str { min: 1, max: 200 }),
        opt("markdown", Ty::Str { min: 0, max: 2_000_000 }),
        opt("expectedRevision", Ty::Obj),
    ]
}

fn draft(rt: &Runtime, mut input: Input) -> Result<Value, AgentError> {
    let view = input.remove("view").unwrap_or(json!("continuous"));
    let mut created = create_document(rt, input)?;
    if created["ok"] == false { return Ok(created); }
    let mut open = Input::new();
    open.insert("target".into(), created["target"].clone());
    open.insert("view".into(), view);
    match open_editor(rt, open) {
        Ok(editor) => {
            for key in ["sessionId", "editorUrl", "note"] { created[key] = editor[key].clone(); }
        }
        // Creation succeeded. Never prompt a retry that duplicates the document.
        Err(error) => created["editorWarning"] = json!(format!("Saved. Retry only open with this target. {}", error.message)),
    }
    Ok(created)
}

fn open_editor(rt: &Runtime, input: Input) -> Result<Value, AgentError> {
    let path = path_of(&input);
    rt.capture(&path)?;
    let resolved = rt.resolve(&path)?;
    // The editor as a web page served by this process (editor_server.rs), for the browser in the
    // agent's app or the person's own. The address outlives this server (editor_lasting.rs).
    let opened = crate::editor_server::open(&resolved, 0).map_err(|e| AgentError::new("OPEN_FAILED", e))?;
    // `view: continuous` shows one long page with no page breaks, like a web page (pages are what prints).
    let mut url = opened.url;
    if let Some(view) = text(&input, "view") {
        url.push_str("&view=");
        url.push_str(view);
    }
    Ok(json!({
        "target": input["target"],
        "path": resolved.to_string_lossy(),
        "editorUrl": url,
        "sessionId": opened.session_id,
        "note": "Show editorUrl in the built-in browser side panel now. Reuse the existing tab for this document. Only if no panel is available, give one private local link. Edits sync live.",
    }))
}

fn comment(rt: &Runtime, mut input: Input) -> Result<Value,AgentError> {
    if input["action"] == "comment" {
        let reply = input.contains_key("threadId");
        if reply == input.contains_key("blockId") || (reply && input.contains_key("quote")) {
            return Err(AgentError::new("INVALID_INPUT","Use blockId and optional quote for a note, or just threadId for a reply."));
        }
        input.insert("action".into(),json!(if reply {"comment_reply"} else {"comment_add"}));
    }
    let path = rt.resolve(&path_of(&input))?;
    input.insert("chipi".into(),json!(rt.only.is_some()));
    underleaf_engine::review::command(&path,&Value::Object(input),true)
        .map_err(|e|AgentError::new("INVALID_INPUT",e))
}

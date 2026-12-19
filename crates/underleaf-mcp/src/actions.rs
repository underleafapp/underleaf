//! The tool actions: what each accepts and what it does.

use serde_json::{json, Map, Value};
use underleaf_service::contracts::AgentError;
use uuid::Uuid;

use crate::assets;
use crate::input::{opt, req, with_default, Field, Ty, OPERATION_ID, TARGET};
use crate::runtime::Runtime;

type Input = Map<String, Value>;
type Run = fn(&Runtime, Input) -> Result<Value, AgentError>;

pub struct ActionDef {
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

pub(crate) fn def(tool: &'static str, name: &'static str, fields: Vec<Field>, run: Run) -> ActionDef {
    ActionDef { tool, name, fields, resolve_revision: false, run }
}

pub(crate) fn write(tool: &'static str, name: &'static str, fields: Vec<Field>, run: Run) -> ActionDef {
    ActionDef { tool, name, fields, resolve_revision: true, run }
}

fn lifecycle_fields() -> Vec<Field> {
    vec![req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", OPERATION_ID)]
}

fn text<'a>(input: &'a Input, key: &str) -> Option<&'a str> {
    input.get(key).and_then(Value::as_str)
}

fn path_of(input: &Input) -> String {
    input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str).unwrap_or_default().to_string()
}

pub(crate) fn operation_id(input: &Input) -> String {
    text(input, "operationId").map(String::from).unwrap_or_else(|| Uuid::new_v4().to_string())
}

/// The error a failed service result becomes when a tool must return a value.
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
        def(READ, "document_recent", vec![], crate::continuity::recent),
        def(READ, "document_starters", vec![opt("query", Ty::Str {min:0,max:200}),opt("starter", Ty::Str {min:1,max:80})], crate::continuity::starters),
        def(READ, "document_preview", vec![req("target", TARGET), with_default("page", Ty::Int { min: 1, max: 100000 }, json!(1))], crate::inspect::render),
        def(READ, "document_layout", vec![req("target", TARGET), with_default("offset", Ty::Int { min: 0, max: 1000000 }, json!(0)),
            with_default("limit", Ty::Int { min: 1, max: 1000 }, json!(200))], crate::inspect::render),
        def(READ, "document_outline", vec![req("target", TARGET)], crate::outline::outline),
        def(READ, "document_section", vec![req("target", TARGET), req("headingId", Ty::Str { min: 1, max: 128 }),
            with_default("offset", Ty::Int { min: 0, max: 1_000_000 }, json!(0)),
            with_default("limit", Ty::Int { min: 1, max: 1000 }, json!(100))], crate::outline::section),
        // --- discovery ---
        def(READ, "capabilities", vec![opt("targetKind", Ty::Enum(&["local"]))], |rt, _| Ok(rt.capabilities_summary())),
        def(READ, "operation", vec![req("operationId", Ty::Str { min: 1, max: 128 })], |_, input| {
            let id = text(&input, "operationId").unwrap_or_default();
            let found = assets::CAPABILITIES["operations"].as_array().into_iter().flatten().find(|op| op["id"] == id);
            Ok(found.cloned().unwrap_or_else(|| json!({ "available": false, "operationId": id })))
        }),
        def(READ, "node_schema", vec![req("nodeType", Ty::Str { min: 1, max: 128 })], |_, input| {
            let node_type = text(&input, "nodeType").unwrap_or_default();
            Ok(assets::NODE_SCHEMAS.get(node_type).cloned().unwrap_or_else(|| json!({ "available": false, "nodeType": node_type })))
        }),
        def(READ, "fonts", vec![], |_, _| Ok(assets::FONTS.clone())),
        def(READ, "formats", vec![], |_, _| Ok(assets::FORMATS.clone())),
        // --- documents: reading ---
        def(
            READ,
            "document_list",
            vec![
                req("scope", Ty::Scope),
                opt("query", Ty::Str { min: 0, max: 200 }),
                opt("cursor", Ty::Str { min: 0, max: 1024 }),
                with_default("limit", Ty::Int { min: 1, max: 100 }, json!(20)),
                with_default("includeTrashed", Ty::Bool, json!(false)),
            ],
            |rt, input| rt.lifecycle().list(&Value::Object(input), &rt.actor()).map_err(Into::into),
        ),
        def(
            READ,
            "document_read",
            vec![
                req("target", TARGET),
                opt("expectedRevision", Ty::Str { min: 0, max: 1000 }),
                with_default("offset", Ty::Int { min: 0, max: 1_000_000 }, json!(0)),
                opt("limit", Ty::ClampedInt { min: 1, max: 100_000 }),
                with_default("maxBytes", Ty::Int { min: 1024, max: 2_000_000 }, json!(250_000)),
                with_default("format", Ty::Enum(&["json", "markdown", "compact"]), json!("json")),
            ],
            |rt, input| {
                let compact = matches!(text(&input, "format"), Some("markdown" | "compact"));
                let mut request = page(&input);
                if compact { request.insert("format".into(), "compact".into()); }
                let limit = input.get("limit").and_then(Value::as_u64).map(|l| l.min(1000)).unwrap_or(if compact { 1000 } else { 20 });
                request.insert("limit".into(), json!(limit));
                let read = rt.read(&Value::Object(request))?;
                Ok(rt.shape_read(read, compact))
            },
        ),
        def(READ, "document_check", vec![req("target", TARGET)], |rt, input| rt.check(&path_of(&input))),
        def(READ, "editor_context", vec![opt("target", TARGET)], |rt, input| {
            let path = input.contains_key("target").then(|| rt.resolve(&path_of(&input))).transpose()?;
            crate::editor_server::context(rt, path.as_deref())
        }),
        def(READ, "editor_selection", vec![opt("target", TARGET)], |rt, input| {
            let path = input.contains_key("target").then(|| rt.resolve(&path_of(&input))).transpose()?;
            crate::editor_server::selection(path.as_deref())
        }),
        def(READ, "document_link", vec![req("target", TARGET)], |rt, input| {
            let path = path_of(&input);
            rt.capture(&path)?;
            Ok(json!({ "target": { "kind": "local", "path": path }, "path": rt.resolve(&path)?.to_string_lossy() }))
        }),
        def(READ, "document_publishing", vec![req("target", TARGET)], |rt, input| {
            let snapshot = rt.capture(&path_of(&input))?;
            Ok(json!({ "target": input["target"], "revision": snapshot.revision, "publishing": snapshot.document.publishing }))
        }),
        def(READ, "document_variables", vec![req("target", TARGET)], |rt, input| {
            let snapshot = rt.capture(&path_of(&input))?;
            Ok(json!({ "target": input["target"], "revision": snapshot.revision, "variables": snapshot.document.variables }))
        }),
        def(READ, "receipt", vec![req("target", TARGET), req("operationId", Ty::Str { min: 1, max: 128 })], |rt, input| {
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
        def(DOCUMENT, "create", create_fields(), create_document),
        def(DOCUMENT, "draft", {
            let mut fields = create_fields();
            fields.push(opt("view", Ty::Enum(&["pages", "continuous"])));
            fields
        }, draft),
        def(DOCUMENT, "open", vec![req("target", TARGET), opt("view", Ty::Enum(&["pages", "continuous"]))], open_editor),
        def(DOCUMENT, "close_session", vec![req("sessionId", Ty::Uuid)], |_, input| {
            let id = input["sessionId"].as_str().unwrap_or_default();
            if !crate::editor_server::close(id) {
                return Err(AgentError::new("TARGET_NOT_FOUND", "No editor was opened with this sessionId: use the sessionId that open returned."));
            }
            Ok(json!({ "sessionId": id, "closed": true }))
        }),
        def(DOCUMENT, "share", vec![req("target", TARGET)], |rt, input| {
            let resolved = rt.resolve(&path_of(&input))?;
            let shared = underleaf_engine::share::publish(&resolved).map_err(share_error)?;
            Ok(json!({
                "target": input["target"],
                "shareUrl": shared["url"],
                "updated": shared["updated"],
                "note": "Give shareUrl to the person: anyone with it can read the document as it is now, as one continuous page, without signing in; nobody can edit it. Share again after changes to update the same link; unshare turns it off.",
            }))
        }),
        def(DOCUMENT, "unshare", vec![req("target", TARGET)], |rt, input| {
            let resolved = rt.resolve(&path_of(&input))?;
            let result = underleaf_engine::share::unpublish(&resolved).map_err(share_error)?;
            Ok(json!({ "target": input["target"], "shared": false, "removed": result.get("removed").cloned().unwrap_or(Value::Null) }))
        }),
        def(DOCUMENT, "export_pdf", vec![req("target", TARGET), opt("outputPath", Ty::Str { min: 1, max: 1024 })], export_pdf),
        write(DOCUMENT, "rename", { let mut f = lifecycle_fields(); f.push(req("title", Ty::Str { min: 0, max: 500 })); f }, |rt, input| {
            let mut request = lifecycle_request(&input);
            request.insert("title".into(), input["title"].clone());
            Ok(rt.lifecycle().rename(&Value::Object(request), &rt.actor())?)
        }),
        write(DOCUMENT, "duplicate", lifecycle_fields(), |rt, input| Ok(rt.lifecycle().duplicate(&Value::Object(lifecycle_request(&input)), &rt.actor())?)),
        write(DOCUMENT, "star", { let mut f = lifecycle_fields(); f.push(req("starred", Ty::Bool)); f }, |rt, input| {
            let mut request = lifecycle_request(&input);
            request.insert("starred".into(), input["starred"].clone());
            Ok(rt.lifecycle().set_starred(&Value::Object(request), &rt.actor())?)
        }),
        write(DOCUMENT, "trash", lifecycle_fields(), |rt, input| Ok(rt.lifecycle().trash(&Value::Object(lifecycle_request(&input)), &rt.actor())?)),
        write(DOCUMENT, "restore", lifecycle_fields(), |rt, input| Ok(rt.lifecycle().restore(&Value::Object(lifecycle_request(&input)), &rt.actor())?)),
        write(DOCUMENT, "delete", { let mut f = lifecycle_fields(); f.push(req("confirmPermanent", Ty::True)); f }, |rt, input| Ok(rt.lifecycle().delete(&Value::Object(lifecycle_request(&input)), &rt.actor())?)),
        // --- applying operations ---
        write(
            APPLY,
            "operations",
            vec![
                with_default("apiVersion", Ty::Int { min: 1, max: 1 }, json!(1)),
                opt("operationId", OPERATION_ID),
                req("target", TARGET),
                req("expectedRevision", Ty::Revision),
                req("operations", Ty::Arr { max: 100 }),
                opt("reason", Ty::Str { min: 1, max: 200 }),
            ],
            |rt, input| {
                let operations = input["operations"].clone();
                apply(rt, &input, operations)
            },
        ),
        write(
            APPLY,
            "set_publishing",
            vec![req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", OPERATION_ID), opt("reason", Ty::Str { min: 0, max: 200 }), req("publishing", Ty::Obj)],
            |rt, input| {
                let operations = json!([{ "name": "updatePublishing", "args": input["publishing"] }]);
                apply(rt, &input, operations)
            },
        ),
        write(
            APPLY,
            "set_variables",
            vec![req("target", TARGET), req("expectedRevision", Ty::Revision), opt("operationId", OPERATION_ID), opt("reason", Ty::Str { min: 0, max: 200 }), req("variables", Ty::Arr { max: 200 })],
            |rt, input| {
                let valid = input["variables"].as_array().into_iter().flatten().all(|v| v.as_object().is_some_and(|m| m.len() == 2 && m.get("key").is_some_and(Value::is_string) && m.get("value").is_some_and(Value::is_string)));
                if !valid {
                    return Err(AgentError::new("INVALID_INPUT", "The tool input does not match its schema (variables: each variable is {key, value} with string values). Fields for action set_variables: set_variables{target,expectedRevision,operationId?,reason?,variables} (a name ending in ? is optional)."));
                }
                let operations = json!([{ "name": "setVariables", "args": { "variables": input["variables"] } }]);
                apply(rt, &input, operations)
            },
        ),
    ];
    for action in actions.iter_mut().filter(|a| a.tool == APPLY) {
        action.fields.push(opt("reviewId", Ty::Str {min:1,max:128}));
    }
    for name in ["comment_list","comment_add","comment_reply","comment_resolve","suggest_change"] {
        let mut fields = vec![req("target", TARGET)];
        let string = Ty::Str { min: 1, max: 8000 };
        if matches!(name,"comment_add"|"suggest_change") {
            fields.push(req("blockId", string));
            if name == "suggest_change" {
                fields.push(req("quote", string));
                fields.push(req("replacement", Ty::Str {min:0,max:8000}));
            } else { fields.push(opt("quote", string)); }
        }
        if matches!(name,"comment_reply"|"comment_resolve") { fields.push(req("threadId", Ty::Uuid)); }
        if !matches!(name,"comment_list"|"comment_resolve") { fields.push(req("text", string)); }
        actions.push(def(if name=="comment_list" {READ} else {APPLY},name,fields,comment));
    }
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
    let problems = rt.print_problems(&path_of(&input), &printed.problems);
    Ok(json!({
        "problems": problems,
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

fn apply(rt: &Runtime, input: &Input, operations: Value) -> Result<Value, AgentError> {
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
    let mut result = rt.with_edit_report(&path, || crate::preview::apply(rt, &envelope));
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
fn complete_document(document: &Value) -> Value {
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
    match (starter, input.get("document")) {
        (Some(_), Some(_)) => return Err(AgentError::new("INVALID_INPUT", "Use a starter with Markdown or supply a complete document.")),
        (Some(starter), None) => {
            let doc = json!({"title":input["title"],"publishing":starter["publishing"],
                "content":[{"id":Uuid::new_v4().to_string(),"type":"p","children":[{"text":""}]}]});
            request.insert("document".into(), complete_document(&doc))
        }
        (None, Some(document)) => request.insert("document".into(), complete_document(document)),
        (None, None) => request.insert("title".into(), input["title"].clone()),
    };
    let created = rt.lifecycle().create(&Value::Object(request), &rt.actor())?;
    let path = created["target"]["path"].as_str().unwrap_or_default().to_string();
    let read = rt.read(&json!({ "target": created["target"], "offset": 0, "limit": 2, "maxBytes": 250_000, "format": "json" }))?;
    let markdown = text(&input, "markdown").filter(|m| !m.trim().is_empty());
    let Some(markdown) = markdown else {
        let mut result = created.as_object().cloned().unwrap_or_default();
        if let Some(digest) = read.get("fileDigest") {
            result.insert("fileDigest".into(), digest.clone());
        }
        return Ok(crate::shape::shape_write_result(Value::Object(result)));
    };
    // A blank document holds one empty paragraph: replace it, so the paper starts at the top.
    let content = read["content"].as_array().cloned().unwrap_or_default();
    let blank = (content.len() == 1 && content[0]["children"] == json!([{ "text": "" }])).then(|| content[0]["id"].clone());
    let operation = match blank {
        Some(blank) => json!({ "name": "replaceWithMarkdown", "args": { "nodeIds": [blank], "markdown": markdown } }),
        None => json!({ "name": "insertMarkdown", "args": { "markdown": markdown } }),
    };
    let expected = match read.get("fileDigest") {
        Some(digest) => json!({ "fileDigest": digest }),
        None => json!({ "revision": created["revision"] }),
    };
    let envelope = json!({
        "apiVersion": 1,
        "target": created["target"],
        "expectedRevision": expected,
        "operationId": format!("{id}:content"),
        "operations": [operation],
    });
    let result = crate::preview::apply(rt, &envelope);
    if result["ok"] != true {
        // The content was refused: take the blank document away again, so a corrected retry
        // with the same fileName doesn't meet a conflict with an empty file.
        rt.lifecycle().discard_created(&path);
        let mut result = result;
        if let Some(message) = result["error"]["message"].as_str() {
            let stop = if message.trim_end().ends_with(['.', '!', '?']) { "" } else { "." };
            result["error"]["message"] = format!("{}{stop} Nothing was created.", message.trim_end()).into();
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
        req("scope", Ty::Scope),
        with_default("title", Ty::Str { min: 0, max: 500 }, json!("Untitled document")),
        opt("operationId", OPERATION_ID),
        opt("starter", Ty::Str { min: 1, max: 80 }),
        opt("document", Ty::Obj),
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
            for key in ["sessionId", "editorUrl"] { created[key] = editor[key].clone(); }
        }
        // Creation succeeded. Never prompt a retry that duplicates the document.
        Err(error) => created["editorWarning"] = json!(error.message),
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
        url.push_str(if url.contains('?') { "&view=" } else { "?view=" });
        url.push_str(view);
    }
    Ok(json!({
        "target": input["target"],
        "path": resolved.to_string_lossy(),
        "editorUrl": url,
        "sessionId": opened.session_id,
        "note": "Open editorUrl in your app's built-in browser, or give it to the person: the full Underleaf editor for this file. The address stays the same: if this server stops, the page waits and carries on once it (or the next one) is back, and calling open again brings it back. Your writes show there within a second and the person's edits are saved to the file (read again before your next write). When asked about highlighted text, use underleaf_read editor_selection. The Underleaf app, when installed, opens the file too.",
    }))
}

fn comment(rt: &Runtime, input: Input) -> Result<Value,AgentError> {
    let path = rt.resolve(&path_of(&input))?;
    underleaf_engine::review::command(&path,&Value::Object(input),true)
        .map_err(|e|AgentError::new("INVALID_INPUT",e))
}

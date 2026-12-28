//! The agent runtime over local files: every tool action, validated and run against the Rust
//! services.

use std::path::{Path, PathBuf};

use serde_json::{json, Map, Value};
use underleaf_check::check_document;
use underleaf_service::apply::OperationService;
use underleaf_service::contracts::{Actor, AgentError, Source};
use underleaf_service::lifecycle::Lifecycle;
use underleaf_service::read::read_document;
use underleaf_service::repository::LocalRepository;
use underleaf_store::history::stored_digests;

use crate::actions::{self, ActionDef};
use crate::assets;
use crate::edit_report::edit_report;
use crate::input::{self, validate};
use crate::result::{self, ToolOutput};
use crate::shape::{shape_compact_read, shape_write_result};

pub struct Runtime {
    pub root: PathBuf,
    pub repository: LocalRepository,
    pub(crate) actions: Vec<ActionDef>,
    pub(crate) inspections: crate::inspect::Cache,
    /// Set when the app runs an agent on one document (`--document`): writes may change only that file, and
    /// nothing may be deleted, so a request on one document can't edit or remove the others in the folder.
    pub only: Option<PathBuf>,
}

fn is_hex(text: &str) -> bool {
    (8..=64).contains(&text.len()) && text.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

impl Runtime {
    pub fn new(root: impl Into<PathBuf>) -> Runtime {
        let root = root.into();
        // The store checks both the configured spelling and its canonical path
        // (e.g. /var and /private/var on macOS), then verifies real ancestors.
        let repository = LocalRepository::new(root.clone());
        let root = root.canonicalize().unwrap_or(root);
        Runtime { repository, root, actions: actions::all(), only: None, inspections: Default::default() }
    }

    /// Limits writes to `document` (see `only`).
    pub fn scoped(mut self, document: Option<PathBuf>) -> Runtime {
        self.only = document.map(|d| d.canonicalize().unwrap_or(d));
        self
    }

    /// Refuses a write outside the one document this agent was given.
    fn check_scope(&self, definition: &ActionDef, input: &Map<String, Value>) -> Result<(), AgentError> {
        let Some(only) = &self.only else { return Ok(()) };

        let name = only.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        // A share link makes the document public: only the person turns one on or off (Share in the app).
        if definition.name == "share" {
            return Err(AgentError::new("FORBIDDEN", format!("In the app an agent can't share {name} or turn its link off. Ask the person to press Share in the header.")));
        }
        if !crate::surface::available_in_app(definition) {
            return Err(AgentError::new("FORBIDDEN", format!("This agent can edit only {name}. To use {}, ask the person to run it from the library or CLI.", definition.name)));
        }
        if definition.tool == "underleaf_read" { return Ok(()); }
        if let Some(path) = input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str) {
            let resolved = self.resolve(path)?;
            let resolved = resolved.canonicalize().unwrap_or(resolved);
            if &resolved != only {
                return Err(AgentError::new("FORBIDDEN", format!("In the app an agent may change only the open document, {name}; other documents can be read but not changed.")));
            }
        }
        // A file the action writes must not be another document, its history or a file it would replace.
        for key in ["outputPath", "destinationPath"] {
            let Some(path) = input.get(key).and_then(Value::as_str) else { continue };
            let lower = path.to_lowercase();
            let hidden = std::path::Path::new(path).components().any(|c| c.as_os_str().to_string_lossy().starts_with('.') && c.as_os_str() != "." && c.as_os_str() != "..");
            if lower.ends_with(".underleaf") || lower.ends_with(".uleaf") || hidden || input.get("overwrite") == Some(&Value::Bool(true)) {
                return Err(AgentError::new("FORBIDDEN", format!("In the app an agent can't write {key} over a document, a hidden file or an existing file.")));
            }
        }
        Ok(())
    }

    pub fn actor(&self) -> Actor {
        Actor::new(Source::Mcp)
    }

    pub fn lifecycle(&self) -> Lifecycle<'_> {
        Lifecycle::new(&self.repository)
    }

    pub fn service(&self) -> OperationService<'_> {
        OperationService::new(&self.repository)
    }

    pub fn resolve(&self, path: &str) -> Result<PathBuf, AgentError> {
        self.repository.resolve(path, false)
    }

    /// Calls one tool: validates its input against the action's fields, runs it, shapes the answer.
    pub fn call(&self, tool: &str, arguments: &Value) -> ToolOutput {
        self.answer(tool, arguments, false)
    }

    pub(crate) fn call_mcp(&self, tool: &str, arguments: &Value) -> ToolOutput {
        self.answer(tool, arguments, true)
    }

    fn answer(&self, tool: &str, arguments: &Value, mcp: bool) -> ToolOutput {
        match self.run(tool, arguments, mcp) {
            Ok(value) if tool == "underleaf_read" && (arguments["action"] == "document_preview" || value["png"].is_string()) => result::preview(value),
            Ok(value) => result::success(value),
            Err(error) => result::failure(&error),
        }
    }

    fn run(&self, tool: &str, arguments: &Value, mcp: bool) -> Result<Value, AgentError> {
        let empty = Map::new();
        let args = match arguments {
            Value::Object(map) => map,
            Value::Null => &empty,
            _ => return Err(AgentError::new("INVALID_INPUT", "The tool input does not match its schema ((input): Invalid input: expected object).")),
        };
        let definitions: Vec<&ActionDef> = self.actions.iter().filter(|a| a.tool == tool).collect();
        if definitions.is_empty() {
            return Err(AgentError::new("INVALID_INPUT", format!("Unknown tool {tool}.")));
        }
        let (definition, mut input) = {
            let selected = args.get("action").and_then(Value::as_str);
            let Some(definition) = definitions.iter().find(|a| Some(a.name) == selected) else {
                let visible = |a: &ActionDef| (!mcp || !crate::surface::cli_only(a.name)) && (self.only.is_none() || crate::surface::available_in_app(a));
                let alternatives: Vec<_> = self.actions.iter()
                    .filter(|a| Some(a.name) == selected && visible(a))
                    .map(|a| format!("{} {}", a.tool, self.signature(a)))
                    .collect();
                let hint = if alternatives.is_empty() {
                    let names: Vec<_> = definitions.iter().filter(|a| visible(a)).map(|a| a.name).collect();
                    format!("{tool} requires an action. Valid actions: {}.", names.join(", "))
                } else {
                    format!("Use {}.", alternatives.join(" or "))
                };
                return Err(AgentError::new("INVALID_INPUT", hint));
            };
            let mut rest = args.clone();
            rest.shift_remove("action");
            (*definition, rest)
        };
        // Interactive MCP clients get a live editor. CLI and library creates stay headless.
        if mcp && definition.name == "create" {
            input.entry("open").or_insert(Value::Bool(true));
        }
        if mcp && definition.name == "document_read" {
            input.entry("format").or_insert_with(|| json!("markdown"));
        }
        if mcp && crate::surface::cli_only(definition.name) {
            return Err(AgentError::new("FORBIDDEN","This action is available only from the local command line."));
        }
        if let Some(path) = &self.only && definition.fields.iter().any(|f| f.name == "target") {
            input.entry("target").or_insert_with(|| json!({"kind":"local","path":path}));
        }
        if let Some(target) = input::coerce(&input::TARGET, input.get("target")) {
            input.insert("target".into(), target);
        }
        self.check_scope(definition, &input)?;
        if definition.resolve_revision {
            self.resolve_revision_input(&mut input)?;
        }
        // A file that no longer reads has no revision to send: the write itself then says how to repair it.
        if !input.contains_key("expectedRevision")
            && definition.fields.iter().any(|f| f.required && f.name == "expectedRevision" && matches!(f.ty, input::Ty::Revision))
            && let Some(path) = input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str)
            && self.repository.read(path).is_err_and(|e| e.code == "DOCUMENT_INVALID")
        {
            input.insert("expectedRevision".into(), json!({ "fileDigest": "0".repeat(64) }));
        }
        let mut validated = validate(&definition.fields, &input).map_err(|issues| {
            let issues = issues
                .into_iter()
                .map(|issue| {
                    if issue.starts_with("expectedRevision: Invalid input: expected unknown, received undefined") {
                        "expectedRevision is required: send the expectedRevision that underleaf_read action document_read (or your last write) returned".to_string()
                    } else {
                        issue
                    }
                })
                .collect();
            let hint = format!("Fields for action {}: {} (a name ending in ? is optional).", definition.name, self.signature(definition));
            self.input_error(issues, &hint)
        })?;
        if definition.name.starts_with("comment") || definition.name == "suggest_change" {
            validated.insert("action".into(), json!(definition.name));
        }
        (definition.run)(self, validated)
    }

    fn signature(&self, action: &ActionDef) -> String {
        if self.only.is_none() {
            return input::signature(action.name, &action.fields);
        }
        let fields = action.fields.iter()
            .filter(|f| !matches!(f.name, "reviewId" | "overwrite") && (f.name != "target" || action.tool == "underleaf_read"))
            .cloned().map(|mut f| {
                if f.name == "target" { f.required = false; }
                f
            }).collect::<Vec<_>>();
        input::signature(action.name, &fields)
    }

    fn input_error(&self, issues: Vec<String>, hint: &str) -> AgentError {
        let detail: String = issues.iter().take(6).cloned().collect::<Vec<_>>().join("; ").chars().take(800).collect();
        let hint: String = hint.chars().take(600).collect();
        AgentError::new("INVALID_INPUT", format!("The tool input does not match its schema{}. {hint}", if detail.is_empty() { String::new() } else { format!(" ({detail})") }))
    }

    /// Revisions as agents copy them: a 16-character digest, a bare digest string, or the document revision
    /// "sha256:…". A short digest is resolved exactly, to the file's current digest or one version history keeps;
    /// one that matches none passes through (the write is then refused as stale) and one that matches several
    /// is refused. Never a near match.
    fn resolve_revision_input(&self, input: &mut Map<String, Value>) -> Result<(), AgentError> {
        let Some(path) = input.get("target").and_then(|t| t.get("path")).and_then(Value::as_str).map(String::from) else { return Ok(()) };
        let Some(expected) = input.get("expectedRevision").cloned() else { return Ok(()) };
        let expected = match &expected {
            Value::String(text) => {
                let text = text.trim();
                if text.starts_with("sha256:") {
                    json!({ "revision": text })
                } else if is_hex(&text.to_lowercase()) {
                    json!({ "fileDigest": text.to_lowercase() })
                } else {
                    expected.clone()
                }
            }
            other => other.clone(),
        };
        let prefix = expected.get("fileDigest").and_then(Value::as_str).map(str::to_lowercase);
        let Some(prefix) = prefix.filter(|p| is_hex(p) && p.len() != 64) else {
            input.insert("expectedRevision".into(), expected);
            return Ok(());
        };
        let mut resolved = expected.as_object().cloned().unwrap_or_default();
        if let Ok(Some(snapshot)) = self.repository.read(&path) {
            if snapshot.file_digest.starts_with(&prefix) {
                resolved.insert("fileDigest".into(), snapshot.file_digest.into());
                input.insert("expectedRevision".into(), Value::Object(resolved));
                return Ok(());
            }
        }
        let stored: Vec<String> = self.resolve(&path).ok().map(|file| stored_digests(&file).into_iter().filter(|d| d.starts_with(&prefix)).collect()).unwrap_or_default();
        if stored.len() > 1 {
            return Err(AgentError::new("INVALID_INPUT", format!("The tool input does not match its schema (expectedRevision: fileDigest {prefix} matches {} versions; pass the expectedRevision your last write or read returned.).", stored.len())));
        }
        resolved.insert("fileDigest".into(), stored.first().cloned().unwrap_or(prefix).into());
        input.insert("expectedRevision".into(), Value::Object(resolved));
        Ok(())
    }

    // --- shared document operations ---------------------------------------------------------

    /// Applies a write envelope and returns the service's result.
    pub fn apply(&self, envelope: &Value) -> Value {
        self.service().apply(envelope, &self.actor())
    }

    pub fn capture(&self, path: &str) -> Result<underleaf_service::repository::Snapshot, AgentError> {
        self.repository.read(path)?.ok_or_else(|| AgentError::new("TARGET_NOT_FOUND", "The selected document does not exist."))
    }

    pub fn read(&self, request: &Value) -> Result<Value, AgentError> {
        read_document(&self.repository, request)
    }

    pub fn check(&self, path: &str) -> Result<Value, AgentError> {
        let snapshot = self.capture(path)?;
        let diagnostics = self.document_diagnostics(path, &snapshot.document);
        Ok(json!({ "target": { "kind": "local", "path": path }, "revision": snapshot.revision,
            "expectedRevision": { "fileDigest": snapshot.file_digest }, "diagnostics": diagnostics }))
    }

    pub(crate) fn document_diagnostics(&self, path: &str, document: &underleaf_document::UnderleafDocument) -> Vec<Value> {
        let content = Value::Array(document.content.clone());
        let publishing = Value::Object(document.publishing.clone());
        let mut found = check_document(&content, Some(&publishing));
        // Files beside the document are only known here, where its folder is.
        if let Some(folder) = self.repository.resolve(path, false).ok().as_deref().and_then(Path::parent) {
            found.extend(underleaf_check::missing_image_files(&document.content, folder));
        }
        found.iter().take(500).map(|d| d.to_json()).collect()
    }

    /// What document_check reports as errors: the parts a PDF of this document prints wrongly.
    /// With what the printing page itself could not draw (a diagram that would not render, an image that would not
    /// load), which the check can't know without drawing.
    pub fn print_problems(&self, path: &str, printed: &[Value]) -> Vec<Value> {
        let diagnostics = self.capture(path).map(|s| self.document_diagnostics(path, &s.document)).unwrap_or_default();
        Self::combine_problems(diagnostics, printed)
    }

    pub(crate) fn combine_problems(diagnostics: Vec<Value>, printed: &[Value]) -> Vec<Value> {
        let mut problems: Vec<Value> = diagnostics.into_iter().filter(|d| d["severity"] == "error").collect();
        for seen in printed {
            let block = seen["blockId"].as_str();
            // A problem the check already names for this block is not repeated.
            let known = problems.iter().any(|p| block.is_some() && p["path"].get(0).and_then(Value::as_str) == block);
            if !known {
                let mut problem = json!({ "code": "print-problem", "severity": "error", "message": seen["message"] });
                if let Some(block) = block {
                    problem["path"] = json!([block]);
                }
                problems.push(problem);
            }
        }
        problems
    }

    /// Runs a write and adds `edited`: every block it changed, before and after, as compact Markdown,
    /// and every setting it changed.
    pub fn with_edit_report(&self, path: &str, write: impl FnOnce() -> Value) -> Value {
        let before = self.capture(path).ok();
        let result = write();
        let succeeded = result.get("ok") == Some(&Value::Bool(true)) && result.get("applied") != Some(&Value::Bool(false));
        let Some(before) = before.filter(|_| succeeded) else { return shape_write_result(result) };
        let edited = self.capture(path).ok().and_then(|after| edit_report(&before.document, &after.document));
        let mut shaped = shape_write_result(result);
        if let (Some(edited), Some(map)) = (edited, shaped.as_object_mut()) {
            map.insert("edited".into(), edited);
        }
        shaped
    }

    pub fn shape_read(&self, value: Value, compact: bool) -> Value {
        if compact { shape_compact_read(value) } else { shape_write_result(value) }
    }

    pub fn capabilities_summary(&self) -> Value {
        let manifest = assets::CAPABILITIES.as_object().cloned().unwrap_or_default();
        let mut summary = Map::new();
        for (key, value) in &manifest {
            match key.as_str() {
                "authoring" => {}
                "operations" => {
                    let operations: Vec<Value> = value
                        .as_array()
                        .into_iter()
                        .flatten()
                        .map(|op| {
                            let mut entry = Map::new();
                            entry.insert("id".into(), op["id"].clone());
                            entry.insert("description".into(), op["description"].clone());
                            if op["destructive"] == true {
                                entry.insert("destructive".into(), true.into());
                            }
                            Value::Object(entry)
                        })
                        .collect();
                    summary.insert("operations".into(), Value::Array(operations));
                }
                "limits" => {
                    // The limits every write is held to, so an agent can split its work before it is refused.
                    let mut limits = value.as_object().cloned().unwrap_or_default();
                    limits.insert("maxMarkdownCharacters".into(), underleaf_markdown::expand::MAX_CHARACTERS.into());
                    limits.insert("maxNodes".into(), underleaf_document::validate::MAX_NODES.into());
                    limits.insert("maxDepth".into(), underleaf_document::validate::MAX_DEPTH.into());
                    summary.insert(key.clone(), Value::Object(limits));
                }
                _ => {
                    summary.insert(key.clone(), value.clone());
                }
            }
        }
        summary.insert("next".into(), "Write with insertMarkdown / replaceWithMarkdown / replaceText (underleaf://guide/academic lists every block). For one operation's exact input schema and example: underleaf_read reference {topic: operation, operationId}.".into());
        Value::Object(summary)
    }

    pub fn relative(&self, path: &Path) -> String {
        path.strip_prefix(&self.root).unwrap_or(path).to_string_lossy().into_owned()
    }
}

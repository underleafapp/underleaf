//! The agent contract (`packages/contracts/src/agent`): error codes, results
//! and the operation envelope, as JSON the CLI and MCP hand to agents.

use serde_json::{Map, Value, json};
use underleaf_document::schema::{S, check, strict_object};

pub const AGENT_API_VERSION: u64 = 1;
pub const MAX_DOCUMENT_OPERATIONS: usize = 100;
pub const MAX_OPERATION_ARGUMENT_KEYS: usize = 128;

/// An error an agent can act on.
#[derive(Debug, Clone, PartialEq)]
pub struct AgentError {
    pub code: &'static str,
    pub message: String,
    pub retryable: bool,
    pub recovery_action: Option<String>,
    pub trace_id: Option<String>,
    pub details: Option<Map<String, Value>>,
}

impl AgentError {
    pub fn new(code: &'static str, message: impl Into<String>) -> AgentError {
        // A stale read is always fixed by reading again, wherever it is reported.
        let retryable = code == "STALE_REVISION";
        AgentError { code, message: message.into(), retryable, recovery_action: None, trace_id: None, details: None }
    }
    pub fn retryable(mut self) -> AgentError {
        self.retryable = true;
        self
    }
    pub fn recovery(mut self, action: impl Into<String>) -> AgentError {
        self.recovery_action = Some(action.into());
        self
    }
    pub fn details(mut self, details: Value) -> AgentError {
        self.details = details.as_object().cloned();
        self
    }
    pub fn to_json(&self) -> Value {
        let mut error = Map::new();
        error.insert("code".into(), self.code.into());
        error.insert("message".into(), self.message.clone().into());
        error.insert("retryable".into(), self.retryable.into());
        if let Some(action) = &self.recovery_action {
            error.insert("recoveryAction".into(), action.clone().into());
        }
        if let Some(trace) = &self.trace_id {
            error.insert("traceId".into(), trace.clone().into());
        }
        if let Some(details) = &self.details {
            error.insert("details".into(), Value::Object(details.clone()));
        }
        Value::Object(error)
    }
}

impl From<underleaf_store::StoreError> for AgentError {
    fn from(error: underleaf_store::StoreError) -> AgentError {
        use underleaf_store::StoreError as E;
        match error {
            E::InvalidInput(m) => AgentError::new("INVALID_INPUT", m),
            E::Forbidden(m) => AgentError::new("FORBIDDEN", m),
            E::Conflict(m) => AgentError::new("CONFLICT", m),
            E::StaleRevision(m) => AgentError::new("STALE_REVISION", m),
            E::NotFound(m) => AgentError::new("TARGET_NOT_FOUND", m),
            E::Storage(m) => AgentError::new("STORAGE_UNAVAILABLE", m).retryable(),
            E::Io(e) => io_error(&e),
        }
    }
}

/// A file system error as an agent can act on it: what is wrong, and whether retrying can help.
fn io_error(error: &std::io::Error) -> AgentError {
    use std::io::ErrorKind as K;
    match (error.kind(), error.raw_os_error()) {
        (K::PermissionDenied | K::ReadOnlyFilesystem, _) | (_, Some(1 | 13 | 30)) => AgentError::new(
            "FORBIDDEN",
            format!("Underleaf has no permission to read or change this file or its folder ({error}). Check the file's and the folder's permissions, or pick a folder you can write to."),
        ),
        (K::StorageFull | K::QuotaExceeded, _) | (_, Some(28 | 122)) => {
            AgentError::new("STORAGE_UNAVAILABLE", "The disk is full; nothing was written. Free some space, then retry.").retryable()
        }
        (K::InvalidFilename, _) | (_, Some(36 | 63)) => AgentError::new("INVALID_INPUT", format!("The file name is too long or not allowed on this system ({error}). Use a shorter name.")),
        (K::NotFound, _) => AgentError::new("TARGET_NOT_FOUND", format!("The file or its folder does not exist ({error}).")),
        _ => AgentError::new("STORAGE_UNAVAILABLE", format!("The document service could not complete the request: {error}")).retryable(),
    }
}

/// `{ apiVersion, ok: false, operationId?, target?, error }`.
pub fn failure_result(error: &AgentError, operation_id: Option<&str>, target: Option<&Value>) -> Value {
    let mut result = Map::new();
    result.insert("apiVersion".into(), AGENT_API_VERSION.into());
    result.insert("ok".into(), false.into());
    if let Some(id) = operation_id {
        result.insert("operationId".into(), id.into());
    }
    if let Some(target) = target {
        result.insert("target".into(), target.clone());
    }
    result.insert("error".into(), error.to_json());
    Value::Object(result)
}

/// A diagnostic as it appears in results.
pub fn diagnostic(code: &str, severity: &str, message: &str, path: Option<&[String]>) -> Value {
    let mut map = Map::new();
    map.insert("code".into(), code.into());
    map.insert("severity".into(), severity.into());
    map.insert("message".into(), message.into());
    if let Some(path) = path {
        map.insert("path".into(), json!(path));
    }
    Value::Object(map)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    Website,
    Cli,
    Mcp,
    Internal,
}

impl Source {
    pub fn is_agent(self) -> bool {
        matches!(self, Source::Cli | Source::Mcp)
    }
    pub fn name(self) -> &'static str {
        match self {
            Source::Website => "website",
            Source::Cli => "cli",
            Source::Mcp => "mcp",
            Source::Internal => "internal",
        }
    }
}

/// Audit metadata about who made a change; never copied into the document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Actor {
    pub source: Source,
    pub principal_id: Option<String>,
    pub grant_id: Option<String>,
}

impl Actor {
    pub fn new(source: Source) -> Actor {
        Actor { source, principal_id: None, grant_id: None }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct RevisionExpectation {
    pub revision: Option<String>,
    pub file_digest: Option<String>,
}

impl RevisionExpectation {
    pub fn to_json(&self) -> Value {
        let mut map = Map::new();
        if let Some(revision) = &self.revision {
            map.insert("revision".into(), revision.clone().into());
        }
        if let Some(digest) = &self.file_digest {
            map.insert("fileDigest".into(), digest.clone().into());
        }
        Value::Object(map)
    }
}

/// The expectation to hand back so an agent can retry or continue without another read.
pub fn next_expectation(revision: &str, file_digest: Option<&str>) -> RevisionExpectation {
    match file_digest {
        Some(digest) => RevisionExpectation { revision: None, file_digest: Some(digest.to_string()) },
        None => RevisionExpectation { revision: Some(revision.to_string()), file_digest: None },
    }
}

#[derive(Debug, Clone)]
pub struct OperationRequest {
    pub name: String,
    pub args: Map<String, Value>,
}

/// A validated operation envelope, with the strings Zod trims already trimmed.
#[derive(Debug, Clone)]
pub struct Envelope {
    pub operation_id: String,
    pub path: String,
    pub expected: RevisionExpectation,
    pub operations: Vec<OperationRequest>,
    pub reason: Option<String>,
}

impl Envelope {
    pub fn target(&self) -> Value {
        json!({ "kind": "local", "path": self.path })
    }

    /// The frozen caller envelope, whose digest binds an operation ID to a request.
    pub fn canonical(&self) -> Value {
        let mut map = Map::new();
        map.insert("apiVersion".into(), AGENT_API_VERSION.into());
        map.insert("operationId".into(), self.operation_id.clone().into());
        map.insert("target".into(), self.target());
        map.insert("expectedRevision".into(), self.expected.to_json());
        map.insert("operations".into(), Value::Array(self.operations.iter().map(|o| json!({ "name": o.name, "args": o.args })).collect()));
        if let Some(reason) = &self.reason {
            map.insert("reason".into(), reason.clone().into());
        }
        Value::Object(map)
    }
}

fn trimmed(min: usize, max: usize) -> S {
    S::Trimmed { min: Some(min), max: Some(max), pattern: None }
}

fn envelope_schema() -> S {
    strict_object(vec![
        ("apiVersion", S::LitNum(AGENT_API_VERSION as f64), false),
        ("operationId", trimmed(1, 128), false),
        ("target", strict_object(vec![("kind", S::Literal("local"), false), ("path", trimmed(1, 4096), false)]), false),
        ("expectedRevision", strict_object(vec![("revision", trimmed(1, 1000), true), ("fileDigest", trimmed(1, 256), true)]), false),
        (
            "operations",
            S::Arr { item: Box::new(strict_object(vec![("name", trimmed(1, 80), false), ("args", S::Record, false)])), min: Some(1), max: Some(MAX_DOCUMENT_OPERATIONS) },
            false,
        ),
        ("reason", trimmed(1, 200), true),
    ])
}

fn js_trim(text: &str) -> String {
    text.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}').to_string()
}

/// `OPERATION_ENVELOPE_SCHEMA.safeParse`: the first problem, worded as Zod words it.
pub fn parse_envelope(raw: &Value) -> Result<Envelope, String> {
    if let Some(issue) = check(&envelope_schema(), raw) {
        // Name where the problem is; an operation is {name, args}, which agents often write another way.
        let at = issue.path.join(".");
        if issue.path.first().is_some_and(|p| p == "operations") && issue.path.len() >= 2 {
            return Err(format!("{} (at {at}). Each operation is {{\"name\": \"insertMarkdown\", \"args\": {{\"markdown\": \"…\"}}}}; underleaf_read action reference with topic operation and operationId lists an operation's args.", issue.message));
        }
        return Err(if at.is_empty() { issue.message } else { format!("{} (at {at})", issue.message) });
    }
    let text = |value: &Value, key: &str| value.get(key).and_then(Value::as_str).map(js_trim);
    let target = &raw["target"];
    let path = text(target, "path").unwrap_or_default();
    if path.contains('\0') {
        return Err("Path must not contain a null byte".into());
    }
    let mut operations = Vec::new();
    for operation in raw["operations"].as_array().into_iter().flatten() {
        let args = operation["args"].as_object().cloned().unwrap_or_default();
        if args.len() > MAX_OPERATION_ARGUMENT_KEYS {
            return Err(format!("Operation arguments may contain at most {MAX_OPERATION_ARGUMENT_KEYS} keys"));
        }
        operations.push(OperationRequest { name: text(operation, "name").unwrap_or_default(), args });
    }
    let expected = RevisionExpectation { revision: text(&raw["expectedRevision"], "revision"), file_digest: text(&raw["expectedRevision"], "fileDigest") };
    // Exactly one of the two is accepted; a local file is matched by its digest, or by the revision the service swaps for it.
    if expected.revision.is_some() == expected.file_digest.is_some() {
        return Err("Local mutations require only the observed fileDigest".into());
    }
    // A digest that could never match is a mistake in the request, not a stale read.
    let well_formed = |value: &str| {
        let hex = value.strip_prefix("sha256:").unwrap_or(value);
        (1..=64).contains(&hex.len()) && hex.bytes().all(|b| b.is_ascii_hexdigit())
    };
    if let Some(bad) = expected.file_digest.iter().chain(expected.revision.iter()).find(|v| !well_formed(v)) {
        return Err(format!("expectedRevision \"{}\" is not a digest: pass the fileDigest from underleaf_read document_read (hex characters)", bad.chars().take(80).collect::<String>()));
    }
    Ok(Envelope { operation_id: text(raw, "operationId").unwrap_or_default(), path, expected, operations, reason: text(raw, "reason") })
}

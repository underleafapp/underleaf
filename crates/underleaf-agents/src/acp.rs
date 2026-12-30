//! An Agent Client Protocol client (https://agentclientprotocol.com) on the `agent-client-protocol`
//! crate, for agents that run as `<command> acp`; Antigravity's CLI (`agy acp`) and OpenCode (`opencode acp`) speak it. One run is
//! one process: initialize, open or resume a session, send the prompt, report what the agent does as
//! editor events, and exit.
//!
//! The client offers the agent no files or terminal of its own: the agent edits only through the
//! Underleaf MCP server it is given. It still asks permission for some steps, which are answered here
//! (`permission_choice`).

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::schema::{
    CancelNotification, ContentBlock, InitializeRequest, LoadSessionRequest, McpServer, McpServerStdio, NewSessionRequest, PermissionOptionKind, PromptRequest, RequestPermissionOutcome, RequestPermissionRequest,
    RequestPermissionResponse, SelectedPermissionOutcome, SessionConfigKind, SessionConfigOption, SessionConfigOptionCategory, SessionConfigSelectOptions, SessionId, SessionNotification, SessionUpdate,
    SetSessionConfigOptionRequest, StopReason, TextContent, ToolCallStatus, ToolKind,
};
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::{AcpAgent, AcpAgentConfig, Agent};
use futures::future::{select, Either};
use regex::Regex;

use crate::commands::{clip, McpCommand};
use crate::events::AgentEvent;
use crate::process::{Cancel, Environment};

/// The JSON-RPC code an ACP agent answers with when it has no credentials.
const AUTH_REQUIRED: i32 = -32000;
const ERROR_TEXT_MAX: usize = 500;

#[derive(Clone)]
pub struct AcpOptions {
    /// The program (before `acp`).
    pub command: PathBuf,
    /// Optional private data directory name for `agy acp`, relative to ~/.gemini.
    pub app_data_dir: Option<String>,
    pub cwd: PathBuf,
    pub env: Environment,
    /// Shown in errors: "Antigravity".
    pub name: String,
    /// The Underleaf MCP server the agent may use; left out, the agent gets none.
    pub mcp: Option<McpCommand>,
    /// An earlier session id to continue.
    pub resume: Option<String>,
    /// What to ask. Left out, the run only opens a session and stops (a sign-in check).
    pub prompt: Option<String>,
    /// Answer permission requests with "reject" (a one-shot answer has no tools to allow).
    pub deny_all: bool,
    /// A model the agent lists (its `model` option); left out, the agent keeps its own.
    pub model: Option<String>,
    /// A thinking level the agent lists for that model; left out, the agent keeps its own.
    pub effort: Option<String>,
    pub cancel: Cancel,
    /// The longest the whole run may take; left out, it lasts until it ends or is cancelled.
    pub timeout: Option<Duration>,
}

/// One value a session option takes (a model, a thinking level).
#[derive(Clone, Debug, PartialEq)]
pub struct ConfigValue {
    pub id: String,
    pub name: String,
    pub description: String,
    /// The header the agent lists it under (OpenCode: the provider).
    pub group: Option<String>,
}

/// A session option the agent lets the client pick: which model, how hard it thinks.
#[derive(Clone, Debug, PartialEq)]
pub struct ConfigSelect {
    pub id: String,
    pub kind: ConfigKind,
    pub current: String,
    pub values: Vec<ConfigValue>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ConfigKind {
    Model,
    Effort,
}

/// The model and thinking-level options in what a session reports (by category, else by the usual ids).
pub fn config_selects(options: &[SessionConfigOption]) -> Vec<ConfigSelect> {
    let mut found: Vec<ConfigSelect> = Vec::new();
    for option in options {
        let id = option.id.0.to_string();
        let kind = match &option.category {
            Some(SessionConfigOptionCategory::Model) => ConfigKind::Model,
            Some(SessionConfigOptionCategory::ThoughtLevel) => ConfigKind::Effort,
            _ if id == "model" => ConfigKind::Model,
            _ if matches!(id.as_str(), "effort" | "thought_level" | "reasoning_effort" | "thinking") => ConfigKind::Effort,
            _ => continue,
        };
        if found.iter().any(|f| f.kind == kind) {
            continue;
        }
        let SessionConfigKind::Select(select) = &option.kind else { continue };
        let value = |o: &agent_client_protocol::v1::schema::SessionConfigSelectOption, group: Option<&str>| ConfigValue {
            id: o.value.0.to_string(),
            name: o.name.clone(),
            description: o.description.clone().unwrap_or_default(),
            group: group.map(String::from),
        };
        let values: Vec<ConfigValue> = match &select.options {
            SessionConfigSelectOptions::Ungrouped(list) => list.iter().map(|o| value(o, None)).collect(),
            SessionConfigSelectOptions::Grouped(groups) => groups.iter().flat_map(|g| g.options.iter().map(move |o| value(o, Some(&g.name)))).collect(),
            _ => continue,
        };
        found.push(ConfigSelect { id, kind, current: select.current_value.0.to_string(), values });
    }
    found
}

#[derive(Debug, Default)]
pub struct AcpResult {
    pub ok: bool,
    pub cancelled: bool,
    pub error: Option<String>,
    /// The agent said it has no credentials.
    pub signed_out: bool,
    /// The full text the agent answered with (for one-shot completions).
    pub text: String,
    /// The model and thinking-level options the session offered (after any pick was applied).
    pub selects: Vec<ConfigSelect>,
}

type Emit = Box<dyn FnMut(AgentEvent) + Send>;

#[derive(Default)]
struct Shared {
    /// What the agent has said so far (for one-shot completions).
    answer: String,
    replaying: bool,
    tools: std::collections::HashSet<String>,
    /// The agent gave up inside this turn (see `EXECUTOR_ERROR`).
    broke_down: bool,
}

struct Reporter {
    shared: Mutex<Shared>,
    emit: Mutex<Emit>,
}

impl Reporter {
    fn send(&self, event: AgentEvent) {
        if let Ok(mut emit) = self.emit.lock() {
            emit(event);
        }
    }

    fn update(&self, update: SessionUpdate) {
        if self.shared.lock().map(|s| s.replaying).unwrap_or(false) {
            return;
        }
        match update {
            SessionUpdate::AgentMessageChunk(chunk) => {
                if let ContentBlock::Text(text) = chunk.content {
                    let emit = {
                        let Ok(mut shared) = self.shared.lock() else { return };
                        if text.text.trim_start().starts_with(EXECUTOR_ERROR) {
                            // Pages of the rejected call's raw source; not something to read.
                            shared.broke_down = true;
                            None
                        } else if !text.text.is_empty() {
                            shared.answer.push_str(&text.text);
                            Some(text.text)
                        } else {
                            None
                        }
                    };
                    if let Some(text) = emit {
                        self.send(AgentEvent::Text { text, append: true });
                    }
                }
            }
            SessionUpdate::ToolCall(call) => {
                let id = call.tool_call_id.to_string();
                if let Ok(mut shared) = self.shared.lock() {
                    shared.tools.insert(id.clone());
                }
                let action = call.raw_input.as_ref().and_then(call_action).map(|a| clip(a, 120));
                self.send(AgentEvent::Tool { id: id.clone(), name: tool_name(&call.title, Some(&call.kind)), action });
                // A call can arrive already finished.
                if matches!(call.status, ToolCallStatus::Completed | ToolCallStatus::Failed) {
                    let value = serde_json::to_value(&call).ok();
                    let failed = call.status == ToolCallStatus::Failed || value.as_ref().is_some_and(reported_failure);
                    self.send(tool_result(id, failed, value.as_ref().and_then(failure_text)));
                }
            }
            SessionUpdate::ToolCallUpdate(update) => {
                let status = update.fields.status;
                if matches!(status, Some(ToolCallStatus::Completed | ToolCallStatus::Failed)) {
                    let id = update.tool_call_id.to_string();
                    let known = self.shared.lock().map(|s| s.tools.contains(&id)).unwrap_or(true);
                    if !known {
                        self.send(AgentEvent::Tool { id: id.clone(), name: tool_name(update.fields.title.as_deref().unwrap_or_default(), update.fields.kind.as_ref()), action: None });
                    }
                    let value = serde_json::to_value(&update.fields).ok();
                    let failed = status == Some(ToolCallStatus::Failed) || value.as_ref().is_some_and(reported_failure);
                    self.send(tool_result(id, failed, value.as_ref().and_then(failure_text)));
                }
            }
            _ => {}
        }
    }

    fn set_replaying(&self, replaying: bool) {
        if let Ok(mut shared) = self.shared.lock() {
            shared.replaying = replaying;
        }
    }

    fn take_breakdown(&self) -> bool {
        self.shared.lock().map(|mut s| std::mem::take(&mut s.broke_down)).unwrap_or(false)
    }

    fn answer(&self) -> String {
        self.shared.lock().map(|s| s.answer.clone()).unwrap_or_default()
    }
}

/// How `agy` reports that it gave up on a turn (a tool call it could not write): it
/// says so as part of its answer and then ends the turn as if all had gone well.
const EXECUTOR_ERROR: &str = "\u{26a0} agent executor error:";

/// Sent once after a breakdown, so the work gets finished or honestly reported.
const RETRY_PROMPT: &str = "Your last tool call was malformed and was discarded, so that change was not made. Send it again as several smaller calls, one change at a time. Then say what was done and what was not.";

/// The action a call names. Antigravity can wrap an MCP call's own input as `{ServerName, ToolName, Arguments}`.
fn call_action(input: &serde_json::Value) -> Option<&str> {
    input.get("action").or_else(|| input.get("Arguments")?.get("action"))?.as_str()
}

fn tool_result(id: String, failed: bool, detail: Option<String>) -> AgentEvent {
    AgentEvent::ToolResult { id, ok: !failed, error: failed.then(|| detail.map(|d| clip(&d, ERROR_TEXT_MAX)).unwrap_or_else(|| "The step failed.".to_string())) }
}

/// The reason a tool call gave for failing: the first text in its content, else its raw output or error.
pub fn failure_text(call: &serde_json::Value) -> Option<String> {
    ["content", "rawOutput", "raw_output"].iter().find_map(|key| reason(call.get(key)?))
}

/// Whether a call the agent marked completed in fact failed: Antigravity reports an MCP result whose
/// `isError` is set (an Underleaf tool answering `{"ok": false, ...}`) as a completed call, so the step
/// would read as a change made when nothing was written.
pub fn reported_failure(call: &serde_json::Value) -> bool {
    fn walk(value: &serde_json::Value, depth: usize) -> bool {
        use serde_json::Value;
        if depth > 6 {
            return false;
        }
        match value {
            Value::String(text) => {
                let text = text.trim();
                text.starts_with('{') && serde_json::from_str::<Value>(text).is_ok_and(|nested| walk(&nested, depth + 1))
            }
            Value::Array(items) => items.iter().any(|item| walk(item, depth + 1)),
            Value::Object(map) => {
                map.get("isError").and_then(Value::as_bool) == Some(true)
                    || (map.get("ok").and_then(Value::as_bool) == Some(false) && map.contains_key("error"))
                    || ["content", "text", "rawOutput", "raw_output", "output", "structuredContent"].iter().any(|key| map.get(*key).is_some_and(|v| walk(v, depth + 1)))
            }
            _ => false,
        }
    }
    walk(call, 0)
}

/// The sentence in a failure. Tools nest it (`{"error": {"message": ..}}`), often as JSON inside a string.
fn reason(value: &serde_json::Value) -> Option<String> {
    use serde_json::Value;
    match value {
        Value::String(text) if !text.trim().is_empty() => {
            let nested = text.find('{').and_then(|at| serde_json::from_str::<Value>(text[at..].trim()).ok());
            nested.as_ref().and_then(reason).or_else(|| Some(text.clone()))
        }
        Value::Array(items) => items.iter().find_map(reason),
        Value::Object(map) => ["error", "message", "content", "text", "output"].iter().find_map(|key| reason(map.get(*key)?)),
        _ => None,
    }
}

/// Every tool the Underleaf MCP server can offer (`underleaf_run` and `underleaf_sources` only when the app
/// asks for them). A tool missing here is refused by ACP agents as a command, so add new tools here.
pub const UNDERLEAF_TOOLS: [&str; 7] = ["read", "apply", "asset", "document", "history", "run", "sources"];

/// The Underleaf tool a title names, as `underleaf_<tool>`: agents write `underleaf/underleaf_read`,
/// `mcp_underleaf_underleaf_apply` or `underleaf_underleaf_sources`. Only the tool's own name counts, so a path
/// such as `Underleaf/Documents` or `Untitled.assets` is not taken for one.
pub fn underleaf_tool(title: &str) -> Option<String> {
    let pattern = format!(r"(?i)underleaf_({})\b", UNDERLEAF_TOOLS.join("|"));
    Regex::new(&pattern).unwrap().captures(title).map(|found| format!("underleaf_{}", found[1].to_lowercase()))
}

/// Normalizes an ACP tool call to the names the other agents report. The title is free text ("Run
/// mcp_underleaf_underleaf_read", "File Untitled 22.pdf"), so the Underleaf tool is picked out of it and
/// everything else is named by its kind, never by the title.
pub fn tool_name(title: &str, kind: Option<&ToolKind>) -> String {
    if let Some(tool) = underleaf_tool(title) {
        return tool;
    }
    match kind {
        Some(ToolKind::Execute) => "shell",
        Some(ToolKind::Edit | ToolKind::Delete | ToolKind::Move) => "file_change",
        Some(ToolKind::Read) => "file_read",
        Some(ToolKind::Search | ToolKind::Fetch) => "web_search",
        _ => "step",
    }
    .to_string()
}

/// The answer to a permission request: allow the Underleaf tools, refuse commands and file changes.
/// An Underleaf tool is allowed whatever kind the agent files it under: Antigravity labels MCP calls
/// that write (and sometimes ones that read) as edits or commands, and refusing them broke every run.
/// `underleaf_run` asks the person itself (Ask first) or runs (Turbo), so it is allowed here too.
pub fn permission_choice(request: &RequestPermissionRequest, deny_all: bool) -> Option<agent_client_protocol::v1::schema::PermissionOptionId> {
    // Without a title, the call's other fields (its raw input) say which tool it is.
    let described = match request.tool_call.fields.title.as_deref() {
        Some(title) if !title.trim().is_empty() => title.to_string(),
        _ => serde_json::to_string(&request.tool_call).unwrap_or_default(),
    };
    let underleaf = tool_name(&described, None).starts_with("underleaf_");
    let risky = !underleaf && matches!(request.tool_call.fields.kind, Some(ToolKind::Execute | ToolKind::Edit | ToolKind::Delete | ToolKind::Move));
    let wanted: [PermissionOptionKind; 2] = if deny_all || risky { [PermissionOptionKind::RejectOnce, PermissionOptionKind::RejectAlways] } else { [PermissionOptionKind::AllowOnce, PermissionOptionKind::AllowAlways] };
    wanted.iter().find_map(|kind| request.options.iter().find(|o| o.kind == *kind).map(|o| o.option_id.clone()))
}

fn failure(name: &str, error: &agent_client_protocol::Error, text: String) -> AcpResult {
    if i32::from(error.code) == AUTH_REQUIRED {
        return AcpResult { ok: false, signed_out: true, error: Some(format!("{name} is not signed in. Sign in from Underleaf's setup, then try again.")), text, ..Default::default() };
    }
    AcpResult { ok: false, error: Some(clip(&error.message, ERROR_TEXT_MAX)), text, ..Default::default() }
}

/// Runs one ACP conversation to the end, reporting events as they happen.
pub fn run(options: AcpOptions, emit: impl FnMut(AgentEvent) + Send + 'static) -> AcpResult {
    futures::executor::block_on(run_async(options, Box::new(emit)))
}

async fn run_async(options: AcpOptions, emit: Emit) -> AcpResult {
    let reporter = Arc::new(Reporter { shared: Mutex::new(Shared::default()), emit: Mutex::new(emit) });
    let name = options.name.clone();
    let mut config = AcpAgentConfig::new(&options.command).arg("acp").envs(options.env.clone());
    if let Some(dir) = &options.app_data_dir {
        config = config.arg("--app-data-dir").arg(dir);
    }
    let agent = AcpAgent::new(config);
    let on_update = reporter.clone();
    let deny_all = options.deny_all;
    let connected = agent_client_protocol::Client
        .v1()
        .on_receive_notification(
            async move |notification: SessionNotification, _cx| {
                on_update.update(notification.update);
                Ok(())
            },
            agent_client_protocol::on_receive_notification!(),
        )
        .on_receive_request(
            async move |request: RequestPermissionRequest, responder, _connection| {
                let outcome = match permission_choice(&request, deny_all) {
                    Some(option) => RequestPermissionOutcome::Selected(SelectedPermissionOutcome::new(option)),
                    None => RequestPermissionOutcome::Cancelled,
                };
                responder.respond(RequestPermissionResponse::new(outcome))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .connect_with(agent, {
            let reporter = reporter.clone();
            let options = &options;
            move |connection: ConnectionTo<Agent>| async move { conversation(connection, reporter, options).await }
        });
    // A hung agent answers nothing, so cancel and the deadline are watched over the whole run; dropping
    // the connection kills its process.
    let stopped = async {
        let started = Instant::now();
        let mut cancelled_at: Option<Instant> = None;
        loop {
            async_io::Timer::after(Duration::from_millis(100)).await;
            if options.timeout.is_some_and(|limit| started.elapsed() >= limit) {
                break;
            }
            // Longer than the grace a running turn gets to end itself.
            if options.cancel.is_cancelled() && cancelled_at.get_or_insert_with(Instant::now).elapsed() >= Duration::from_secs(3) {
                break;
            }
        }
    };
    futures::pin_mut!(connected, stopped);
    let outcome = match select(connected, stopped).await {
        Either::Left((outcome, _)) => Some(outcome),
        Either::Right(_) => None,
    };
    let text = reporter.answer();
    match outcome {
        Some(Ok(result)) => AcpResult { text, ..result },
        _ if options.cancel.is_cancelled() => AcpResult { cancelled: true, text, ..Default::default() },
        Some(Err(error)) => failure(&name, &error, text),
        None => AcpResult { ok: false, error: Some(format!("{name} did not answer in time.")), text, ..Default::default() },
    }
}

async fn conversation(connection: ConnectionTo<Agent>, reporter: Arc<Reporter>, options: &AcpOptions) -> Result<AcpResult, agent_client_protocol::Error> {
    let AcpOptions { cancel, cwd, mcp, resume, prompt, name, model, effort, .. } = options.clone();
    let servers: Vec<McpServer> = mcp.map(|m| vec![McpServer::Stdio(McpServerStdio::new("underleaf", m.command).args(m.args))]).unwrap_or_default();
    let initialized = connection.send_request(InitializeRequest::new(ProtocolVersion::V1)).block_task().await?;
    let mut session: Option<SessionId> = None;
    let mut reported: Vec<SessionConfigOption> = Vec::new();
    if let (Some(id), true) = (resume, initialized.agent_capabilities.load_session) {
        reporter.set_replaying(true);
        let loaded = connection.send_request(LoadSessionRequest::new(SessionId::new(id.clone()), cwd.clone()).mcp_servers(servers.clone())).block_task().await;
        reporter.set_replaying(false);
        match loaded {
            Ok(loaded) => {
                reported = loaded.config_options.unwrap_or_default();
                session = Some(SessionId::new(id));
            }
            // The conversation is gone (a new install, a cleared history): start a fresh one.
            Err(error) if i32::from(error.code) == AUTH_REQUIRED => return Err(error),
            Err(_) => {}
        }
    }
    let session = match session {
        Some(session) => session,
        None => {
            let created = connection.send_request(NewSessionRequest::new(cwd.clone()).mcp_servers(servers)).block_task().await?;
            reported = created.config_options.unwrap_or_default();
            created.session_id
        }
    };
    // Apply the pick only when the agent lists it; each answer is the full, updated set of options.
    let mut selects = config_selects(&reported);
    for (kind, wanted) in [(ConfigKind::Model, model), (ConfigKind::Effort, effort)] {
        let Some(wanted) = wanted else { continue };
        let Some(select) = selects.iter().find(|s| s.kind == kind) else { continue };
        if select.current == wanted || !select.values.iter().any(|v| v.id == wanted) {
            continue;
        }
        let request = SetSessionConfigOptionRequest::new(session.clone(), select.id.clone(), wanted.as_str());
        // A refusal leaves the agent on its own setting: the run still goes ahead.
        if let Ok(updated) = connection.send_request(request).block_task().await {
            selects = config_selects(&updated.config_options);
        }
    }
    reporter.send(AgentEvent::Session { id: session.to_string() });
    let Some(prompt) = prompt else { return Ok(AcpResult { ok: true, selects, ..Default::default() }) };
    let mut prompt = prompt;
    let mut retried = false;
    loop {
        let stop = send_prompt(&connection, &session, &cancel, prompt).await?;
        let broke_down = reporter.take_breakdown();
        return Ok(match stop {
            None | Some(StopReason::Cancelled) => AcpResult { cancelled: true, selects, ..Default::default() },
            Some(StopReason::Refusal) => AcpResult { ok: false, error: Some(format!("{name} declined the request.")), selects, ..Default::default() },
            Some(_) if broke_down && !retried => {
                retried = true;
                prompt = RETRY_PROMPT.to_string();
                continue;
            }
            Some(_) if broke_down => AcpResult { ok: false, error: Some(format!("{name} stopped before finishing: it could not send one of its changes. Some of what you asked may not be done.")), selects, ..Default::default() },
            Some(_) => AcpResult { ok: true, selects, ..Default::default() },
        });
    }
}

/// One turn. `None` when the person cancelled it.
async fn send_prompt(connection: &ConnectionTo<Agent>, session: &SessionId, cancel: &Cancel, prompt: String) -> Result<Option<StopReason>, agent_client_protocol::Error> {
    let request = connection.send_request(PromptRequest::new(session.clone(), vec![ContentBlock::Text(TextContent::new(prompt))])).block_task();
    futures::pin_mut!(request);
    let finished = loop {
        let tick = async_io::Timer::after(Duration::from_millis(100));
        futures::pin_mut!(tick);
        match select(&mut request, tick).await {
            Either::Left((done, _)) => break done?,
            Either::Right(_) if cancel.is_cancelled() => {
                let _ = connection.send_notification(CancelNotification::new(session.clone()));
                // A well-behaved agent ends the turn; one that does not is stopped.
                let grace = async_io::Timer::after(Duration::from_secs(2));
                futures::pin_mut!(grace);
                let _ = select(&mut request, grace).await;
                return Ok(None);
            }
            Either::Right(_) => {}
        }
    };
    Ok(Some(finished.stop_reason))
}

#[cfg(test)]
mod permission_tests {
    use super::*;

    fn request(title: &str, kind: &str) -> RequestPermissionRequest {
        serde_json::from_value(serde_json::json!({
            "sessionId": "s",
            "toolCall": { "toolCallId": "t", "title": title, "kind": kind },
            "options": [
                { "optionId": "allow", "name": "Allow", "kind": "allow_once" },
                { "optionId": "reject", "name": "Reject", "kind": "reject_once" }
            ]
        }))
        .unwrap()
    }

    fn choice(title: &str, kind: &str, deny_all: bool) -> String {
        permission_choice(&request(title, kind), deny_all).unwrap().0.to_string()
    }

    #[test]
    fn a_completed_call_whose_tool_answered_an_error_counts_as_failed() {
        let error = r#"{"apiVersion":1,"ok":false,"error":{"code":"INVALID_INPUT","message":"bad"}}"#;
        let completed = serde_json::json!({ "status": "completed", "content": [{ "type": "content", "content": { "type": "text", "text": error } }] });
        assert!(reported_failure(&completed));
        assert_eq!(failure_text(&completed).as_deref(), Some("bad"));
        let raw = serde_json::json!({ "status": "completed", "rawOutput": { "isError": true, "content": [] } });
        assert!(reported_failure(&raw));
        let fine = serde_json::json!({ "status": "completed", "content": [{ "type": "content", "content": { "type": "text", "text": "{\"apiVersion\":1,\"ok\":true}" } }] });
        assert!(!reported_failure(&fine));
    }

    #[test]
    fn a_wrapped_call_still_names_its_action() {
        assert_eq!(call_action(&serde_json::json!({ "action": "comment" })), Some("comment"));
        assert_eq!(call_action(&serde_json::json!({ "ToolName": "underleaf_apply", "Arguments": { "action": "comment" } })), Some("comment"));
        assert_eq!(call_action(&serde_json::json!({ "Arguments": "text" })), None);
    }

    #[test]
    fn underleaf_tools_are_allowed_whatever_their_kind() {
        assert_eq!(choice("underleaf/underleaf_read", "execute", false), "allow");
        assert_eq!(choice("mcp_underleaf_underleaf_apply", "edit", false), "allow");
        assert_eq!(choice("underleaf/underleaf_run", "execute", false), "allow");
    }

    /// Every tool the server offers is allowed, by the titles Antigravity and OpenCode give MCP calls.
    #[test]
    fn every_underleaf_tool_is_allowed_for_antigravity_and_opencode() {
        for tool in UNDERLEAF_TOOLS {
            for title in [format!("underleaf/underleaf_{tool}"), format!("mcp_underleaf_underleaf_{tool}"), format!("underleaf_underleaf_{tool}"), format!("Run mcp_underleaf_underleaf_{tool}")] {
                for kind in ["execute", "edit", "read", "other"] {
                    assert_eq!(choice(&title, kind, false), "allow", "{title} ({kind})");
                }
                assert_eq!(tool_name(&title, None), format!("underleaf_{tool}"));
            }
        }
        // The call that failed in 0.4.18.
        assert_eq!(choice("underleaf/underleaf_sources", "execute", false), "allow");
    }

    #[test]
    fn paths_that_mention_underleaf_are_not_its_tools() {
        assert_eq!(tool_name("ReadFolder /Users/a/Underleaf/Documents", Some(&ToolKind::Read)), "file_read");
        assert_eq!(tool_name("Edit Untitled.assets/scan.png", Some(&ToolKind::Edit)), "file_change");
        assert_eq!(choice("cat underleaf_notes.txt", "execute", false), "reject");
    }

    #[test]
    fn commands_and_file_changes_are_refused() {
        assert_eq!(choice("ls -la ~/.gemini/antigravity-cli/mcp/underleaf", "execute", false), "reject");
        assert_eq!(choice("Edit notes.md", "edit", false), "reject");
        assert_eq!(choice("underleaf/underleaf_read", "read", true), "reject");
    }
}

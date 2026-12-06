//! The Agent panel and inline AI, in Rust: the page lists the agents on this computer, runs one turn on
//! the open file and streams its events back over a channel, installs or signs in to an agent, and asks
//! for one-shot inline answers. Replaces `/api/local-agent*` and `/api/inline-ai` of the local server.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::State;
use underleaf_agents::commands::{McpCommand, Selection};
use underleaf_agents::host::{Host, RunRequest};
use underleaf_agents::inline_ai::{run_inline_ai, InlineAiRequest};
use underleaf_agents::process::Cancel;
use underleaf_agents::Agent;

#[derive(Default)]
pub struct Agents {
    host: Mutex<Option<Arc<Host>>>,
    /// One run per file; one setup per agent.
    runs: Mutex<HashMap<String, Cancel>>,
    setups: Mutex<HashMap<String, Cancel>>,
}

/// The headless MCP server the agents are given: `underleaf-mcp` beside the app, else on PATH.
fn mcp_command(root: &std::path::Path) -> McpCommand {
    let name = if cfg!(windows) { "underleaf-mcp.exe" } else { "underleaf-mcp" };
    let beside = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|d| d.join(name))).filter(|p| p.exists());
    McpCommand { command: beside.map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|| name.to_string()), args: vec!["--root".into(), root.to_string_lossy().into_owned()] }
}

impl Agents {
    fn shared(&self) -> Arc<Host> {
        let mut host = self.host.lock().unwrap();
        host.get_or_insert_with(|| Arc::new(Host::new(mcp_command(&std::env::temp_dir())))).clone()
    }
}

fn agent_named(id: &str) -> Result<Agent, String> {
    Agent::ALL.into_iter().find(|a| a.id() == id).ok_or_else(|| format!("Unknown agent \"{id}\"."))
}

/// `file:<path>` is how the desktop page names an open document.
fn file_of(session: &str) -> Result<PathBuf, String> {
    session.strip_prefix("file:").map(PathBuf::from).ok_or_else(|| "The document is not open.".to_string())
}

#[tauri::command]
pub async fn agents_list(agents: State<'_, Agents>) -> Result<Value, String> {
    let host = agents.shared();
    let list = tauri::async_runtime::spawn_blocking(move || host.list()).await.map_err(|e| e.to_string())?;
    Ok(json!({ "enabled": true, "agents": list }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunArgs {
    agent: String,
    session_id: String,
    prompt: String,
    model: Option<String>,
    effort: Option<String>,
    resume: Option<String>,
    selection: Option<SelectionArgs>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SelectionArgs {
    text: String,
    block_ids: Vec<String>,
}

/// Runs one turn and sends each event to the page; resolves when the run ends (its last event is `done`).
#[tauri::command]
pub async fn agents_run(agents: State<'_, Agents>, request: RunArgs, events: Channel<Value>) -> Result<(), String> {
    let agent = agent_named(&request.agent)?;
    let file = file_of(&request.session_id)?;
    let key = file.to_string_lossy().into_owned();
    let cancel = Cancel::new();
    {
        let mut runs = agents.runs.lock().unwrap();
        if runs.contains_key(&key) {
            return Err("An agent is already working on this document.".into());
        }
        runs.insert(key.clone(), cancel.clone());
    }
    let root = file.parent().map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    let host = Host::new(mcp_command(&root));
    let run = RunRequest {
        agent,
        file,
        prompt: request.prompt,
        model: request.model,
        effort: request.effort,
        resume: request.resume,
        selection: request.selection.map(|s| Selection { text: s.text, block_ids: s.block_ids }),
    };
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        host.run(run, &mut |event| {
            let _ = events.send(serde_json::to_value(&event).unwrap_or(Value::Null));
        }, &cancel);
    })
    .await;
    agents.runs.lock().unwrap().remove(&key);
    outcome.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn agents_cancel(agents: State<'_, Agents>, session_id: String) {
    if let Ok(file) = file_of(&session_id) {
        if let Some(cancel) = agents.runs.lock().unwrap().get(&*file.to_string_lossy()) {
            cancel.cancel();
        }
    }
}

/// Installs an agent's command-line tool, or signs in to it (`login`), and streams what the vendor's command prints.
#[tauri::command]
pub async fn agents_setup(agents: State<'_, Agents>, agent: String, login: bool, events: Channel<Value>) -> Result<(), String> {
    let id = agent_named(&agent)?;
    let cancel = Cancel::new();
    agents.setups.lock().unwrap().insert(agent.clone(), cancel.clone());
    let host = agents.shared();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        host.setup(id, login, &mut |event| {
            let _ = events.send(serde_json::to_value(&event).unwrap_or(Value::Null));
        }, &cancel);
    })
    .await;
    agents.setups.lock().unwrap().remove(&agent);
    outcome.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn agents_setup_cancel(agents: State<'_, Agents>, agent: String) {
    if let Some(cancel) = agents.setups.lock().unwrap().get(&agent) {
        cancel.cancel();
    }
}

#[derive(Deserialize)]
pub struct InlineArgs {
    text: Option<String>,
    action: String,
    prompt: Option<String>,
    context: Option<String>,
    agent: Option<String>,
}

/// One inline AI answer: `{ result, data? }`, or an error whose text is `{ status, error }` JSON.
#[tauri::command]
pub async fn inline_ai(agents: State<'_, Agents>, request: InlineArgs) -> Result<Value, String> {
    let host = agents.shared();
    let agent = request.agent.as_deref().and_then(|id| agent_named(id).ok());
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let cancel = Cancel::new();
        let request = InlineAiRequest { text: request.text, action: request.action, prompt: request.prompt, context: request.context };
        run_inline_ai(&request, |prompt| host.complete(agent, prompt, &cancel))
    })
    .await
    .map_err(|e| e.to_string())?;
    match outcome {
        Ok(out) => Ok(match out.data {
            Some(data) => json!({ "result": out.result, "data": data }),
            None => json!({ "result": out.result }),
        }),
        Err(e) => Err(json!({ "status": e.status, "error": e.message }).to_string()),
    }
}

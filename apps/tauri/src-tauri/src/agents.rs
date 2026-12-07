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
use underleaf_agents::commands::Selection;
use underleaf_agents::host::{Host, RunRequest};
use underleaf_agents::inline_ai::{run_inline_ai, InlineAiRequest};
use underleaf_agents::process::Cancel;
use underleaf_agents::Agent;

/// Locks `mutex`, ignoring poisoning: the maps behind these locks stay valid if a run panicked, and
/// a poisoned lock must not leave the Agent panel unusable until the app restarts.
fn locked<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Default)]
pub struct Agents {
    host: Mutex<Option<Arc<Host>>>,
    /// One run per file; one setup per agent.
    runs: Mutex<HashMap<String, Cancel>>,
    setups: Mutex<HashMap<String, Cancel>>,
    /// The last answer of `agents_list`, with when it was made.
    listed: Mutex<Option<(std::time::Instant, Value)>>,
}

impl Agents {
    fn shared(&self) -> Arc<Host> {
        let mut host = locked(&self.host);
        host.get_or_insert_with(|| Arc::new(shared_host())).clone()
    }
}

/// Apps opened from Finder get a bare PATH; the agents live on the login shell's.
fn agent_environment() -> underleaf_agents::process::Environment {
    let mut env = underleaf_agents::process::child_environment();
    if let Some(path) = crate::locations::login_shell_path() {
        env.insert("PATH".into(), path);
    }
    env
}

fn host_for(root: &std::path::Path) -> Host {
    Host::new(crate::mcp::server(root)).with_environment(agent_environment(), underleaf_agents::models::Env::from_process())
}

fn host_with_commands(mcp: underleaf_agents::commands::McpCommand) -> Host {
    Host::new(mcp).with_environment(agent_environment(), underleaf_agents::models::Env::from_process())
}

fn shared_host() -> Host {
    host_for(&std::env::temp_dir())
}

fn agent_named(id: &str) -> Result<Agent, String> {
    Agent::ALL.into_iter().find(|a| a.id() == id).ok_or_else(|| format!("Unknown agent \"{id}\"."))
}

/// `file:<path>` is how the desktop page names an open document.
fn file_of(session: &str) -> Result<PathBuf, String> {
    session.strip_prefix("file:").map(PathBuf::from).ok_or_else(|| "The document is not open.".to_string())
}

const LIST_FRESH: std::time::Duration = std::time::Duration::from_secs(20);

impl Agents {
    fn refresh_list(&self) -> Value {
        let list = json!({ "enabled": true, "agents": self.shared().list() });
        *locked(&self.listed) = Some((std::time::Instant::now(), list.clone()));
        list
    }

    /// Finds the agents ahead of the first request: the login shell's PATH and each agent's sign-in
    /// take seconds, and the Agent tab should not wait for them.
    pub fn warm_up(app: &tauri::AppHandle) {
        let app = app.clone();
        std::thread::spawn(move || {
            if let Some(agents) = tauri::Manager::try_state::<Agents>(&app) {
                agents.refresh_list();
            }
        });
    }
}

/// The agents on this computer. Answers from the last look at once and, when it is older than a few
/// seconds, looks again behind the answer so the next one is current.
#[tauri::command]
pub async fn agents_list(agents: State<'_, Agents>, app: tauri::AppHandle) -> Result<Value, String> {
    let cached = locked(&agents.listed).clone();
    if let Some((at, list)) = cached {
        if at.elapsed() > LIST_FRESH {
            std::thread::spawn(move || {
                if let Some(agents) = tauri::Manager::try_state::<Agents>(&app) {
                    agents.refresh_list();
                }
            });
        }
        return Ok(list);
    }
    // Not looked at yet: wait for the look already under way, or make it.
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || tauri::Manager::try_state::<Agents>(&handle).map(|a| a.refresh_list()).unwrap_or(Value::Null))
        .await
        .map_err(|e| e.to_string())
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
    /// Whether the agent may run commands: "ask" (the default; the person approves each one), "turbo" or "off".
    commands: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SelectionArgs {
    text: String,
    block_ids: Vec<String>,
}

/// Runs one turn and sends each event to the page; resolves when the run ends (its last event is `done`).
#[tauri::command]
pub async fn agents_run(agents: State<'_, Agents>, approvals: State<'_, crate::approvals::Approvals>, app: tauri::AppHandle, request: RunArgs, events: Channel<Value>) -> Result<(), String> {
    let agent = agent_named(&request.agent)?;
    let file = file_of(&request.session_id)?;
    let key = file.to_string_lossy().into_owned();
    let cancel = Cancel::new();
    {
        let mut runs = locked(&agents.runs);
        if runs.contains_key(&key) {
            return Err("An agent is already working on this document.".into());
        }
        runs.insert(key.clone(), cancel.clone());
    }
    let root = file.parent().map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    let host = match request.commands.as_deref().unwrap_or("ask") {
        "off" => host_for(&root),
        mode => {
            let mode = if mode == "turbo" { "turbo" } else { "ask" };
            let approval = if mode == "ask" { approvals.address(&app) } else { None };
            host_with_commands(crate::mcp::server_with_commands(&root, mode, approval, &request.session_id))
        }
    };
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
    locked(&agents.runs).remove(&key);
    outcome.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn agents_cancel(agents: State<'_, Agents>, approvals: State<'_, crate::approvals::Approvals>, session_id: String) {
    approvals.refuse_session(&session_id);
    if let Ok(file) = file_of(&session_id) {
        if let Some(cancel) = locked(&agents.runs).get(&*file.to_string_lossy()) {
            cancel.cancel();
        }
    }
}

/// Installs an agent's command-line tool, or signs in to it (`login`), and streams what the vendor's command prints.
#[tauri::command]
pub async fn agents_setup(agents: State<'_, Agents>, agent: String, login: bool, events: Channel<Value>) -> Result<(), String> {
    let id = agent_named(&agent)?;
    let cancel = Cancel::new();
    locked(&agents.setups).insert(agent.clone(), cancel.clone());
    let host = agents.shared();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        host.setup(id, login, &mut |event| {
            let _ = events.send(serde_json::to_value(&event).unwrap_or(Value::Null));
        }, &cancel);
    })
    .await;
    locked(&agents.setups).remove(&agent);
    *locked(&agents.listed) = None;
    outcome.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn agents_setup_cancel(agents: State<'_, Agents>, agent: String) {
    if let Some(cancel) = locked(&agents.setups).get(&agent) {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_poisoned_lock_is_still_usable() {
        let agents = Arc::new(Agents::default());
        let a = agents.clone();
        let _ = std::thread::spawn(move || {
            let _guard = a.runs.lock().unwrap();
            panic!("a run panicked");
        })
        .join();
        assert!(agents.runs.is_poisoned());
        locked(&agents.runs).insert("file".into(), Cancel::new());
        assert!(locked(&agents.runs).contains_key("file"));
    }
}

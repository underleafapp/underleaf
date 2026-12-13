//! The Agent panel and inline AI: lists the agents on this computer, runs one turn on the open file and
//! streams its events, installs or signs in to an agent, and answers one-shot inline questions.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{json, Value};
use underleaf_agents::commands::Selection;
use underleaf_agents::host::{Host, RunRequest};
use underleaf_agents::inline_ai::{run_inline_ai, InlineAiRequest};
use underleaf_agents::process::Cancel;
use underleaf_agents::Agent;

use crate::approvals::Approvals;

/// Locks `mutex`, ignoring poisoning: a run that panicked must not leave the Agent panel unusable.
fn locked<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

const LIST_FRESH: Duration = Duration::from_secs(20);

#[derive(Default)]
pub struct Agents {
    host: Mutex<Option<Arc<Host>>>,
    /// One run per file; one setup per agent.
    runs: Mutex<HashMap<String, Cancel>>,
    setups: Mutex<HashMap<String, Cancel>>,
    /// The last answer of `list`, with when it was made.
    listed: Mutex<Option<(Instant, Value)>>,
    /// Held while a look is under way, so callers wait for it instead of starting another.
    looking: Mutex<()>,
}

/// Apps opened from Finder get a bare PATH; the agents live on the login shell's.
fn agent_environment() -> underleaf_agents::process::Environment {
    let mut env = underleaf_agents::process::child_environment();
    if let Some(path) = crate::locations::login_shell_path() {
        env.insert("PATH".into(), path);
    }
    env
}

fn host_with(mcp: underleaf_agents::commands::McpCommand) -> Host {
    Host::new(mcp).with_environment(agent_environment(), underleaf_agents::models::Env::from_process())
}

fn agent_named(id: &str) -> Result<Agent, String> {
    Agent::ALL.into_iter().find(|a| a.id() == id).ok_or_else(|| format!("Unknown agent \"{id}\"."))
}

/// `file:<path>` is how the page names an open document.
fn file_of(session: &str) -> Result<PathBuf, String> {
    session.strip_prefix("file:").map(PathBuf::from).ok_or_else(|| "The document is not open.".to_string())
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

#[derive(Deserialize)]
pub struct InlineArgs {
    text: Option<String>,
    action: String,
    prompt: Option<String>,
    context: Option<String>,
    agent: Option<String>,
}

impl Agents {
    fn shared(&self) -> Arc<Host> {
        locked(&self.host).get_or_insert_with(|| Arc::new(host_with(crate::mcp::server(&std::env::temp_dir())))).clone()
    }

    pub fn refresh_list(&self) -> Value {
        let _looking = locked(&self.looking);
        let list = json!({ "enabled": true, "agents": self.shared().list() });
        *locked(&self.listed) = Some((Instant::now(), list.clone()));
        list
    }

    /// The agents on this computer. Answers from the last look at once and, when it is older than a few
    /// seconds, looks again behind the answer so the next one is current.
    pub fn list(&'static self) -> Value {
        let cached = locked(&self.listed).clone();
        match cached {
            Some((at, list)) => {
                if at.elapsed() > LIST_FRESH {
                    std::thread::spawn(move || {
                        self.refresh_list();
                    });
                }
                list
            }
            None => {
                // A look may be under way (started at launch): wait for it rather than start another.
                let _wait = locked(&self.looking);
                drop(_wait);
                match locked(&self.listed).clone() {
                    Some((_, list)) => list,
                    None => self.refresh_list(),
                }
            }
        }
    }

    /// Runs one turn; each event goes to `send`. Returns when the run ends (its last event is `done`).
    pub fn run(&self, approvals: &'static Approvals, request: RunArgs, send: &mut dyn FnMut(Value)) -> Result<(), String> {
        let agent = agent_named(&request.agent)?;
        let file = file_of(&request.session_id)?;
        let key = file.to_string_lossy().into_owned();
        let cancel = Cancel::new();
        {
            let mut runs = locked(&self.runs);
            if runs.contains_key(&key) {
                return Err("An agent is already working on this document.".into());
            }
            runs.insert(key.clone(), cancel.clone());
        }
        let root = file.parent().map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
        let host = match request.commands.as_deref().unwrap_or("ask") {
            "off" => host_with(crate::mcp::server(&root)),
            mode => {
                let mode = if mode == "turbo" { "turbo" } else { "ask" };
                let approval = if mode == "ask" { approvals.address() } else { None };
                host_with(crate::mcp::server_with_commands(&root, mode, approval, &request.session_id))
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
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            host.run(run, &mut |event| send(serde_json::to_value(&event).unwrap_or(Value::Null)), &cancel);
        }));
        locked(&self.runs).remove(&key);
        outcome.map_err(|_| "The agent run stopped unexpectedly.".to_string())
    }

    pub fn cancel(&self, session: &str) {
        if let Ok(file) = file_of(session) {
            if let Some(cancel) = locked(&self.runs).get(&*file.to_string_lossy()) {
                cancel.cancel();
            }
        }
    }

    /// Installs an agent's command-line tool, or signs in to it (`login`), streaming what the vendor's command prints.
    pub fn setup(&self, agent: String, login: bool, send: &mut dyn FnMut(Value)) -> Result<(), String> {
        let id = agent_named(&agent)?;
        let cancel = Cancel::new();
        locked(&self.setups).insert(agent.clone(), cancel.clone());
        let host = self.shared();
        host.setup(id, login, &mut |event| send(serde_json::to_value(&event).unwrap_or(Value::Null)), &cancel);
        locked(&self.setups).remove(&agent);
        *locked(&self.listed) = None;
        Ok(())
    }

    pub fn cancel_setup(&self, agent: &str) {
        if let Some(cancel) = locked(&self.setups).get(agent) {
            cancel.cancel();
        }
    }

    /// One inline AI answer: `{ result, data? }`, or an error whose text is `{ status, error }` JSON.
    pub fn inline_ai(&self, request: InlineArgs) -> Result<Value, String> {
        let host = self.shared();
        let agent = request.agent.as_deref().and_then(|id| agent_named(id).ok());
        let cancel = Cancel::new();
        let inline = InlineAiRequest { text: request.text, action: request.action, prompt: request.prompt, context: request.context };
        match run_inline_ai(&inline, |prompt| host.complete(agent, prompt, &cancel)) {
            Ok(out) => Ok(match out.data {
                Some(data) => json!({ "result": out.result, "data": data }),
                None => json!({ "result": out.result }),
            }),
            Err(e) => Err(json!({ "status": e.status, "error": e.message }).to_string()),
        }
    }
}

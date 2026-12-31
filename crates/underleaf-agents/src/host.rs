//! The editor's agent host: list the agents found on this computer, run one turn of a conversation on
//! a file, answer one prompt with no tools (inline AI), and install or sign in to an agent.
//! Each request is one process; a follow-up resumes the agent's own
//! conversation by id.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::acp::{self, AcpOptions, ConfigSelect};
use crate::commands::*;
use crate::events::{AgentEvent, SetupEvent};
use crate::models::{agent_models, pick_model, Env, Model, DEFAULT_MODEL};
use crate::process::*;
use crate::setup::{install_commands, links_in, login_command};
use crate::Agent;

const STATUS_TTL: Duration = Duration::from_secs(20);
const STATUS_TIMEOUT: Duration = Duration::from_secs(10);
const COMPLETION_TIMEOUT: Duration = Duration::from_secs(180);
const INSTALL_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const LOGIN_TIMEOUT: Duration = Duration::from_secs(5 * 60);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInfo {
    pub id: &'static str,
    pub name: &'static str,
    /// Whether its command was found on this computer.
    pub available: bool,
    /// Whether it is signed in; absent when that can't be told.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub signed_in: Option<bool>,
    pub models: Vec<Model>,
}

pub struct RunRequest {
    pub agent: Agent,
    pub file: PathBuf,
    pub prompt: String,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub resume: Option<String>,
    pub selection: Option<Selection>,
}

pub struct Host {
    /// The Underleaf MCP server the agents are given.
    mcp: McpCommand,
    env: Environment,
    models_env: Env,
    status: Arc<Mutex<HashMap<Agent, (Instant, Probe)>>>,
}

/// What opening a session on an ACP agent showed: whether it is signed in, and what it lets you pick.
#[derive(Clone, Default)]
struct Probe {
    signed_in: Option<bool>,
    selects: Vec<ConfigSelect>,
}

impl Host {
    /// `mcp` is how an agent starts this app's headless MCP server.
    pub fn new(mcp: McpCommand) -> Host {
        Host { mcp, env: child_environment(), models_env: Env::from_process(), status: Arc::new(Mutex::new(HashMap::new())) }
    }

    pub fn with_mcp(&self, mcp: McpCommand) -> Host {
        Host { mcp, env: self.env.clone(), models_env: self.models_env.clone(), status: self.status.clone() }
    }

    pub fn with_environment(mut self, env: Environment, models_env: Env) -> Host {
        self.env = env;
        self.models_env = models_env;
        self
    }

    fn resolve(&self, agent: Agent) -> Option<PathBuf> {
        find_on_path(agent.command(), &self.env)
    }

    fn models(&self, agent: Agent, selects: &[ConfigSelect]) -> Vec<Model> {
        agent_models(agent, &self.models_env, selects)
    }

    /// Every agent, each checked on its own thread: asking one if it is signed in can take seconds.
    pub fn list(&self) -> Vec<AgentInfo> {
        std::thread::scope(|scope| {
            let workers: Vec<_> = Agent::ALL
                .iter()
                .map(|&agent| {
                    scope.spawn(move || {
                        let available = self.resolve(agent).is_some();
                        let probe = if available { self.probe(agent) } else { Probe::default() };
                        AgentInfo { id: agent.id(), name: agent.name(), available, signed_in: probe.signed_in, models: self.models(agent, &probe.selects) }
                    })
                })
                .collect();
            workers.into_iter().filter_map(|w| w.join().ok()).collect()
        })
    }

    /// Whether an installed agent is signed in (and for an ACP agent, what models it offers), asked of the
    /// agent itself and remembered briefly.
    fn probe(&self, agent: Agent) -> Probe {
        if let Ok(cache) = self.status.lock() {
            if let Some((at, value)) = cache.get(&agent) {
                if at.elapsed() < STATUS_TTL {
                    return value.clone();
                }
            }
        }
        let value = self.ask(agent);
        if let Ok(mut cache) = self.status.lock() {
            cache.insert(agent, (Instant::now(), value.clone()));
        }
        value
    }

    pub fn forget_status(&self) {
        if let Ok(mut cache) = self.status.lock() {
            cache.clear();
        }
    }

    /// Discovery and inline answers both open ACP sessions that nobody can resume.
    /// Keep their storage separate from the user's history, even on timeout or failure.
    fn disposable_acp(&self, agent: Agent, command: PathBuf, cwd: &Path, prompt: Option<&str>, cancel: &Cancel) -> Result<acp::AcpResult, String> {
        let mut env = with_install_folders(self.env.clone());
        let data;
        let app_data_dir = match agent {
            Agent::OpenCode => {
                if cfg!(windows) {
                    env.retain(|key, _| !key.eq_ignore_ascii_case("OPENCODE_DB"));
                }
                env.insert("OPENCODE_DB".into(), ":memory:".into());
                None
            }
            Agent::Antigravity => {
                // agy requires a relative name under ~/.gemini. Keep the TempDir alive
                // through the call. ACP reports model and effort separately, unlike `agy models`.
                let home = env.get(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
                    .filter(|p| Path::new(p).is_absolute()).ok_or("Antigravity needs a home directory.")?;
                let root = Path::new(home).join(".gemini");
                std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
                let mut builder = tempfile::Builder::new();
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    builder.permissions(std::fs::Permissions::from_mode(0o700));
                }
                data = builder.prefix("underleaf-").tempdir_in(root).map_err(|e| e.to_string())?;
                Some(data.path().file_name().ok_or("Temporary directory has no name.")?.to_string_lossy().into_owned())
            }
            _ => return Err("Expected an ACP agent.".into()),
        };
        let timeout = if prompt.is_some() { COMPLETION_TIMEOUT } else { STATUS_TIMEOUT };
        Ok(acp::run(AcpOptions {
            command, app_data_dir, cwd: cwd.into(), env, name: agent.name().into(),
            mcp: None, resume: None, prompt: prompt.map(String::from), deny_all: true,
            model: None, effort: None, cancel: cancel.clone(), timeout: Some(timeout),
        }, |_| {}))
    }

    fn ask(&self, agent: Agent) -> Probe {
        let Some(executable) = self.resolve(agent) else { return Probe::default() };
        let Ok(scratch) = tempfile::tempdir() else { return Probe::default() };
        let cancel = Cancel::new();
        if agent.uses_acp() {
            let Ok(result) = self.disposable_acp(agent, executable, scratch.path(), None, &cancel) else { return Probe::default() };
            // OpenCode answers without a sign-in (it ships free models), so it is never "signed out".
            let signed_in = if agent == Agent::OpenCode { None } else if result.signed_out { Some(false) } else if result.ok { Some(true) } else { None };
            return Probe { signed_in, selects: result.selects };
        }
        let env = with_install_folders(self.env.clone());
        Probe { signed_in: self.ask_cli(agent, &executable, &env, scratch.path(), &cancel), selects: vec![] }
    }

    fn ask_cli(&self, agent: Agent, executable: &Path, env: &Environment, scratch: &Path, cancel: &Cancel) -> Option<bool> {
        let args: Vec<String> = if agent == Agent::Claude { vec!["auth".into(), "status".into()] } else { vec!["login".into(), "status".into()] };
        let outcome = run_to_completion(executable, &args, "", scratch, env, cancel, STATUS_TIMEOUT);
        let (code_ok, out) = match &outcome {
            Ok(out) => (true, out.clone()),
            Err(message) => (false, message.clone()),
        };
        if agent == Agent::Claude {
            if let Some(found) = regex::Regex::new(r#""loggedIn"\s*:\s*(true|false)"#).ok()?.captures(&out) {
                return Some(&found[1] == "true");
            }
        }
        Some(code_ok)
    }

    /// Runs one turn on `request.file` and reports its events. The last event is always `done`.
    pub fn run(&self, request: RunRequest, emit: &mut dyn FnMut(AgentEvent), cancel: &Cancel) {
        let name = request.agent.name();
        let mut finished = false;
        let mut send = |event: AgentEvent| {
            if finished {
                return;
            }
            if matches!(event, AgentEvent::Done { .. }) {
                finished = true;
            }
            emit(event);
        };
        let Some(executable) = self.resolve(request.agent) else {
            send(AgentEvent::failed(format!("{name} was not found on this computer. Install it and sign in, then try again.")));
            return;
        };
        if cancel.is_cancelled() {
            send(AgentEvent::cancelled());
            return;
        }
        let folder = request.file.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
        let prompt = agent_prompt(&request.prompt, request.selection.as_ref(), request.resume.is_some(), &request.file.to_string_lossy());
        if request.agent.uses_acp() {
            // Pass the requested model and effort directly: `acp::conversation` validates both against the live
            // session options, avoiding a second throwaway ACP cold-start solely to read `selects`.
            let model = request.model.filter(|m| m != DEFAULT_MODEL);
            let effort = request.effort.filter(|e| e != DEFAULT_MODEL);
            // The ACP client reports through a `Send` closure; events are collected over a channel.
            let (tx, rx) = std::sync::mpsc::channel::<AgentEvent>();
            let options = AcpOptions { command: executable, app_data_dir: None, cwd: folder, env: self.env.clone(), name: name.into(), mcp: Some(self.mcp.clone()), resume: request.resume.clone(), prompt: Some(prompt), deny_all: false, model, effort, cancel: cancel.clone(), timeout: None };
            let result = std::thread::scope(|scope| {
                let worker = scope.spawn(move || acp::run(options, move |event| {
                    let _ = tx.send(event);
                }));
                for event in rx.iter() {
                    send(event);
                }
                worker.join().unwrap_or_default()
            });
            if !result.selects.is_empty() {
                if let Ok(mut cache) = self.status.lock() {
                    let signed_in = if request.agent == Agent::OpenCode { None } else if result.signed_out { Some(false) } else if result.ok { Some(true) } else { cache.get(&request.agent).and_then(|(_, p)| p.signed_in) };
                    cache.insert(request.agent, (Instant::now(), Probe { signed_in, selects: result.selects }));
                }
            }
            send(if result.ok { AgentEvent::done_ok() } else if result.cancelled { AgentEvent::cancelled() } else { AgentEvent::failed(result.error.unwrap_or_else(|| format!("{name} stopped with an error."))) });
            return;
        }
        let (model, effort) = pick_model(&self.models(request.agent, &[]), request.model.as_deref(), request.effort.as_deref());
        let arguments = agent_arguments(request.agent, &self.mcp, &ArgumentOptions { resume: request.resume.as_deref(), model: model.as_deref(), effort: effort.as_deref() });
        let mut understood = 0usize;
        let mut stream = LineStream::default();
        let exit = run_streaming(&executable, &arguments, &prompt, &folder, &self.env, cancel, None, &mut |line| {
            for event in parse_line_with_state(request.agent, line, &mut stream) {
                understood += 1;
                send(event);
            }
        });
        match exit {
            Err(error) => send(AgentEvent::failed(format!("{name} could not be started: {error}"))),
            Ok(exit) if exit.cancelled => send(AgentEvent::cancelled()),
            Ok(exit) if exit.code == Some(0) && understood == 0 => send(AgentEvent::failed(format!("{name} finished, but nothing it printed could be read as a reply. Check that {name} is up to date."))),
            Ok(exit) if exit.code == Some(0) => send(AgentEvent::done_ok()),
            Ok(exit) => send(AgentEvent::failed(last_line(&exit.stderr).unwrap_or_else(|| exit.describe(&name)))),
        }
    }

    /// One answer to one prompt, with no tools and no document access: the editor's inline AI. Uses
    /// `agent` when given, else the first one installed.
    pub fn complete(&self, agent: Option<Agent>, prompt: &str, cancel: &Cancel) -> Result<String, String> {
        let found = match agent {
            Some(agent) => self.resolve(agent).map(|e| (agent, e)),
            None => Agent::ALL.iter().find_map(|&a| self.resolve(a).map(|e| (a, e))),
        };
        let Some((agent, executable)) = found else {
            return Err(match agent {
                Some(agent) => format!("{} was not found on this computer. Install it and sign in, then try again.", agent.name()),
                None => "AI needs Claude, Codex, Antigravity or OpenCode on this computer. Install one and sign in, then try again.".into(),
            });
        };
        // An empty folder, so the agent picks up no project instructions or files.
        let scratch = tempfile::tempdir().map_err(|e| e.to_string())?;
        if agent.uses_acp() {
            let result = self.disposable_acp(agent, executable, scratch.path(), Some(prompt), cancel)?;
            if !result.ok {
                return Err(result.error.unwrap_or_else(|| "Cancelled.".into()));
            }
            if result.text.trim().is_empty() {
                return Err(format!("{} returned no answer.", agent.name()));
            }
            return Ok(result.text);
        }
        let output = run_to_completion(&executable, &completion_arguments(agent), prompt, scratch.path(), &self.env, cancel, COMPLETION_TIMEOUT)?;
        completion_result(agent, &output, agent.name())
    }

    /// Installs an agent's command-line tool or signs in to it, reporting what the vendor's command
    /// prints. The last event is always `done`.
    pub fn setup(&self, agent: Agent, login: bool, emit: &mut dyn FnMut(SetupEvent), cancel: &Cancel) {
        let name = agent.name();
        let env = with_install_folders(self.env.clone());
        let fail = |emit: &mut dyn FnMut(SetupEvent), error: String| emit(SetupEvent::Done { ok: false, error: Some(error) });
        if login && agent == Agent::OpenCode {
            // `opencode auth login` asks which provider in a terminal, which a background run has none of.
            return fail(emit, "Run `opencode auth login` in a terminal to add a provider. OpenCode's free models work without one.".into());
        }
        if login {
            let Some(executable) = self.resolve(agent) else { return fail(emit, format!("{name} is not installed yet.")) };
            let command = login_command(agent, &executable.to_string_lossy());
            match run_step(&command, &env, LOGIN_TIMEOUT, true, emit, cancel) {
                StepResult::Cancelled => fail(emit, "Cancelled.".into()),
                StepResult::Ok => emit(SetupEvent::Done { ok: true, error: None }),
                StepResult::Failed(error) => fail(emit, error.unwrap_or_else(|| format!("Signing in to {name} did not finish."))),
            }
            self.forget_status();
            return;
        }
        let helper = |command: &str| find_on_path(command, &self.env).map(|p| p.to_string_lossy().into_owned());
        let commands = install_commands(agent, cfg!(windows), env.get("HOME").map(String::as_str), &helper);
        if commands.is_empty() {
            fail(emit, format!("{name} can't be installed from here."));
            self.forget_status();
            return;
        }
        let mut error: Option<String> = None;
        for command in commands {
            match run_step(&command, &env, INSTALL_TIMEOUT, false, emit, cancel) {
                StepResult::Cancelled => {
                    fail(emit, "Cancelled.".into());
                    self.forget_status();
                    return;
                }
                StepResult::Ok => {
                    if self.resolve(agent).is_some() {
                        emit(SetupEvent::Done { ok: true, error: None });
                        self.forget_status();
                        return;
                    }
                    error = Some(format!("{name} installed, but its command was not found afterwards."));
                }
                StepResult::Failed(message) => error = message,
            }
        }
        fail(emit, error.unwrap_or_else(|| format!("{name} could not be installed.")));
        self.forget_status();
    }
}

enum StepResult {
    Ok,
    Cancelled,
    Failed(Option<String>),
}

fn run_step(command: &[String], env: &Environment, timeout: Duration, links: bool, emit: &mut dyn FnMut(SetupEvent), cancel: &Cancel) -> StepResult {
    if cancel.is_cancelled() {
        return StepResult::Cancelled;
    }
    let Some((program, args)) = command.split_first() else { return StepResult::Failed(None) };
    let escape = regex::Regex::new(r"\x1b\[[0-9;?]*[A-Za-z]").unwrap();
    let mut last = String::new();
    let mut sent: Vec<String> = Vec::new();
    let mut on_line = |line: &str| {
        let text = escape.replace_all(line, "").trim().to_string();
        if text.is_empty() {
            return;
        }
        last = text.clone();
        emit(SetupEvent::Log { text: clip(&text, 300) });
        if links {
            for url in links_in(&text) {
                if !sent.contains(&url) {
                    sent.push(url.clone());
                    emit(SetupEvent::Link { url });
                }
            }
        }
    };
    // The installer prints to both streams; both are relayed (stderr is folded into the log by the shell scripts).
    let exit = run_streaming_merged(Path::new(program), args, env, cancel, Some(timeout), &mut on_line);
    match exit {
        Err(error) => StepResult::Failed(Some(error)),
        Ok(exit) if exit.cancelled => StepResult::Cancelled,
        Ok(exit) if exit.code == Some(0) => StepResult::Ok,
        Ok(exit) => StepResult::Failed(Some(if !last.is_empty() { last } else { exit.describe("The command") })),
    }
}

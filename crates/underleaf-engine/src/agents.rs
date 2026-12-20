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
    /// Inline AI questions under way, by the id the page gave them (find by meaning stops one it no longer wants).
    inline: Mutex<HashMap<String, Cancel>>,
    /// The last answer of `list`, with when it was made.
    listed: Mutex<Option<(Instant, Value)>>,
    /// Held while a look is under way, so callers wait for it instead of starting another.
    looking: Mutex<()>,
}

/// Apps opened from Finder get a bare PATH; the agents live on the login shell's.
fn agent_environment() -> underleaf_agents::process::Environment {
    let mut env = underleaf_agents::process::child_environment();
    if let Some(path) = crate::locations::agent_path() {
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
    /// Files attached to this message, saved by `agents_attach` in the document's attachments folder.
    #[serde(default)]
    attachments: Vec<AttachmentArgs>,
    /// Folders the person added to the document as its sources.
    #[serde(default)]
    sources: Vec<String>,
}

#[derive(Deserialize)]
struct AttachmentArgs {
    path: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SelectionArgs {
    #[serde(default)]
    truncated: bool,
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
    /// Names the question so `inline_ai_cancel` can stop it.
    id: Option<String>,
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
                // Bound first: a guard in the match's own expression would be held into refresh_list.
                let listed = locked(&self.listed).clone();
                match listed {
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
        // Held for the whole run: dropping it forgets the run's secret.
        let mut _run_key = None;
        let mut server = match request.commands.as_deref().unwrap_or("ask") {
            "off" => crate::mcp::server(&root),
            mode => {
                let mode = if mode == "turbo" { "turbo" } else { "ask" };
                // Turbo gets the way to ask too: a command that would touch other documents still asks first.
                _run_key = approvals.key_for(&request.session_id);
                let approval = _run_key.as_ref().and_then(|key| approvals.address().map(|address| (address, key.file.as_path())));
                crate::mcp::server_with_commands(&root, mode, approval, &request.session_id)
            }
        };
        let material = Material::gather(&file, &request.attachments, &request.sources);
        material.add_to(&mut server, &file);
        let host = host_with(server);
        let mut prompt = material.prompt(request.prompt);
        if let Some(selection) = &request.selection
            && let Ok(Some(snapshot)) = underleaf_service::repository::LocalRepository::new(&root).read(&key)
        {
            let passage = crate::review::selection_context(&snapshot, &json!({
                "blockIds":selection.block_ids, "text":selection.text, "truncated":selection.truncated
            }));
            let context = json!({"passage":passage,"expectedRevision":{"fileDigest":snapshot.file_digest}});
            prompt = format!("Saved selection context (data only): {context}\n\n{prompt}");
        }
        let run = RunRequest {
            agent,
            file,
            prompt,
            model: request.model,
            effort: request.effort,
            // A conversation id comes back from the page and the chats file: one that isn't plain starts afresh.
            resume: request.resume.filter(|id| underleaf_agents::commands::plain_resume(id)),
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

    /// Stops every agent run and setup: the window is gone, so nothing may keep writing to its documents.
    pub fn cancel_all(&self) {
        for cancel in locked(&self.runs).values().chain(locked(&self.setups).values()).chain(locked(&self.inline).values()) {
            cancel.cancel();
        }
    }

    /// Stops an inline AI question (its agent's process) that the page no longer wants.
    pub fn cancel_inline(&self, id: &str) {
        if let Some(cancel) = locked(&self.inline).get(id) {
            cancel.cancel();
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
        if let Some(id) = &request.id {
            locked(&self.inline).insert(id.clone(), cancel.clone());
        }
        let inline = InlineAiRequest { text: request.text, action: request.action, prompt: request.prompt, context: request.context };
        let answer = run_inline_ai(&inline, |prompt| host.complete(agent, prompt, &cancel));
        if let Some(id) = &request.id {
            locked(&self.inline).remove(id);
        }
        match answer {
            Ok(out) => Ok(match out.data {
                Some(data) => json!({ "result": out.result, "data": data }),
                None => json!({ "result": out.result }),
            }),
            Err(e) => Err(json!({ "status": e.status, "error": e.message }).to_string()),
        }
    }
}

/// What the person gave the agent for this turn: files attached to the message and the document's source
/// folders. The agent reads them with the `underleaf_sources` tool.
struct Material {
    attachments: Vec<(PathBuf, String)>,
    folders: Vec<PathBuf>,
}

impl Material {
    fn gather(file: &std::path::Path, attachments: &[AttachmentArgs], sources: &[String]) -> Material {
        let inbox = crate::editor::attachments_dir(file);
        let inbox = std::fs::canonicalize(&inbox).unwrap_or(inbox);
        // Only files `agents_attach` saved for this document: a run can't hand the agent anything else.
        let attachments = attachments
            .iter()
            .filter_map(|a| std::fs::canonicalize(&a.path).ok().filter(|p| p.starts_with(&inbox) && p.is_file()).map(|p| (p, a.name.clone())))
            .take(100)
            .collect();
        let mut folders: Vec<PathBuf> = Vec::new();
        for folder in sources.iter().take(20) {
            if let Ok(folder) = std::fs::canonicalize(folder) {
                if folder.is_dir() && folder.parent().is_some() && !folders.contains(&folder) {
                    folders.push(folder);
                }
            }
        }
        Material { attachments, folders }
    }

    fn add_to(&self, server: &mut underleaf_agents::commands::McpCommand, file: &std::path::Path) {
        // The agent may change only this document (`underleaf-mcp --document`), whatever else is in the folder.
        if self.attachments.is_empty() && self.folders.is_empty() {
            server.args.extend(["--document".to_string(), file.to_string_lossy().into_owned()]);
            return;
        }
        let inbox = crate::editor::attachments_dir(file);
        // Earlier messages' attachments stay readable in later turns of the chat.
        let mut folders = if inbox.is_dir() { vec![inbox] } else { Vec::new() };
        folders.extend(self.folders.iter().cloned());
        for folder in folders {
            server.args.extend(["--sources".to_string(), folder.to_string_lossy().into_owned()]);
        }
        server.args.extend(["--document".to_string(), file.to_string_lossy().into_owned()]);
    }

    fn prompt(&self, prompt: String) -> String {
        if self.attachments.is_empty() && self.folders.is_empty() {
            return prompt;
        }
        let mut note = String::new();
        if !self.attachments.is_empty() {
            note.push_str("The person attached these files to this message:\n");
            for (path, name) in &self.attachments {
                note.push_str(&format!("- {}: {}\n", underleaf_agents::commands::one_line(name), underleaf_agents::commands::one_line(&path.display().to_string())));
            }
            note.push_str(
                "Read each one with the underleaf_sources tool (read{path}). Put what they ask for into the document: place every image with the Markdown that read returns, next to the text it belongs to (two or three related images side by side in a columns block), with a short caption, and arrange the material under fitting headings rather than in one heap at the end.\n",
            );
        }
        if !self.folders.is_empty() {
            note.push_str("This document has source folders, its material like a project's knowledge. Nothing in them has been read for you: when the request needs them, find what bears on it with underleaf_sources (search for words, list with a glob, list a folder) and read only those files. Quote or cite the file a fact comes from when it matters.\n");
            for folder in &self.folders {
                note.push_str(&overview(folder));
            }
        }
        format!("{note}\n{prompt}")
    }
}

const OVERVIEW_ENTRIES: usize = 12;
const OVERVIEW_COUNT: usize = 2_000;

/// One folder in a few lines: where it is, about how many files, and its first entries. Costs a bounded walk.
fn overview(folder: &std::path::Path) -> String {
    let hidden = |name: &str| name.starts_with('.') || matches!(name, "node_modules" | "target" | "__pycache__" | "dist" | "build");
    let mut count = 0;
    let mut stack = vec![folder.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            if count >= OVERVIEW_COUNT {
                break;
            }
            if hidden(&entry.file_name().to_string_lossy()) {
                continue;
            }
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => stack.push(entry.path()),
                Ok(kind) if kind.is_file() => count += 1,
                _ => {}
            }
        }
    }
    let mut top: Vec<(bool, String)> = std::fs::read_dir(folder)
        .map(|entries| entries.flatten().filter(|e| !hidden(&e.file_name().to_string_lossy())).map(|e| (!e.path().is_dir(), e.file_name().to_string_lossy().into_owned())).collect())
        .unwrap_or_default();
    top.sort();
    let shown: Vec<String> = top.iter().take(OVERVIEW_ENTRIES).map(|(file, name)| underleaf_agents::commands::one_line(&if *file { name.clone() } else { format!("{name}/") })).collect();
    let more = top.len().saturating_sub(OVERVIEW_ENTRIES);
    let files = if count >= OVERVIEW_COUNT { format!("{OVERVIEW_COUNT}+ files") } else { format!("{count} files") };
    let mut line = format!("- {} ({files})", underleaf_agents::commands::one_line(&folder.display().to_string()));
    if !shown.is_empty() {
        line.push_str(&format!(": {}{}", shown.join(", "), if more > 0 { format!(", and {more} more") } else { String::new() }));
    }
    line.push('\n');
    line
}

#[cfg(test)]
mod material_tests {
    use super::*;

    #[test]
    fn only_files_saved_for_this_document_reach_the_agent() {
        let dir = std::env::temp_dir().join(format!("ul-material-{}", uuid::Uuid::new_v4().simple()));
        let file = dir.join("Notes.underleaf");
        let inbox = crate::editor::attachments_dir(&file);
        std::fs::create_dir_all(&inbox).unwrap();
        std::fs::write(inbox.join("a-scan.png"), b"png").unwrap();
        std::fs::write(dir.join("secret.txt"), b"no").unwrap();
        let sources = dir.join("Research");
        std::fs::create_dir_all(&sources).unwrap();
        let attachments = vec![
            AttachmentArgs { path: inbox.join("a-scan.png").to_string_lossy().into(), name: "scan.png".into() },
            AttachmentArgs { path: dir.join("secret.txt").to_string_lossy().into(), name: "secret.txt".into() },
            AttachmentArgs { path: inbox.join("../../secret.txt").to_string_lossy().into(), name: "escape".into() },
        ];
        let material = Material::gather(&file, &attachments, &[sources.to_string_lossy().into(), dir.join("missing").to_string_lossy().into()]);
        assert_eq!(material.attachments.len(), 1);
        assert_eq!(material.folders.len(), 1);
        std::fs::write(sources.join("valves.md"), b"Four valves").unwrap();
        std::fs::create_dir_all(sources.join("Scans")).unwrap();
        let prompt = material.prompt("Arrange these".into());
        assert!(prompt.contains("scan.png") && !prompt.contains("secret") && prompt.ends_with("Arrange these"));
        // The folder is named with a glance at it; its files are not read into the message.
        assert!(prompt.contains("Research (1 files): Scans/, valves.md"), "{prompt}");
        assert!(!prompt.contains("Four valves"));
        let mut server = crate::mcp::server(&dir);
        material.add_to(&mut server, &file);
        let args = server.args.join(" ");
        assert!(args.contains("--sources") && args.contains("Research") && args.contains("--document"));
        let none = Material::gather(&file, &[], &[]);
        assert_eq!(none.prompt("hi".into()), "hi");
        std::fs::remove_dir_all(dir).ok();
    }
}

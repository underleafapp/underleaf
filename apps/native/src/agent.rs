//! The Agent tab: runs Claude, Codex or another installed agent on the open
//! document through the engine's own agents crate, the way the web Agent panel
//! does (`agents_run` in the Tauri app), and shows the turn as it streams.
//! The agent edits the file through `underleaf-mcp`; its writes reach the page
//! through the document's outside-change check.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::StreamExt;
use futures::channel::mpsc;
use gpui::{Context, Entity, EventEmitter, SharedString, Window, div, prelude::*, px, rgb, rgba};
use gpui_component::input::{InputEvent, Textarea, TextareaState};
use gpui_component::text::TextView;
use serde_json::Value;

use crate::turn::{self, Change, Review};
use underleaf_agents::commands::McpCommand;
use underleaf_agents::events::AgentEvent;
use underleaf_agents::host::{AgentInfo, Host, RunRequest};
use underleaf_agents::process::Cancel;
use underleaf_agents::{Agent, models};

/// One line of the conversation.
#[derive(Clone, Debug, PartialEq)]
pub enum Entry {
    You(String),
    Text(String),
    Tool { id: String, label: String, ok: Option<bool> },
    Error(String),
    /// The Accept / Undo bar of a turn that changed the document.
    Changes(usize),
    /// A command the agent asked to run; `answer` once the person chose.
    Approval { id: String, command: String, cwd: String, answer: Option<bool> },
}

/// Whether the agent may run commands: ask before each one (the default), or run them without asking.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Commands {
    Ask,
    Turbo,
}

/// What the panel asks of the window that holds the document.
pub enum PanelEvent {
    /// A turn is starting: save, then give the panel the blocks as they are (`set_before`).
    Started,
    /// The agent is done: show its last write, then give the panel the blocks (`set_after`).
    Finished,
    /// Roll back the turn's changes (`changes`, then `undone`).
    Undo(usize),
    /// The turn was accepted or undone: its blocks are no longer pending.
    Reviewed,
    /// A `[text](#block-<id>)` link in a reply was clicked.
    Jump(String),
}

/// One run's effect on the document.
pub struct Turn {
    before: Option<Vec<Value>>,
    changes: Vec<Change>,
    review: Review,
    kept: usize,
}

pub struct AgentPanel {
    file: Option<PathBuf>,
    agents: Option<Vec<AgentInfo>>,
    chosen: Option<Agent>,
    entries: Vec<Entry>,
    /// The conversation to continue, from the last turn's `session` event.
    resume: Option<String>,
    running: Option<Cancel>,
    turns: Vec<Turn>,
    /// Chipi in the empty panel, beside a running turn, and after one.
    chipi: crate::chipi::Chipi,
    working: crate::chipi::Chipi,
    done: crate::chipi::Chipi,
    profile: crate::home::Profile,
    commands: Commands,
    approvals: crate::approvals::Approvals,
    requests: mpsc::UnboundedSender<crate::approvals::Request>,
    input: Entity<TextareaState>,
    /// The login shell's PATH, found once: apps opened from Finder get a bare one.
    env: Option<underleaf_agents::process::Environment>,
}

impl AgentPanel {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let input = cx.new(|cx| TextareaState::new(window, cx).placeholder("Ask for a change, or a question about the document").submit_on_enter(true));
        cx.subscribe_in(&input, window, |this, input, event: &InputEvent, window, cx| match event {
            InputEvent::PressEnter { shift: false, .. } => this.send(window, cx),
            // Chipi listens while the person types.
            InputEvent::Change => {
                let typing = !input.read(cx).value().trim().is_empty();
                this.chipi.set_mood(if typing { crate::chipi::Mood::Listening } else { crate::chipi::Mood::Idle });
                cx.notify();
            }
            _ => {}
        })
        .detach();
        let (requests, mut incoming) = mpsc::unbounded::<crate::approvals::Request>();
        cx.spawn(async move |this, cx| {
            while let Some(request) = incoming.next().await {
                let entry = Entry::Approval { id: request.id, command: request.command, cwd: request.cwd, answer: None };
                if this.update(cx, |this, cx| { this.entries.push(entry); cx.notify(); }).is_err() {
                    return;
                }
            }
        })
        .detach();
        let panel = AgentPanel {
            file: None,
            agents: None,
            chosen: None,
            entries: Vec::new(),
            resume: None,
            running: None,
            turns: Vec::new(),
            chipi: Default::default(),
            working: Default::default(),
            done: Default::default(),
            profile: crate::home::Profile::load(),
            commands: Commands::Ask,
            approvals: Default::default(),
            requests,
            input,
            env: None,
        };
        panel.look_for_agents(cx);
        panel
    }

    /// The document the agent works on. A new document starts a new conversation.
    pub fn set_file(&mut self, file: Option<PathBuf>, cx: &mut Context<Self>) {
        if self.file != file {
            if let Some(old) = &self.file {
                self.approvals.refuse_session(&format!("file:{}", old.display()));
            }
            self.file = file;
            self.profile = crate::home::Profile::load();
            self.chipi.enter();
            self.entries.clear();
            self.turns.clear();
            self.resume = None;
            cx.notify();
        }
    }

    /// One tool-free question to the agent picked in the composer (the inline AI), run on a background thread.
    pub fn ask(&self, prompt: String, cx: &mut Context<Self>) -> gpui::Task<Result<String, String>> {
        let (agent, env) = (self.chosen, self.env.clone());
        cx.background_executor().spawn(async move {
            let env = env.unwrap_or_else(environment);
            let host = Host::new(mcp_server(&std::env::temp_dir())).with_environment(env, models::Env::from_process());
            host.complete(agent, &prompt, &Cancel::new())
        })
    }

    fn look_for_agents(&self, cx: &mut Context<Self>) {
        let task = cx.background_executor().spawn(async move {
            let env = environment();
            let host = Host::new(mcp_server(&std::env::temp_dir())).with_environment(env.clone(), models::Env::from_process());
            (env, host.list())
        });
        cx.spawn(async move |this, cx| {
            let (env, agents) = task.await;
            let _ = this.update(cx, |this, cx| {
                this.chosen = this.chosen.or_else(|| agents.iter().find(|a| a.available).and_then(|a| Agent::parse(a.id)));
                this.agents = Some(agents);
                this.env = Some(env);
                cx.notify();
            });
        })
        .detach();
    }

    fn send(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let prompt = self.input.read(cx).value().trim().to_string();
        let (Some(agent), Some(file)) = (self.chosen, self.file.clone()) else { return };
        if prompt.is_empty() || self.running.is_some() {
            return;
        }
        self.input.update(cx, |input, cx| input.set_value("", window, cx));
        self.entries.push(Entry::You(prompt.clone()));
        self.working.set_mood(crate::chipi::Mood::Thinking);
        self.turns.push(Turn { before: None, changes: Vec::new(), review: Review::Pending, kept: 0 });
        cx.emit(PanelEvent::Started);
        let cancel = Cancel::new();
        self.running = Some(cancel.clone());
        let root = file.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
        let env = self.env.clone().unwrap_or_else(environment);
        let session = format!("file:{}", file.display());
        let mut mcp = mcp_server(&root);
        mcp.args.extend(["--commands".into(), if self.commands == Commands::Turbo { "turbo" } else { "ask" }.into(), "--session".into(), session]);
        if self.commands == Commands::Ask {
            if let Some(address) = self.approvals.address(self.requests.clone()) {
                mcp.args.extend(["--approval".into(), address]);
            }
        }
        let request = RunRequest { agent, file, prompt, model: None, effort: None, resume: self.resume.clone(), selection: None };
        let (sender, mut events) = mpsc::unbounded::<AgentEvent>();
        // The run blocks while the agent's process works; it streams events back here.
        cx.background_executor()
            .spawn(async move {
                let host = Arc::new(Host::new(mcp).with_environment(env, models::Env::from_process()));
                host.run(request, &mut |event| {
                    let _ = sender.unbounded_send(event);
                }, &cancel);
            })
            .detach();
        cx.spawn(async move |this, cx| {
            while let Some(event) = events.next().await {
                if this.update(cx, |this, cx| this.take(event, cx)).is_err() {
                    return;
                }
            }
            let _ = this.update(cx, |this, cx| {
                this.running = None;
                this.done.cheer();
                cx.emit(PanelEvent::Finished);
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }

    fn take(&mut self, event: AgentEvent, cx: &mut Context<Self>) {
        apply(&mut self.entries, &mut self.resume, event);
        cx.notify();
    }

    /// The top-level blocks before the turn's first write.
    pub fn set_before(&mut self, blocks: Vec<Value>) {
        if let Some(turn) = self.turns.last_mut().filter(|t| t.before.is_none()) {
            turn.before = Some(blocks);
        }
    }

    /// The top-level blocks once the agent's last write is in; shows Accept / Undo when they changed.
    pub fn set_after(&mut self, blocks: &[Value], cx: &mut Context<Self>) {
        let index = self.turns.len().wrapping_sub(1);
        let Some(turn) = self.turns.last_mut() else { return };
        let Some(before) = turn.before.take() else { return };
        turn.changes = turn::diff(&before, blocks);
        if !turn.changes.is_empty() {
            self.entries.push(Entry::Changes(index));
        }
        cx.emit(PanelEvent::Reviewed);
        cx.notify();
    }

    pub fn changes(&self, turn: usize) -> &[Change] {
        self.turns.get(turn).map_or(&[], |t| t.changes.as_slice())
    }

    /// Ids of the blocks changed by turns not yet accepted or undone.
    pub fn pending_blocks(&self) -> rustc_hash::FxHashSet<String> {
        self.turns.iter().filter(|t| t.review == Review::Pending).flat_map(|t| t.changes.iter().filter(|c| c.after.is_some()).map(|c| c.id.clone())).collect()
    }

    pub fn undone(&mut self, turn: usize, kept: usize, cx: &mut Context<Self>) {
        if let Some(t) = self.turns.get_mut(turn) {
            t.review = if kept > 0 { Review::PartlyUndone } else { Review::Undone };
            t.kept = kept;
        }
        cx.emit(PanelEvent::Reviewed);
        cx.notify();
    }

    fn answer(&mut self, id: &str, allow: bool, cx: &mut Context<Self>) {
        self.approvals.answer(id, allow);
        for entry in &mut self.entries {
            if let Entry::Approval { id: i, answer, .. } = entry {
                if i == id {
                    *answer = Some(allow);
                }
            }
        }
        cx.notify();
    }

    fn accept(&mut self, turn: usize, cx: &mut Context<Self>) {
        if let Some(t) = self.turns.get_mut(turn) {
            t.review = Review::Accepted;
        }
        cx.emit(PanelEvent::Reviewed);
        cx.notify();
    }

    fn stop(&mut self, cx: &mut Context<Self>) {
        if let Some(cancel) = &self.running {
            cancel.cancel();
        }
        if let Some(file) = &self.file {
            self.approvals.refuse_session(&format!("file:{}", file.display()));
        }
        cx.notify();
    }
}

/// Folds one event into the conversation.
pub fn apply(entries: &mut Vec<Entry>, resume: &mut Option<String>, event: AgentEvent) {
    match event {
        AgentEvent::Session { id } => *resume = Some(id),
        AgentEvent::Text { text } => match entries.last_mut() {
            Some(Entry::Text(last)) => last.push_str(&text),
            _ => entries.push(Entry::Text(text)),
        },
        AgentEvent::Tool { id, name, action } => entries.push(Entry::Tool { id, label: tool_label(&name, action.as_deref()), ok: None }),
        AgentEvent::ToolResult { id, ok, .. } => {
            if let Some(Entry::Tool { ok: slot, .. }) = entries.iter_mut().rev().find(|e| matches!(e, Entry::Tool { id: i, .. } if *i == id)) {
                *slot = Some(ok);
            }
        }
        AgentEvent::Done { ok: false, error: Some(error), .. } => entries.push(Entry::Error(error)),
        AgentEvent::Done { cancelled: Some(true), .. } => entries.push(Entry::Error("Stopped.".into())),
        AgentEvent::Done { .. } => {}
    }
}

impl EventEmitter<PanelEvent> for AgentPanel {}

/// What a tool call did, in words.
fn tool_label(name: &str, action: Option<&str>) -> String {
    let name = name.trim_start_matches("mcp__underleaf__");
    match (name, action) {
        ("underleaf_read", _) => "Read the document".into(),
        ("underleaf_apply", _) => "Edited the document".into(),
        ("underleaf_run", _) => "Ran a command".into(),
        (other, Some(action)) => format!("{other}: {action}"),
        (other, None) => other.to_string(),
    }
}

impl AgentPanel {
    fn entry(&self, index: usize, entry: &Entry, cx: &mut Context<Self>) -> gpui::AnyElement {
        match entry {
            Entry::You(text) => div().self_end().max_w(px(240.0)).px_3().py_2().rounded_lg().bg(crate::theme::hover()).text_sm().child(text.clone()).into_any_element(),
            Entry::Text(text) => {
                let panel = cx.entity().downgrade();
                TextView::markdown(("reply", index), text.clone())
                    .selectable(true)
                    .text_sm()
                    .on_link_click(move |url, _, _, cx| {
                        if let Some(id) = url.strip_prefix("#block-") {
                            let id = id.to_string();
                            let _ = panel.update(cx, |_, cx| cx.emit(PanelEvent::Jump(id)));
                        } else if url.starts_with("https://") || url.starts_with("http://") {
                            cx.open_url(url);
                        }
                    })
                    .into_any_element()
            }
            Entry::Tool { label, ok, .. } => {
                let mark = match ok {
                    None => "…",
                    Some(true) => "✓",
                    Some(false) => "✕",
                };
                div().text_xs().text_color(crate::theme::ink_soft()).child(format!("{mark} {label}")).into_any_element()
            }
            Entry::Error(text) => div().text_xs().text_color(rgb(0xb42318)).child(text.clone()).into_any_element(),
            Entry::Changes(turn) => self.review_bar(*turn, cx),
            Entry::Approval { id, command, cwd, answer } => {
                let card = div().flex().flex_col().gap_2().p_3().rounded_lg().border_1().border_color(crate::theme::line()).text_xs();
                let card = card
                    .child(div().text_color(crate::theme::ink_soft()).child(match answer {
                        None => "Run this command?",
                        Some(true) => "Allowed",
                        Some(false) => "Refused",
                    }))
                    .child(div().px_2().py_1().rounded_md().bg(crate::theme::hover()).font_family(MONO).child(command.clone()))
                    .child(div().text_color(crate::theme::ink_muted()).truncate().child(format!("in {cwd}")));
                if answer.is_some() {
                    return card.into_any_element();
                }
                let (deny, allow) = (id.clone(), id.clone());
                card.child(
                    div()
                        .flex()
                        .justify_end()
                        .gap_2()
                        .child(pill(("deny", index), "Deny", false).on_click(cx.listener(move |this, _, _, cx| this.answer(&deny, false, cx))))
                        .child(pill(("allow", index), "Allow", true).on_click(cx.listener(move |this, _, _, cx| this.answer(&allow, true, cx)))),
                )
                .into_any_element()
            }
        }
    }

    fn review_bar(&self, index: usize, cx: &mut Context<Self>) -> gpui::AnyElement {
        let Some(turn) = self.turns.get(index) else { return div().into_any_element() };
        let count = turn::block_count(turn.changes.len());
        let row = div().flex().items_center().gap_2().px_3().py_2().rounded_lg().border_1().border_color(crate::theme::line()).text_xs();
        match turn.review {
            Review::Pending => row
                .child(div().flex_1().child(format!("Changed {count}")))
                .child(pill(("undo-turn", index), "Undo", false).on_click(cx.listener(move |_, _, _, cx| cx.emit(PanelEvent::Undo(index)))))
                .child(pill(("accept-turn", index), "Accept", true).on_click(cx.listener(move |this, _, _, cx| this.accept(index, cx))))
                .into_any_element(),
            Review::Accepted => row.text_color(crate::theme::ink_soft()).child(format!("Accepted changes to {count}")).into_any_element(),
            Review::Undone => row.text_color(crate::theme::ink_soft()).child(format!("Undid changes to {count}")).into_any_element(),
            Review::PartlyUndone => row
                .text_color(crate::theme::ink_soft())
                .child(format!("Undid what it could. {} edited since stayed as {}.", turn::block_count(turn.kept), if turn.kept == 1 { "it is" } else { "they are" }))
                .into_any_element(),
        }
    }
}

impl AgentPanel {
    /// Ask first, or Turbo: how commands the agent wants to run are handled.
    fn command_toggle(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let option = |mode: Commands, label: &'static str, cx: &mut Context<Self>| {
            let active = self.commands == mode;
            div()
                .id(label)
                .h(px(24.0))
                .px_2()
                .flex()
                .items_center()
                .rounded_full()
                .text_xs()
                .when(active, |p| p.bg(rgba(0x2f6f_ec29)).text_color(crate::theme::brand_ink()))
                .when(!active, |p| p.text_color(crate::theme::ink_soft()).hover(|s| s.bg(crate::theme::hover())))
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.commands = mode;
                    cx.notify();
                }))
                .child(label)
        };
        div().flex().gap_1().child(option(Commands::Ask, "Ask first", cx)).child(option(Commands::Turbo, "Turbo", cx))
    }
}

const MONO: &str = if cfg!(target_os = "macos") { "Menlo" } else if cfg!(windows) { "Consolas" } else { "DejaVu Sans Mono" };

fn pill(id: impl Into<gpui::ElementId>, label: &'static str, primary: bool) -> gpui::Stateful<gpui::Div> {
    div()
        .id(id)
        .h(px(24.0))
        .px_3()
        .flex()
        .items_center()
        .rounded_full()
        .when(primary, |p| p.bg(rgb(0x2f6fec)).text_color(rgb(0xffffff)))
        .when(!primary, |p| p.bg(crate::theme::hover()).hover(|s| s.bg(crate::theme::line())))
        .child(label)
}

impl Render for AgentPanel {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let available: Vec<(Agent, &'static str)> = self.agents.iter().flatten().filter(|a| a.available).filter_map(|a| Some((Agent::parse(a.id)?, a.name))).collect();
        let pickers = available.iter().map(|&(agent, name)| {
            let active = self.chosen == Some(agent);
            div()
                .id(name)
                .h(px(26.0))
                .px_3()
                .flex()
                .items_center()
                .rounded_full()
                .text_xs()
                .when(active, |pill| pill.bg(rgba(0x2f6f_ec29)).text_color(crate::theme::brand_ink()))
                .when(!active, |pill| pill.hover(|s| s.bg(crate::theme::hover())))
                .on_click(cx.listener(move |this, _, _, cx| {
                    if this.chosen != Some(agent) {
                        this.chosen = Some(agent);
                        this.resume = None;
                        cx.notify();
                    }
                }))
                .child(name)
        }).collect::<Vec<_>>();
        let status: Option<SharedString> = match &self.agents {
            None => Some("Looking for Claude, Codex and other agents on this computer…".into()),
            Some(_) if available.is_empty() => Some("No agent found. Install Claude Code or Codex, then open Underleaf again.".into()),
            _ => None,
        };
        let empty = self.entries.is_empty();
        let running = self.running.is_some();
        use crate::chipi::{Look, Mood};
        let no_agent = self.agents.as_ref().is_some_and(|_| available.is_empty());
        let welcome = (empty && self.agents.is_some()).then(|| {
            if no_agent {
                self.chipi.set_mood(Mood::Sleepy);
            } else if self.chipi.mood() == Mood::Sleepy {
                self.chipi.set_mood(Mood::Idle);
            }
            let chipi = self.chipi.render(if no_agent { Look::stage(48.0) } else { Look::stage(52.0) }, window, cx);
            let question: SharedString = match self.profile.first_name() {
                Some(name) => format!("What should we work on, {name}?").into(),
                None => "What should we work on?".into(),
            };
            div()
                .pt_6()
                .flex()
                .flex_col()
                .items_center()
                .gap_2()
                .child(chipi)
                .when(!no_agent, |column| column.child(div().text_base().font_weight(gpui::FontWeight::SEMIBOLD).text_center().child(question)))
        });
        let working = running.then(|| self.working.render(Look::new(20.0), window, cx));
        let done = (!running && !empty && matches!(self.entries.last(), Some(Entry::Text(_) | Entry::Changes(_)))).then(|| self.done.render(Look::new(16.0), window, cx));
        div()
            .flex()
            .flex_col()
            .gap_3()
            .child(div().flex().flex_wrap().gap_1().children(pickers))
            .children(status.map(|s| div().text_xs().text_color(crate::theme::ink_soft()).child(s)))
            .children(welcome)
            .children(self.entries.iter().enumerate().map(|(i, e)| self.entry(i, e, cx)).collect::<Vec<_>>())
            .children(working.map(|chipi| div().flex().items_center().gap_2().text_xs().text_color(crate::theme::ink_soft()).child(chipi).child("Working…")))
            .children(done)
            .child(Textarea::new(&self.input).h(px(84.0)))
            .child(
                div().flex().items_center().gap_1().child(self.command_toggle(cx)).child(div().flex_1()).child(
                    div()
                        .id("send")
                        .h(px(28.0))
                        .px_3()
                        .flex()
                        .items_center()
                        .rounded_full()
                        .text_xs()
                        .bg(rgb(0x2f6fec))
                        .text_color(rgb(0xffffff))
                        .on_click(cx.listener(move |this, _, window, cx| if running { this.stop(cx) } else { this.send(window, cx) }))
                        .child(if running { "Stop" } else { "Send" }),
                ),
            )
    }
}

/// `underleaf-mcp` beside the app, else on PATH (as the Tauri app finds it).
fn mcp_server(root: &Path) -> McpCommand {
    let name = if cfg!(windows) { "underleaf-mcp.exe" } else { "underleaf-mcp" };
    let beside = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|d| d.join(name))).filter(|p| p.exists());
    McpCommand { command: beside.map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|| name.to_string()), args: vec!["--root".into(), root.to_string_lossy().into_owned()] }
}

fn environment() -> underleaf_agents::process::Environment {
    let mut env = underleaf_agents::process::child_environment();
    if let Some(path) = login_shell_path() {
        env.insert("PATH".into(), path);
    }
    env
}

/// The login shell's PATH, where the agents are installed.
fn login_shell_path() -> Option<String> {
    use std::io::Read;
    if cfg!(windows) {
        return None;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| if cfg!(target_os = "macos") { "/bin/zsh".into() } else { "/bin/sh".into() });
    let mut child = std::process::Command::new(shell)
        .args(["-ilc", "printf '__UNDERLEAF_PATH__%s' \"$PATH\""])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut out = String::new();
        let _ = stdout.read_to_string(&mut out);
        let _ = tx.send(out);
    });
    let out = rx.recv_timeout(std::time::Duration::from_secs(4)).ok();
    let _ = child.kill();
    let _ = child.wait();
    let value = out?.split_once("__UNDERLEAF_PATH__")?.1.trim().to_string();
    (!value.is_empty()).then_some(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_a_turn_into_the_conversation() {
        let (mut entries, mut resume) = (vec![Entry::You("Tighten the intro".into())], None);
        for event in [
            AgentEvent::Session { id: "s1".into() },
            AgentEvent::Text { text: "Reading ".into() },
            AgentEvent::Text { text: "it.".into() },
            AgentEvent::Tool { id: "t1".into(), name: "mcp__underleaf__underleaf_apply".into(), action: Some("insertMarkdown".into()) },
            AgentEvent::ToolResult { id: "t1".into(), ok: true, error: None },
            AgentEvent::Text { text: "Done.".into() },
            AgentEvent::done_ok(),
        ] {
            apply(&mut entries, &mut resume, event);
        }
        assert_eq!(resume.as_deref(), Some("s1"));
        assert_eq!(
            entries,
            vec![
                Entry::You("Tighten the intro".into()),
                Entry::Text("Reading it.".into()),
                Entry::Tool { id: "t1".into(), label: "Edited the document".into(), ok: Some(true) },
                Entry::Text("Done.".into()),
            ]
        );
        apply(&mut entries, &mut resume, AgentEvent::failed("Claude is not signed in."));
        assert_eq!(entries.last(), Some(&Entry::Error("Claude is not signed in.".into())));
    }
}

//! The Agent tab: runs Claude, Codex or another installed agent on the open
//! document through the engine's own agents crate, the way the web Agent panel
//! does (`agents_run` in the Tauri app), and shows the turn as it streams.
//! The agent edits the file through `underleaf-mcp`; its writes reach the page
//! through the document's outside-change check.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::StreamExt;
use futures::channel::mpsc;
use gpui::{Context, Entity, EventEmitter, SharedString, Window, div, prelude::*, px, rgb};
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
    /// A tool the agent used: its own name and action (as main saves them) and how it is shown.
    Tool { id: String, name: String, action: Option<String>, label: String, ok: Option<bool> },
    Error(String),
    /// The Accept / Undo bar of a turn that changed the document.
    Changes(usize),
    /// A command the agent asked to run; `answer` once the person chose.
    Approval { id: String, command: String, cwd: String, answer: Option<bool> },
}

impl Entry {
    pub fn tool(id: String, name: String, action: Option<String>, ok: Option<bool>) -> Entry {
        let label = tool_label(&name, action.as_deref());
        Entry::Tool { id, name, action, label, ok }
    }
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
    id: String,
    agent: Agent,
    started: u64,
    ended: Option<u64>,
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
    picker_open: bool,
    /// The assistant whose models the picker shows; `None` lists the assistants.
    picker_view: Option<Agent>,
    /// The open chat's id and when it began, once it has a turn.
    chat: Option<(String, u64)>,
    /// Earlier chats saved beside the document, newest first, and whether their list is open.
    saved: Vec<crate::chats::Summary>,
    history_open: bool,
    /// A reopened chat's text, sent before the next request when the agent can't resume it.
    restored: Option<String>,
    scroll: gpui::ScrollHandle,
    /// Entries and last reply length at the last render, to follow new text down.
    seen: (usize, usize),
    /// The login shell's PATH, found once: apps opened from Finder get a bare one.
    env: Option<underleaf_agents::process::Environment>,
}

impl AgentPanel {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let input = cx.new(|cx| TextareaState::new(window, cx).placeholder("Ask for a change or a question").submit_on_enter(true));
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
            picker_open: false,
            picker_view: None,
            chat: None,
            saved: Vec::new(),
            history_open: false,
            restored: None,
            scroll: Default::default(),
            seen: (0, 0),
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
            self.chat = None;
            self.restored = None;
            self.history_open = false;
            self.load_saved();
            cx.notify();
        }
    }

    fn load_saved(&mut self) {
        self.saved = self.file.as_deref().map(|f| crate::chats::summaries(&crate::chats::load(f))).unwrap_or_default();
    }

    /// Writes the open chat into the document's chat file (main's shape), then reads the list again.
    fn save_chat(&mut self) {
        let (Some(file), Some((id, created))) = (self.file.clone(), self.chat.clone()) else { return };
        let infos: Vec<crate::chats::TurnInfo> = self
            .turns
            .iter()
            .map(|t| crate::chats::TurnInfo { id: t.id.clone(), agent: t.agent, started: t.started, ended: t.ended, changes: t.changes.clone(), review: t.review })
            .collect();
        let turns = crate::chats::to_turns(&self.entries, &infos);
        let Some(first) = turns.first() else { return };
        let agent = self.turns.last().map_or(Agent::Claude, |t| t.agent);
        let mut chat = serde_json::json!({
            "id": id,
            "title": crate::chats::title(first["prompt"].as_str().unwrap_or_default()),
            "agent": agent.id(),
            "createdAt": created,
            "updatedAt": crate::chats::now(),
            "turns": turns,
        });
        if let Some(resume) = &self.resume {
            chat["resume"] = serde_json::json!(resume);
        }
        if let Err(e) = crate::chats::save(&file, Some(chat), None) {
            eprintln!("could not save the chat: {e}");
        }
        self.load_saved();
    }

    /// Reopens a saved chat to read or carry on.
    fn open_chat(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(file) = self.file.clone() else { return };
        if self.running.is_some() {
            return;
        }
        let chats = crate::chats::load(&file);
        let Some(chat) = chats.iter().find(|c| c["id"].as_str() == Some(id)) else { return };
        let turns = chat["turns"].as_array().cloned().unwrap_or_default();
        let (entries, infos) = crate::chats::from_turns(&turns);
        self.entries = entries;
        self.turns = infos
            .into_iter()
            .map(|i| Turn { id: i.id, agent: i.agent, started: i.started, ended: i.ended, before: None, changes: i.changes, review: i.review, kept: 0 })
            .collect();
        self.chosen = chat["agent"].as_str().and_then(Agent::parse).or(self.chosen);
        self.resume = chat["resume"].as_str().map(str::to_string);
        self.restored = Some(crate::chats::replay(&turns));
        self.chat = Some((id.to_string(), chat["createdAt"].as_u64().unwrap_or_else(crate::chats::now)));
        self.history_open = false;
        cx.emit(PanelEvent::Reviewed);
        cx.notify();
    }

    fn delete_chat(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(file) = self.file.clone() else { return };
        if let Err(e) = crate::chats::save(&file, None, Some(id)) {
            eprintln!("could not delete the chat: {e}");
        }
        if self.chat.as_ref().is_some_and(|(open, _)| open == id) && self.running.is_none() {
            self.new_chat(cx);
        }
        self.load_saved();
        cx.notify();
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

    /// Main's inline AI on a selection (`inline_ai`: rewrite, grammar, formal, summarize, custom),
    /// answered by the agent picked in the composer, on a background thread.
    pub fn inline(&self, request: underleaf_agents::inline_ai::InlineAiRequest, cx: &mut Context<Self>) -> gpui::Task<Result<String, String>> {
        let (agent, env) = (self.chosen, self.env.clone());
        cx.background_executor().spawn(async move {
            let env = env.unwrap_or_else(environment);
            let host = Host::new(mcp_server(&std::env::temp_dir())).with_environment(env, models::Env::from_process());
            let cancel = Cancel::new();
            underleaf_agents::inline_ai::run_inline_ai(&request, |prompt| host.complete(agent, prompt, &cancel))
                .map(|output| output.result)
                .map_err(|e| e.message)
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
                // The assistant picked last time, else the first installed one that is switched on.
                let usable = |a: &&AgentInfo| a.available && crate::prefs::agent_on(a.id);
                let remembered = crate::prefs::get().agent.and_then(|id| agents.iter().filter(usable).find(|a| a.id == id).and_then(|a| Agent::parse(a.id)));
                this.chosen = this.chosen.or(remembered).or_else(|| agents.iter().find(usable).and_then(|a| Agent::parse(a.id)));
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
        let _ = std::fs::write(intro_path(), "1");
        self.entries.push(Entry::You(prompt.clone()));
        self.working.set_mood(crate::chipi::Mood::Thinking);
        if self.chat.is_none() {
            self.chat = Some((crate::editing::new_id(), crate::chats::now()));
        }
        self.turns.push(Turn { id: crate::editing::new_id(), agent, started: crate::chats::now(), ended: None, before: None, changes: Vec::new(), review: Review::Pending, kept: 0 });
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
        // A reopened chat the agent can't pick back up itself goes along as text (main's replayContext).
        let prompt = match (&self.resume, self.restored.take()) {
            (None, Some(earlier)) => format!("{earlier}{prompt}"),
            _ => prompt,
        };
        let model = self.picked_model(agent).map(|m| m.choice.id).filter(|id| id != "default");
        let effort = self.picked_effort(agent).filter(|id| id != "default");
        let request = RunRequest { agent, file, prompt, model, effort, resume: self.resume.clone(), selection: None };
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
                if let Some(turn) = this.turns.last_mut() {
                    turn.ended = Some(crate::chats::now());
                }
                this.save_chat();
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
        self.save_chat();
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
        self.save_chat();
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
        self.save_chat();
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
        AgentEvent::Tool { id, name, action } => entries.push(Entry::tool(id, name, action, None)),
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
            Entry::You(text) => div().flex().justify_end().child(div().max_w(px(260.0)).px_3().py_2().rounded(px(14.0)).bg(crate::theme::hover()).text_size(px(13.0)).line_height(px(20.0)).child(text.clone())).into_any_element(),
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

/// Starters that fill the composer, as the web Agent tab offers them.
const IDEAS: [(&str, &str); 4] = [
    ("scissors", "Tighten the introduction"),
    ("list-checks", "Check references and citations"),
    ("text-aa", "Suggest a clearer title"),
    ("list-bullets", "Outline the next section"),
];

fn intro_path() -> PathBuf {
    crate::home::user_data_dir().join("agent-intro-seen")
}

impl AgentPanel {
    /// Puts a starter in the composer, ready to send or change.
    fn pick_idea(&mut self, idea: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        self.input.update(cx, |input, cx| {
            input.set_value(idea, window, cx);
            input.focus(window, cx);
        });
        cx.notify();
    }

    /// The empty conversation: Chipi, a question, and numbered starters.
    fn welcome(&mut self, no_agent: bool, window: &mut Window, cx: &mut Context<Self>) -> gpui::AnyElement {
        use crate::chipi::{Look, Mood};
        if no_agent {
            self.chipi.set_mood(Mood::Sleepy);
        } else if self.chipi.mood() == Mood::Sleepy {
            self.chipi.set_mood(Mood::Idle);
        }
        let chipi = self.chipi.render(Look::new(50.0), window, cx);
        let column = div().min_h_full().flex().flex_col().justify_center().gap_5().px_4().py_6();
        let head = |title: SharedString, note: &'static str| {
            div()
                .flex()
                .flex_col()
                .items_center()
                .gap_3()
                .text_center()
                .child(chipi)
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .items_center()
                        .gap_1()
                        .child(div().font_family(crate::theme::TITLE_FONT).text_lg().line_height(px(24.0)).text_color(crate::theme::ink()).child(title))
                        .child(div().max_w(px(256.0)).text_size(px(13.0)).line_height(px(20.0)).text_color(crate::theme::ink_muted()).child(note)),
                )
        };
        if no_agent {
            return column
                .child(head("No agent found".into(), "Install Claude Code or Codex, then open Underleaf again."))
                .into_any_element();
        }
        let title: SharedString = match self.profile.first_name() {
            Some(name) => format!("What should we work on, {name}?").into(),
            None => "What should we work on?".into(),
        };
        let note = if intro_path().exists() {
            "Ask about the whole document, or a part of it."
        } else {
            "Ask for a draft, a rewrite or a check. Edits show up on the page as they happen, and every one is kept in History."
        };
        let ideas = IDEAS.iter().enumerate().map(|(index, &(icon, text))| {
            div()
                .id(("idea", index))
                .group("idea")
                .flex()
                .items_center()
                .gap(px(10.0))
                .px_3()
                .py_2()
                .text_size(px(13.0))
                .text_color(crate::theme::ink_soft())
                .when(index > 0, |row| row.border_t_1().border_color(crate::theme::line()))
                .hover(|row| row.bg(crate::theme::hover()).text_color(crate::theme::ink()))
                .active(|row| row.bg(crate::theme::pressed()))
                .on_click(cx.listener(move |this, _, window, cx| this.pick_idea(text, window, cx)))
                .child(div().w_3().flex_shrink_0().text_center().text_size(px(11.0)).text_color(crate::theme::ink_muted()).child((index + 1).to_string()))
                .child(crate::icons::icon(icon, crate::theme::ink_muted()).size(px(14.0)).flex_shrink_0())
                .child(div().flex_1().min_w_0().truncate().child(text))
                .child(
                    div()
                        .invisible()
                        .group_hover("idea", |s| s.visible())
                        .child(crate::icons::icon("arrow-right", crate::theme::ink_muted()).size(px(14.0))),
                )
        });
        column
            .child(head(title, note))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .overflow_hidden()
                    .rounded(px(12.0))
                    .bg(crate::theme::surface_raised())
                    .border_1()
                    .border_color(crate::theme::line())
                    .shadow_xs()
                    .children(ideas.collect::<Vec<_>>()),
            )
            .child(div().text_center().text_size(px(11.0)).text_color(crate::theme::ink_muted()).child("Enter to send"))
            .into_any_element()
    }

    /// The agent picker in the composer: the name, and a menu of the installed agents above it.
    /// The models an agent offers in the picker (the default always; the rest unless switched off in Settings).
    fn models_of(&self, agent: Agent) -> Vec<models::Model> {
        self.agents
            .iter()
            .flatten()
            .find(|a| a.id == agent.id())
            .map(|a| a.models.iter().filter(|m| m.choice.id == "default" || crate::prefs::model_on(agent.id(), &m.choice.id)).cloned().collect())
            .unwrap_or_default()
    }

    /// The picked model of an agent, or its first (the default) when the remembered one is gone.
    fn picked_model(&self, agent: Agent) -> Option<models::Model> {
        let models = self.models_of(agent);
        let remembered = crate::prefs::get().models.get(agent.id()).cloned();
        models.iter().find(|m| Some(&m.choice.id) == remembered.as_ref()).or(models.first()).cloned()
    }

    fn picked_effort(&self, agent: Agent) -> Option<String> {
        let model = self.picked_model(agent)?;
        let effort = crate::prefs::get().efforts.get(agent.id()).cloned()?;
        model.efforts.as_ref()?.iter().any(|e| e.id == effort).then_some(effort)
    }

    /// What the picker reads, as main's `agentPickerLabel`: "Sonnet 5.5 · High".
    fn picker_label(&self, agent: Agent) -> String {
        let picked = self.picked_model(agent);
        let setting = |c: Option<&models::Choice>| c.and_then(|c| c.description.strip_prefix("Your ").and_then(|d| d.split_once(" setting: ")).map(|(_, name)| name.to_string()));
        let is_default = picked.as_ref().is_none_or(|m| m.choice.id == "default");
        let name = if is_default { setting(picked.as_ref().map(|m| &m.choice)).unwrap_or_else(|| agent.name().to_string()) } else { picked.as_ref().map(|m| m.choice.label.clone()).unwrap_or_default() };
        let effort = self.picked_effort(agent);
        let efforts = picked.as_ref().and_then(|m| m.efforts.clone()).unwrap_or_default();
        let level = efforts.iter().find(|e| Some(&e.id) == effort.as_ref() && e.id != "default").map(|e| e.label.clone()).or_else(|| if is_default { setting(efforts.first()) } else { None });
        match level {
            Some(level) => format!("{name} · {level}"),
            None => name,
        }
    }

    /// Main's picker: which assistant and model answer and how hard it thinks. The menu lists the
    /// assistants, then the chosen one's thinking levels and models.
    fn picker(&self, available: &[(Agent, &'static str)], cx: &mut Context<Self>) -> gpui::AnyElement {
        let chosen = self.chosen.filter(|c| available.iter().any(|(a, _)| a == c)).or(available.first().map(|(a, _)| *a));
        let Some(agent) = chosen else { return div().into_any_element() };
        let open = self.picker_open;
        let running = self.running.is_some();
        let trigger = div()
            .id("agent-picker")
            .h(px(28.0))
            .px_2()
            .flex()
            .items_center()
            .gap(px(6.0))
            .min_w_0()
            .rounded_full()
            .text_xs()
            .text_color(if open { crate::theme::ink() } else { crate::theme::ink_soft() })
            .when(open, |t| t.bg(crate::theme::hover()))
            .hover(|t| t.bg(crate::theme::hover()).text_color(crate::theme::ink()))
            .tooltip(crate::icons::tip("Model and thinking"))
            .on_click(cx.listener(move |this, _, _, cx| {
                this.picker_open = !this.picker_open;
                this.picker_view = Some(agent);
                cx.notify();
            }))
            .child(crate::icons::icon("robot", crate::theme::ink_muted()).size(px(14.0)))
            .child(div().truncate().child(self.picker_label(agent)))
            .child(crate::icons::icon("caret-down", crate::theme::ink_muted()).size(px(12.0)));
        let menu = open.then(|| {
            let body = match self.picker_view.filter(|v| available.iter().any(|(a, _)| a == v)) {
                None => div()
                    .p_1()
                    .flex()
                    .flex_col()
                    .children(available.iter().map(|&(each, name)| {
                        let blocked = running && each != agent;
                        div()
                            .id(name)
                            .flex()
                            .items_center()
                            .gap_2()
                            .px_2()
                            .py(px(7.0))
                            .rounded(px(8.0))
                            .text_size(px(13.0))
                            .when(blocked, |r| r.opacity(0.45))
                            .when(!blocked, |r| {
                                r.hover(|s| s.bg(crate::theme::hover())).on_click(cx.listener(move |this, _, _, cx| {
                                    this.picker_view = Some(each);
                                    cx.notify();
                                }))
                            })
                            .child(crate::icons::icon("robot", crate::theme::ink_soft()).size(px(16.0)))
                            .child(div().flex_1().min_w_0().truncate().font_weight(gpui::FontWeight::MEDIUM).child(name))
                            .when(each == agent, |r| r.child(div().truncate().text_size(px(11.0)).text_color(crate::theme::ink_muted()).child(self.picker_label(agent))))
                            .when(blocked, |r| r.child(div().text_size(px(11.0)).text_color(crate::theme::ink_muted()).child("Busy")))
                            .child(crate::icons::icon("caret-right", crate::theme::ink_muted()).size(px(12.0)))
                    }))
                    .into_any_element(),
                Some(viewing) => {
                    let own = viewing == agent;
                    let models = self.models_of(viewing);
                    let picked = if own { self.picked_model(agent) } else { None };
                    let efforts = if own { picked.as_ref().and_then(|m| m.efforts.clone()).unwrap_or_default() } else { Vec::new() };
                    let effort = self.picked_effort(agent).unwrap_or_else(|| "default".into());
                    let back = (available.len() > 1).then(|| {
                        div()
                            .id("picker-back")
                            .flex()
                            .items_center()
                            .gap(px(6.0))
                            .px(px(10.0))
                            .py_2()
                            .border_b_1()
                            .border_color(crate::theme::line())
                            .text_size(px(11.0))
                            .font_weight(gpui::FontWeight::MEDIUM)
                            .text_color(crate::theme::ink_muted())
                            .hover(|s| s.text_color(crate::theme::ink()))
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.picker_view = None;
                                cx.notify();
                            }))
                            .child(crate::icons::icon("caret-left", crate::theme::ink_muted()).size(px(12.0)))
                            .child(viewing.name())
                            .child(div().flex_1())
                            .child(div().font_weight(gpui::FontWeight::NORMAL).child("All assistants"))
                    });
                    let thinking = if !efforts.is_empty() {
                        let count = efforts.len();
                        Some(
                            div()
                                .px(px(10.0))
                                .py_2()
                                .border_b_1()
                                .border_color(crate::theme::line())
                                .flex()
                                .flex_col()
                                .gap_1()
                                .child(div().text_size(px(11.0)).text_color(crate::theme::ink_muted()).child("Thinking"))
                                .child(
                                    div().flex().p(px(2.0)).rounded_full().bg(crate::theme::pressed()).children(efforts.into_iter().enumerate().map(|(i, e)| {
                                        let on = e.id == effort;
                                        let id = e.id.clone();
                                        let short = match e.label.as_str() {
                                            "Default" => "Auto".to_string(),
                                            "Minimal" => "Min".to_string(),
                                            "Medium" => "Med".to_string(),
                                            "Extra high" => "XHigh".to_string(),
                                            other => other.to_string(),
                                        };
                                        div()
                                            .id(("effort", i))
                                            .flex_1()
                                            .min_w_0()
                                            .h(px(26.0))
                                            .flex()
                                            .items_center()
                                            .justify_center()
                                            .rounded_full()
                                            .text_size(px(11.0))
                                            .font_weight(gpui::FontWeight::MEDIUM)
                                            .when(on, |b| b.bg(crate::theme::surface_raised()).shadow_xs())
                                            .when(!on, |b| b.text_color(crate::theme::ink_muted()).hover(|s| s.text_color(crate::theme::ink())))
                                            .tooltip(crate::icons::tip_owned(if e.description.is_empty() { e.label.clone() } else { e.description.clone() }))
                                            .on_click(cx.listener(move |_, _, _, cx| {
                                                let id = id.clone();
                                                crate::prefs::set(cx, |p| {
                                                    p.efforts.insert(agent.id().to_string(), id);
                                                });
                                                cx.notify();
                                            }))
                                            .child(div().truncate().child(short))
                                    }).collect::<Vec<_>>()).when(count == 0, |d| d),
                                )
                                .into_any_element(),
                        )
                    } else if let Some(m) = picked.as_ref() {
                        Some(
                            div()
                                .flex()
                                .justify_between()
                                .px(px(10.0))
                                .py_2()
                                .border_b_1()
                                .border_color(crate::theme::line())
                                .text_size(px(11.0))
                                .text_color(crate::theme::ink_muted())
                                .child("Thinking")
                                .child(format!("Fixed for {}", m.choice.label))
                                .into_any_element(),
                        )
                    } else {
                        None
                    };
                    let mut list = div().id("models").max_h(px(320.0)).overflow_y_scroll().p_1().flex().flex_col();
                    let mut header: Option<String> = None;
                    for (i, model) in models.into_iter().enumerate() {
                        if model.choice.group.is_some() && model.choice.group != header {
                            header = model.choice.group.clone();
                            list = list.child(div().px_2().pt(px(6.0)).pb(px(2.0)).text_size(px(11.0)).text_color(crate::theme::ink_muted()).child(header.clone().unwrap_or_default()));
                        }
                        let selected = own && picked.as_ref().is_some_and(|p| p.choice.id == model.choice.id);
                        let blocked = running && !own;
                        let id = model.choice.id.clone();
                        list = list.child(
                            div()
                                .id(("model", i))
                                .flex()
                                .items_start()
                                .gap_2()
                                .px_2()
                                .py(px(6.0))
                                .rounded(px(8.0))
                                .when(selected, |r| r.bg(crate::theme::pressed()))
                                .when(blocked, |r| r.opacity(0.45))
                                .when(!blocked && !selected, |r| r.hover(|s| s.bg(crate::theme::hover())))
                                .when(!blocked, |r| {
                                    r.on_click(cx.listener(move |this, _, _, cx| {
                                        let id = id.clone();
                                        if this.chosen != Some(viewing) {
                                            this.chosen = Some(viewing);
                                            this.resume = None;
                                        }
                                        crate::prefs::set(cx, |p| {
                                            p.agent = Some(viewing.id().to_string());
                                            p.models.insert(viewing.id().to_string(), id);
                                        });
                                        this.picker_open = false;
                                        cx.notify();
                                    }))
                                })
                                .child(
                                    div()
                                        .flex_1()
                                        .min_w_0()
                                        .flex()
                                        .flex_col()
                                        .child(div().truncate().text_size(px(13.0)).font_weight(gpui::FontWeight::MEDIUM).child(model.choice.label.clone()))
                                        .when(!model.choice.description.is_empty(), |d| d.child(div().text_size(px(11.0)).line_clamp(2).text_color(crate::theme::ink_muted()).child(model.choice.description.clone()))),
                                )
                                .when(selected, |r| r.child(div().mt(px(2.0)).child(crate::icons::icon("check", crate::theme::brand()).size(px(14.0))))),
                        );
                    }
                    div().flex().flex_col().children(back).children(thinking).child(list).into_any_element()
                }
            };
            gpui::deferred(
                div()
                    .id("agent-menu")
                    .absolute()
                    .bottom(px(34.0))
                    .left_0()
                    .w(px(308.0))
                    .flex()
                    .flex_col()
                    .rounded(px(10.0))
                    .bg(crate::theme::surface_raised())
                    .border_1()
                    .border_color(crate::theme::line())
                    .shadow_lg()
                    .occlude()
                    .on_mouse_down_out(cx.listener(|this, _, _, cx| {
                        this.picker_open = false;
                        cx.notify();
                    }))
                    .child(body),
            )
            .with_priority(1)
        });
        div().relative().min_w_0().child(trigger).children(menu).into_any_element()
    }

    /// Main's chat history button: this document's earlier chats; picking one reopens it.
    fn history_button(&self, cx: &mut Context<Self>) -> Option<gpui::AnyElement> {
        let current = self.chat.as_ref().map(|(id, _)| id.clone());
        if self.saved.is_empty() && current.is_none() {
            return None;
        }
        let open = self.history_open;
        let running = self.running.is_some();
        let trigger = div()
            .id("chat-history")
            .size(px(28.0))
            .flex()
            .items_center()
            .justify_center()
            .rounded_full()
            .when(open, |t| t.bg(crate::theme::hover()))
            .hover(|s| s.bg(crate::theme::hover()))
            .tooltip(crate::icons::tip("Chat history"))
            .on_click(cx.listener(|this, _, _, cx| {
                this.history_open = !this.history_open;
                cx.notify();
            }))
            .child(crate::icons::icon("clock-counter-clockwise", crate::theme::ink_soft()).size(px(14.0)));
        let menu = open.then(|| {
            let mut rows: Vec<crate::chats::Summary> = self.saved.clone();
            // The open chat first, saved or not.
            if let Some(id) = &current {
                if let Some(i) = rows.iter().position(|r| &r.id == id) {
                    let row = rows.remove(i);
                    rows.insert(0, row);
                }
            }
            let count = rows.len();
            let list = rows.into_iter().enumerate().map(|(i, chat)| {
                let active = current.as_deref() == Some(chat.id.as_str());
                let blocked = running && !active;
                let (open_id, delete_id) = (chat.id.clone(), chat.id.clone());
                div()
                    .id(("chat", i))
                    .group("chat-row")
                    .flex()
                    .items_center()
                    .gap_1()
                    .child(
                        div()
                            .id(("chat-open", i))
                            .flex_1()
                            .min_w_0()
                            .flex()
                            .items_start()
                            .gap_2()
                            .px_2()
                            .py(px(6.0))
                            .rounded(px(8.0))
                            .when(active, |r| r.bg(crate::theme::pressed()))
                            .when(!active && !blocked, |r| r.hover(|s| s.bg(crate::theme::hover())))
                            .when(blocked, |r| r.opacity(0.5))
                            .when(!blocked, |r| {
                                r.on_click(cx.listener(move |this, _, _, cx| {
                                    if !active {
                                        this.open_chat(&open_id, cx);
                                    }
                                    this.history_open = false;
                                    cx.notify();
                                }))
                            })
                            .child(div().mt(px(3.0)).child(crate::icons::icon("robot", if active { crate::theme::brand() } else { crate::theme::ink_muted() }).size(px(14.0))))
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .flex()
                                    .flex_col()
                                    .child(div().truncate().text_size(px(13.0)).font_weight(gpui::FontWeight::MEDIUM).child(chat.title.clone()))
                                    .child(div().text_size(px(11.0)).text_color(crate::theme::ink_muted()).child(format!("{} · {}", chat.agent.name(), crate::viewer::when(chat.updated as i64)))),
                            ),
                    )
                    .when(!(running && active), |row| {
                        row.child(
                            div()
                                .id(("chat-delete", i))
                                .size(px(24.0))
                                .flex()
                                .items_center()
                                .justify_center()
                                .rounded_full()
                                .invisible()
                                .group_hover("chat-row", |s| s.visible())
                                .hover(|s| s.bg(crate::theme::pressed()))
                                .tooltip(crate::icons::tip("Delete"))
                                .on_click(cx.listener(move |this, _, _, cx| this.delete_chat(&delete_id, cx)))
                                .child(crate::icons::icon("trash", crate::theme::ink_soft()).size(px(14.0))),
                        )
                    })
            });
            gpui::deferred(
                div()
                    .id("chat-menu")
                    .absolute()
                    .bottom(px(34.0))
                    .right_0()
                    .w(px(308.0))
                    .p_1()
                    .flex()
                    .flex_col()
                    .rounded(px(10.0))
                    .bg(crate::theme::surface_raised())
                    .border_1()
                    .border_color(crate::theme::line())
                    .shadow_lg()
                    .occlude()
                    .on_mouse_down_out(cx.listener(|this, _, _, cx| {
                        this.history_open = false;
                        cx.notify();
                    }))
                    .child(
                        div()
                            .flex()
                            .justify_between()
                            .px_2()
                            .pt_1()
                            .pb(px(6.0))
                            .text_size(px(11.0))
                            .text_color(crate::theme::ink_muted())
                            .child("Earlier chats in this document")
                            .child(count.to_string()),
                    )
                    .child(div().id("chat-list").max_h(px(288.0)).overflow_y_scroll().flex().flex_col().gap(px(2.0)).children(list.collect::<Vec<_>>())),
            )
            .with_priority(1)
        });
        Some(div().relative().child(trigger).children(menu).into_any_element())
    }

    /// Ask first or Turbo, one button that switches between them, as in the web composer.
    fn command_mode(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let turbo = self.commands == Commands::Turbo;
        let color = if turbo { crate::theme::brand_ink() } else { crate::theme::ink_soft() };
        div()
            .id("command-mode")
            .h(px(28.0))
            .px_2()
            .flex()
            .items_center()
            .gap_1()
            .rounded_full()
            .text_size(px(11.0))
            .text_color(color)
            .hover(|s| s.bg(crate::theme::hover()))
            .tooltip(crate::icons::tip(if turbo { "The agent runs commands without asking. Click to ask first." } else { "The agent asks before it runs a command. Click for Turbo." }))
            .on_click(cx.listener(|this, _, _, cx| {
                this.commands = if this.commands == Commands::Turbo { Commands::Ask } else { Commands::Turbo };
                cx.notify();
            }))
            .child(crate::icons::icon(if turbo { "lightning-fill" } else { "shield-check" }, color).size(px(14.0)))
            .child(if turbo { "Turbo" } else { "Ask first" })
    }

    /// The composer card at the bottom of the tab: the message, then the picker, command mode, new chat and send.
    fn composer(&mut self, available: &[(Agent, &'static str)], no_agent: bool, window: &Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let running = self.running.is_some();
        let draft = !self.input.read(cx).value().trim().is_empty();
        let can_send = draft && !no_agent;
        let focused = gpui::Focusable::focus_handle(self.input.read(cx), cx).contains_focused(window, cx);
        let new_chat = (!self.entries.is_empty() && !running).then(|| {
            div()
                .id("new-chat")
                .size(px(28.0))
                .flex()
                .items_center()
                .justify_center()
                .rounded_full()
                .hover(|s| s.bg(crate::theme::hover()))
                .tooltip(crate::icons::tip("New chat"))
                .on_click(cx.listener(|this, _, _, cx| this.new_chat(cx)))
                .child(crate::icons::icon("note-pencil", crate::theme::ink_soft()).size(px(14.0)))
        });
        let stop = running && !draft;
        let send = div()
            .id("send")
            .ml(px(2.0))
            .size(px(28.0))
            .flex()
            .items_center()
            .justify_center()
            .rounded_full()
            .when(can_send || stop, |b| b.bg(crate::theme::ink()).shadow_xs().hover(|s| s.opacity(0.9)))
            .when(!(can_send || stop), |b| b.bg(crate::theme::hover()))
            .tooltip(crate::icons::tip(if stop { "Stop" } else { "Send (Enter)" }))
            .on_click(cx.listener(move |this, _, window, cx| if stop { this.stop(cx) } else { this.send(window, cx) }))
            .child(if stop {
                crate::icons::icon("stop", crate::theme::surface_raised()).size(px(12.0))
            } else {
                crate::icons::icon("arrow-up", if can_send { crate::theme::surface_raised() } else { crate::theme::ink_muted() }).size(px(14.0))
            });
        div().flex_shrink_0().px(px(10.0)).pt_1().pb(px(10.0)).child(
            div()
                .flex()
                .flex_col()
                .rounded(px(12.0))
                .bg(crate::theme::surface_raised())
                .border_1()
                .border_color(if focused { crate::theme::line_strong() } else { crate::theme::line() })
                .shadow_xs()
                .when(no_agent, |card| card.opacity(0.75))
                .child(div().px(px(4.0)).pt_1().child(Textarea::new(&self.input).appearance(false).h(px(64.0)).text_size(px(13.0))))
                .child(
                    div()
                        .h_9()
                        .px(px(6.0))
                        .pb_1()
                        .flex()
                        .items_center()
                        .gap_1()
                        .when(!no_agent, |row| row.child(self.picker(available, cx)).child(self.command_mode(cx)))
                        .child(div().flex_1())
                        .children(self.history_button(cx))
                        .children(new_chat)
                        .child(send),
                ),
        )
    }

    fn new_chat(&mut self, cx: &mut Context<Self>) {
        self.entries.clear();
        self.turns.clear();
        self.resume = None;
        self.chat = None;
        self.restored = None;
        self.chipi.enter();
        cx.notify();
    }
}

#[cfg(feature = "shots")]
impl AgentPanel {
    /// Screenshots: two installed agents, then (with `talk`) a short finished turn.
    /// Screenshots: the picker on Codex's models, or the chat history list.
    pub(crate) fn shots_menu(&mut self, menu: &str, cx: &mut Context<Self>) {
        self.picker_open = menu == "picker";
        self.history_open = menu == "history";
        if menu == "picker" {
            self.chosen = Some(Agent::Codex);
            self.picker_view = Some(Agent::Codex);
        }
        if menu == "history" {
            self.chat = Some(("c1".into(), crate::chats::now()));
            let now = crate::chats::now();
            self.saved = vec![
                crate::chats::Summary { id: "c1".into(), title: "Tighten the introduction".into(), agent: Agent::Claude, updated: now },
                crate::chats::Summary { id: "c2".into(), title: "Add a results table from the CSV".into(), agent: Agent::Codex, updated: now - 3_600_000 * 5 },
                crate::chats::Summary { id: "c3".into(), title: "Check every citation has an entry".into(), agent: Agent::Claude, updated: now - 86_400_000 * 2 },
            ];
        }
        cx.notify();
    }

    pub(crate) fn shots_fake(&mut self, talk: bool, cx: &mut Context<Self>) {
        let env = models::Env::default();
        let info = |id, name, agent| AgentInfo { id, name, available: true, signed_in: Some(true), models: models::agent_models(agent, &env, &[]) };
        self.agents = Some(vec![info("claude", "Claude", Agent::Claude), info("codex", "Codex", Agent::Codex)]);
        self.chosen = Some(Agent::Claude);
        if talk {
            self.entries = vec![
                Entry::You("Tighten the introduction".into()),
                Entry::tool("t1".into(), "underleaf_read".into(), None, Some(true)),
                Entry::Text("I cut the opening paragraph from 120 to 70 words and moved the claim to the first sentence. See [Introduction](#block-intro).".into()),
                Entry::tool("t2".into(), "underleaf_apply".into(), None, Some(true)),
            ];
        }
        cx.notify();
    }
}

impl Render for AgentPanel {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let available: Vec<(Agent, &'static str)> = self.agents.iter().flatten().filter(|a| a.available && crate::prefs::agent_on(a.id)).filter_map(|a| Some((Agent::parse(a.id)?, a.name))).collect();
        let empty = self.entries.is_empty();
        let running = self.running.is_some();
        use crate::chipi::Look;
        let no_agent = self.agents.as_ref().is_some_and(|_| available.is_empty());
        // Follow the conversation as it grows.
        let seen = (self.entries.len(), match self.entries.last() { Some(Entry::Text(text)) => text.len(), _ => 0 });
        if seen != self.seen {
            self.seen = seen;
            self.scroll.scroll_to_bottom();
        }
        let body = if empty {
            match &self.agents {
                None => div()
                    .size_full()
                    .flex()
                    .items_center()
                    .justify_center()
                    .px_4()
                    .text_size(px(13.0))
                    .text_color(crate::theme::ink_muted())
                    .child("Looking for Claude, Codex and other agents on this computer…")
                    .into_any_element(),
                Some(_) => self.welcome(no_agent, window, cx),
            }
        } else {
            let working = running.then(|| self.working.render(Look::new(20.0), window, cx));
            let done = (!running && matches!(self.entries.last(), Some(Entry::Text(_) | Entry::Changes(_)))).then(|| self.done.render(Look::new(16.0), window, cx));
            div()
                .flex()
                .flex_col()
                .gap_4()
                .px_3()
                .pt_1()
                .pb_4()
                .children(self.entries.iter().enumerate().map(|(i, e)| self.entry(i, e, cx)).collect::<Vec<_>>())
                .children(working.map(|chipi| div().flex().items_center().gap_2().text_xs().text_color(crate::theme::ink_soft()).child(chipi).child("Working…")))
                .children(done)
                .into_any_element()
        };
        let composer = self.composer(&available, no_agent, window, cx);
        div()
            .size_full()
            .flex()
            .flex_col()
            .child(div().id("agent-scroll").flex_1().min_h_0().overflow_y_scroll().track_scroll(&self.scroll).child(body))
            .child(composer)
    }
}

/// `underleaf-mcp` beside the app, else on PATH (as the Tauri app finds it).
pub(crate) fn mcp_server(root: &Path) -> McpCommand {
    let name = if cfg!(windows) { "underleaf-mcp.exe" } else { "underleaf-mcp" };
    let beside = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|d| d.join(name))).filter(|p| p.exists());
    McpCommand { command: beside.map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|| name.to_string()), args: vec!["--root".into(), root.to_string_lossy().into_owned()] }
}

pub(crate) fn environment() -> underleaf_agents::process::Environment {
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
                Entry::tool("t1".into(), "mcp__underleaf__underleaf_apply".into(), Some("insertMarkdown".into()), Some(true)),
                Entry::Text("Done.".into()),
            ]
        );
        apply(&mut entries, &mut resume, AgentEvent::failed("Claude is not signed in."));
        assert_eq!(entries.last(), Some(&Entry::Error("Claude is not signed in.".into())));
    }
}

//! The Agent tab: runs Claude, Codex or another installed agent on the open
//! document through the engine's own agents crate, the way the web Agent panel
//! does (`agents_run` in the Tauri app), and shows the turn as it streams.
//! The agent edits the file through `underleaf-mcp`; its writes reach the page
//! through the document's outside-change check.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::StreamExt;
use futures::channel::mpsc;
use gpui::{Context, Entity, SharedString, Window, div, prelude::*, px, rgb, rgba};
use gpui_component::input::{InputEvent, Textarea, TextareaState};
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
}

pub struct AgentPanel {
    file: Option<PathBuf>,
    agents: Option<Vec<AgentInfo>>,
    chosen: Option<Agent>,
    entries: Vec<Entry>,
    /// The conversation to continue, from the last turn's `session` event.
    resume: Option<String>,
    running: Option<Cancel>,
    input: Entity<TextareaState>,
    /// The login shell's PATH, found once: apps opened from Finder get a bare one.
    env: Option<underleaf_agents::process::Environment>,
}

impl AgentPanel {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let input = cx.new(|cx| TextareaState::new(window, cx).placeholder("Ask for a change, or a question about the document").submit_on_enter(true));
        cx.subscribe_in(&input, window, |this, _, event: &InputEvent, window, cx| {
            if let InputEvent::PressEnter { shift: false, .. } = event {
                this.send(window, cx);
            }
        })
        .detach();
        let panel = AgentPanel { file: None, agents: None, chosen: None, entries: Vec::new(), resume: None, running: None, input, env: None };
        panel.look_for_agents(cx);
        panel
    }

    /// The document the agent works on. A new document starts a new conversation.
    pub fn set_file(&mut self, file: Option<PathBuf>, cx: &mut Context<Self>) {
        if self.file != file {
            self.file = file;
            self.entries.clear();
            self.resume = None;
            cx.notify();
        }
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
        let cancel = Cancel::new();
        self.running = Some(cancel.clone());
        let root = file.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
        let env = self.env.clone().unwrap_or_else(environment);
        let request = RunRequest { agent, file, prompt, model: None, effort: None, resume: self.resume.clone(), selection: None };
        let (sender, mut events) = mpsc::unbounded::<AgentEvent>();
        // The run blocks while the agent's process works; it streams events back here.
        cx.background_executor()
            .spawn(async move {
                let host = Arc::new(Host::new(mcp_server(&root)).with_environment(env, models::Env::from_process()));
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

    fn stop(&mut self, cx: &mut Context<Self>) {
        if let Some(cancel) = &self.running {
            cancel.cancel();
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

impl Render for AgentPanel {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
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
                .when(active, |pill| pill.bg(rgba(0x2f6f_ec29)).text_color(rgb(0x1f4fb8)))
                .when(!active, |pill| pill.hover(|s| s.bg(rgba(0x0000_000f))))
                .on_click(cx.listener(move |this, _, _, cx| {
                    if this.chosen != Some(agent) {
                        this.chosen = Some(agent);
                        this.resume = None;
                        cx.notify();
                    }
                }))
                .child(name)
        });
        let status: Option<SharedString> = match &self.agents {
            None => Some("Looking for Claude, Codex and other agents on this computer…".into()),
            Some(_) if available.is_empty() => Some("No agent found. Install Claude Code or Codex, then open Underleaf again.".into()),
            _ => None,
        };
        let empty = self.entries.is_empty();
        let running = self.running.is_some();
        div()
            .flex()
            .flex_col()
            .gap_3()
            .child(div().flex().flex_wrap().gap_1().children(pickers))
            .children(status.map(|s| div().text_xs().text_color(rgb(0x5c5c5c)).child(s)))
            .when(empty && self.agents.is_some() && !available.is_empty(), |panel| {
                panel.child(div().pt_4().text_base().font_weight(gpui::FontWeight::SEMIBOLD).child("What should we work on?"))
            })
            .children(self.entries.iter().map(entry))
            .when(running, |panel| panel.child(div().text_xs().text_color(rgb(0x5c5c5c)).child("Working…")))
            .child(Textarea::new(&self.input).h(px(84.0)))
            .child(
                div().flex().justify_end().child(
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

fn entry(entry: &Entry) -> gpui::AnyElement {
    match entry {
        Entry::You(text) => div().self_end().max_w(px(240.0)).px_3().py_2().rounded_lg().bg(rgba(0x0000_000d)).text_sm().child(text.clone()).into_any_element(),
        Entry::Text(text) => div().text_sm().child(text.clone()).into_any_element(),
        Entry::Tool { label, ok, .. } => {
            let mark = match ok {
                None => "…",
                Some(true) => "✓",
                Some(false) => "✕",
            };
            div().text_xs().text_color(rgb(0x5c5c5c)).child(format!("{mark} {label}")).into_any_element()
        }
        Entry::Error(text) => div().text_xs().text_color(rgb(0xb42318)).child(text.clone()).into_any_element(),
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

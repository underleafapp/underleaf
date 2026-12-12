//! The AI agents list, as main's `AgentSetupList` and `ModelToggles`: each agent with
//! what it needs next (Install, then Sign in, through the vendor's own installer and
//! browser sign-in), a switch to leave it out of the Agent panel, and the models each
//! one lists, with switches to keep the picker short. Used by Settings and the welcome.

use std::collections::HashMap;

use futures::StreamExt;
use futures::channel::mpsc;
use gpui::{Context, IntoElement, Render, SharedString, Window, div, prelude::*, px};
use underleaf_agents::events::SetupEvent;
use underleaf_agents::host::{AgentInfo, Host};
use underleaf_agents::process::Cancel;
use underleaf_agents::{Agent, models};

#[derive(Clone, Default)]
struct Work {
    running: bool,
    note: Option<String>,
    error: Option<String>,
}

pub struct AgentSetup {
    agents: Option<Vec<AgentInfo>>,
    work: HashMap<&'static str, Work>,
    /// Show the models section (Settings); the welcome shows only the agents.
    with_models: bool,
}

fn host() -> Host {
    Host::new(crate::agent::mcp_server(&std::env::temp_dir())).with_environment(crate::agent::environment(), models::Env::from_process())
}

fn blurb(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => "Anthropic",
        Agent::Codex => "OpenAI",
        Agent::Antigravity => "Google",
        Agent::OpenCode => "Many providers, some free",
    }
}

impl AgentSetup {
    pub fn new(with_models: bool, cx: &mut Context<Self>) -> Self {
        let setup = AgentSetup { agents: None, work: HashMap::new(), with_models };
        setup.list(cx);
        setup
    }

    fn list(&self, cx: &mut Context<Self>) {
        let task = cx.background_executor().spawn(async move { host().list() });
        cx.spawn(async move |this, cx| {
            let agents = task.await;
            let _ = this.update(cx, |this, cx| {
                this.agents = Some(agents);
                cx.notify();
            });
        })
        .detach();
    }

    /// Install, or Sign in: the vendor's own steps, with their output as the status line.
    fn run(&mut self, agent: Agent, login: bool, cx: &mut Context<Self>) {
        self.work.insert(agent.id(), Work { running: true, note: None, error: None });
        cx.notify();
        let (tx, mut rx) = mpsc::unbounded::<SetupEvent>();
        std::thread::spawn(move || {
            let cancel = Cancel::new();
            host().setup(agent, login, &mut |event| {
                let _ = tx.unbounded_send(event);
            }, &cancel);
        });
        cx.spawn(async move |this, cx| {
            while let Some(event) = rx.next().await {
                let done = matches!(event, SetupEvent::Done { .. });
                let _ = this.update(cx, |this, cx| {
                    let work = this.work.entry(agent.id()).or_default();
                    match event {
                        SetupEvent::Log { text } => work.note = text.lines().last().map(|l| l.trim().chars().take(80).collect()),
                        SetupEvent::Link { url } => cx.open_url(&url),
                        SetupEvent::Done { ok, error } => {
                            work.running = false;
                            work.note = None;
                            work.error = if ok { None } else { error.or(Some("It did not finish.".into())) };
                        }
                    }
                    cx.notify();
                });
                if done {
                    break;
                }
            }
            let _ = this.update(cx, |this, cx| this.list(cx));
        })
        .detach();
    }
}

impl Render for AgentSetup {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(agents) = self.agents.clone() else {
            return div().py_3().text_size(px(13.0)).text_color(crate::theme::ink_muted()).child("Looking for Claude, Codex and other agents on this computer…").into_any_element();
        };
        let rows = agents.iter().filter_map(|info| {
            let agent = Agent::parse(info.id)?;
            let work = self.work.get(info.id).cloned().unwrap_or_default();
            let step = if !info.available { "install" } else if info.signed_in == Some(false) { "sign-in" } else { "ready" };
            let status: SharedString = if work.running {
                match &work.note {
                    Some(note) => format!("Working… {note}").into(),
                    None if step == "install" => "Installing…".into(),
                    None => "Waiting for the sign-in in your browser…".into(),
                }
            } else if let Some(error) = &work.error {
                error.clone().into()
            } else {
                match step {
                    "install" => "Not installed".into(),
                    "sign-in" => "Installed. Needs you to sign in".into(),
                    _ if info.signed_in == Some(true) => "Installed and signed in".into(),
                    _ => "Installed and ready".into(),
                }
            };
            let on = crate::prefs::agent_on(info.id);
            let id = info.id;
            let button = (step != "ready" || work.error.is_some()).then(|| {
                let label = if work.error.is_some() { "Try again" } else if step == "install" { "Install" } else { "Sign in" };
                let login = step == "sign-in";
                div()
                    .id(SharedString::from(format!("setup-{id}")))
                    .h(px(26.0))
                    .px_3()
                    .flex()
                    .items_center()
                    .rounded_full()
                    .text_xs()
                    .bg(crate::theme::brand())
                    .text_color(gpui::rgb(0xffffff))
                    .when(work.running, |b| b.opacity(0.5))
                    .when(!work.running, |b| b.hover(|s| s.opacity(0.9)).on_click(cx.listener(move |this, _, _, cx| this.run(agent, login, cx))))
                    .child(label)
            });
            Some(
                div()
                    .flex()
                    .items_center()
                    .gap_3()
                    .py_2()
                    .child(
                        div()
                            .size(px(32.0))
                            .flex_shrink_0()
                            .flex()
                            .items_center()
                            .justify_center()
                            .rounded_full()
                            .bg(crate::theme::hover())
                            .font_family(crate::theme::TITLE_FONT)
                            .text_sm()
                            .child(info.name.chars().next().map(String::from).unwrap_or_default()),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .child(
                                div()
                                    .text_size(px(13.0))
                                    .font_weight(gpui::FontWeight::SEMIBOLD)
                                    .child(info.name)
                                    .child(div().ml_1().font_weight(gpui::FontWeight::NORMAL).text_color(crate::theme::ink_muted()).child(format!("· {}", blurb(agent))))
                                    .flex(),
                            )
                            .child(div().text_xs().truncate().text_color(if work.error.is_some() { gpui::rgb(0xb42318).into() } else { crate::theme::ink_muted() }).child(status)),
                    )
                    .children(button)
                    .when(step == "ready" && work.error.is_none(), |row| row.child(crate::icons::icon("check-circle", crate::theme::brand()).size(px(18.0))))
                    .child(crate::viewer::switch(SharedString::from(format!("use-{id}")), on, move |_, _, cx| {
                        crate::prefs::set(cx, |p| {
                            if on {
                                p.agents_off.push(id.to_string());
                            } else {
                                p.agents_off.retain(|a| a != id);
                            }
                        });
                    })),
            )
        });
        let rows: Vec<_> = rows.collect();
        let models = self.with_models.then(|| {
            let shown: Vec<&AgentInfo> = agents.iter().filter(|a| a.available && crate::prefs::agent_on(a.id) && a.models.iter().any(|m| m.choice.id != "default")).collect();
            (!shown.is_empty()).then(|| {
                div()
                    .mt_5()
                    .flex()
                    .flex_col()
                    .child(div().px_1().mb_1().text_size(px(13.0)).font_weight(gpui::FontWeight::SEMIBOLD).child("Models"))
                    .child(div().px_1().mb_2().text_size(px(11.0)).text_color(crate::theme::ink_muted()).child("Turn off the models you never use so the picker stays short."))
                    .child(div().flex().flex_col().gap_3().children(shown.into_iter().map(|agent| {
                        let id = agent.id;
                        crate::viewer::group(
                            div()
                                .flex()
                                .flex_col()
                                .child(div().py(px(6.0)).text_size(px(11.0)).font_weight(gpui::FontWeight::MEDIUM).text_color(crate::theme::ink_muted()).child(agent.name))
                                .children(agent.models.iter().filter(|m| m.choice.id != "default").map(|model| {
                                    let model_id = model.choice.id.clone();
                                    let on = crate::prefs::model_on(id, &model_id);
                                    let label = match &model.choice.group {
                                        Some(group) => format!("{} · {group}", model.choice.label),
                                        None => model.choice.label.clone(),
                                    };
                                    div()
                                        .flex()
                                        .items_center()
                                        .gap_3()
                                        .py(px(6.0))
                                        .border_t_1()
                                        .border_color(crate::theme::line())
                                        .child(div().flex_1().min_w_0().truncate().text_size(px(13.0)).child(label))
                                        .child(crate::viewer::switch(SharedString::from(format!("model-{id}-{model_id}")), on, move |_, _, cx| {
                                            let key = format!("{id}/{model_id}");
                                            crate::prefs::set(cx, |p| {
                                                if on {
                                                    p.models_off.push(key.clone());
                                                } else {
                                                    p.models_off.retain(|m| *m != key);
                                                }
                                            });
                                        }))
                                })),
                        )
                    })))
            })
        });
        div()
            .flex()
            .flex_col()
            .child(crate::viewer::group(div().flex().flex_col().children(rows)))
            .children(models.flatten())
            .into_any_element()
    }
}

//! The home screen: the person's documents and the templates to start one from,
//! read from the same library folder the Tauri app uses (`locations::library_dir`)
//! through `underleaf_editor::library`.

use std::path::PathBuf;

use std::time::Instant;

use gpui::{Context, Entity, HighlightStyle, SharedString, StyledText, Window, div, prelude::*, px, rgb, rgba};
use gpui_component::input::{Input, InputEvent, InputState};
use gpui_component::menu::ContextMenuExt;

use crate::chipi::{Chipi, Look, Mood};
use serde_json::Value;
use underleaf_editor::library::Library;

/// <data dir>/Underleaf, or `UNDERLEAF_USER_DATA` (as the Tauri app).
pub fn user_data_dir() -> PathBuf {
    std::env::var_os("UNDERLEAF_USER_DATA")
        .map(|d| std::path::absolute(PathBuf::from(d)).unwrap_or_default())
        .unwrap_or_else(|| dirs::data_dir().unwrap_or_else(std::env::temp_dir).join("Underleaf"))
}

/// Where documents live: <data dir>/Underleaf/Documents.
pub fn library_dir() -> PathBuf {
    let dir = user_data_dir().join("Documents");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// What Chipi knows about the person, kept on this computer only.
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Profile {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub welcomed: bool,
}

impl Profile {
    fn file() -> PathBuf {
        user_data_dir().join("chipi.json")
    }

    pub fn load() -> Profile {
        std::fs::read(Self::file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    pub fn save(&self) {
        let _ = std::fs::create_dir_all(user_data_dir());
        let _ = std::fs::write(Self::file(), serde_json::to_vec_pretty(self).unwrap_or_default());
    }

    /// The first word of the name: "What should we work on, Sam?"
    pub fn first_name(&self) -> Option<&str> {
        self.name.split_whitespace().next()
    }
}

/// Which list the Open browser shows, as main's side list.
#[derive(Clone, Copy, PartialEq)]
enum View {
    Recents,
    Templates,
    Trash,
}

/// How many documents Recents shows (a search looks through all of them).
const RECENT_COUNT: usize = 12;

#[derive(Clone)]
struct Card {
    path: String,
    title: SharedString,
    when: SharedString,
    preview: Vec<(String, Option<String>)>,
}

#[derive(Clone)]
struct Template {
    id: String,
    name: SharedString,
    description: SharedString,
    category: String,
    preview: Vec<(String, Option<String>)>,
}

/// The first-run welcome, hosted by Chipi.
#[derive(Clone, Copy, PartialEq)]
enum Step {
    Hello,
    Name,
    /// Light, dark or the system's.
    Look,
    /// The platform's material or a solid window (macOS and Windows only).
    Material,
    /// Install and sign in to the agents, as main's welcome.
    Agents,
    Ready,
}

/// The welcome's steps on this platform.
fn steps() -> Vec<Step> {
    let mut steps = vec![Step::Hello, Step::Name, Step::Look];
    if crate::prefs::has_material() {
        steps.push(Step::Material);
    }
    steps.extend([Step::Agents, Step::Ready]);
    steps
}

fn next(step: Step) -> Step {
    let all = steps();
    all.iter().position(|s| *s == step).and_then(|i| all.get(i + 1).copied()).unwrap_or(Step::Ready)
}

pub struct Home {
    library: Library,
    profile: Profile,
    step: Step,
    step_since: Instant,
    name: Entity<InputState>,
    chipi: Chipi,
    files: Option<Vec<Card>>,
    trash: Option<Vec<Card>>,
    templates: Vec<Template>,
    view: View,
    /// The selected card (a path, or a template id): Open or Return opens it.
    choice: Option<String>,
    query: Entity<InputState>,
    renaming: Option<(String, Entity<InputState>)>,
    error: Option<String>,
    focus: gpui::FocusHandle,
    agents: Entity<crate::agent_setup::AgentSetup>,
}

impl Home {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let name = cx.new(|cx| InputState::new(window, cx).placeholder("Your name"));
        cx.subscribe_in(&name, window, |this, input, event: &InputEvent, _, cx| match event {
            InputEvent::PressEnter { .. } => this.save_name(cx),
            InputEvent::Change => {
                this.chipi.set_mood(if input.read(cx).value().trim().is_empty() { Mood::Idle } else { Mood::Listening });
                cx.notify();
            }
            _ => {}
        })
        .detach();
        let mut chipi = Chipi::default();
        chipi.set_mood(Mood::Wave);
        crate::prefs::apply_theme(window, cx);
        let query = cx.new(|cx| InputState::new(window, cx).placeholder("Search"));
        cx.subscribe(&query, |_, _, event: &InputEvent, cx| {
            if let InputEvent::Change = event {
                cx.notify();
            }
        })
        .detach();
        cx.on_release(|_, cx| crate::windows::launcher_closed(cx)).detach();
        let home = Home {
            library: Library::new(library_dir()),
            profile: Profile::load(),
            step: Step::Hello,
            step_since: Instant::now(),
            name,
            chipi,
            files: None,
            trash: None,
            templates: Vec::new(),
            view: View::Recents,
            choice: None,
            query,
            renaming: None,
            error: None,
            focus: cx.focus_handle(),
            agents: cx.new(|cx| crate::agent_setup::AgentSetup::new(false, cx)),
        };
        home.refresh(cx);
        home
    }

    /// Lists the library again (after a document was closed, for one).
    pub fn refresh(&self, cx: &mut Context<Self>) {
        let library = Library::new(self.library.root().to_path_buf());
        let task = cx.background_executor().spawn(async move {
            let cards_of = |trashed: bool| -> Vec<Card> {
                let listing = library.list(&[], trashed);
                listing["files"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|f| {
                        let path = f["path"].as_str().unwrap_or_default().to_string();
                        let preview = library.preview(&path).map(|p| preview(&p["blocks"])).unwrap_or_default();
                        let title = f["title"].as_str().filter(|t| !t.trim().is_empty()).unwrap_or("Untitled").to_string();
                        Card { title: title.into(), when: date(f["modifiedAt"].as_str().unwrap_or_default()).into(), path, preview }
                    })
                    .collect()
            };
            let cards = cards_of(false);
            let trash = cards_of(true);
            let templates = library.templates()["templates"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|t| Template {
                    id: t["id"].as_str().unwrap_or_default().into(),
                    name: t["name"].as_str().unwrap_or_default().to_string().into(),
                    description: t["description"].as_str().unwrap_or_default().to_string().into(),
                    category: t["category"].as_str().unwrap_or_default().into(),
                    preview: preview(&t["blocks"]),
                })
                .collect();
            (cards, trash, templates)
        });
        cx.spawn(async move |this, cx| {
            let (cards, trash, templates) = task.await;
            let _ = this.update(cx, |this, cx| {
                this.files = Some(cards);
                this.trash = Some(trash);
                this.templates = templates;
                cx.notify();
            });
        })
        .detach();
    }

    fn go(&mut self, step: Step, window: &mut Window, cx: &mut Context<Self>) {
        self.step = step;
        self.step_since = Instant::now();
        match step {
            Step::Hello => self.chipi.set_mood(Mood::Wave),
            Step::Name => {
                self.chipi.set_mood(Mood::Idle);
                self.name.update(cx, |input, cx| input.focus(window, cx));
            }
            Step::Ready => self.chipi.cheer(),
            _ => self.chipi.set_mood(Mood::Idle),
        }
        cx.notify();
    }

    fn save_name(&mut self, cx: &mut Context<Self>) {
        let name = self.name.read(cx).value().trim().to_string();
        self.profile.name = name;
        self.profile.save();
        self.step = Step::Look;
        self.step_since = Instant::now();
        self.chipi.cheer();
        cx.notify();
    }

    fn finish_welcome(&mut self, start_writing: bool, cx: &mut Context<Self>) {
        self.profile.welcomed = true;
        self.profile.save();
        if start_writing {
            self.create(None, "Untitled", cx);
        }
        cx.notify();
    }

    /// The welcome: Chipi on a lit stage at the left, its line in a bubble at the right.
    fn welcome(&mut self, window: &mut Window, cx: &mut Context<Self>) -> gpui::AnyElement {
        let name = self.profile.first_name().map(str::to_string);
        let (title, line): (String, &str) = match self.step {
            Step::Hello => ("Hi, I'm Chipi".into(), "I help you write in Underleaf. Your documents stay on this computer, and the AI is your own Claude or Codex."),
            Step::Name => ("What should I call you?".into(), "Only this computer keeps your name."),
            Step::Look => ("How should it look?".into(), "Light, dark, or whatever your computer is set to. You can change it any time."),
            Step::Material => ("Glass or solid?".into(), "Let the window pick up a little of your desktop, or keep the editor calm and opaque."),
            Step::Agents => ("Bring your own AI".into(), "Underleaf works with Claude, Codex, Antigravity or OpenCode on this computer. Install and connect the ones you use."),
            Step::Ready => (
                match &name {
                    Some(name) => format!("Nice to meet you, {name}!"),
                    None => "All set!".into(),
                },
                "Start a document and you'll find me in the Agent panel, right beside the page.",
            ),
        };
        // The line types out at 14 ms a letter, in a bubble already the size of the whole line.
        let shown = if cx.reduce_motion() { usize::MAX } else { (self.step_since.elapsed().as_millis() / 14) as usize };
        let cut = line.char_indices().nth(shown).map_or(line.len(), |(i, _)| i);
        if cut < line.len() {
            window.request_animation_frame();
        }
        let hidden = HighlightStyle { color: Some(gpui::transparent_black()), ..Default::default() };
        let typed = StyledText::new(line.to_string()).with_highlights(if cut < line.len() { vec![(cut..line.len(), hidden)] } else { vec![] });
        let chipi = self.chipi.render(Look::stage(104.0), window, cx);
        let primary = |id: &'static str, label: &'static str| {
            div().id(id).h(px(32.0)).px_4().flex().items_center().rounded_full().text_sm().bg(rgb(crate::chipi::BRAND)).text_color(rgb(0xffffff)).child(label)
        };
        let quiet = |id: &'static str, label: &'static str| {
            div().id(id).h(px(32.0)).px_4().flex().items_center().rounded_full().text_sm().text_color(crate::theme::ink_soft()).hover(|s| s.bg(crate::theme::hover())).child(label)
        };
        let actions = match self.step {
            Step::Hello => div().flex().gap_2().child(primary("hello", "Hi Chipi").on_click(cx.listener(|this, _, window, cx| this.go(Step::Name, window, cx)))),
            Step::Name => div()
                .flex()
                .flex_col()
                .gap_3()
                .child(div().w_full().child(Input::new(&self.name)))
                .child(
                    div()
                        .flex()
                        .gap_2()
                        .child(primary("continue", "Continue").on_click(cx.listener(|this, _, _, cx| this.save_name(cx))))
                        .child(quiet("skip-name", "Skip").on_click(cx.listener(|this, _, window, cx| this.go(Step::Look, window, cx)))),
                ),
            Step::Look | Step::Material => {
                let prefs = crate::prefs::get();
                let choice = |id: &'static str, label: &'static str, hint: &'static str, selected: bool, swatch: gpui::Div, pick: Box<dyn Fn(&mut gpui::App)>| {
                    div()
                        .id(id)
                        .w(px(148.0))
                        .flex()
                        .flex_col()
                        .gap_2()
                        .p_2()
                        .rounded_lg()
                        .border_2()
                        .border_color(if selected { rgb(crate::chipi::BRAND).into() } else { crate::theme::line() })
                        .hover(|s| s.bg(crate::theme::hover()))
                        .on_click(move |_, _, cx| pick(cx))
                        .child(swatch.h(px(64.0)).rounded_md().border_1().border_color(crate::theme::line()))
                        .child(div().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).child(label))
                        .child(div().text_xs().text_color(crate::theme::ink_muted()).child(hint))
                };
                let set_theme = |t: crate::prefs::Theme| -> Box<dyn Fn(&mut gpui::App)> { Box::new(move |cx| crate::prefs::set(cx, |p| p.theme = t)) };
                let set_material = |m: crate::prefs::Material| -> Box<dyn Fn(&mut gpui::App)> { Box::new(move |cx| crate::prefs::set(cx, |p| p.material = m)) };
                use crate::prefs::{Material, Theme};
                let options = if self.step == Step::Look {
                    div()
                        .flex()
                        .gap_3()
                        .child(choice("light", "Light", "Bright and paper-like", prefs.theme == Theme::Light, div().bg(rgb(0xf4f4f2)), set_theme(Theme::Light)))
                        .child(choice("dark", "Dark", "Easy on the eyes", prefs.theme == Theme::Dark, div().bg(rgb(0x1f1f1e)), set_theme(Theme::Dark)))
                        .child(choice("auto", "Automatic", "Follows your system", prefs.theme == Theme::System, div().flex().child(div().flex_1().h_full().bg(rgb(0xf4f4f2))).child(div().flex_1().h_full().bg(rgb(0x1f1f1e))), set_theme(Theme::System)))
                } else {
                    div()
                        .flex()
                        .gap_3()
                        .child(choice("translucent", "Translucent", "Soft glass around the page", prefs.material == Material::Translucent, div().bg(rgba(0x8080_8033)), set_material(Material::Translucent)))
                        .child(choice("opaque", "Opaque", "Solid and quiet", prefs.material == Material::Opaque, div().bg(crate::theme::desk()), set_material(Material::Opaque)))
                };
                let step = self.step;
                div()
                    .flex()
                    .flex_col()
                    .gap_4()
                    .child(options)
                    .child(div().flex().gap_2().child(primary("continue", "Continue").on_click(cx.listener(move |this, _, window, cx| this.go(next(step), window, cx)))))
            }
            Step::Agents => div()
                .flex()
                .flex_col()
                .gap_3()
                .child(div().id("agents-list").max_h(px(220.0)).overflow_y_scroll().child(self.agents.clone()))
                .child(
                    div()
                        .flex()
                        .gap_2()
                        .child(primary("continue", "Continue").on_click(cx.listener(|this, _, window, cx| this.go(Step::Ready, window, cx))))
                        .child(quiet("skip-agents", "Later").on_click(cx.listener(|this, _, window, cx| this.go(Step::Ready, window, cx)))),
                ),
            Step::Ready => div()
                .flex()
                .gap_2()
                .child(primary("start", "Start writing").on_click(cx.listener(|this, _, _, cx| this.finish_welcome(true, cx))))
                .child(quiet("look-around", "Look around first").on_click(cx.listener(|this, _, _, cx| this.finish_welcome(false, cx)))),
        };
        let current = self.step;
        let dots: Vec<_> = steps()
            .into_iter()
            .map(|step| div().w(px(if step == current { 18.0 } else { 6.0 })).h(px(6.0)).rounded_full().bg(if step == current { rgb(crate::chipi::BRAND) } else { crate::theme::line_strong() }))
            .collect();
        div()
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .child(
                div()
                    .size_full()
                    .flex()
                    .bg(crate::theme::surface_raised())
                    .overflow_hidden()
                    .child(div().w(px(300.0)).h_full().flex().items_center().justify_center().bg(rgba(0x2f6f_ec0a)).child(chipi))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .h_full()
                            .pl_10()
                            .pr(px(56.0))
                            .flex()
                            .flex_col()
                            .justify_center()
                            .gap_6()
                            .child(
                                div()
                                    .relative()
                                    .p_5()
                                    .rounded_xl()
                                    .bg(crate::theme::surface())
                                    .border_1()
                                    .border_color(crate::theme::line())
                                    .shadow_sm()
                                    .flex()
                                    .flex_col()
                                    .gap_2()
                                    .child(div().text_xl().font_weight(gpui::FontWeight::SEMIBOLD).child(title))
                                    .child(div().text_sm().text_color(crate::theme::ink_soft()).child(typed)),
                            )
                            .child(actions)
                            .child(div().flex().gap_1().children(dots)),
                    ),
            )
            .into_any_element()
    }

    /// Shows a welcome step at once, fully typed (screenshots).
    #[cfg(feature = "shots")]
    pub(crate) fn shots_step(&mut self, step: usize, window: &mut Window, cx: &mut Context<Self>) {
        let all = steps();
        let step = all[step.min(all.len() - 1)];
        self.go(step, window, cx);
        self.step_since = std::time::Instant::now() - std::time::Duration::from_secs(10);
    }

    /// Skips the welcome and shows a list (screenshots).
    #[cfg(feature = "shots")]
    pub(crate) fn shots_list(&mut self, list: usize, cx: &mut Context<Self>) {
        self.profile.welcomed = true;
        self.show([View::Recents, View::Templates, View::Trash][list.min(2)], cx);
        if list == 0 {
            self.choice = self.files.as_ref().and_then(|f| f.first()).map(|c| c.path.clone());
        }
    }

    fn create(&mut self, template: Option<String>, title: &str, cx: &mut Context<Self>) {
        match self.library.create(title, template.as_deref()).and_then(|path| self.library.absolute(&path)) {
            Ok(path) => cx.defer(move |cx| crate::windows::open_editor(cx, path)),
            Err(e) => {
                self.error = Some(e.to_string());
                cx.notify();
            }
        }
    }

    fn open(&mut self, path: &str, cx: &mut Context<Self>) {
        match self.library.absolute(path) {
            Ok(path) => cx.defer(move |cx| crate::windows::open_editor(cx, path)),
            Err(e) => {
                self.error = Some(e.to_string());
                cx.notify();
            }
        }
    }
}

fn preview(blocks: &Value) -> Vec<(String, Option<String>)> {
    blocks.as_array().into_iter().flatten().map(|b| (b["kind"].as_str().unwrap_or("body").to_string(), b["text"].as_str().map(str::to_string))).collect()
}

/// "Dec 11, 2026" from an ISO time.
fn date(iso: &str) -> String {
    const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let mut parts = iso.get(..10).unwrap_or_default().split('-');
    let (Some(y), Some(m), Some(d)) = (parts.next(), parts.next(), parts.next()) else { return String::new() };
    let Some(month) = m.parse::<usize>().ok().and_then(|m| MONTHS.get(m.wrapping_sub(1))) else { return String::new() };
    format!("{month} {}, {y}", d.trim_start_matches('0'))
}

impl Home {
    fn show(&mut self, view: View, cx: &mut Context<Self>) {
        self.view = view;
        self.choice = None;
        self.renaming = None;
        cx.notify();
    }

    /// Open (or Restore in the Trash, Use Template under Templates) on the selected card.
    fn act(&mut self, cx: &mut Context<Self>) {
        let Some(choice) = self.choice.clone() else { return };
        match self.view {
            View::Templates => {
                if let Some(t) = self.templates.iter().find(|t| t.id == choice).cloned() {
                    self.create(Some(t.id.clone()), &t.name, cx);
                }
            }
            View::Trash => self.restore(&choice, cx),
            View::Recents => self.open(&choice, cx),
        }
    }

    fn restore(&mut self, path: &str, cx: &mut Context<Self>) {
        if let Err(e) = self.library.restore(path) {
            self.error = Some(e.to_string());
        }
        self.choice = None;
        self.refresh(cx);
    }

    fn trash_document(&mut self, path: &str, cx: &mut Context<Self>) {
        if let Err(e) = self.library.trash(path) {
            self.error = Some(e.to_string());
        }
        self.choice = None;
        self.refresh(cx);
    }

    fn duplicate(&mut self, path: &str, cx: &mut Context<Self>) {
        match self.library.duplicate(path) {
            Ok(copy) => self.choice = Some(copy),
            Err(e) => self.error = Some(e.to_string()),
        }
        self.refresh(cx);
    }

    /// Asks first (in the platform's own alert), then deletes the file for good.
    fn delete_forever(&mut self, path: String, window: &mut Window, cx: &mut Context<Self>) {
        let title = self.trash.iter().flatten().find(|c| c.path == path).map(|c| c.title.to_string()).unwrap_or_default();
        let answer = window.prompt(gpui::PromptLevel::Warning, &format!("Delete “{title}” forever?"), Some("It can't be brought back."), &["Delete", "Cancel"], cx);
        cx.spawn(async move |this, cx| {
            if answer.await.ok() == Some(0) {
                let _ = this.update(cx, |this, cx| {
                    if let Err(e) = this.library.delete(&path) {
                        this.error = Some(e.to_string());
                    }
                    this.choice = None;
                    this.refresh(cx);
                });
            }
        })
        .detach();
    }

    /// Export .uleaf: the document as one file, saved where the person picks.
    fn export(&mut self, path: String, window: &mut Window, cx: &mut Context<Self>) {
        let (bytes, name) = match self.library.export(&path) {
            Ok(exported) => exported,
            Err(e) => {
                self.error = Some(e.to_string());
                cx.notify();
                return;
            }
        };
        let folder = dirs::document_dir().or_else(dirs::home_dir).unwrap_or_else(std::env::temp_dir);
        let target = cx.prompt_for_new_path(&folder, Some(&name));
        let _ = window;
        cx.spawn(async move |this, cx| {
            let Ok(Ok(Some(target))) = target.await else { return };
            if let Err(e) = std::fs::write(&target, bytes) {
                let _ = this.update(cx, |this, cx| {
                    this.error = Some(e.to_string());
                    cx.notify();
                });
            }
        })
        .detach();
    }

    fn start_rename(&mut self, path: String, window: &mut Window, cx: &mut Context<Self>) {
        let title = self.files.iter().flatten().find(|c| c.path == path).map(|c| c.title.to_string()).unwrap_or_default();
        let input = cx.new(|cx| InputState::new(window, cx).default_value(title));
        cx.subscribe_in(&input, window, |this, _, event: &InputEvent, _, cx| match event {
            InputEvent::PressEnter { .. } | InputEvent::Blur => this.finish_rename(cx),
            _ => {}
        })
        .detach();
        input.update(cx, |input, cx| {
            input.focus(window, cx);
            input.select_all(window, cx);
        });
        self.renaming = Some((path, input));
        cx.notify();
    }

    fn finish_rename(&mut self, cx: &mut Context<Self>) {
        let Some((path, input)) = self.renaming.take() else { return };
        let title = input.read(cx).value().trim().to_string();
        let unchanged = self.files.iter().flatten().any(|c| c.path == path && c.title.as_ref() == title);
        if !title.is_empty() && !unchanged {
            match self.library.rename(&path, &title, true) {
                Ok(renamed) => {
                    if let Some(next) = renamed.get("path").and_then(Value::as_str) {
                        self.choice = Some(next.to_string());
                    }
                }
                Err(e) => self.error = Some(e.to_string()),
            }
            self.refresh(cx);
        }
        cx.notify();
    }

    /// Take the tour: a practice document, opened with the coach running.
    fn take_tour(&mut self, cx: &mut Context<Self>) {
        match self.library.create("Underleaf tour", None).and_then(|path| self.library.absolute(&path)) {
            Ok(path) => cx.defer(move |cx| {
                crate::windows::open_editor(cx, path);
                if let Some(window) = cx.active_window() {
                    let _ = window.update(cx, |_, window, cx| window.dispatch_action(Box::new(crate::viewer::TakeTour), cx));
                }
            }),
            Err(e) => {
                self.error = Some(e.to_string());
                cx.notify();
            }
        }
    }

    /// A card: the first blocks of the page in miniature on a tray, then the name and a line under it.
    fn card(&self, id: String, title: SharedString, line: SharedString, preview: &[(String, Option<String>)], cx: &mut Context<Self>) -> gpui::Stateful<gpui::Div> {
        let selected = self.choice.as_deref() == Some(id.as_str());
        let renaming = self.renaming.as_ref().filter(|(path, _)| *path == id).map(|(_, input)| input.clone());
        let view = self.view;
        let (pick, open) = (id.clone(), id.clone());
        let tray = div()
            .id(SharedString::from(format!("tray-{id}")))
            .relative()
            .h(px(124.0))
            .px(px(14.0))
            .pt(px(14.0))
            .overflow_hidden()
            .rounded(px(12.0))
            .border_1()
            .border_color(if selected { crate::theme::brand() } else { crate::theme::line() })
            .when(selected, |t| t.border_2())
            .bg(crate::theme::hover())
            .hover(|t| t.border_color(if selected { crate::theme::brand() } else { crate::theme::line_strong() }))
            .on_mouse_down(gpui::MouseButton::Left, cx.listener(move |this, event: &gpui::MouseDownEvent, _, cx| {
                this.choice = Some(pick.clone());
                if event.click_count == 2 {
                    match view {
                        View::Recents => this.open(&open, cx),
                        View::Templates => this.act(cx),
                        View::Trash => {}
                    }
                }
                cx.notify();
            }))
            .child(page_preview(preview));
        let name = match renaming {
            Some(input) => div().child(Input::new(&input)).into_any_element(),
            None => div().text_size(px(13.0)).font_weight(gpui::FontWeight::MEDIUM).truncate().child(title).into_any_element(),
        };
        div()
            .id(SharedString::from(format!("card-{id}")))
            .flex()
            .flex_col()
            .min_w_0()
            .child(tray)
            .child(
                div()
                    .px(px(2.0))
                    .pt(px(10.0))
                    .flex()
                    .flex_col()
                    .gap(px(2.0))
                    .child(name)
                    .child(div().text_xs().text_color(crate::theme::ink_muted()).line_clamp(2).child(line)),
            )
    }

    fn browser(&mut self, window: &mut Window, cx: &mut Context<Self>) -> gpui::AnyElement {
        let needle = self.query.read(cx).value().trim().to_lowercase();
        let view = self.view;
        let side_row = |id: &'static str, icon: &'static str, label: &'static str, row: View, cx: &mut Context<Self>| {
            let selected = view == row;
            div()
                .id(id)
                .h(px(30.0))
                .px(px(10.0))
                .flex()
                .items_center()
                .gap_2()
                .rounded(px(6.0))
                .text_size(px(13.0))
                .font_weight(gpui::FontWeight::MEDIUM)
                .when(selected, |r| r.bg(crate::theme::pressed()))
                .when(!selected, |r| r.hover(|s| s.bg(crate::theme::hover())))
                .on_click(cx.listener(move |this, _, _, cx| this.show(row, cx)))
                .child(crate::icons::icon(icon, if selected { crate::theme::brand() } else { crate::theme::ink_muted() }))
                .child(label)
        };
        let action = |id: &'static str, icon: &'static str, title: &'static str, hint: &'static str| {
            div()
                .id(id)
                .px(px(10.0))
                .py(px(6.0))
                .flex()
                .items_center()
                .gap_3()
                .rounded(px(8.0))
                .hover(|s| s.bg(crate::theme::hover()))
                .active(|s| s.bg(crate::theme::pressed()))
                .child(div().size(px(28.0)).flex().items_center().justify_center().child(crate::icons::icon(icon, crate::theme::brand()).size(px(22.0))))
                .child(
                    div()
                        .min_w_0()
                        .child(div().text_size(px(13.0)).font_weight(gpui::FontWeight::SEMIBOLD).child(title))
                        .child(div().text_xs().text_color(crate::theme::ink_muted()).truncate().child(hint)),
                )
        };
        let version = crate::update::version().map(|v| format!("Version {v}"));
        let side = div()
            .w(px(232.0))
            .h_full()
            .flex_shrink_0()
            .flex()
            .flex_col()
            .px_3()
            .pb_4()
            .pt(px(56.0))
            .border_r_1()
            .border_color(crate::theme::line())
            // Clear over the platform's sidebar material, as main leaves it.
            .when(!crate::prefs::has_material(), |s| s.bg(crate::theme::desk()))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .items_center()
                    .px_2()
                    .child(gpui::img(app_icon()).size(px(72.0)))
                    .child(div().mt(px(6.0)).text_lg().font_weight(gpui::FontWeight::SEMIBOLD).child("Underleaf"))
                    .children(version.map(|v| div().mt(px(2.0)).text_xs().text_color(crate::theme::ink_muted()).child(v))),
            )
            .child(
                div()
                    .mt_5()
                    .flex()
                    .flex_col()
                    .gap(px(2.0))
                    .child(side_row("recents", "clock", "Recents", View::Recents, cx))
                    .child(side_row("templates", "squares-four", "Templates", View::Templates, cx))
                    .child(side_row("trash", "trash", "Trash", View::Trash, cx)),
            )
            .child(div().flex_1())
            .child(action("import", "tray-arrow-down", "Import a document…", "Open a .uleaf file").on_click(|_, _, cx| cx.defer(crate::windows::import)))
            .child(action("tour", "sparkle", "Take the tour", "Learn it with Chipi").on_click(cx.listener(|this, _, _, cx| this.take_tour(cx))));

        let title = match view {
            View::Recents => "Recents",
            View::Templates => "Templates",
            View::Trash => "Trash",
        };
        let grid = || div().grid().grid_cols(3).gap_x_4().gap_y_5().p_1();
        let body = match view {
            View::Templates => {
                let shown: Vec<Template> = self.templates.iter().filter(|t| needle.is_empty() || format!("{} {} {}", t.name, t.description, t.category).to_lowercase().contains(&needle)).cloned().collect();
                if shown.is_empty() {
                    empty("magnifying-glass", if self.templates.is_empty() { "Loading templates…" } else { "No templates match" }, None)
                } else {
                    let mut categories: Vec<String> = Vec::new();
                    for t in &shown {
                        if !categories.contains(&t.category) {
                            categories.push(t.category.clone());
                        }
                    }
                    let several = categories.len() > 1;
                    div()
                        .flex()
                        .flex_col()
                        .gap_6()
                        .children(categories.into_iter().map(|category| {
                            let cards: Vec<gpui::AnyElement> = shown
                                .iter()
                                .filter(|t| t.category == category)
                                .map(|t| self.card(t.id.clone(), t.name.clone(), t.description.clone(), &t.preview, cx).into_any_element())
                                .collect();
                            div()
                                .flex()
                                .flex_col()
                                .when(several, |s| s.child(div().px_1().pb_2().text_xs().font_weight(gpui::FontWeight::MEDIUM).text_color(crate::theme::ink_muted()).child(category)))
                                .child(grid().children(cards))
                        }))
                        .into_any_element()
                }
            }
            View::Recents | View::Trash => {
                let list = if view == View::Trash { &self.trash } else { &self.files };
                match list {
                    None => empty("clock", "Loading…", None),
                    Some(all) => {
                        let mut files: Vec<Card> = all.iter().filter(|c| needle.is_empty() || c.title.to_lowercase().contains(&needle)).cloned().collect();
                        if view == View::Recents && needle.is_empty() {
                            files.truncate(RECENT_COUNT);
                        }
                        if files.is_empty() {
                            match (view, needle.is_empty()) {
                                (_, false) => empty("magnifying-glass", "No documents match", None),
                                (View::Trash, true) => empty("trash", "The trash is empty", None),
                                _ => empty("file-text", "No documents yet", Some("Make your first one, or drop a .uleaf file here.")),
                            }
                        } else {
                            let cards: Vec<gpui::AnyElement> = files
                                .iter()
                                .map(|c| {
                                    let path = c.path.clone();
                                    let card = self.card(c.path.clone(), c.title.clone(), format!("Edited {}", c.when).into(), &c.preview, cx);
                                    let this = cx.entity().downgrade();
                                    card.context_menu(move |menu, _, _| document_menu(menu, this.clone(), path.clone(), view)).into_any_element()
                                })
                                .collect();
                            grid().children(cards).into_any_element()
                        }
                    }
                }
            }
        };
        let chosen = self.choice.is_some();
        let primary = |id: &'static str, label: &'static str, enabled: bool| {
            div()
                .id(id)
                .h(px(28.0))
                .px_3()
                .min_w(px(64.0))
                .flex()
                .items_center()
                .justify_center()
                .gap_1()
                .rounded(px(7.0))
                .text_size(px(13.0))
                .bg(crate::theme::brand())
                .text_color(gpui::rgb(0xffffff))
                .when(!enabled, |b| b.opacity(0.5))
                .when(enabled, |b| b.hover(|s| s.opacity(0.9)))
                .when(id == "new", |b| b.child(crate::icons::icon("plus", gpui::rgb(0xffffff)).size(px(14.0))))
                .child(label)
        };
        let outline = |id: &'static str, label: &'static str, enabled: bool| {
            div()
                .id(id)
                .h(px(28.0))
                .px_3()
                .min_w(px(64.0))
                .flex()
                .items_center()
                .justify_center()
                .rounded(px(7.0))
                .text_size(px(13.0))
                .border_1()
                .border_color(crate::theme::line_strong())
                .bg(crate::theme::surface_raised())
                .when(!enabled, |b| b.opacity(0.5))
                .when(enabled, |b| b.hover(|s| s.bg(crate::theme::hover())))
                .child(label)
        };
        let footer = div()
            .flex_shrink_0()
            .flex()
            .items_center()
            .justify_end()
            .gap_2()
            .px_4()
            .py_3()
            .border_t_1()
            .border_color(crate::theme::line())
            .children(self.error.clone().map(|e| div().flex_1().truncate().text_xs().text_color(gpui::rgb(0xb42318)).child(e)))
            .child(match view {
                View::Trash => primary("act", "Restore", chosen).on_click(cx.listener(|this, _, _, cx| this.act(cx))).into_any_element(),
                View::Templates => outline("act", "Use Template", chosen).on_click(cx.listener(|this, _, _, cx| this.act(cx))).into_any_element(),
                View::Recents => outline("act", "Open", chosen).on_click(cx.listener(|this, _, _, cx| this.act(cx))).into_any_element(),
            })
            .when(view != View::Trash, |f| {
                f.child(
                    primary("new", "New Document", true)
                        .on_click(cx.listener(|this, _, _, cx| this.create(None, "Untitled", cx))),
                )
            });
        let _ = window;
        div()
            .id("launcher")
            .track_focus(&self.focus)
            // Documents dropped on the home screen open, as main's home screen imports them.
            .on_drop(|paths: &gpui::ExternalPaths, _, cx| {
                for path in paths.paths().iter().filter(|p| crate::viewer::dropped_document(p)) {
                    let path = path.clone();
                    cx.defer(move |cx| crate::windows::open_dropped(cx, path));
                }
            })
            .size_full()
            .flex()
            .text_color(crate::theme::ink())
            .on_key_down(cx.listener(|this, event: &gpui::KeyDownEvent, _, cx| {
                if event.keystroke.key == "enter" && this.renaming.is_none() {
                    this.act(cx);
                }
            }))
            .child(side)
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .flex()
                    .flex_col()
                    .bg(crate::theme::surface_raised())
                    .child(
                        div()
                            .flex_shrink_0()
                            .flex()
                            .items_center()
                            .gap_3()
                            .px_6()
                            .pb_2()
                            .pt(px(44.0))
                            .child(div().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).child(title))
                            .child(div().flex_1())
                            .child(div().w(px(224.0)).child(Input::new(&self.query).prefix(crate::icons::icon("magnifying-glass", crate::theme::ink_muted()).size(px(14.0))).cleanable(true))),
                    )
                    .child(div().id("cards").flex_1().min_h_0().overflow_y_scroll().px_6().pb_4().pt_2().child(body))
                    .child(footer),
            )
            .into_any_element()
    }
}

/// The card's menu (right click), as main's: Rename, Duplicate, Export .uleaf, Move to trash; in the Trash, Restore and Delete forever.
fn document_menu(menu: gpui_component::menu::PopupMenu, this: gpui::WeakEntity<Home>, path: String, view: View) -> gpui_component::menu::PopupMenu {
    use gpui_component::menu::PopupMenuItem;
    let item = |label: &'static str, run: fn(&mut Home, String, &mut Window, &mut Context<Home>)| {
        let (this, path) = (this.clone(), path.clone());
        PopupMenuItem::new(label).on_click(move |_, window, cx| {
            let path = path.clone();
            let _ = this.update(cx, |home, cx| run(home, path, window, cx));
        })
    };
    if view == View::Trash {
        menu.item(item("Restore", |h, p, _, cx| h.restore(&p, cx))).separator().item(item("Delete forever", |h, p, w, cx| h.delete_forever(p, w, cx)).danger())
    } else {
        menu.item(item("Rename", |h, p, w, cx| h.start_rename(p, w, cx)))
            .item(item("Duplicate", |h, p, _, cx| h.duplicate(&p, cx)))
            .item(item("Export .uleaf", |h, p, w, cx| h.export(p, w, cx)))
            .separator()
            .item(item("Move to trash", |h, p, _, cx| h.trash_document(&p, cx)).danger())
    }
}

fn empty(icon: &'static str, title: &'static str, hint: Option<&'static str>) -> gpui::AnyElement {
    div()
        .pt(px(56.0))
        .flex()
        .flex_col()
        .items_center()
        .text_center()
        .child(crate::icons::icon(icon, crate::theme::ink_muted()).size(px(28.0)))
        .child(div().mt_3().text_size(px(13.0)).font_weight(gpui::FontWeight::MEDIUM).child(title))
        .children(hint.map(|h| div().mt_1().text_size(px(13.0)).text_color(crate::theme::ink_muted()).child(h)))
        .into_any_element()
}

/// Underleaf's app icon, a 512 px raster (as main shows it in the launcher).
fn app_icon() -> std::sync::Arc<gpui::Image> {
    static ICON: std::sync::OnceLock<std::sync::Arc<gpui::Image>> = std::sync::OnceLock::new();
    ICON.get_or_init(|| std::sync::Arc::new(gpui::Image::from_bytes(gpui::ImageFormat::Png, include_bytes!("../../../public/underleaf-app-icon-512.png").to_vec()))).clone()
}

/// The page in a card: white paper with the first blocks drawn as lines of text.
fn page_preview(preview: &[(String, Option<String>)]) -> gpui::Div {
    div()
        .size_full()
        .px(px(14.0))
        .pt(px(14.0))
        .flex()
        .flex_col()
        .gap(px(5.0))
        .overflow_hidden()
        .rounded_t(px(3.0))
        .bg(gpui::rgb(0xffffff))
        .shadow_sm()
        .children(preview.iter().take(6).map(|(kind, text)| match (kind.as_str(), text) {
            ("heading", Some(text)) => div().text_size(px(9.0)).line_height(px(12.0)).font_weight(gpui::FontWeight::SEMIBOLD).text_color(gpui::rgb(0x1f1f1f)).line_clamp(2).child(text.clone()),
            ("code", Some(text)) => div().p_1().rounded_sm().bg(gpui::rgb(0xf1f1ef)).text_size(px(6.0)).line_height(px(8.0)).text_color(gpui::rgb(0x555555)).line_clamp(2).child(text.clone()),
            ("divider", _) => div().h(px(1.0)).bg(gpui::rgb(0xe2e2e0)),
            ("media", _) | ("table", None) => div().h(px(28.0)).rounded_sm().bg(gpui::rgb(0xf1f1ef)),
            (_, Some(text)) => div().text_size(px(6.5)).line_height(px(9.0)).text_color(gpui::rgb(0x555555)).line_clamp(3).child(text.clone()),
            _ => div(),
        }))
}

impl Render for Home {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if !self.profile.welcomed {
            return self.welcome(window, cx);
        }
        self.browser(window, cx)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn dates_read_as_words() {
        assert_eq!(super::date("2026-12-01T10:00:00Z"), "Dec 1, 2026");
        assert_eq!(super::date(""), "");
    }
}

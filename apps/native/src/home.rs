//! The home screen: the person's documents and the templates to start one from,
//! read from the same library folder the Tauri app uses (`locations::library_dir`)
//! through `underleaf_editor::library`.

use std::path::PathBuf;

use std::time::Instant;

use gpui::{Context, Entity, EventEmitter, HighlightStyle, SharedString, StyledText, Window, div, prelude::*, px, rgb, rgba};
use gpui_component::input::{Input, InputEvent, InputState};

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

pub enum HomeEvent {
    Open(PathBuf),
}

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
    Ready,
}

pub struct Home {
    library: Library,
    profile: Profile,
    step: Step,
    step_since: Instant,
    name: Entity<InputState>,
    chipi: Chipi,
    files: Option<Vec<Card>>,
    templates: Vec<Template>,
    showing_templates: bool,
    error: Option<String>,
}

impl EventEmitter<HomeEvent> for Home {}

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
        let home = Home {
            library: Library::new(library_dir()),
            profile: Profile::load(),
            step: Step::Hello,
            step_since: Instant::now(),
            name,
            chipi,
            files: None,
            templates: Vec::new(),
            showing_templates: false,
            error: None,
        };
        home.refresh(cx);
        home
    }

    /// Lists the library again (after a document was closed, for one).
    pub fn refresh(&self, cx: &mut Context<Self>) {
        let library = Library::new(self.library.root().to_path_buf());
        let task = cx.background_executor().spawn(async move {
            let listing = library.list(&[], false);
            let files = listing["files"].as_array().cloned().unwrap_or_default();
            let cards: Vec<Card> = files
                .iter()
                .map(|f| {
                    let path = f["path"].as_str().unwrap_or_default().to_string();
                    let preview = library.preview(&path).map(|p| preview(&p["blocks"])).unwrap_or_default();
                    Card { title: f["title"].as_str().unwrap_or("Untitled").to_string().into(), when: date(f["modifiedAt"].as_str().unwrap_or_default()).into(), path, preview }
                })
                .collect();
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
            (cards, templates)
        });
        cx.spawn(async move |this, cx| {
            let (cards, templates) = task.await;
            let _ = this.update(cx, |this, cx| {
                this.files = Some(cards);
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
        }
        cx.notify();
    }

    fn save_name(&mut self, cx: &mut Context<Self>) {
        let name = self.name.read(cx).value().trim().to_string();
        self.profile.name = name;
        self.profile.save();
        self.step = Step::Ready;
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
                .child(div().w(px(280.0)).child(Input::new(&self.name)))
                .child(
                    div()
                        .flex()
                        .gap_2()
                        .child(primary("continue", "Continue").on_click(cx.listener(|this, _, _, cx| this.save_name(cx))))
                        .child(quiet("skip-name", "Skip").on_click(cx.listener(|this, _, window, cx| this.go(Step::Ready, window, cx)))),
                ),
            Step::Ready => div()
                .flex()
                .gap_2()
                .child(primary("start", "Start writing").on_click(cx.listener(|this, _, _, cx| this.finish_welcome(true, cx))))
                .child(quiet("look-around", "Look around first").on_click(cx.listener(|this, _, _, cx| this.finish_welcome(false, cx)))),
        };
        let dots = [Step::Hello, Step::Name, Step::Ready].map(|step| {
            div().w(px(if step == self.step { 18.0 } else { 6.0 })).h(px(6.0)).rounded_full().bg(if step == self.step { rgb(crate::chipi::BRAND) } else { crate::theme::line_strong() })
        });
        div()
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .child(
                div()
                    .w(px(880.0))
                    .h(px(540.0))
                    .flex()
                    .rounded_xl()
                    .bg(crate::theme::surface_raised())
                    .shadow_lg()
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
        let step = [Step::Hello, Step::Name, Step::Ready][step.min(2)];
        self.go(step, window, cx);
        self.step_since = std::time::Instant::now() - std::time::Duration::from_secs(10);
    }

    /// A blank document, opened at once (File > New).
    pub fn new_document(&mut self, cx: &mut Context<Self>) {
        self.create(None, "Untitled", cx);
    }

    fn create(&mut self, template: Option<String>, title: &str, cx: &mut Context<Self>) {
        match self.library.create(title, template.as_deref()).and_then(|path| self.library.absolute(&path)) {
            Ok(path) => cx.emit(HomeEvent::Open(path)),
            Err(e) => {
                self.error = Some(e.to_string());
                cx.notify();
            }
        }
    }

    fn open(&mut self, path: &str, cx: &mut Context<Self>) {
        match self.library.absolute(path) {
            Ok(path) => cx.emit(HomeEvent::Open(path)),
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

/// A small page with the first blocks of a document drawn as lines of text.
fn thumbnail(preview: &[(String, Option<String>)]) -> gpui::Div {
    div()
        .w(px(180.0))
        .h(px(232.0))
        .p(px(16.0))
        .flex()
        .flex_col()
        .gap(px(6.0))
        .overflow_hidden()
        .bg(rgb(0xffffff))
        .rounded_md()
        .shadow_md()
        .children(preview.iter().take(7).map(|(kind, text)| match (kind.as_str(), text) {
            ("heading", Some(text)) => div().text_size(px(11.0)).font_weight(gpui::FontWeight::SEMIBOLD).line_clamp(2).child(text.clone()),
            ("code", Some(text)) => div().p_1().rounded_sm().bg(crate::theme::hover()).text_size(px(7.0)).text_color(crate::theme::ink_soft()).line_clamp(3).child(text.clone()),
            ("divider", _) => div().h(px(1.0)).bg(crate::theme::pressed()),
            ("media", _) | ("table", None) => div().h(px(40.0)).rounded_sm().bg(crate::theme::hover()),
            (_, Some(text)) => div().text_size(px(7.5)).text_color(crate::theme::ink_soft()).line_clamp(4).child(text.clone()),
            _ => div(),
        }))
}

impl Render for Home {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if !self.profile.welcomed {
            return self.welcome(window, cx);
        }
        let heading = |text: &'static str| div().text_xl().font_weight(gpui::FontWeight::SEMIBOLD).child(text);
        let tab = |id: &'static str, label: &'static str, active: bool| {
            div()
                .id(id)
                .h(px(28.0))
                .px_3()
                .flex()
                .items_center()
                .rounded_full()
                .text_sm()
                .when(active, |p| p.bg(crate::theme::line()))
                .when(!active, |p| p.text_color(crate::theme::ink_soft()).hover(|s| s.bg(crate::theme::hover())))
                .child(label)
        };
        let showing_templates = self.showing_templates;
        let header = div()
            .flex()
            .items_center()
            .gap_2()
            .child(heading(if showing_templates { "Start from a template" } else { "Your documents" }))
            .child(div().flex_1())
            .child(tab("documents", "Documents", !showing_templates).on_click(cx.listener(|this, _, _, cx| {
                this.showing_templates = false;
                cx.notify();
            })))
            .child(tab("templates", "Templates", showing_templates).on_click(cx.listener(|this, _, _, cx| {
                this.showing_templates = true;
                cx.notify();
            })))
            .child(
                div()
                    .id("new")
                    .h(px(30.0))
                    .px_4()
                    .flex()
                    .items_center()
                    .rounded_full()
                    .text_sm()
                    .bg(rgb(0x2f6fec))
                    .text_color(rgb(0xffffff))
                    .on_click(cx.listener(|this, _, _, cx| this.create(None, "Untitled", cx)))
                    .child("New document"),
            );
        let grid = || div().flex().flex_wrap().gap(px(28.0));
        let body = if showing_templates {
            let mut categories: Vec<String> = Vec::new();
            for t in &self.templates {
                if !categories.contains(&t.category) {
                    categories.push(t.category.clone());
                }
            }
            div()
                .flex()
                .flex_col()
                .gap_6()
                .children(categories.into_iter().map(|category| {
                    let cards = self.templates.iter().filter(|t| t.category == category).cloned().collect::<Vec<_>>();
                    div().flex().flex_col().gap_3().child(div().text_sm().text_color(crate::theme::ink_soft()).child(category)).child(grid().children(cards.into_iter().map(|t| {
                        let (id, name) = (t.id.clone(), t.name.to_string());
                        div()
                            .id(SharedString::from(format!("template-{}", t.id)))
                            .w(px(180.0))
                            .flex()
                            .flex_col()
                            .gap_2()
                            .cursor_pointer()
                            .on_click(cx.listener(move |this, _, _, cx| this.create(Some(id.clone()), &name, cx)))
                            .child(thumbnail(&t.preview))
                            .child(div().text_sm().font_weight(gpui::FontWeight::MEDIUM).child(t.name.clone()))
                            .child(div().text_xs().text_color(crate::theme::ink_muted()).line_clamp(2).child(t.description.clone()))
                    })))
                }))
                .into_any_element()
        } else {
            match &self.files {
                None => div().text_sm().text_color(crate::theme::ink_muted()).child("Loading…").into_any_element(),
                Some(files) if files.is_empty() => div()
                    .pt_8()
                    .flex()
                    .flex_col()
                    .gap_2()
                    .child(div().text_base().child("No documents yet"))
                    .child(div().text_sm().text_color(crate::theme::ink_muted()).child("Start a new one, or pick a template."))
                    .into_any_element(),
                Some(files) => grid()
                    .children(files.iter().cloned().map(|card| {
                        let path = card.path.clone();
                        div()
                            .id(SharedString::from(format!("doc-{}", card.path)))
                            .w(px(180.0))
                            .flex()
                            .flex_col()
                            .gap_2()
                            .cursor_pointer()
                            .on_click(cx.listener(move |this, _, _, cx| this.open(&path, cx)))
                            .child(thumbnail(&card.preview))
                            .child(div().text_sm().font_weight(gpui::FontWeight::MEDIUM).truncate().child(card.title.clone()))
                            .child(div().text_xs().text_color(crate::theme::ink_muted()).child(card.when.clone()))
                    }))
                    .into_any_element(),
            }
        };
        div()
            .id("home")
            .size_full()
            .overflow_y_scroll()
            .child(
                div()
                    .max_w(px(1040.0))
                    .mx_auto()
                    .px_10()
                    .py_8()
                    .flex()
                    .flex_col()
                    .gap_6()
                    .child(header)
                    .children(self.error.clone().map(|e| div().text_sm().text_color(rgb(0xb42318)).child(e)))
                    .child(body),
            )
            .into_any_element()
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

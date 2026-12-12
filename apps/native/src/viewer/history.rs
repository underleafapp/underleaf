//! Version history, as main's dialog: the file's versions (`.<name>.history/`, the same
//! history the agents and the command line write) grouped by day on the left, the
//! chosen version's pages on the right, a named checkpoint, and Restore, which puts
//! a version's content and settings back as one undoable edit (the next save records
//! it as a version of its own, so restoring never loses anything).

use std::sync::Arc;

use gpui::{Context, RenderImage, SharedString, Window, div, prelude::*, px, rgb};
use gpui_component::input::{Input, InputEvent, InputState};
use serde_json::Value;

use super::Viewer;
use crate::document::Document;

#[derive(Clone)]
pub struct Version {
    pub number: u64,
    pub summary: SharedString,
    pub when: SharedString,
    pub day: SharedString,
    pub who: SharedString,
    pub label: bool,
}

pub struct History {
    pub open: bool,
    pub versions: Option<Vec<Version>>,
    pub selected: Option<u64>,
    /// The chosen version's pages, drawn off the window's thread.
    pub preview: Option<Result<Vec<Arc<RenderImage>>, String>>,
    pub checkpoint: gpui::Entity<InputState>,
    pub error: Option<String>,
}

impl History {
    pub fn new(window: &mut Window, cx: &mut Context<Viewer>) -> History {
        let checkpoint = cx.new(|cx| InputState::new(window, cx).placeholder("Name this version"));
        cx.subscribe_in(&checkpoint, window, |this, _, event: &InputEvent, window, cx| {
            if let InputEvent::PressEnter { .. } = event {
                this.save_checkpoint(window, cx);
            }
        })
        .detach();
        History { open: false, versions: None, selected: None, preview: None, checkpoint, error: None }
    }
}

/// "Today", "Yesterday", else the date: the headings the list is grouped under.
fn day(created_ms: i64) -> String {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    match now.div_euclid(86_400_000) - created_ms.div_euclid(86_400_000) {
        0 => "Today".into(),
        1 => "Yesterday".into(),
        _ => date(created_ms),
    }
}

fn date(created_ms: i64) -> String {
    const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let days = created_ms.div_euclid(86_400_000);
    // Civil date from days since 1970 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{} {day}, {year}", MONTHS[(month - 1) as usize])
}

/// "just now", "5 min ago", "3 h ago", else the date.
pub(crate) fn when(created_ms: i64) -> String {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    let minutes = (now - created_ms).max(0) / 60_000;
    match minutes {
        0 => "just now".into(),
        1..=59 => format!("{minutes} min ago"),
        60..=1439 => format!("{} h ago", minutes / 60),
        _ => date(created_ms),
    }
}

fn editor_for(document: &Document) -> (underleaf_editor::Editor, String) {
    let name = document.path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let folder = document.path.parent().map(std::path::Path::to_path_buf).unwrap_or_default();
    (underleaf_editor::Editor::new(folder), name)
}

impl Viewer {
    /// Reads the version list again, off the window's thread.
    pub(super) fn load_history(&mut self, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        let (editor, name) = editor_for(document);
        let task = cx.background_executor().spawn(async move { editor.versions(&name, None, 100).map_err(|e| e.message) });
        cx.spawn(async move |this, cx| {
            let result = task.await;
            let _ = this.update(cx, |this, cx| {
                match result {
                    Ok(list) => {
                        this.history.error = None;
                        this.history.versions = Some(
                            list["versions"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .map(|v| Version {
                                    number: v["version"].as_u64().unwrap_or(0),
                                    summary: v["summary"].as_str().unwrap_or("Edited").to_string().into(),
                                    when: when(v["createdAt"].as_i64().unwrap_or(0)).into(),
                                    day: day(v["createdAt"].as_i64().unwrap_or(0)).into(),
                                    who: match v["actor"]["type"].as_str() {
                                        Some("agent") => v["actor"]["name"].as_str().unwrap_or("Agent").to_string(),
                                        Some("user") => "You".to_string(),
                                        _ => "Outside Underleaf".to_string(),
                                    }
                                    .into(),
                                    label: v.get("label").is_some(),
                                })
                                .collect(),
                        );
                    }
                    Err(e) => this.history.error = Some(e),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn save_checkpoint(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let label = self.history.checkpoint.read(cx).value().trim().to_string();
        // The checkpoint names the file as saved: write pending edits first.
        self.flush();
        let Some(document) = &self.document else { return };
        let (editor, name) = editor_for(document);
        if let Err(e) = editor.checkpoint(&name, &label) {
            self.history.error = Some(e.message);
        }
        self.history.checkpoint.update(cx, |input, cx| input.set_value("", window, cx));
        self.load_history(cx);
    }

    /// File > Version History…: the dialog, with the newest version chosen.
    pub(super) fn open_history(&mut self, cx: &mut Context<Self>) {
        if self.document.is_none() {
            return;
        }
        self.history.open = true;
        self.history.selected = None;
        self.history.preview = None;
        self.load_history(cx);
        cx.notify();
    }

    pub(super) fn close_history(&mut self, cx: &mut Context<Self>) {
        self.history.open = false;
        cx.notify();
    }

    /// Draws the chosen version's pages off the window's thread.
    fn preview_version(&mut self, number: u64, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        self.history.selected = Some(number);
        self.history.preview = None;
        let (editor, name) = editor_for(document);
        let path = document.path.clone();
        let task = cx.background_executor().spawn(async move {
            let version = editor.version(&name, number).map_err(|e| e.message)?;
            let value = version["document"].clone();
            let mut session = underleaf_typst::Session::new(underleaf_typst::Fonts::embedded());
            session.resources = crate::document::resources(&value, &path);
            let rendered = session.update(&value).map_err(|e| format!("{e:?}"))?;
            let density = crate::pages::Density::new(1.5);
            Ok::<_, String>(rendered.document.pages().iter().take(4).map(|page| crate::pages::rasterize(page, density)).collect::<Vec<_>>())
        });
        cx.spawn(async move |this, cx| {
            let pages = task.await;
            let _ = this.update(cx, |this, cx| {
                if this.history.selected == Some(number) {
                    this.history.preview = Some(pages);
                    cx.notify();
                }
            });
        })
        .detach();
        cx.notify();
    }

    fn restore(&mut self, number: u64, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        let (editor, name) = editor_for(document);
        let task = cx.background_executor().spawn(async move { editor.version(&name, number).map_err(|e| e.message) });
        cx.spawn(async move |this, cx| {
            let result = task.await;
            let _ = this.update(cx, |this, cx| match result {
                Ok(version) => {
                    let old = &version["document"];
                    let content = old["content"].as_array().cloned().unwrap_or_default();
                    let publishing = old.get("publishing").and_then(Value::as_object).cloned().unwrap_or_default();
                    this.edit(cx, |editor, document| {
                        editor.set_publishing(document, |_| publishing);
                        editor.replace_content(document, content);
                    });
                    this.history.open = false;
                    cx.notify();
                }
                Err(e) => {
                    this.history.error = Some(e);
                    cx.notify();
                }
            });
        })
        .detach();
    }

    /// The dialog over the editor: versions on the left, the chosen one's pages on the right.
    pub(super) fn history_dialog(&mut self, cx: &mut Context<Self>) -> Option<gpui::AnyElement> {
        if !self.history.open {
            return None;
        }
        let versions = self.history.versions.clone();
        // The newest version is chosen first, as main's dialog shows the current one.
        if self.history.selected.is_none()
            && let Some(first) = versions.as_ref().and_then(|v| v.first())
        {
            let number = first.number;
            self.preview_version(number, cx);
        }
        let selected = self.history.selected;
        let mut list = div().flex().flex_col();
        match &versions {
            None => list = list.child(note("Loading versions…")),
            Some(v) if v.is_empty() => list = list.child(note("Nothing saved yet. Versions appear here as you edit.")),
            Some(v) => {
                let mut last_day: Option<SharedString> = None;
                for (i, version) in v.iter().enumerate() {
                    if last_day.as_ref() != Some(&version.day) {
                        list = list.child(div().px_2().pt_2().pb_1().text_xs().font_weight(gpui::FontWeight::MEDIUM).text_color(crate::theme::ink_muted()).child(version.day.clone()));
                        last_day = Some(version.day.clone());
                    }
                    let number = version.number;
                    let current = selected == Some(number);
                    let name: SharedString = if i == 0 { "Current version".into() } else { version.summary.clone() };
                    list = list.child(
                        div()
                            .id(("version", i))
                            .px_2()
                            .py(px(6.0))
                            .rounded(px(6.0))
                            .when(current, |r| r.bg(crate::theme::pressed()))
                            .when(!current, |r| r.hover(|s| s.bg(crate::theme::hover())))
                            .on_click(cx.listener(move |this, _, _, cx| this.preview_version(number, cx)))
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .gap(px(6.0))
                                    .text_size(px(13.0))
                                    .font_weight(gpui::FontWeight::MEDIUM)
                                    .when(version.label, |r| r.child(crate::icons::icon("bookmark", crate::theme::brand()).size(px(14.0))))
                                    .child(div().truncate().child(name)),
                            )
                            .child(div().text_xs().text_color(crate::theme::ink_muted()).child(format!("{} · {}", version.who, version.when))),
                    );
                }
            }
        }
        let newest = versions.as_ref().and_then(|v| v.first()).map(|v| v.number);
        let preview = match (&self.history.preview, selected) {
            (_, None) if versions.as_ref().is_some_and(|v| !v.is_empty()) => note("Choose a version to preview it.").into_any_element(),
            (None, Some(_)) => note("Loading this version…").into_any_element(),
            (Some(Err(_)), _) => note("Could not load this version. Choose it again to retry.").into_any_element(),
            (Some(Ok(pages)), _) => div()
                .flex()
                .flex_col()
                .items_center()
                .gap_4()
                .children(pages.iter().map(|page| gpui::img(page.clone()).w(px(420.0)).rounded(px(4.0)).shadow_md()))
                .into_any_element(),
            _ => div().into_any_element(),
        };
        let can_restore = selected.is_some() && selected != newest;
        let dialog = div()
            .id("history-dialog")
            .w(px(880.0))
            .h(px(600.0))
            .flex()
            .flex_col()
            .rounded(px(12.0))
            .overflow_hidden()
            .bg(crate::theme::surface())
            .border_1()
            .border_color(crate::theme::line())
            .shadow_2xl()
            .occlude()
            .child(
                div()
                    .flex_1()
                    .min_h_0()
                    .flex()
                    .child(
                        div()
                            .w(px(272.0))
                            .flex_shrink_0()
                            .flex()
                            .flex_col()
                            .border_r_1()
                            .border_color(crate::theme::line())
                            .child(div().px_4().pt_4().pb_2().font_family(crate::theme::TITLE_FONT).text_base().child("Version history"))
                            .child(div().px_3().pb_2().child(Input::new(&self.history.checkpoint)))
                            .child(div().id("versions").flex_1().min_h_0().overflow_y_scroll().px_2().pb_3().child(list)),
                    )
                    .child(div().id("version-preview").flex_1().min_w_0().overflow_y_scroll().p_4().bg(crate::theme::desk()).child(preview)),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_3()
                    .px_4()
                    .py_3()
                    .border_t_1()
                    .border_color(crate::theme::line())
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .text_size(px(13.0))
                            .text_color(if self.history.error.is_some() { rgb(0xb42318).into() } else { crate::theme::ink_muted() })
                            .child(self.history.error.clone().unwrap_or_else(|| "Every save is kept, including your agent's edits. Restoring never loses anything.".into())),
                    )
                    .child(super::button("Close", cx.listener(|this, _, _, cx| this.close_history(cx))))
                    .child(
                        div()
                            .id("restore")
                            .h(px(28.0))
                            .px_3()
                            .flex()
                            .items_center()
                            .rounded_full()
                            .text_sm()
                            .bg(crate::theme::ink())
                            .text_color(crate::theme::surface())
                            .when(!can_restore, |b| b.opacity(0.4))
                            .when(can_restore, |b| {
                                b.hover(|s| s.opacity(0.9)).on_click(cx.listener(move |this, _, _, cx| {
                                    if let Some(number) = this.history.selected {
                                        this.restore(number, cx);
                                    }
                                }))
                            })
                            .child("Restore this version"),
                    ),
            );
        Some(
            div()
                .id("history-backdrop")
                .absolute()
                .inset_0()
                .flex()
                .items_center()
                .justify_center()
                .bg(gpui::rgba(0x0000_0033))
                .on_mouse_down(gpui::MouseButton::Left, cx.listener(|this, _, _, cx| this.close_history(cx)))
                .child(dialog.on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation()))
                .into_any_element(),
        )
    }
}

fn note(text: &'static str) -> gpui::Div {
    div().p_4().text_size(px(13.0)).text_color(crate::theme::ink_muted()).child(text)
}


#[cfg(test)]
mod tests {
    #[test]
    fn reads_times_as_words() {
        assert_eq!(super::when(1_765_411_200_000), "Dec 11, 2025");
    }
}

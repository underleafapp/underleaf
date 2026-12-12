//! The History tab: the file's versions (`.<name>.history/`, the same history
//! the agents and the command line write), a named checkpoint, and Restore,
//! which puts a version's content and settings back as one undoable edit (the
//! next save records it as a version of its own).

use gpui::{Context, SharedString, Window, div, prelude::*, px, rgb};
use gpui_component::input::{Input, InputEvent, InputState};
use serde_json::Value;

use super::{Viewer, button};
use crate::document::Document;

#[derive(Clone)]
pub struct Version {
    pub number: u64,
    pub summary: SharedString,
    pub when: SharedString,
    pub who: SharedString,
    pub label: bool,
}

pub struct History {
    pub versions: Option<Vec<Version>>,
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
        History { versions: None, checkpoint, error: None }
    }
}

/// "just now", "5 min ago", "3 h ago", else the date.
fn when(created_ms: i64) -> String {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    let minutes = (now - created_ms).max(0) / 60_000;
    match minutes {
        0 => "just now".into(),
        1..=59 => format!("{minutes} min ago"),
        60..=1439 => format!("{} h ago", minutes / 60),
        _ => {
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
                    this.save_status = format!("Restored version {number}").into();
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

    pub(super) fn history_tab(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let rows = self.history.versions.clone().unwrap_or_default();
        div()
            .flex()
            .flex_col()
            .gap_2()
            .child(div().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).child("History"))
            .child(
                div()
                    .flex()
                    .gap_2()
                    .items_center()
                    .child(div().flex_1().child(Input::new(&self.history.checkpoint)))
                    .child(button("Save", cx.listener(|this, _, window, cx| this.save_checkpoint(window, cx)))),
            )
            .children(self.history.error.clone().map(|e| div().text_xs().text_color(rgb(0xb42318)).child(e)))
            .when(self.history.versions.is_none(), |c| c.child(div().text_xs().text_color(crate::theme::ink_muted()).child("Loading…")))
            .when(self.history.versions.as_ref().is_some_and(Vec::is_empty), |c| c.child(div().text_xs().text_color(crate::theme::ink_muted()).child("Versions appear here as you edit.")))
            .children(rows.into_iter().enumerate().map(|(i, v)| {
                let number = v.number;
                div()
                    .id(("version", i))
                    .flex()
                    .items_center()
                    .gap_2()
                    .px_2()
                    .py(px(6.0))
                    .rounded(px(6.0))
                    .hover(|s| s.bg(crate::theme::hover()))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .flex()
                            .flex_col()
                            .child(div().text_sm().truncate().when(v.label, |t| t.font_weight(gpui::FontWeight::SEMIBOLD)).child(v.summary.clone()))
                            .child(div().text_xs().text_color(crate::theme::ink_muted()).child(format!("{} · {}", v.who, v.when))),
                    )
                    .when(i > 0, |row| {
                        row.child(
                            div()
                                .id(("restore", i))
                                .px_2()
                                .h(px(24.0))
                                .flex()
                                .items_center()
                                .rounded_full()
                                .text_xs()
                                .hover(|s| s.bg(crate::theme::line()))
                                .on_click(cx.listener(move |this, _, _, cx| this.restore(number, cx)))
                                .child("Restore"),
                        )
                    })
            }))
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_times_as_words() {
        assert_eq!(super::when(1_765_411_200_000), "Dec 11, 2025");
    }
}

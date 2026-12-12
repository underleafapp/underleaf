//! Main's reference picker (`reference-picker-node.tsx`): "/" Reference, "/" Cite and "[@"
//! open a search over the blocks a cross-reference can point at (sections, figures, tables,
//! equations, theorems) or the bibliography's entries. Up and Down move, Return puts the
//! reference in (Shift+Return for the number only; in citations it picks another key); citations can take several keys, a
//! locator and the prose form ("Smith (2020)").

use gpui::{Context, SharedString, Window, div, prelude::*, px};
use gpui_component::Sizable;
use gpui_component::input::{Input, InputEvent, InputState};
use serde_json::{Value, json};

use super::Viewer;
use crate::editing;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Mode {
    Ref,
    Cite,
}

/// One row: what goes in the node (a block id or a bibliography key) and what the row reads.
#[derive(Clone, Debug, PartialEq)]
pub struct Choice {
    pub value: String,
    pub primary: String,
    pub secondary: String,
    search: String,
}

pub struct Picker {
    pub mode: Option<Mode>,
    /// Characters typed before the caret to take out on insert ("[@").
    before: usize,
    pub query: gpui::Entity<InputState>,
    pub locator: gpui::Entity<InputState>,
    pub active: usize,
    pub chosen: Vec<String>,
    pub prose: bool,
    pub number_only: bool,
}

impl Picker {
    pub fn new(window: &mut Window, cx: &mut Context<Viewer>) -> Picker {
        let query = cx.new(|cx| InputState::new(window, cx));
        cx.subscribe_in(&query, window, |this, _, event: &InputEvent, window, cx| match event {
            InputEvent::Change => {
                this.refs.active = 0;
                cx.notify();
            }
            InputEvent::PressEnter { shift, .. } => this.refs_enter(*shift, window, cx),
            _ => {}
        })
        .detach();
        let locator = cx.new(|cx| InputState::new(window, cx).placeholder("Locator, e.g. p. 4"));
        cx.subscribe_in(&locator, window, |this, _, event: &InputEvent, window, cx| {
            if let InputEvent::PressEnter { .. } = event {
                this.refs_enter(false, window, cx);
            }
        })
        .detach();
        Picker { mode: None, before: 0, query, locator, active: 0, chosen: Vec::new(), prose: false, number_only: false }
    }
}

fn kind_label(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => "Section",
        "equation" => "Equation",
        "img" | "mermaid" | "drawing" | "barchart" | "plot" | "terminal" => "Figure",
        "table" => "Table",
        "theorem" => "Theorem",
        _ => return None,
    })
}

fn short(text: &str) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.chars().count() > 60 { format!("{}…", text.chars().take(59).collect::<String>()) } else { text }
}

fn plain(node: &Value) -> String {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        return text.to_string();
    }
    node.get("children").and_then(Value::as_array).map(|c| c.iter().map(plain).collect()).unwrap_or_default()
}

/// Blocks a cross-reference can point at, numbered in document order per kind.
pub fn targets(document: &Value) -> Vec<Choice> {
    let mut counts: std::collections::HashMap<&str, usize> = Default::default();
    let mut out = Vec::new();
    fn walk<'a>(nodes: &'a [Value], counts: &mut std::collections::HashMap<&'a str, usize>, out: &mut Vec<Choice>) {
        for node in nodes {
            let kind = node.get("type").and_then(Value::as_str).unwrap_or("p");
            if let (Some(label), Some(id)) = (kind_label(kind), node.get("id").and_then(Value::as_str)) {
                let n = counts.entry(label).or_default();
                *n += 1;
                let caption = node.get("caption").and_then(Value::as_str).or_else(|| node.get("title").and_then(Value::as_str)).unwrap_or("");
                let (primary, secondary) = match label {
                    "Section" => (short(&plain(node)), "Section".to_string()),
                    "Equation" => (format!("Equation {n}"), short(node.get("texExpression").and_then(Value::as_str).unwrap_or(""))),
                    _ => (format!("{label} {n}"), short(caption)),
                };
                if !primary.is_empty() {
                    let search = format!("{primary} {secondary} {kind}").to_lowercase();
                    out.push(Choice { value: id.to_string(), primary, secondary, search });
                }
            }
            if let Some(children) = node.get("children").and_then(Value::as_array) {
                walk(children, counts, out);
            }
        }
    }
    walk(document.get("content").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]), &mut counts, &mut out);
    out
}

/// The bibliography's entries: key, then who and when and the title.
pub fn entries(document: &Value) -> Vec<Choice> {
    let mut out = Vec::new();
    for block in document.get("content").and_then(Value::as_array).into_iter().flatten() {
        if block.get("type").and_then(Value::as_str) != Some("bibliography") {
            continue;
        }
        for entry in block.get("entries").and_then(Value::as_array).into_iter().flatten() {
            let Some(key) = entry.get("key").and_then(Value::as_str) else { continue };
            let authors: Vec<&str> = entry.get("authors").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).collect();
            let surname = |a: &str| a.split(',').next().unwrap_or(a).trim().to_string();
            let who = match authors.len() {
                0 => String::new(),
                1 => surname(authors[0]),
                2 => format!("{} and {}", surname(authors[0]), surname(authors[1])),
                _ => format!("{} et al.", surname(authors[0])),
            };
            let year = entry.get("year").map(|y| y.as_str().map(str::to_string).unwrap_or_else(|| y.to_string())).filter(|y| y != "null").unwrap_or_default();
            let title = entry.get("title").and_then(Value::as_str).unwrap_or("");
            let secondary = [who.clone(), if year.is_empty() { String::new() } else { format!("({year})") }, title.to_string()].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
            let search = format!("{key} {} {year} {title}", authors.join(" ")).to_lowercase();
            out.push(Choice { value: key.to_string(), primary: key.to_string(), secondary, search });
        }
    }
    out
}

/// Every word of the query appears somewhere in the row.
pub fn filter(choices: Vec<Choice>, query: &str) -> Vec<Choice> {
    let words: Vec<String> = query.to_lowercase().split_whitespace().map(str::to_string).collect();
    choices.into_iter().filter(|c| words.iter().all(|w| c.search.contains(w.as_str()))).take(100).collect()
}

impl Viewer {
    pub(super) fn open_refs(&mut self, mode: Mode, before: usize, window: &mut Window, cx: &mut Context<Self>) {
        let picker = &mut self.refs;
        picker.mode = Some(mode);
        picker.before = before;
        picker.active = 0;
        picker.chosen.clear();
        picker.prose = false;
        picker.number_only = false;
        let placeholder = if mode == Mode::Ref { "Search figures, tables, equations, sections" } else { "Search by key, author, year or title" };
        picker.locator.update(cx, |input, cx| input.set_value("", window, cx));
        picker.query.update(cx, |input, cx| {
            input.set_value("", window, cx);
            input.set_placeholder(placeholder, window, cx);
            input.focus(window, cx);
        });
        cx.notify();
    }

    /// Opens the citation picker when "@" follows "[" (main's `[@`).
    pub(super) fn follow_refs(&mut self, typed: &str, window: &mut Window, cx: &mut Context<Self>) {
        if typed != "@" {
            return;
        }
        let (Some(document), Some(caret)) = (&self.document, &self.editor.caret) else { return };
        let text = editing::block_text(&document.value, &caret.block).unwrap_or_default();
        let units: Vec<u16> = text.encode_utf16().collect();
        if caret.offset >= 2 && units.get(caret.offset - 2) == Some(&u16::from(b'[')) && units.get(caret.offset - 1) == Some(&u16::from(b'@')) {
            self.open_refs(Mode::Cite, 2, window, cx);
        }
    }

    pub(super) fn close_refs(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if self.refs.mode.take().is_none() {
            return false;
        }
        window.focus(&self.focus, cx);
        cx.notify();
        true
    }

    fn refs_visible(&self, cx: &gpui::App) -> Vec<Choice> {
        let (Some(mode), Some(document)) = (self.refs.mode, &self.document) else { return Vec::new() };
        let all = if mode == Mode::Ref { targets(&document.value) } else { entries(&document.value) };
        filter(all, &self.refs.query.read(cx).value())
    }

    pub(super) fn refs_step(&mut self, down: bool, cx: &mut Context<Self>) -> bool {
        if self.refs.mode.is_none() {
            return false;
        }
        let count = self.refs_visible(cx).len();
        if count > 0 {
            self.refs.active = if down { (self.refs.active + 1) % count } else { (self.refs.active + count - 1) % count };
        }
        cx.notify();
        true
    }

    fn refs_enter(&mut self, secondary: bool, window: &mut Window, cx: &mut Context<Self>) {
        let Some(mode) = self.refs.mode else { return };
        let visible = self.refs_visible(cx);
        let current = visible.get(self.refs.active.min(visible.len().saturating_sub(1))).cloned();
        match mode {
            Mode::Ref => {
                if let Some(choice) = current {
                    self.put_ref(&choice.value, self.refs.number_only || secondary, window, cx);
                }
            }
            Mode::Cite if secondary => {
                if let Some(choice) = current {
                    self.toggle_cite(&choice.value, cx);
                }
            }
            Mode::Cite => {
                let mut keys = self.refs.chosen.clone();
                if keys.is_empty()
                    && let Some(choice) = current
                {
                    keys.push(choice.value);
                }
                self.put_cite(keys, window, cx);
            }
        }
    }

    fn toggle_cite(&mut self, key: &str, cx: &mut Context<Self>) {
        let chosen = &mut self.refs.chosen;
        if let Some(i) = chosen.iter().position(|k| k == key) {
            chosen.remove(i);
        } else {
            chosen.push(key.to_string());
        }
        cx.notify();
    }

    fn put_ref(&mut self, target: &str, number_only: bool, window: &mut Window, cx: &mut Context<Self>) {
        let mut node = json!({ "type": "ref", "id": editing::new_id(), "target": target, "children": [{ "text": "" }] });
        if number_only {
            node["form"] = json!("number");
        }
        self.put_inline(node, window, cx);
    }

    fn put_cite(&mut self, keys: Vec<String>, window: &mut Window, cx: &mut Context<Self>) {
        if keys.is_empty() {
            return;
        }
        let mut node = json!({ "type": "cite", "id": editing::new_id(), "keys": keys, "children": [{ "text": "" }] });
        let locator = self.refs.locator.read(cx).value().trim().to_string();
        if !locator.is_empty() {
            node["locator"] = json!(locator);
        }
        if self.refs.prose {
            node["form"] = json!("prose");
        }
        self.put_inline(node, window, cx);
    }

    fn put_inline(&mut self, node: Value, window: &mut Window, cx: &mut Context<Self>) {
        let before = self.refs.before;
        self.close_refs(window, cx);
        self.edit(cx, move |e, d| {
            e.insert_inline(d, before, node);
        });
    }

    pub(super) fn refs_picker(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let mode = self.refs.mode?;
        let caret = self.caret_bounds()?;
        let visible = self.refs_visible(cx);
        let all_empty = self.document.as_ref().is_none_or(|d| if mode == Mode::Ref { targets(&d.value).is_empty() } else { entries(&d.value).is_empty() });
        let active = self.refs.active.min(visible.len().saturating_sub(1));
        let mut list = div().id("refs-list").max_h(px(240.0)).overflow_y_scroll().flex().flex_col().gap(px(2.0));
        if visible.is_empty() {
            let note = if !all_empty {
                "No matches."
            } else if mode == Mode::Ref {
                "Nothing to reference yet. Add a heading, figure, table or equation."
            } else {
                "No bibliography entries yet. Insert a Bibliography block and add entries."
            };
            list = list.child(div().px_2().py_3().text_size(px(13.0)).text_color(crate::theme::ink_muted()).child(note));
        }
        for (i, choice) in visible.into_iter().enumerate() {
            let picked = self.refs.chosen.contains(&choice.value);
            let value = choice.value.clone();
            list = list.child(
                div()
                    .id(("ref", i))
                    .flex()
                    .items_center()
                    .gap_2()
                    .px_2()
                    .py_1()
                    .rounded(px(6.0))
                    .text_size(px(13.0))
                    .when(i == active, |r| r.bg(crate::theme::hover()))
                    .hover(|s| s.bg(crate::theme::hover()))
                    .when(mode == Mode::Cite, |r| r.child(div().w(px(14.0)).when(picked, |d| d.child(crate::icons::icon("check", crate::theme::brand_ink()).size(px(12.0))))))
                    .child(div().flex_shrink_0().child(choice.primary))
                    .child(div().flex_1().min_w_0().overflow_hidden().whitespace_nowrap().text_xs().text_color(crate::theme::ink_muted()).child(choice.secondary))
                    .on_click(cx.listener(move |this, _, window, cx| match mode {
                        Mode::Ref => {
                            let number_only = this.refs.number_only;
                            this.put_ref(&value, number_only, window, cx);
                        }
                        Mode::Cite => this.toggle_cite(&value, cx),
                    })),
            );
        }
        let check = |id: &'static str, label: &'static str, on: bool| {
            div()
                .id(id)
                .flex()
                .items_center()
                .gap_2()
                .text_xs()
                .text_color(crate::theme::ink_muted())
                .child(
                    div()
                        .size(px(14.0))
                        .rounded(px(3.0))
                        .border_1()
                        .border_color(crate::theme::line_strong())
                        .flex()
                        .items_center()
                        .justify_center()
                        .when(on, |b| b.bg(crate::theme::brand()).child(crate::icons::icon("check", gpui::white()).size(px(10.0)))),
                )
                .child(label)
        };
        let footer = match mode {
            Mode::Ref => check("refs-number", "Number only (Shift+Return)", self.refs.number_only)
                .on_click(cx.listener(|this, _, _, cx| {
                    this.refs.number_only = !this.refs.number_only;
                    cx.notify();
                }))
                .into_any_element(),
            Mode::Cite => {
                let count = self.refs.chosen.len();
                div()
                    .flex()
                    .flex_col()
                    .gap_2()
                    .child(Input::new(&self.refs.locator).small())
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_between()
                            .child(check("refs-prose", "Name in the sentence", self.refs.prose).on_click(cx.listener(|this, _, _, cx| {
                                this.refs.prose = !this.refs.prose;
                                cx.notify();
                            })))
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .gap_2()
                                    .when(count > 1, |d| d.child(div().text_xs().text_color(crate::theme::ink_muted()).child(SharedString::from(format!("{count} chosen")))))
                                    .child(super::button("Cite", cx.listener(|this, _, window, cx| this.refs_enter(false, window, cx)))),
                            ),
                    )
                    .into_any_element()
            }
        };
        let (x, y) = (caret.left(), caret.bottom() + px(6.0));
        Some(
            gpui::deferred(
                gpui::anchored().position(gpui::point(x, y)).snap_to_window_with_margin(px(8.0)).child(
                    div()
                        .id("refs")
                        .occlude()
                        .w(px(320.0))
                        .p_2()
                        .flex()
                        .flex_col()
                        .gap_2()
                        .rounded(px(10.0))
                        .bg(crate::theme::surface_raised())
                        .border_1()
                        .border_color(crate::theme::line())
                        .shadow_lg()
                        .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
                        .capture_key_down(cx.listener(|this, event: &gpui::KeyDownEvent, window, cx| match event.keystroke.key.as_str() {
                            "up" | "down" => {
                                this.refs_step(event.keystroke.key == "down", cx);
                                cx.stop_propagation();
                            }
                            "escape" => {
                                this.close_refs(window, cx);
                                cx.stop_propagation();
                            }
                            _ => {}
                        }))
                        .child(Input::new(&self.refs.query).small())
                        .child(list)
                        .child(footer),
                ),
            )
            .with_priority(2),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn targets_and_entries_read_as_main_lists_them() {
        let doc = json!({"content": [
            {"id": "intro", "type": "h1", "children": [{"text": "Introduction"}]},
            {"id": "f1", "type": "img", "caption": "A cat", "children": [{"text": ""}]},
            {"id": "e1", "type": "equation", "texExpression": "x^2", "children": [{"text": ""}]},
            {"id": "f2", "type": "mermaid", "children": [{"text": ""}]},
            {"id": "b", "type": "bibliography", "entries": [
                {"key": "smith2020", "authors": ["Smith, Ann", "Jones, Bo", "Lee, Cy"], "year": 2020, "title": "On cats"},
            ], "children": [{"text": ""}]},
        ]});
        let t = targets(&doc);
        assert_eq!(t.iter().map(|c| c.primary.as_str()).collect::<Vec<_>>(), ["Introduction", "Figure 1", "Equation 1", "Figure 2"]);
        assert_eq!(t[1].secondary, "A cat");
        let e = entries(&doc);
        assert_eq!(e[0].secondary, "Smith et al. (2020) On cats");
        assert_eq!(filter(e, "cats 2020").len(), 1);
        assert_eq!(filter(t, "figure cat").len(), 1);
    }
}

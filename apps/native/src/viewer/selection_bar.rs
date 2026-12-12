//! Main's floating selection toolbar (`floating-toolbar.tsx`, `editor-toolbar-buttons.tsx`): a
//! short row above selected text with Turn into, bold, italic, underline, link and inline math,
//! then AI and More. AI is main's popover (`ai-toolbar-button.tsx`): a prompt of one's own or
//! Improve writing, Fix grammar & spelling, Make academic & formal and Summarize selection, run
//! as inline AI by the agent picked in the Agent tab and put in place of the selection. More
//! opens the rarer marks, alignment and indent in place, as main's does.

use gpui::{Context, SharedString, Window, div, prelude::*, px, rgb};
use gpui_component::Sizable;
use gpui_component::input::{Input, InputEvent, InputState};
use serde_json::json;
use underleaf_agents::inline_ai::InlineAiRequest;

use super::Viewer;
use super::dock::{divider, icon_tool, menu_row, tool};
use crate::caret::Pos;
use crate::editing;

#[derive(Clone, Copy, PartialEq)]
pub enum Menu {
    Style,
    Ai,
    More,
}

/// Main's AI actions on a selection: label, icon and inline AI action.
const AI_ACTIONS: [(&str, &str, &str); 4] = [
    ("Improve writing", "pen-nib", "rewrite"),
    ("Fix grammar & spelling", "check", "grammar"),
    ("Make academic & formal", "graduation-cap", "formal"),
    ("Summarize selection", "file-text", "summarize"),
];

pub struct SelectionBar {
    pub menu: Option<Menu>,
    pub prompt: gpui::Entity<InputState>,
    /// The action running, while the agent answers.
    pub busy: Option<SharedString>,
    pub error: Option<SharedString>,
    task: Option<gpui::Task<()>>,
}

impl SelectionBar {
    pub fn new(window: &mut Window, cx: &mut Context<Viewer>) -> SelectionBar {
        let prompt = cx.new(|cx| InputState::new(window, cx).placeholder("Ask AI to edit or generate…"));
        cx.subscribe_in(&prompt, window, |this, input, event: &InputEvent, window, cx| {
            if let InputEvent::PressEnter { .. } = event {
                let text = input.read(cx).value().trim().to_string();
                if !text.is_empty() {
                    this.run_ai("custom", Some(text), window, cx);
                }
            }
        })
        .detach();
        SelectionBar { menu: None, prompt, busy: None, error: None, task: None }
    }

    /// Closes what the bar has open (a new click, Escape).
    pub fn reset(&mut self) {
        self.menu = None;
        self.error = None;
    }
}

impl Viewer {
    fn toggle_selection_menu(&mut self, menu: Menu, window: &mut Window, cx: &mut Context<Self>) {
        self.selection_bar.menu = if self.selection_bar.menu == Some(menu) { None } else { Some(menu) };
        self.selection_bar.error = None;
        if self.selection_bar.menu == Some(Menu::Ai) {
            self.selection_bar.prompt.update(cx, |input, cx| input.focus(window, cx));
        } else {
            window.focus(&self.focus, cx);
        }
        cx.notify();
    }

    /// Sends the selection to the agent and puts its answer in place, as long as the selection
    /// still reads the same when the answer comes (main's `executeAiTransform`).
    pub(super) fn run_ai(&mut self, action: &'static str, prompt: Option<String>, window: &mut Window, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        let Some((start, end)) = self.editor.selection(document) else { return };
        let Some(text) = self.editor.selected_text(document).filter(|t| !t.trim().is_empty()) else { return };
        let label = AI_ACTIONS.iter().find(|a| a.2 == action).map_or("Asking", |a| a.0);
        self.selection_bar.busy = Some(SharedString::from(format!("{label}…")));
        self.selection_bar.error = None;
        let request = InlineAiRequest { text: Some(text.clone()), action: action.into(), prompt, context: None };
        let task = self.agent.update(cx, |agent, cx| agent.inline(request, cx));
        self.selection_bar.task = Some(cx.spawn_in(window, async move |this, cx| {
            let answer = task.await;
            let _ = this.update_in(cx, |this, window, cx| {
                this.selection_bar.busy = None;
                this.selection_bar.task = None;
                match answer {
                    Ok(result) => this.put_ai_result(start, end, &text, result.trim(), window, cx),
                    Err(message) => this.selection_bar.error = Some(message.into()),
                }
                cx.notify();
            });
        }));
        window.focus(&self.focus, cx);
        cx.notify();
    }

    fn put_ai_result(&mut self, start: Pos, end: Pos, asked: &str, result: &str, window: &mut Window, cx: &mut Context<Self>) {
        if result.is_empty() {
            self.selection_bar.error = Some("The agent sent back nothing.".into());
            return;
        }
        let Some(document) = &self.document else { return };
        let saved = (self.editor.caret.clone(), self.editor.anchor.clone());
        self.editor.select_between(start.clone(), end.clone());
        // A late answer must not overwrite text edited since.
        if self.editor.selected_text(document).as_deref() != Some(asked) {
            (self.editor.caret, self.editor.anchor) = saved;
            self.editor.refresh(document);
            self.selection_bar.error = Some("The text changed while the agent was answering.".into());
            return;
        }
        self.selection_bar.reset();
        self.selection_bar.prompt.update(cx, |input, cx| input.set_value("", window, cx));
        let result = result.to_string();
        self.edit(cx, move |editor, document| {
            editor.select_between(start, end);
            editor.paste(document, &result);
        });
    }

    pub(super) fn selection_bar(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let document = self.document.as_ref()?;
        let bar = &self.selection_bar;
        let first = self.editor.selection_rects.first()?;
        if (self.dragging && bar.busy.is_none()) || self.slash.is_some() || self.link.open || self.palette.open || self.history.open || self.download.open {
            return None;
        }
        let page = self.page_bounds.borrow().get(&first.page).copied()?;
        let scale = super::PX_PER_PT * self.zoom();
        let (x, y) = (page.left() + px(first.left * scale), page.top() + px(first.top * scale) - px(44.0));

        let style = self.editor.style(document);
        let style_label = style.as_deref().and_then(|s| editing::STYLES.iter().find(|(k, _)| *k == s)).map_or("Text", |(_, label)| *label);
        let mark = |m: &str| self.editor.mark_active(document, m);
        let linked = self.editor.link(document).is_some();
        let one_block = self.editor.selection_in_block(document).is_some_and(|(r, _)| !r.is_empty());

        let mut row = div().flex().items_center().gap(px(2.0));
        if style.is_some() {
            row = row
                .child(tool("sel-style", style_label, bar.menu == Some(Menu::Style)).gap_1().child(crate::icons::icon("caret-down", crate::theme::ink_muted()).size(px(12.0))).on_click(cx.listener(|this, _, window, cx| this.toggle_selection_menu(Menu::Style, window, cx))).tooltip(crate::icons::tip("Turn into")))
                .child(divider());
        }
        for (id, icon, tip, m) in [("sel-bold", "text-b", "Bold", "bold"), ("sel-italic", "text-italic", "Italic", "italic"), ("sel-underline", "text-underline", "Underline", "underline")] {
            row = row.child(icon_tool(id, icon, tip, mark(m)).on_click(cx.listener(move |this, _, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, m)))));
        }
        row = row.child(icon_tool("sel-link", "link-simple", "Link", linked).on_click(cx.listener(|this, _, window, cx| this.toggle_link(window, cx))));
        if one_block {
            row = row.child(icon_tool("sel-math", "radical", "Inline math", false).on_click(cx.listener(|this, _, _, cx| this.edit(cx, |e, d| {
                e.inline_math(d);
            }))));
        }
        row = row
            .child(divider())
            .child(
                tool("sel-ai", "", bar.menu == Some(Menu::Ai))
                    .gap_1()
                    .child(crate::icons::icon("pen-nib", crate::theme::brand_ink()).size(px(14.0)))
                    .child(div().text_xs().text_color(crate::theme::brand_ink()).child("AI"))
                    .tooltip(crate::icons::tip("Ask AI"))
                    .on_click(cx.listener(|this, _, window, cx| this.toggle_selection_menu(Menu::Ai, window, cx))),
            )
            .child(icon_tool("sel-more", "dots-three", if bar.menu == Some(Menu::More) { "Fewer options" } else { "More formatting" }, bar.menu == Some(Menu::More)).on_click(cx.listener(|this, _, window, cx| this.toggle_selection_menu(Menu::More, window, cx))));

        let expanded = bar.menu.map(|menu| match menu {
            Menu::Style => div().flex().flex_col().gap(px(2.0)).children(editing::STYLES.iter().map(|(kind, label)| {
                let kind = *kind;
                menu_row(SharedString::from(format!("sel-style-{kind}")), *label, style.as_deref() == Some(kind)).on_click(cx.listener(move |this, _, _, cx| {
                    this.selection_bar.menu = None;
                    this.edit(cx, |e, d| e.set_style(d, kind));
                }))
            })).into_any_element(),
            Menu::More => {
                let top = self.caret_top_block();
                let mut more = div().flex().items_center().flex_wrap().gap(px(2.0));
                for (id, icon, tip, m) in [
                    ("sel-strike", "text-strikethrough", "Strikethrough", "strikethrough"),
                    ("sel-code", "code", "Code", "code"),
                    ("sel-highlight", "highlighter", "Highlight", "highlight"),
                    ("sel-sub", "text-subscript", "Subscript", "subscript"),
                    ("sel-sup", "text-superscript", "Superscript", "superscript"),
                ] {
                    more = more.child(icon_tool(id, icon, tip, mark(m)).on_click(cx.listener(move |this, _, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, m)))));
                }
                more = more.child(divider());
                let align = top.as_deref().and_then(|id| editing::block(&document.value, id)).and_then(|b| b.get("align")).and_then(|a| a.as_str()).unwrap_or("left").to_string();
                for (id, icon, tip, value) in [
                    ("sel-left", "text-align-left", "Align left", "left"),
                    ("sel-center", "text-align-center", "Align center", "center"),
                    ("sel-right", "text-align-right", "Align right", "right"),
                    ("sel-justify", "text-align-justify", "Justify", "justify"),
                ] {
                    let top = top.clone();
                    more = more.child(icon_tool(id, icon, tip, align == value).on_click(cx.listener(move |this, _, _, cx| {
                        if let Some(id) = &top {
                            this.set_block_key(id, "align", json!(value), cx);
                        }
                    })));
                }
                more = more
                    .child(divider())
                    .child(icon_tool("sel-indent", "text-indent", "Indent", false).on_click(cx.listener(|this, _, _, cx| this.edit(cx, |e, d| e.indent(d, 1)))))
                    .child(icon_tool("sel-outdent", "text-outdent", "Outdent", false).on_click(cx.listener(|this, _, _, cx| this.edit(cx, |e, d| e.indent(d, -1)))));
                more.into_any_element()
            }
            Menu::Ai => {
                let busy = bar.busy.clone();
                let mut panel = div()
                    .w_full()
                    .min_w(px(256.0))
                    .flex()
                    .flex_col()
                    .gap(px(2.0))
                    .child(div().flex().items_center().gap(px(6.0)).px_2().py_1().text_xs().child(crate::icons::icon("pen-nib", crate::theme::brand_ink()).size(px(14.0))).child("Ask AI"))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap_1()
                            .child(div().flex_1().child(Input::new(&bar.prompt).small().disabled(busy.is_some())))
                            .child(icon_tool("sel-ai-send", "arrow-right", "Ask", false).on_click(cx.listener(|this, _, window, cx| {
                                let text = this.selection_bar.prompt.read(cx).value().trim().to_string();
                                if !text.is_empty() && this.selection_bar.busy.is_none() {
                                    this.run_ai("custom", Some(text), window, cx);
                                }
                            }))),
                    )
                    .child(div().h(px(1.0)).my_1().bg(crate::theme::line()));
                for (label, icon, action) in AI_ACTIONS {
                    panel = panel.child(
                        menu_row(SharedString::from(format!("sel-ai-{action}")), "", false)
                            .flex()
                            .items_center()
                            .gap_2()
                            .px_2()
                            .when(busy.is_some(), |r| r.opacity(0.5))
                            .child(crate::icons::icon(icon, crate::theme::ink_muted()).size(px(14.0)))
                            .child(label)
                            .on_click(cx.listener(move |this, _, window, cx| {
                                if this.selection_bar.busy.is_none() {
                                    this.run_ai(action, None, window, cx);
                                }
                            })),
                    );
                }
                panel.into_any_element()
            }
        });
        let status = bar.busy.clone().map(|text| (text, false)).or_else(|| bar.error.clone().map(|text| (text, true)));
        Some(gpui::deferred(
            gpui::anchored().position(gpui::point(x, y)).snap_to_window_with_margin(px(8.0)).child(
                div()
                    .id("selection-bar")
                    .occlude()
                    .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
                    .flex()
                    .flex_col()
                    .gap_1()
                    .p_1()
                    .rounded(px(10.0))
                    .bg(crate::theme::surface_raised())
                    .border_1()
                    .border_color(crate::theme::line())
                    .shadow_lg()
                    .text_size(px(13.0))
                    .child(row)
                    .children(expanded.map(|e| div().border_t_1().border_color(crate::theme::line()).pt_1().child(e)))
                    .children(status.map(|(text, error)| {
                        div().px_2().py_1().text_xs().max_w(px(320.0)).text_color(if error { rgb(0xc0392b).into() } else { crate::theme::ink_muted() }).child(text)
                    })),
            ),
        ).with_priority(1))
    }
}

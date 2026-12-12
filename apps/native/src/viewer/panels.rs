//! The panels around the page: the outline rail, the find bar and PDF export.

use gpui::{Context, ListOffset, Window, div, prelude::*, px};
use gpui_component::Sizable;
use gpui_component::input::{Input, InputEvent, InputState};

use super::{PX_PER_PT, Viewer};
use crate::caret::{Pos, SelectionRect, selection_rects};
use crate::editing;

/// Find highlights drawn at most, so a one-letter search stays quick.
const MAX_HIGHLIGHTS: usize = 200;

pub struct Find {
    pub open: bool,
    pub input: gpui::Entity<InputState>,
    pub matches: Vec<(String, std::ops::Range<usize>)>,
    pub current: usize,
    pub rects: Vec<SelectionRect>,
    /// Find by meaning: the agent names the passages about the query (on Enter).
    pub meaning: bool,
    pub asking: bool,
    pub note: Option<String>,
    /// Match case, and the replace row (main's find bar).
    pub case: bool,
    pub replacing: bool,
    pub replacement: gpui::Entity<InputState>,
    /// What the last by-meaning question found: each passage's block and text.
    pub passages: Vec<(String, String)>,
}

impl Find {
    pub fn new(window: &mut Window, cx: &mut Context<Viewer>) -> Find {
        let input = cx.new(|cx| InputState::new(window, cx).placeholder("Find"));
        cx.subscribe_in(&input, window, |this, _, event: &InputEvent, _, cx| match event {
            InputEvent::Change if !this.find.meaning => this.search(true, cx),
            InputEvent::PressEnter { .. } if this.find.meaning && !this.find.asking => this.search_meaning(cx),
            InputEvent::PressEnter { shift, .. } => this.find_step(!*shift, cx),
            _ => {}
        })
        .detach();
        let replacement = cx.new(|cx| InputState::new(window, cx).placeholder("Replace with"));
        cx.subscribe_in(&replacement, window, |this, _, event: &InputEvent, _, cx| {
            if let InputEvent::PressEnter { secondary, .. } = event {
                if *secondary { this.replace_all(cx) } else { this.replace_current(cx) }
            }
        })
        .detach();
        Find { open: false, input, matches: Vec::new(), current: 0, rects: Vec::new(), meaning: false, asking: false, note: None, case: false, replacing: false, replacement, passages: Vec::new() }
    }
}

impl Viewer {
    /// Looks for the find bar's text again (after typing in it, or after an edit).
    pub(super) fn search(&mut self, jump: bool, cx: &mut Context<Self>) {
        let query = self.find.input.read(cx).value().to_string();
        let Some(document) = &self.document else { return };
        let ids: Vec<&str> = document.map.as_ref().map(|m| m.blocks.iter().filter(|b| !b.lines.is_empty()).map(|b| b.id.as_str()).collect()).unwrap_or_default();
        if self.find.meaning {
            // Results stay until the next question; an edit only moves their highlights.
            self.find.matches.retain(|(id, _)| ids.contains(&id.as_str()));
            for (id, range) in &mut self.find.matches {
                *range = 0..editing::block_text(&document.value, id).map_or(0, |t| editing::utf16_len(&t));
            }
        } else {
            self.find.matches = if self.find.open { editing::find_all(&document.value, &ids, &query, self.find.case) } else { Vec::new() };
        }
        self.find.current = self.find.current.min(self.find.matches.len().saturating_sub(1));
        self.find.rects = self
            .find
            .matches
            .iter()
            .take(MAX_HIGHLIGHTS)
            .flat_map(|(id, range)| selection_rects(document, &Pos { block: id.clone(), offset: range.start }, &Pos { block: id.clone(), offset: range.end }))
            .collect();
        if jump {
            self.show_match(cx);
        }
        cx.notify();
    }

    /// Asks the agent picked in the Agent tab which passages are about the query.
    fn search_meaning(&mut self, cx: &mut Context<Self>) {
        let query = self.find.input.read(cx).value().trim().to_string();
        let Some(document) = &self.document else { return };
        if query.is_empty() {
            return;
        }
        let passages = crate::meaning::collect(&document.value);
        let prompt = crate::meaning::prompt(&query, &passages);
        let task = self.agent.update(cx, |agent, cx| agent.ask(prompt, cx));
        self.find.asking = true;
        self.find.note = None;
        self.find.passages.clear();
        self.find.matches.clear();
        self.find.rects.clear();
        cx.notify();
        cx.spawn(async move |this, cx| {
            let answer = task.await;
            let _ = this.update(cx, |this, cx| {
                this.find.asking = false;
                match answer {
                    Ok(answer) => {
                        let found = crate::meaning::parse(&answer, &passages);
                        this.find.passages = found.iter().map(|p| (p.block.clone(), p.text.clone())).collect();
                        this.find.matches = found.into_iter().map(|p| (p.block, 0..0)).collect();
                        this.find.current = 0;
                        this.search(true, cx);
                    }
                    Err(error) => this.find.note = Some(error),
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Opens the find bar in meaning mode.
    pub(super) fn find_by_meaning(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.find.open {
            self.toggle_find(window, cx);
        }
        if !self.find.meaning {
            self.toggle_meaning(window, cx);
        }
    }

    fn toggle_meaning(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.find.meaning = !self.find.meaning;
        self.find.note = None;
        self.find.passages.clear();
        self.find.matches.clear();
        let placeholder = if self.find.meaning { "Describe what to find" } else { "Find" };
        self.find.input.update(cx, |input, cx| {
            input.set_placeholder(placeholder, window, cx);
            input.focus(window, cx);
        });
        self.search(false, cx);
    }

    /// Replaces the current match and moves on to the next.
    fn replace_current(&mut self, cx: &mut Context<Self>) {
        if self.find.meaning {
            return;
        }
        let Some((id, range)) = self.find.matches.get(self.find.current).cloned() else { return };
        let text = self.find.replacement.read(cx).value().to_string();
        self.editor.select_range(&id, range);
        let at = self.editor.caret_pos().map_or(0, |p| p.offset);
        self.edit(cx, |editor, document| {
            editor.replace(document, at..at, &text, false);
        });
        self.search(true, cx);
    }

    /// Replaces every match as one undo step.
    fn replace_all(&mut self, cx: &mut Context<Self>) {
        if self.find.meaning || self.find.matches.is_empty() {
            return;
        }
        let text = self.find.replacement.read(cx).value().to_string();
        let matches = self.find.matches.clone();
        self.edit(cx, |editor, document| {
            editor.change_content(document, |content| {
                let mut value = serde_json::json!({ "content": std::mem::take(content) });
                // Last first, so earlier offsets in the same block stay right.
                for (id, range) in matches.iter().rev() {
                    editing::replace(&mut value, id, range.clone(), &text);
                }
                *content = value["content"].as_array_mut().map(std::mem::take).unwrap_or_default();
            });
        });
        self.search(false, cx);
    }

    /// Edit > Find and Replace…: the find bar with its replace row open.
    pub(super) fn find_replace(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.find.open {
            self.toggle_find(window, cx);
        }
        if self.find.meaning {
            self.toggle_meaning(window, cx);
        }
        self.find.replacing = true;
        self.find.replacement.update(cx, |input, cx| input.focus(window, cx));
        cx.notify();
    }

    pub(super) fn find_step(&mut self, forward: bool, cx: &mut Context<Self>) {
        let count = self.find.matches.len();
        if count == 0 {
            return;
        }
        self.find.current = if forward { (self.find.current + 1) % count } else { (self.find.current + count - 1) % count };
        self.show_match(cx);
    }

    fn show_match(&mut self, cx: &mut Context<Self>) {
        let Some((id, range)) = self.find.matches.get(self.find.current).cloned() else { return };
        let Some(document) = &self.document else { return };
        self.editor.select_range(&id, range);
        self.editor.refresh(document);
        self.reveal_caret();
        cx.notify();
    }

    pub(super) fn toggle_find(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.find.open = !self.find.open;
        if self.find.open {
            self.find.input.update(cx, |input, cx| input.focus(window, cx));
            self.search(false, cx);
        } else {
            self.find.matches.clear();
            self.find.rects.clear();
            window.focus(&self.focus, cx);
        }
        cx.notify();
    }

    /// Scrolls so the caret's line is in view.
    pub(super) fn reveal_caret(&self) {
        let Some(rect) = self.editor.rect.or(self.editor.block_rect.map(|r| crate::caret::CaretRect { page: r.page, x: 0.0, top: r.top, bottom: r.bottom })) else { return };
        let scale = PX_PER_PT * self.zoom();
        self.list.scroll_to(ListOffset { item_ix: rect.page, offset_in_item: px((rect.top * scale - 120.0).max(0.0)) });
    }

    /// Main's find bar (`find-bar.tsx`): a small card at the top right of the desk with the
    /// query, the count, find by meaning, match case, previous, next and close, and a replace
    /// row under it.
    pub(super) fn find_bar(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        if !self.find.open {
            return None;
        }
        let count = self.find.matches.len();
        let meaning = self.find.meaning;
        let status = if meaning {
            String::new()
        } else if count == 0 {
            if self.find.input.read(cx).value().is_empty() { String::new() } else { "No results".into() }
        } else {
            format!("{} of {count}", self.find.current + 1)
        };
        let small = |id: &'static str, name: &'static str, label: &'static str, active: bool| {
            div()
                .id(id)
                .size(px(26.0))
                .flex_shrink_0()
                .flex()
                .items_center()
                .justify_center()
                .rounded(px(6.0))
                .when(active, |b| b.bg(crate::theme::pressed()))
                .when(!active, |b| b.hover(|s| s.bg(crate::theme::hover())))
                .tooltip(crate::icons::tip(label))
                .child(crate::icons::icon(name, if active { crate::theme::ink() } else { crate::theme::ink_soft() }).size(px(14.0)))
        };
        let replacing = self.find.replacing && !meaning;
        let top = div()
            .flex()
            .items_center()
            .gap_1()
            .when(!meaning, |row| {
                row.child(
                    small("find-replace", if replacing { "caret-down" } else { "caret-right" }, if replacing { "Hide replace" } else { "Show replace" }, false)
                        .on_click(cx.listener(|this, _, window, cx| {
                            this.find.replacing = !this.find.replacing;
                            if this.find.replacing {
                                this.find.replacement.update(cx, |input, cx| input.focus(window, cx));
                            }
                            cx.notify();
                        })),
                )
            })
            .child(div().flex_1().min_w_0().child(Input::new(&self.find.input).small()))
            .when(!meaning, |row| row.child(div().w(px(64.0)).flex_shrink_0().text_center().text_xs().text_color(crate::theme::ink_muted()).child(status)))
            .child(small("find-meaning", "sparkle", "Find by meaning", meaning).on_click(cx.listener(|this, _, window, cx| this.toggle_meaning(window, cx))))
            .when(!meaning, |row| {
                row.child(
                    div()
                        .id("find-case")
                        .size(px(26.0))
                        .flex_shrink_0()
                        .flex()
                        .items_center()
                        .justify_center()
                        .rounded(px(6.0))
                        .text_xs()
                        .font_weight(gpui::FontWeight::MEDIUM)
                        .when(self.find.case, |b| b.bg(crate::theme::pressed()))
                        .when(!self.find.case, |b| b.text_color(crate::theme::ink_soft()).hover(|s| s.bg(crate::theme::hover())))
                        .tooltip(crate::icons::tip("Match case"))
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.find.case = !this.find.case;
                            this.search(true, cx);
                        }))
                        .child("Aa"),
                )
                .child(small("find-previous", "arrow-up", "Previous match (Shift+Enter)", false).on_click(cx.listener(|this, _, _, cx| this.find_step(false, cx))))
                .child(small("find-next", "arrow-down", "Next match (Enter)", false).on_click(cx.listener(|this, _, _, cx| this.find_step(true, cx))))
            })
            .child(small("find-done", "x", "Close (Escape)", false).on_click(cx.listener(|this, _, window, cx| this.toggle_find(window, cx))));
        let note = |text: String| div().px_2().pb_1().text_xs().text_color(crate::theme::ink_muted()).child(text);
        let results = meaning.then(|| match (&self.find.note, self.find.asking) {
            (Some(error), _) => div().px_2().pb_1().text_xs().text_color(gpui::rgb(0xb42318)).child(error.clone()).into_any_element(),
            (None, true) => note("Reading the document…".into()).into_any_element(),
            (None, false) if self.find.passages.is_empty() && count == 0 => note("Press Enter to ask your assistant to find passages about this.".into()).into_any_element(),
            (None, false) if self.find.passages.is_empty() => note("Nothing found.".into()).into_any_element(),
            (None, false) => div()
                .id("passages")
                .max_h(px(256.0))
                .overflow_y_scroll()
                .flex()
                .flex_col()
                .children(self.find.passages.iter().enumerate().map(|(i, (_, text))| {
                    div()
                        .id(("passage", i))
                        .px_2()
                        .py(px(6.0))
                        .rounded(px(6.0))
                        .text_size(px(13.0))
                        .line_clamp(2)
                        .hover(|s| s.bg(crate::theme::hover()))
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.find.current = i;
                            this.show_match(cx);
                        }))
                        .child(text.clone())
                }))
                .into_any_element(),
        });
        let replace_row = replacing.then(|| {
            let enabled = count > 0;
            let action = |id: &'static str, label: &'static str| {
                div()
                    .id(id)
                    .h(px(24.0))
                    .px(px(10.0))
                    .flex()
                    .items_center()
                    .flex_shrink_0()
                    .rounded_full()
                    .text_xs()
                    .when(!enabled, |b| b.opacity(0.4))
                    .when(enabled, |b| b.hover(|s| s.bg(crate::theme::hover())))
                    .child(label)
            };
            div()
                .flex()
                .items_center()
                .gap_1()
                .pl(px(30.0))
                .child(div().flex_1().min_w_0().child(Input::new(&self.find.replacement).small()))
                .child(action("replace-one", "Replace").when(enabled, |b| b.on_click(cx.listener(|this, _, _, cx| this.replace_current(cx)))))
                .child(action("replace-all", "All").when(enabled, |b| b.on_click(cx.listener(|this, _, _, cx| this.replace_all(cx)))))
        });
        Some(
            div()
                .absolute()
                .top(px(12.0))
                .right(px(16.0))
                .w(px(360.0))
                .flex()
                .flex_col()
                .gap(px(6.0))
                .p(px(6.0))
                .rounded(px(10.0))
                .bg(crate::theme::surface_raised())
                .border_1()
                .border_color(crate::theme::line())
                .shadow_lg()
                .occlude()
                .child(top)
                .children(results)
                .children(replace_row),
        )
    }

    /// The document's headings, beside the page. A click goes to the heading.
    pub(super) fn outline(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        if !self.outline || !self.outline_fits {
            return None;
        }
        Some(self.outline_rail(false, cx))
    }

    /// In a window too narrow for the rail, the outline opens over the desk instead (as the web editor's Sheet).
    pub(super) fn floating_outline(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        if self.outline_fits || !self.outline_float {
            return None;
        }
        Some(div().absolute().top_2().left_2().bottom_2().rounded_xl().bg(crate::theme::surface_raised()).border_1().border_color(crate::theme::line()).shadow_lg().occlude().child(self.outline_rail(true, cx)))
    }

    /// The shipped editor's outline (`outline-rail.tsx`): plain labels on the desk, level with the
    /// top of the page, on a thin line that marks the current heading.
    fn outline_rail(&self, floating: bool, cx: &mut Context<Self>) -> gpui::Stateful<gpui::Div> {
        let headings = self.document.as_ref().map(|d| editing::headings(&d.value)).unwrap_or_default();
        let current = self.current_heading(&headings);
        let list = div()
            .flex()
            .flex_col()
            .border_l_1()
            .border_color(crate::theme::line())
            .children(headings.into_iter().enumerate().map(|(i, (id, level, text))| {
                let active = current.as_deref() == Some(id.as_str());
                div()
                    .id(("heading", i))
                    .ml(px(-1.0))
                    .pl(px(12.0 + 12.0 * level.clamp(1, 4) as f32))
                    .pr_2()
                    .py(px(3.0))
                    .border_l_1()
                    .border_color(if active { crate::theme::ink() } else { gpui::rgba(0x0000_0000) })
                    .text_size(px(13.0))
                    .line_height(px(20.0))
                    .truncate()
                    .text_color(if active { crate::theme::ink() } else { crate::theme::ink_muted() })
                    .hover(|row| row.text_color(crate::theme::ink()))
                    .on_click(cx.listener(move |this, _, window, cx| {
                        window.focus(&this.focus, cx);
                        let Some(document) = &this.document else { return };
                        this.editor.select_range(&id, 0..0);
                        this.editor.refresh(document);
                        this.reveal_caret();
                        this.outline_float = false;
                        cx.notify();
                    }))
                    .child(text)
            }));
        div()
            .id("outline")
            .w(px(super::OUTLINE_WIDTH))
            .h_full()
            .flex_shrink_0()
            .overflow_y_scroll()
            .when(!floating, |rail| rail.bg(crate::theme::desk_fill()).pl(px(20.0)).pr(px(20.0)).pt(px(64.0)))
            .when(floating, |rail| rail.p_4())
            .child(list)
    }

    /// The heading the caret is under: the last heading at or above the caret's block.
    fn current_heading(&self, headings: &[(String, usize, String)]) -> Option<String> {
        let document = self.document.as_ref()?;
        let caret = editing::top_level(&document.value, &self.editor.caret.as_ref()?.block)?;
        let content = document.value.get("content")?.as_array()?;
        let mut current = None;
        for block in content {
            let id = block.get("id").and_then(serde_json::Value::as_str).unwrap_or_default();
            if headings.iter().any(|(h, ..)| h == id) {
                current = Some(id.to_string());
            }
            if id == caret {
                break;
            }
        }
        current
    }
}

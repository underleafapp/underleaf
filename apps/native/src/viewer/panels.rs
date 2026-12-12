//! The panels around the page: the outline rail, the find bar and PDF export.

use gpui::{Context, ListOffset, Window, div, prelude::*, px};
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
}

impl Find {
    pub fn new(window: &mut Window, cx: &mut Context<Viewer>) -> Find {
        let input = cx.new(|cx| InputState::new(window, cx).placeholder("Find in document"));
        cx.subscribe_in(&input, window, |this, _, event: &InputEvent, _, cx| match event {
            InputEvent::Change if !this.find.meaning => this.search(true, cx),
            InputEvent::PressEnter { .. } if this.find.meaning && !this.find.asking => this.search_meaning(cx),
            InputEvent::PressEnter { shift, .. } => this.find_step(!*shift, cx),
            _ => {}
        })
        .detach();
        Find { open: false, input, matches: Vec::new(), current: 0, rects: Vec::new(), meaning: false, asking: false, note: None }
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
            self.find.matches = if self.find.open { editing::find_all(&document.value, &ids, &query) } else { Vec::new() };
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
        self.find.matches.clear();
        self.find.rects.clear();
        cx.notify();
        cx.spawn(async move |this, cx| {
            let answer = task.await;
            let _ = this.update(cx, |this, cx| {
                this.find.asking = false;
                match answer {
                    Ok(answer) => {
                        this.find.matches = crate::meaning::parse(&answer, &passages).into_iter().map(|p| (p.block, 0..0)).collect();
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
        self.find.matches.clear();
        let placeholder = if self.find.meaning { "Describe what you are looking for" } else { "Find in document" };
        self.find.input.update(cx, |input, cx| {
            input.set_placeholder(placeholder, window, cx);
            input.focus(window, cx);
        });
        self.search(false, cx);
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

    pub(super) fn find_bar(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        if !self.find.open {
            return None;
        }
        let count = self.find.matches.len();
        let status = match (&self.find.note, self.find.asking) {
            (Some(note), _) => note.clone(),
            (None, true) => "Looking…".to_string(),
            (None, false) if count == 0 && self.find.meaning => "Press Return to ask".to_string(),
            (None, false) if count == 0 => "No results".to_string(),
            (None, false) => format!("{} of {count}", self.find.current + 1),
        };
        Some(
            div()
                .flex()
                .items_center()
                .gap_2()
                .px_3()
                .py_2()
                .border_b_1()
                .border_color(crate::theme::line())
                .child(div().w(px(280.0)).child(Input::new(&self.find.input)))
                .child(super::icon_button("find-previous", "caret-up", "Previous", cx.listener(|this, _, _, cx| this.find_step(false, cx))))
                .child(super::icon_button("find-next", "caret-down", "Next", cx.listener(|this, _, _, cx| this.find_step(true, cx))))
                .child(div().text_xs().text_color(crate::theme::ink_muted()).child(status))
                .child(div().flex_1())
                .child(super::toggle("By meaning", self.find.meaning, cx.listener(|this, _, window, cx| this.toggle_meaning(window, cx))).id("find-meaning").gap_1().child(crate::icons::icon("sparkle", if self.find.meaning { crate::theme::brand_ink() } else { crate::theme::ink_soft() }).size(px(14.0))).flex_row_reverse())
                .child(super::icon_button("find-done", "x", "Close", cx.listener(|this, _, window, cx| this.toggle_find(window, cx)))),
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
            .when(!floating, |rail| rail.bg(gpui::rgba(0x8080_8026)).pl(px(20.0)).pr(px(20.0)).pt(px(64.0)))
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

    /// Writes the document as a PDF where the person picks, from the layout already on screen.
    pub(super) fn export_pdf(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        self.coach.exports += 1;
        // The layout thread makes it once the edits so far are laid out.
        let pdf = document.pdf();
        let directory = document.path.parent().map(std::path::Path::to_path_buf).unwrap_or_default();
        let name = format!("{}.pdf", underleaf_render::filename_stem(&document.title));
        let path = cx.prompt_for_new_path(&directory, Some(&name));
        cx.spawn_in(window, async move |this, cx| {
            let Ok(Ok(Some(path))) = path.await else { return };
            let result = cx
                .background_executor()
                .spawn(async move {
                    let pdf = pdf.recv().map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
                    std::fs::write(&path, pdf).map_err(|e| e.to_string())?;
                    Ok::<_, String>(path)
                })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.save_status = match result {
                    Ok(path) => format!("Exported {}", path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()).into(),
                    Err(e) => format!("Export failed: {e}").into(),
                };
                cx.notify();
            });
        })
        .detach();
    }
}

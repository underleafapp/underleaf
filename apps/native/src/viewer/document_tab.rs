//! The Document tab: every whole-document setting, in the web panel's
//! sections (document-tab.tsx, page-section.tsx): Text, Color, Headings,
//! Tables and shapes, Page, Header and footer. Each writes `publishing`, so
//! the page and the PDF change together.

use gpui::{Context, Entity, Focusable, Window, div, prelude::*, px, rgb, rgba};
use gpui_component::input::{Input, InputEvent, InputState};
use serde_json::{Value, json};

use super::{Viewer, choice_grid, cols_for, pills, publish, setting, toggle};
use crate::settings as s;

/// The free-text settings: running header text, footer text and watermark.
pub struct DocumentFields {
    header: Entity<InputState>,
    footer: Entity<InputState>,
    watermark: Entity<InputState>,
    /// The title block's one-line fields.
    front: Vec<(s::Front, Entity<InputState>)>,
    /// Its multi-line fields (authors, affiliations, abstract).
    front_areas: Vec<(s::Front, Entity<gpui_component::input::TextareaState>)>,
}

/// (publishing key, also clear this key when set, longest text)
const FIELDS: [(&str, Option<&str>, usize); 3] = [("headerText", None, 120), ("footerText", Some("footer"), 120), ("watermark", None, 24)];

impl DocumentFields {
    pub fn new(window: &mut Window, cx: &mut Context<Viewer>) -> DocumentFields {
        let header = cx.new(|cx| InputState::new(window, cx).placeholder("Title"));
        let footer = cx.new(|cx| InputState::new(window, cx).placeholder("Confidential"));
        let watermark = cx.new(|cx| InputState::new(window, cx).placeholder("DRAFT"));
        for (index, input) in [&header, &footer, &watermark].into_iter().enumerate() {
            cx.subscribe(input, move |this, input, event: &InputEvent, cx| {
                if matches!(event, InputEvent::PressEnter { .. } | InputEvent::Blur) {
                    let text = input.read(cx).value().trim().to_string();
                    this.commit_field(index, text, cx);
                }
            })
            .detach();
        }
        let mut front = Vec::new();
        let mut front_areas = Vec::new();
        for field in s::Front::ALL {
            if field.multiline() {
                let area = cx.new(|cx| gpui_component::input::TextareaState::new(window, cx));
                cx.subscribe(&area, move |this, area, event: &InputEvent, cx| {
                    if matches!(event, InputEvent::Blur) {
                        let text = area.read(cx).value().to_string();
                        this.commit_front(field, text, cx);
                    }
                })
                .detach();
                front_areas.push((field, area));
            } else {
                let input = cx.new(|cx| InputState::new(window, cx).placeholder(field.placeholder()));
                cx.subscribe(&input, move |this, input, event: &InputEvent, cx| {
                    if matches!(event, InputEvent::PressEnter { .. } | InputEvent::Blur) {
                        let text = input.read(cx).value().to_string();
                        this.commit_front(field, text, cx);
                    }
                })
                .detach();
                front.push((field, input));
            }
        }
        DocumentFields { header, footer, watermark, front, front_areas }
    }

    fn inputs(&self) -> [&Entity<InputState>; 3] {
        [&self.header, &self.footer, &self.watermark]
    }
}

impl Viewer {
    fn commit_front(&mut self, field: s::Front, text: String, cx: &mut Context<Self>) {
        let Some(publishing) = self.document.as_ref().map(|d| d.value.get("publishing").cloned().unwrap_or_default()) else { return };
        if s::front_text(&publishing, field) == text.trim() {
            return;
        }
        self.edit(cx, move |e, d| e.set_publishing(d, |p| s::set_front(p, field, &text)));
    }

    fn commit_field(&mut self, index: usize, text: String, cx: &mut Context<Self>) {
        let (key, clears, longest) = FIELDS[index];
        let text: String = text.chars().take(longest).collect();
        let current = self.document.as_ref().and_then(|d| d.value.get("publishing")).and_then(|p| p.get(key)).and_then(Value::as_str).unwrap_or("").to_string();
        if text == current {
            return;
        }
        self.edit(cx, move |e, d| {
            e.set_publishing(d, |p| {
                let mut next = s::set_or_remove(p, key, (!text.is_empty()).then(|| json!(text)));
                if let Some(clears) = clears {
                    next.remove(clears);
                }
                next
            })
        });
    }

    /// Puts the document's values in the text fields that aren't being typed in.
    fn sync_fields(&mut self, publishing: &Value, window: &mut Window, cx: &mut Context<Self>) {
        for (field, input) in self.fields.front.clone() {
            let value = s::front_text(publishing, field);
            if !input.focus_handle(cx).is_focused(window) && input.read(cx).value() != value.as_str() {
                input.update(cx, |input, cx| input.set_value(value, window, cx));
            }
        }
        for (field, area) in self.fields.front_areas.clone() {
            let value = s::front_text(publishing, field);
            if !area.focus_handle(cx).is_focused(window) && area.read(cx).value() != value.as_str() {
                area.update(cx, |area, cx| area.set_value(value, window, cx));
            }
        }
        for (index, input) in self.fields.inputs().into_iter().enumerate() {
            let value = publishing.get(FIELDS[index].0).and_then(Value::as_str).unwrap_or("").to_string();
            let input = input.clone();
            if !input.focus_handle(cx).is_focused(window) && input.read(cx).value() != value.as_str() {
                input.update(cx, |input, cx| input.set_value(value, window, cx));
            }
        }
    }

    pub(super) fn document_settings(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let publishing = self.document.as_ref()?.value.get("publishing").cloned().unwrap_or_default();
        self.sync_fields(&publishing, window, cx);
        let p = &publishing;

        // A row of pills for one look token.
        let token_pills = |cx: &mut Context<Self>, name: &'static str, choices: &'static [(&'static str, &'static str)]| {
            let current = s::token(p, name);
            choice_grid(cols_for(choices.iter().map(|c| c.0)), choices.iter().enumerate().map(|(i, (label, value))| {
                let value = *value;
                toggle(label, current == value, publish(cx, move |p| s::set_token(p, name, value))).id((name, i))
            }).collect::<Vec<_>>())
        };
        // A row of pills for one plain publishing key.
        let key_pills = |cx: &mut Context<Self>, key: &'static str, default: &str, choices: &'static [(&'static str, &'static str)]| {
            let current = s::text(p, key, default);
            choice_grid(cols_for(choices.iter().map(|c| c.0)), choices.iter().enumerate().map(|(i, (label, value))| {
                let value = *value;
                toggle(label, current == value, publish(cx, move |p| s::set(p, key, json!(value)))).id((key, i))
            }).collect::<Vec<_>>())
        };
        // A switch, drawn as a pill that is lit while on.
        let switch = |cx: &mut Context<Self>, label: &'static str, on: bool, change: fn(&super::Publishing, bool) -> super::Publishing| {
            super::switch_row(label, on, publish(cx, move |p| change(p, !on)))
        };

        let face = s::typeface(p);
        let face_label: gpui::SharedString = face.map_or("Custom", |i| s::TYPEFACES[i].0).into();
        let face_items = s::TYPEFACES.iter().enumerate().map(|(i, (label, ..))| toggle(label, face == Some(i), publish(cx, move |p| s::set_typeface(p, i))).id(("face", i))).collect::<Vec<_>>();
        let faces = self.choices("typeface", cols_for(s::TYPEFACES.iter().map(|c| c.0)), face_label, face_items, cx);
        let size = s::font_size(p);
        let size_row = super::stepper(
            "font-size",
            format!("{size} pt"),
            publish(cx, move |p| s::set(p, "fontSize", s::number(s::step_font_size(size, false)))),
            publish(cx, move |p| s::set(p, "fontSize", s::number(s::step_font_size(size, true)))),
        );
        let spacing = s::nearest_line_spacing(s::line_spacing(p));
        let spacings = choice_grid(cols_for(s::LINE_SPACINGS.iter().map(|c| c.0)), s::LINE_SPACINGS.iter().enumerate().map(|(i, (label, value))| {
            let value = *value;
            toggle(label, (spacing - value).abs() < 0.01, publish(cx, move |p| s::set(p, "lineSpacing", json!(value)))).id(("spacing", i))
        }).collect::<Vec<_>>());

        let accent = s::hex(&s::token(p, "accent"));
        let accents = div().flex().flex_wrap().gap(px(6.0)).children(s::ACCENTS.iter().enumerate().map(|(i, color)| {
            let color = *color;
            let value = format!("#{color:06x}");
            div()
                .id(("accent", i))
                .size(px(22.0))
                .rounded_full()
                .bg(rgb(color))
                .border_2()
                .border_color(if accent == Some(color) { crate::theme::ink() } else { rgba(0x0000_0000) })
                .on_click(publish(cx, move |p| s::set_token(p, "accent", &value)))
        }));
        let surface = s::token(p, "surface");
        let surfaces = choice_grid(3, s::SURFACES.iter().enumerate().map(|(i, (label, value, color))| {
            let (value, color) = (*value, *color);
            toggle(label, surface == value, publish(cx, move |p| s::set_token(p, "surface", value)))
                .id(("surface", i))
                .gap_2()
                .child(div().size(px(10.0)).rounded_full().bg(rgb(color)).border_1().border_color(rgba(0x0000_001f)))
        }).collect::<Vec<_>>());

        let numbering = s::text(p, "headingNumbering", "off");
        let numberings = choice_grid(cols_for(s::NUMBERINGS.iter().map(|c| c.0)), s::NUMBERINGS.iter().enumerate().map(|(i, (label, value))| {
            let value = *value;
            toggle(label, numbering == value, publish(cx, move |p| s::set_or_remove(p, "headingNumbering", (value != "off").then(|| json!(value))))).id(("numbering", i))
        }).collect::<Vec<_>>());
        let columns = s::columns(p);
        let column_pills = choice_grid(cols_for(s::COLUMNS.iter().map(|c| c.0)), s::COLUMNS.iter().enumerate().map(|(i, (label, value))| {
            let value = *value;
            toggle(label, columns == value, publish(cx, move |p| s::set(p, "columns", json!(value)))).id(("columns", i))
        }).collect::<Vec<_>>());

        let header_on = s::flag(p, "header", false);
        let title_block: Vec<gpui::AnyElement> = s::Front::ALL
            .iter()
            .map(|field| {
                if let Some((_, area)) = self.fields.front_areas.iter().find(|(f, _)| f == field) {
                    setting(field.label(), gpui_component::input::Textarea::new(area).h(px(if *field == s::Front::Abstract { 140.0 } else { 80.0 }))).into_any_element()
                } else {
                    let input = self.fields.front.iter().find(|(f, _)| f == field).map(|(_, i)| i.clone()).expect("a field for every part");
                    setting(field.label(), Input::new(&input)).into_any_element()
                }
            })
            .collect();
        let [header_input, footer_input, watermark_input] = self.fields.inputs().map(Clone::clone);
        Some(
            div()
                .flex()
                .flex_col()
                .gap_3()
                .child(section("Text"))
                .child(setting("Typeface", faces))
                .child(setting("Size", size_row))
                .child(setting("Line spacing", spacings))
                .child(setting("Space between blocks", token_pills(cx, "spacing", s::SPACINGS)))
                .child(pills([switch(cx, "Justify text", s::flag(p, "justify", false), |p, on| s::set(p, "justify", json!(on)))]))
                .child(section("Color"))
                .child(setting("Accent", accents))
                .child(setting("Page", surfaces))
                .child(section("Headings"))
                .child(setting("Size", token_pills(cx, "typeScale", s::TYPE_SCALES)))
                .child(setting("Weight", token_pills(cx, "headingWeight", s::HEADING_WEIGHTS)))
                .child(setting("Color", token_pills(cx, "headingColor", s::HEADING_COLORS)))
                .child(pills([
                    switch(cx, "Line under headings", s::token(p, "headingStyle") == "rule", |p, on| s::set_token(p, "headingStyle", if on { "rule" } else { "plain" })),
                    switch(cx, "Small capitals", s::token(p, "headingCase") == "small-caps", |p, on| s::set_token(p, "headingCase", if on { "small-caps" } else { "normal" })),
                    switch(cx, "Chapters start a new page", s::flag(p, "chapterBreaks", false), |p, on| s::set(p, "chapterBreaks", json!(on))),
                ]))
                .child(setting("Numbering", numberings))
                .child(section("Tables and shapes"))
                .child(setting("Tables", token_pills(cx, "tableStyle", s::TABLE_STYLES)))
                .child(setting("Corners", token_pills(cx, "corners", s::CORNERS)))
                .child(section("Page"))
                .child(setting("Paper", key_pills(cx, "paperSize", "a4", s::PAPERS)))
                .child(setting("Margins", key_pills(cx, "margin", "normal", s::MARGINS)))
                .child(setting("Columns", column_pills))
                .child(section("Header and footer"))
                .child(pills([
                    switch(cx, "Page numbers", s::flag(p, "pageNumbers", true), |p, on| s::set(p, "pageNumbers", json!(on))),
                    switch(cx, "Running header", header_on, |p, on| s::set(p, "header", json!(on))),
                ]))
                .when(header_on, |column| {
                    column
                        .child(setting("Header text", Input::new(&header_input)))
                        .child(pills([switch(cx, "Section name", s::flag(p, "headerSection", false), |p, on| s::set(p, "headerSection", json!(on)))]))
                })
                .child(setting("Footer text", Input::new(&footer_input)))
                .child(setting("Watermark", Input::new(&watermark_input)))
                .child(section("Title block"))
                .children(title_block),
        )
    }
}

fn section(title: &'static str) -> impl IntoElement {
    div().pt_2().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).child(title)
}


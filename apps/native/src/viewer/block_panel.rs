//! The Block tab's settings for the block at the caret or the selected block
//! (`crate::block_options` lists them per type).

use std::collections::HashMap;

use gpui::{Context, Entity, Focusable, Window, div, prelude::*};
use gpui_component::input::{Input, InputEvent, InputState};
use serde_json::Value;

use super::{Viewer, pills, setting, toggle};
use crate::block_options::{self as options, Control};
use crate::editing;

#[derive(Default)]
pub struct OptionInputs {
    inputs: HashMap<(&'static str, &'static str), Entity<InputState>>,
    /// Multi-line data (a chart's table, a graph's functions).
    areas: HashMap<options::Data, Entity<gpui_component::input::TextareaState>>,
    /// The block the fields show.
    block: Option<String>,
}

impl Viewer {
    /// The block whose settings the tab shows: the selected block, a list item at the caret, or the caret's top-level block.
    fn options_block(&self) -> Option<String> {
        let document = self.document.as_ref()?;
        if let Some(id) = &self.editor.block {
            return Some(id.clone());
        }
        let caret = &self.editor.caret.as_ref()?.block;
        let node = editing::block(&document.value, caret)?;
        if node.get("listStyleType").is_some() {
            return Some(caret.clone());
        }
        editing::top_level(&document.value, caret)
    }

    /// A one-line field; `data` writes it as data (a range) instead of as the text of `key`.
    /// The key `listRestart` sets where the list at the caret starts.
    fn option_input(&mut self, key: &'static str, placeholder: &'static str, rich: bool, data: Option<options::Data>, window: &mut Window, cx: &mut Context<Self>) -> Entity<InputState> {
        if let Some(input) = self.option_inputs.inputs.get(&(key, placeholder)) {
            return input.clone();
        }
        let input = cx.new(|cx| InputState::new(window, cx).placeholder(placeholder));
        cx.subscribe(&input, move |this, input, event: &InputEvent, cx| {
            if matches!(event, InputEvent::PressEnter { .. } | InputEvent::Blur) {
                let text = input.read(cx).value().trim().to_string();
                let Some(id) = this.option_inputs.block.clone() else { return };
                if key == "listRestart" {
                    let start = text.parse::<u64>().ok().filter(|n| *n > 0);
                    if text.is_empty() || start.is_some() {
                        this.edit(cx, |e, d| {
                            e.change_content(d, |content| {
                                let Some(first) = options::list_siblings(content, &id).first().copied() else { return };
                                let Some(item) = content[first].as_object_mut() else { return };
                                match start.filter(|n| *n != 1) {
                                    Some(n) => item.insert("listRestart".into(), serde_json::json!(n)),
                                    None => item.remove("listRestart"),
                                };
                            })
                        });
                    }
                    return;
                }
                this.edit(cx, |e, d| {
                    e.change_block(d, &id, |node| match data {
                        Some(data) => options::set_data(node, data, &text),
                        None => options::set_text(node, key, &text, rich),
                    })
                });
            }
        })
        .detach();
        self.option_inputs.inputs.insert((key, placeholder), input.clone());
        input
    }

    fn data_area(&mut self, data: options::Data, window: &mut Window, cx: &mut Context<Self>) -> Entity<gpui_component::input::TextareaState> {
        if let Some(area) = self.option_inputs.areas.get(&data) {
            return area.clone();
        }
        let area = cx.new(|cx| gpui_component::input::TextareaState::new(window, cx));
        cx.subscribe(&area, move |this, area, event: &InputEvent, cx| {
            if matches!(event, InputEvent::Blur) {
                let text = area.read(cx).value().to_string();
                let Some(id) = this.option_inputs.block.clone() else { return };
                this.edit(cx, |e, d| e.change_block(d, &id, |node| options::set_data(node, data, &text)));
            }
        })
        .detach();
        self.option_inputs.areas.insert(data, area.clone());
        area
    }

    pub(super) fn block_options(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let id = self.options_block()?;
        let node = editing::block(&self.document.as_ref()?.value, &id)?.clone();
        let (title, fields) = options::fields(&node)?;
        let changed_block = self.option_inputs.block.as_deref() != Some(id.as_str());
        self.option_inputs.block = Some(id.clone());
        let mut rows = Vec::new();
        for (index, field) in fields.into_iter().enumerate() {
            let row = match field.control {
                Control::Choice { key, choices, default, unset, store } => {
                    let value = options::current(&node, key, default);
                    let pills_row = pills(choices.iter().enumerate().map(|(i, (label, choice))| {
                        let (choice, id) = (*choice, id.clone());
                        toggle(label, value == choice, cx.listener(move |this, _, _, cx| {
                            this.edit(cx, |e, d| e.change_block(d, &id, |node| options::set_choice(node, key, choice, unset, store)));
                        }))
                        .id(("option", index * 100 + i))
                    }).collect::<Vec<_>>());
                    setting(field.label, pills_row).into_any_element()
                }
                Control::Switch { key, default } => {
                    let on = options::switched(&node, key, default);
                    let id = id.clone();
                    pills([toggle(field.label, on, cx.listener(move |this, _, _, cx| {
                        this.edit(cx, |e, d| e.change_block(d, &id, |node| options::set_switch(node, key, !on, default)));
                    }))
                    .id(("option", index * 100))])
                    .into_any_element()
                }
                Control::Data { data, placeholder } if data.multiline() => {
                    let area = self.data_area(data, window, cx);
                    let value = options::data_text(&node, data);
                    if (changed_block || !area.focus_handle(cx).is_focused(window)) && area.read(cx).value() != value.as_str() {
                        area.update(cx, |area, cx| area.set_value(value, window, cx));
                    }
                    let _ = placeholder;
                    setting(field.label, gpui_component::input::Textarea::new(&area).h(gpui::px(120.0))).into_any_element()
                }
                Control::Data { data, placeholder } => {
                    let key = if data == options::Data::XRange { "xRange" } else { "yRange" };
                    let input = self.option_input(key, placeholder, false, Some(data), window, cx);
                    let value = options::data_text(&node, data);
                    if (changed_block || !input.focus_handle(cx).is_focused(window)) && input.read(cx).value() != value.as_str() {
                        input.update(cx, |input, cx| input.set_value(value, window, cx));
                    }
                    setting(field.label, Input::new(&input)).into_any_element()
                }
                Control::Text { key, placeholder, rich } => {
                    let input = self.option_input(key, placeholder, rich, None, window, cx);
                    let value = options::text_of(&node, key);
                    if (changed_block || !input.focus_handle(cx).is_focused(window)) && input.read(cx).value() != value.as_str() {
                        input.update(cx, |input, cx| input.set_value(value, window, cx));
                    }
                    setting(field.label, Input::new(&input)).into_any_element()
                }
            };
            rows.push(row);
        }
        let kind = node.get("type").and_then(Value::as_str).unwrap_or_default().to_string();
        if let Some(marker) = node.get("listStyleType").and_then(Value::as_str).map(str::to_string) {
            // A list's marker is the whole list's, as in the web panel.
            let numbered = options::NUMBERS.iter().any(|(_, v)| *v == marker);
            let markers = if numbered { options::NUMBERS } else { options::BULLETS };
            let marker_row = pills(markers.iter().enumerate().map(|(i, (label, value))| {
                let (value, id) = (*value, id.clone());
                toggle(label, marker == value, cx.listener(move |this, _, _, cx| {
                    this.edit(cx, |e, d| {
                        e.change_content(d, |content| {
                            for i in options::list_siblings(content, &id) {
                                content[i]["listStyleType"] = serde_json::json!(value);
                            }
                        })
                    });
                }))
                .id(("marker", i))
            }).collect::<Vec<_>>());
            rows.push(setting("Marker", marker_row).into_any_element());
            if numbered {
                let start = self.document.as_ref().and_then(|d| d.value["content"].as_array()).map_or(1, |c| options::list_start(c, &id)).to_string();
                let input = self.option_input("listRestart", "1", false, None, window, cx);
                if (changed_block || !input.focus_handle(cx).is_focused(window)) && input.read(cx).value() != start.as_str() {
                    input.update(cx, |input, cx| input.set_value(start, window, cx));
                }
                rows.push(setting("Start at", Input::new(&input)).into_any_element());
            }
        }
        if kind == "column_group" {
            let current = options::column_layout(&node);
            let layouts = pills(options::COLUMN_LAYOUTS.iter().enumerate().map(|(i, (label, _))| {
                let id = id.clone();
                toggle(label, current == Some(i), cx.listener(move |this, _, _, cx| {
                    this.edit(cx, |e, d| e.change_block(d, &id, |group| options::set_column_layout(group, i, editing::new_id)));
                }))
                .id(("layout", i))
            }).collect::<Vec<_>>());
            rows.push(setting("Layout", layouts).into_any_element());
        }
        if kind == "table" {
            let on = options::table_header(&node);
            let id = id.clone();
            rows.insert(0, pills([toggle("Header row", on, cx.listener(move |this, _, _, cx| {
                this.edit(cx, |e, d| e.change_block(d, &id, |table| options::set_table_header(table, !on)));
            }))
            .id("table-header")])
            .into_any_element());
        }
        if kind == "equation" {
            // Equation numbering is one switch for the whole document, kept where equations are.
            let numbered = self.document.as_ref().and_then(|d| d.value.pointer("/publishing/equationNumbering")).and_then(Value::as_bool) != Some(false);
            rows.insert(0, pills([toggle("Number equations", numbered, cx.listener(move |this, _, _, cx| {
                this.edit(cx, |e, d| {
                    e.set_publishing(d, |p| crate::settings::set_or_remove(p, "equationNumbering", numbered.then_some(Value::Bool(false))))
                });
            }))
            .id("equation-numbering")])
            .into_any_element());
        }
        Some(div().flex().flex_col().gap_3().child(div().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).child(title)).children(rows))
    }
}

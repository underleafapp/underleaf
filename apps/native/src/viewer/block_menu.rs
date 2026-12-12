//! Main's block menu (`block-menu.tsx`, `block-menu-native.ts`): a handle beside the block under
//! the pointer opens it, and so does a right click on the page. Duplicate, Copy link, Turn into,
//! the callout's color and the diagram's theme, Indent, Outdent, Alignment, Move up, Move down
//! and Delete, each one undoable step on the block's top-level node.

use gpui::{Context, Focusable, WeakEntity, Window, div, prelude::*, px};
use gpui_component::menu::{PopupMenu, PopupMenuItem};
use serde_json::{Value, json};

use super::Viewer;
use crate::editing;

/// Main's "Turn into" list: label and target.
const TURN_INTO: [(&str, &str); 10] = [
    ("Text", "p"),
    ("Heading 1", "h1"),
    ("Heading 2", "h2"),
    ("Heading 3", "h3"),
    ("Bulleted list", "ul"),
    ("Numbered list", "ol"),
    ("Quote", "blockquote"),
    ("Callout", "callout"),
    ("Code", "code_block"),
    ("Divider", "hr"),
];

const ALIGN: [(&str, &str); 4] = [("Align left", "left"), ("Align center", "center"), ("Align right", "right"), ("Justify", "justify")];

const CALLOUTS: [(&str, &str); 5] = [("Note", "note"), ("Tip", "tip"), ("Important", "important"), ("Warning", "warning"), ("Caution", "caution")];

const DIAGRAM_THEMES: [(&str, &str); 4] = [("Document", "default"), ("Neutral", "neutral"), ("Forest", "forest"), ("Dark", "dark")];

/// The block under the pointer: its top-level id and where its handle goes (points on a 0-based page).
#[derive(Clone, Debug, PartialEq)]
pub struct Hover {
    pub id: String,
    pub page: usize,
    pub top: f32,
    pub left: f32,
}

/// Gives every node in a copied block a fresh id, so the copy never repeats one.
fn fresh_ids(node: &mut Value) {
    if let Some(object) = node.as_object_mut() {
        if object.contains_key("id") {
            object.insert("id".into(), json!(editing::new_id()));
        }
        if let Some(children) = object.get_mut("children").and_then(Value::as_array_mut) {
            children.iter_mut().for_each(fresh_ids);
        }
    }
}

/// The block's plain text, joined across its text children.
fn plain_text(node: &Value) -> String {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        return text.to_string();
    }
    node.get("children").and_then(Value::as_array).map(|c| c.iter().map(plain_text).collect::<Vec<_>>().join("")).unwrap_or_default()
}

/// The inline children of a text block (or of its first paragraph), to carry into the new kind.
fn inline_children(node: &Value) -> Vec<Value> {
    let children = node.get("children").and_then(Value::as_array).cloned().unwrap_or_default();
    if children.iter().any(|c| c.get("type").and_then(Value::as_str).is_some_and(|t| ["p", "h1", "h2", "h3", "code_line"].contains(&t))) {
        return children.iter().flat_map(|c| c.get("children").and_then(Value::as_array).cloned().unwrap_or_default()).collect();
    }
    if children.is_empty() { vec![json!({ "text": "" })] } else { children }
}

/// The node turned into another kind, keeping its id and text (main's `turnInto`).
pub fn turn_into(node: &Value, kind: &str) -> Value {
    let id = node.get("id").cloned().unwrap_or_else(|| json!(editing::new_id()));
    match kind {
        "ul" | "ol" => json!({
            "id": id, "type": "p", "indent": 1,
            "listStyleType": if kind == "ul" { "disc" } else { "decimal" },
            "children": inline_children(node),
        }),
        "blockquote" => json!({ "id": id, "type": "blockquote", "children": [{ "id": editing::new_id(), "type": "p", "children": inline_children(node) }] }),
        "callout" => json!({ "id": id, "type": "callout", "variant": "note", "children": inline_children(node) }),
        "code_block" => {
            let text = plain_text(node);
            let lines: Vec<Value> = text.split('\n').map(|line| json!({ "id": editing::new_id(), "type": "code_line", "children": [{ "text": line }] })).collect();
            json!({ "id": id, "type": "code_block", "children": lines })
        }
        "hr" => json!({ "id": id, "type": "hr", "children": [{ "text": "" }] }),
        _ => json!({ "id": id, "type": kind, "children": inline_children(node) }),
    }
}

/// Whether "Turn into" applies: text blocks, quotes, callouts and code.
fn can_turn(node: &Value) -> bool {
    matches!(node.get("type").and_then(Value::as_str), Some("p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote" | "callout" | "code_block"))
}

impl Viewer {
    /// Follows the pointer over a page to show the handle of the block under it.
    pub(super) fn track_hover(&mut self, page: usize, position: gpui::Point<gpui::Pixels>, cx: &mut Context<Self>) {
        let hover = self.page_point(page, position).and_then(|(x, y)| {
            let document = self.document.as_ref()?;
            let map = document.map.as_ref()?;
            let block = map
                .blocks
                .iter()
                .filter(|b| b.page == page + 1 && f64::from(y) >= b.top - 6.0 && (b.end_page > b.page || f64::from(y) <= b.bottom + 6.0))
                .filter(|b| editing::top_level(&document.value, &b.id).as_deref() == Some(b.id.as_str()))
                .min_by(|a, b| (a.bottom - a.top).total_cmp(&(b.bottom - b.top)))?;
            // The handle sits in the margin left of the text column (the leftmost line start on the page).
            let left = map
                .blocks
                .iter()
                .filter(|b| b.page == page + 1)
                .filter_map(|b| document.geometry.caret_rect(&b.id, 0).map(|r| r.1 as f32))
                .reduce(f32::min);
            let _ = x;
            Some(Hover { id: block.id.clone(), page, top: block.top as f32, left: left.unwrap_or(72.0) })
        });
        if hover != self.hover {
            self.hover = hover;
            cx.notify();
        }
    }

    /// The handle beside the hovered block, on its page (in pixels at `scale`).
    pub(super) fn block_handle(&self, page: usize, scale: f32, cx: &mut Context<Self>) -> Option<gpui::AnyElement> {
        let hover = self.hover.as_ref().filter(|h| h.page == page)?;
        let id = hover.id.clone();
        let dragged = self.dragged_block(&id);
        let handle = self.handle_element(id.clone(), dragged, cx);
        let add_id = id.clone();
        let add = div()
            .id("block-add")
            .size(px(22.0))
            .rounded(px(6.0))
            .flex()
            .items_center()
            .justify_center()
            .cursor_pointer()
            .hover(|s| s.bg(crate::theme::hover()))
            .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(cx.listener(move |viewer, _, window, cx| viewer.add_block_below(&add_id, window, cx)))
            .tooltip(|window, cx| gpui_component::tooltip::Tooltip::new("Click to add block below").build(window, cx))
            .child(crate::icons::icon("plus", crate::theme::ink_muted()).size(px(16.0)));
        Some(
            div()
                .absolute()
                .left(px((hover.left * scale - 50.0).max(2.0)))
                .top(px(hover.top * scale - 1.0))
                .flex()
                .child(add)
                .child(handle)
                .into_any_element(),
        )
    }

    /// Main's quick add: an empty paragraph below the block, with the caret in it.
    pub(super) fn add_block_below(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let id = id.to_string();
        self.edit(cx, move |editor, document| {
            editor.select_block_whole(&id);
            editor.insert_blocks(document, vec![editing::paragraph()]);
        });
        window.focus(&self.focus, cx);
    }

    fn handle_element(&self, id: String, dragged: super::block_drag::DraggedBlock, cx: &mut Context<Self>) -> gpui::Stateful<gpui::Div> {
        {
            div()
                .id("block-drag")
                .on_drag(dragged, |dragged, _, _, cx| cx.new(|_| super::block_drag::DragPreview(dragged.label.clone())))
                .size(px(22.0))
                .rounded(px(6.0))
                .flex()
                .items_center()
                .justify_center()
                .cursor_grab()
                .hover(|s| s.bg(crate::theme::hover()))
                .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .on_click(cx.listener(move |viewer, event: &gpui::ClickEvent, window, cx| {
                    viewer.open_handle_menu(id.clone(), event.position(), window, cx);
                }))
                .tooltip(|window, cx| gpui_component::tooltip::Tooltip::new("Drag to move, click for options").build(window, cx))
                .child(crate::icons::icon("dots-six-vertical", crate::theme::ink_muted()).size(px(16.0)))
        }
    }

    /// Opens the block menu at the handle (a click, not a drag).
    pub(super) fn open_handle_menu(&mut self, id: String, at: gpui::Point<gpui::Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        // Built after this update: the menu reads the viewer while it builds its rows.
        let this = cx.entity();
        window.defer(cx, move |window, cx| {
            let viewer = this.downgrade();
            let menu = PopupMenu::build(window, cx, move |menu, window, cx| block_menu(menu, viewer, id, window, cx));
            menu.focus_handle(cx).focus(window, cx);
            this.update(cx, |viewer, cx| {
                let dismissed = cx.subscribe_in(&menu, window, |viewer, _, _: &gpui::DismissEvent, _, cx| {
                    viewer.handle_menu = None;
                    cx.notify();
                });
                viewer.handle_menu = Some((menu, at, dismissed));
                cx.notify();
            });
        });
    }

    pub(super) fn handle_menu_layer(&self) -> Option<gpui::AnyElement> {
        let (menu, at, _) = self.handle_menu.as_ref()?;
        Some(
            gpui::deferred(gpui::anchored().position(*at).snap_to_window_with_margin(px(8.0)).child(menu.clone()))
                .with_priority(2)
                .into_any_element(),
        )
    }

    fn top_index(&self, id: &str) -> Option<usize> {
        self.document.as_ref()?.value.get("content")?.as_array()?.iter().position(|b| b.get("id").and_then(Value::as_str) == Some(id))
    }

    pub(super) fn change_top(&mut self, id: &str, cx: &mut Context<Self>, change: impl FnOnce(&mut Vec<Value>, usize)) {
        let Some(index) = self.top_index(id) else { return };
        self.edit(cx, |editor, document| editor.change_content(document, |content| change(content, index)));
    }

    pub(super) fn duplicate_block(&mut self, id: &str, cx: &mut Context<Self>) {
        self.change_top(id, cx, |content, i| {
            let mut copy = content[i].clone();
            fresh_ids(&mut copy);
            content.insert(i + 1, copy);
        });
    }

    pub(super) fn move_block(&mut self, id: &str, down: bool, cx: &mut Context<Self>) {
        self.change_top(id, cx, |content, i| {
            if down && i + 1 < content.len() {
                content.swap(i, i + 1);
            } else if !down && i > 0 {
                content.swap(i, i - 1);
            }
        });
    }

    pub(super) fn delete_block_id(&mut self, id: &str, cx: &mut Context<Self>) {
        self.change_top(id, cx, |content, i| {
            content.remove(i);
            if content.is_empty() {
                content.push(editing::paragraph());
            }
        });
        self.hover = None;
    }

    fn turn_block(&mut self, id: &str, kind: &str, cx: &mut Context<Self>) {
        let kind = kind.to_string();
        self.change_top(id, cx, move |content, i| content[i] = turn_into(&content[i], &kind));
    }

    pub(super) fn set_block_key(&mut self, id: &str, key: &'static str, value: Value, cx: &mut Context<Self>) {
        self.change_top(id, cx, move |content, i| {
            if let Some(object) = content[i].as_object_mut() {
                object.insert(key.into(), value);
            }
        });
    }

    fn indent_block(&mut self, id: &str, delta: i64, cx: &mut Context<Self>) {
        self.change_top(id, cx, move |content, i| {
            let Some(object) = content[i].as_object_mut() else { return };
            let list = object.contains_key("listStyleType");
            let level = object.get("indent").and_then(Value::as_i64).unwrap_or(if list { 1 } else { 0 });
            let next = (level + delta).clamp(if list { 1 } else { 0 }, 8);
            if next == 0 {
                object.remove("indent");
            } else {
                object.insert("indent".into(), json!(next));
            }
        });
    }

    /// Keys: Cmd/Ctrl+D duplicates the caret's block, Alt+Shift+Up/Down moves it.
    pub(super) fn caret_top_block(&self) -> Option<String> {
        let document = self.document.as_ref()?;
        let id = self.editor.block.clone().or_else(|| self.editor.caret_pos().map(|p| p.block))?;
        editing::top_level(&document.value, &id)
    }
}

fn run(viewer: &WeakEntity<Viewer>, cx: &mut gpui::App, f: impl FnOnce(&mut Viewer, &mut Context<Viewer>)) {
    let _ = viewer.update(cx, f);
}

/// The menu's rows, as main lists them.
fn block_menu(menu: PopupMenu, viewer: WeakEntity<Viewer>, id: String, window: &mut Window, cx: &mut Context<PopupMenu>) -> PopupMenu {
    let node = viewer.upgrade().and_then(|v| v.read(cx).document.as_ref().and_then(|d| editing::block(&d.value, &id).cloned())).unwrap_or(Value::Null);
    let kind = node.get("type").and_then(Value::as_str).unwrap_or_default().to_string();
    let item = |label: &'static str, f: fn(&mut Viewer, &str, &mut Context<Viewer>)| {
        let (viewer, id) = (viewer.clone(), id.clone());
        PopupMenuItem::new(label).on_click(move |_, _, cx| run(&viewer, cx, |v, cx| f(v, &id, cx)))
    };
    let mut menu = menu
        .min_w(px(220.0))
        .item(item("Duplicate", |v, id, cx| v.duplicate_block(id, cx)))
        .item(item("Copy link", |_, id, cx| cx.write_to_clipboard(gpui::ClipboardItem::new_string(format!("#block-{id}")))));
    if can_turn(&node) {
        let (v, i) = (viewer.clone(), id.clone());
        menu = menu.separator().submenu("Turn into", window, cx, move |menu, _, _| {
            TURN_INTO.iter().fold(menu, |menu, &(label, target)| {
                let (v, i) = (v.clone(), i.clone());
                menu.item(PopupMenuItem::new(label).on_click(move |_, _, cx| run(&v, cx, |viewer, cx| viewer.turn_block(&i, target, cx))))
            })
        });
    }
    if kind == "callout" {
        let current = node.get("variant").and_then(Value::as_str).unwrap_or("note").to_string();
        let (v, i) = (viewer.clone(), id.clone());
        menu = menu.submenu("Callout color", window, cx, move |menu, _, _| {
            CALLOUTS.iter().fold(menu, |menu, &(label, value)| {
                let (v, i) = (v.clone(), i.clone());
                menu.item(PopupMenuItem::new(label).checked(current == value).on_click(move |_, _, cx| run(&v, cx, |viewer, cx| viewer.set_block_key(&i, "variant", json!(value), cx))))
            })
        });
    }
    if kind == "mermaid" {
        let current = node.get("theme").and_then(Value::as_str).unwrap_or("default").to_string();
        let (v, i) = (viewer.clone(), id.clone());
        menu = menu.submenu("Diagram theme", window, cx, move |menu, _, _| {
            DIAGRAM_THEMES.iter().fold(menu, |menu, &(label, value)| {
                let (v, i) = (v.clone(), i.clone());
                menu.item(PopupMenuItem::new(label).checked(current == value).on_click(move |_, _, cx| run(&v, cx, |viewer, cx| viewer.set_block_key(&i, "theme", json!(value), cx))))
            })
        });
    }
    let (v, i) = (viewer.clone(), id.clone());
    menu = menu
        .separator()
        .item(item("Indent", |v, id, cx| v.indent_block(id, 1, cx)))
        .item(item("Outdent", |v, id, cx| v.indent_block(id, -1, cx)))
        .submenu("Alignment", window, cx, move |menu, _, _| {
            ALIGN.iter().fold(menu, |menu, &(label, value)| {
                let (v, i) = (v.clone(), i.clone());
                menu.item(PopupMenuItem::new(label).on_click(move |_, _, cx| run(&v, cx, |viewer, cx| viewer.set_block_key(&i, "align", json!(value), cx))))
            })
        })
        .separator()
        .item(item("Move up", |v, id, cx| v.move_block(id, false, cx)))
        .item(item("Move down", |v, id, cx| v.move_block(id, true, cx)))
        .separator();
    let (v, i) = (viewer.clone(), id.clone());
    menu.item(PopupMenuItem::new("Delete").danger().on_click(move |_, _, cx| run(&v, cx, |viewer, cx| viewer.delete_block_id(&i, cx))))
}

/// The same menu on a right click over the desk: for the block under the pointer.
pub(super) fn context_menu(menu: PopupMenu, viewer: WeakEntity<Viewer>, window: &mut Window, cx: &mut Context<PopupMenu>) -> PopupMenu {
    let Some(id) = viewer.upgrade().and_then(|v| v.read(cx).hover.as_ref().map(|h| h.id.clone())) else { return menu };
    block_menu(menu, viewer, id, window, cx)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turns_text_into_other_kinds_keeping_its_id() {
        let p = json!({ "id": "a", "type": "p", "children": [{ "text": "one" }] });
        assert_eq!(turn_into(&p, "h2")["type"], "h2");
        assert_eq!(turn_into(&p, "ul")["listStyleType"], "disc");
        let code = turn_into(&p, "code_block");
        assert_eq!(code["id"], "a");
        assert_eq!(code["children"][0]["children"][0]["text"], "one");
        let quote = turn_into(&p, "blockquote");
        assert_eq!(turn_into(&quote, "p")["children"][0]["text"], "one");
    }

    #[test]
    fn copies_get_fresh_ids() {
        let mut node = json!({ "id": "a", "type": "blockquote", "children": [{ "id": "b", "type": "p", "children": [{ "text": "x" }] }] });
        fresh_ids(&mut node);
        assert_ne!(node["id"], "a");
        assert_ne!(node["children"][0]["id"], "b");
    }
}

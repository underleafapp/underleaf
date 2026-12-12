//! The dock: the pill of tools floating at the bottom of the desk, as the
//! shipped editor's `EditorDock` (text style, marks, link, lists, Insert and ⋯).
//! Text tools show only while the caret is in text; the style picker only in
//! top-level text blocks.

use gpui::{Context, SharedString, div, prelude::*, px, rgba};

use super::Viewer;
use crate::editing;

#[derive(Clone, Copy, PartialEq)]
pub enum DockMenu {
    Style,
    Insert,
    More,
}

fn tool(id: impl Into<gpui::ElementId>, label: impl Into<SharedString>, active: bool) -> gpui::Stateful<gpui::Div> {
    div()
        .id(id)
        .h(px(30.0))
        .min_w(px(30.0))
        .px_2()
        .flex()
        .items_center()
        .justify_center()
        .rounded_full()
        .text_sm()
        .when(active, |t| t.bg(rgba(0x2f6f_ec29)).text_color(crate::theme::brand_ink()))
        .when(!active, |t| t.hover(|s| s.bg(crate::theme::hover())))
        .active(|s| s.bg(crate::theme::pressed()))
        .child(label.into())
}

fn divider() -> gpui::Div {
    div().w(px(1.0)).h(px(18.0)).mx_1().bg(crate::theme::line())
}

fn menu_row(id: impl Into<gpui::ElementId>, label: impl Into<SharedString>, active: bool) -> gpui::Stateful<gpui::Div> {
    div()
        .id(id)
        .px_3()
        .py(px(6.0))
        .rounded(px(6.0))
        .text_sm()
        .when(active, |r| r.bg(rgba(0x2f6f_ec1f)))
        .hover(|s| s.bg(crate::theme::hover()))
        .child(label.into())
}

impl Viewer {
    fn toggle_dock_menu(&mut self, menu: DockMenu, cx: &mut Context<Self>) {
        self.dock_menu = if self.dock_menu == Some(menu) { None } else { Some(menu) };
        cx.notify();
    }

    pub(super) fn dock(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        let document = self.document.as_ref()?;
        let in_text = self.editor.caret.is_some();
        let style = self.editor.style(document);
        let style_label = style.as_deref().and_then(|s| editing::STYLES.iter().find(|(k, _)| *k == s)).map_or("Text", |(_, label)| *label);
        let list = self.editor.list(document);
        let mark = |m: &str| self.editor.mark_active(document, m);
        let linked = self.editor.link(document).is_some();
        let in_table = self.editor.caret.as_ref().is_some_and(|c| crate::tables::cell_of(&document.value, &c.block).is_some());

        let mut pill = div()
            .flex()
            .items_center()
            .gap(px(2.0))
            .px_2()
            .py_1()
            .rounded_full()
            .bg(crate::theme::surface())
            .border_1()
            .border_color(crate::theme::line())
            .shadow_lg();
        if in_text {
            if style.is_some() {
                pill = pill
                    .child(tool("dock-style", format!("{style_label} ▾"), self.dock_menu == Some(DockMenu::Style)).on_click(cx.listener(|this, _, _, cx| this.toggle_dock_menu(DockMenu::Style, cx))))
                    .child(divider());
            }
            for (id, label, m) in [("dock-bold", "B", "bold"), ("dock-italic", "I", "italic"), ("dock-underline", "U", "underline")] {
                let item = tool(id, label, mark(m)).on_click(cx.listener(move |this, _, _, cx| this.edit(cx, |e, d| e.toggle_mark(d, m))));
                let item = match m {
                    "bold" => item.font_weight(gpui::FontWeight::BOLD),
                    "italic" => item.italic(),
                    _ => item.underline(),
                };
                pill = pill.child(item);
            }
            pill = pill.child(tool("dock-link", "Link", linked).on_click(cx.listener(|this, _, window, cx| this.toggle_link(window, cx))));
            if style.is_some() {
                pill = pill.child(divider());
                for (kind, label) in [("disc", "•"), ("decimal", "1."), ("todo", "☐")] {
                    pill = pill.child(tool(SharedString::from(format!("dock-{kind}")), label, list.as_deref() == Some(kind)).on_click(cx.listener(move |this, _, _, cx| this.edit(cx, |e, d| e.toggle_list(d, kind)))));
                }
            }
            pill = pill.child(divider());
        }
        pill = pill
            .child(tool("dock-insert", "Insert", self.dock_menu == Some(DockMenu::Insert)).on_click(cx.listener(|this, _, _, cx| this.toggle_dock_menu(DockMenu::Insert, cx))))
            .child(tool("dock-more", "⋯", self.dock_menu == Some(DockMenu::More)).on_click(cx.listener(|this, _, _, cx| this.toggle_dock_menu(DockMenu::More, cx))));

        let menu = self.dock_menu.map(|menu| {
            let panel = div().id("dock-menu").max_h(px(420.0)).overflow_y_scroll().flex().flex_col().gap(px(2.0)).p_1().min_w(px(180.0)).rounded_lg().bg(crate::theme::surface()).border_1().border_color(crate::theme::line()).shadow_lg();
            match menu {
                DockMenu::Style => panel.children(editing::STYLES.iter().map(|(kind, label)| {
                    let kind = *kind;
                    menu_row(SharedString::from(format!("style-{kind}")), *label, style.as_deref() == Some(kind)).on_click(cx.listener(move |this, _, _, cx| {
                        this.dock_menu = None;
                        this.edit(cx, |e, d| e.set_style(d, kind));
                    }))
                })),
                DockMenu::Insert => panel
                    .children(crate::inserts::GROUPS.iter().flat_map(|(group, items)| {
                        let heading = div().px_2().pt_2().pb_1().text_xs().text_color(crate::theme::ink_muted()).child(*group).into_any_element();
                        std::iter::once(heading).chain(items.iter().map(|item| {
                            menu_row(SharedString::from(format!("insert-{}", item.label)), item.label, false)
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    this.dock_menu = None;
                                    this.insert_item(item, cx);
                                }))
                                .into_any_element()
                        }))
                    }).collect::<Vec<_>>())
                    .child(menu_row("insert-image", "Image…", false).on_click(cx.listener(|this, _, window, cx| {
                        this.dock_menu = None;
                        this.insert_image(window, cx);
                    })))
                    .child(menu_row("insert-break", "Page break", false).on_click(cx.listener(|this, _, _, cx| {
                        this.dock_menu = None;
                        this.edit(cx, |e, d| e.page_break(d));
                    }))),
                DockMenu::More => panel
                    .when(in_table, |panel| {
                        use crate::caret::TableEdit as T;
                        panel
                            .children([(T::RowBelow, "Add row below"), (T::ColumnRight, "Add column right"), (T::RemoveRow, "Delete row"), (T::RemoveColumn, "Delete column")].map(|(edit, label)| {
                                menu_row(SharedString::from(format!("table-{label}")), label, false).on_click(cx.listener(move |this, _, _, cx| {
                                    this.dock_menu = None;
                                    this.edit(cx, |e, d| e.table_edit(d, edit));
                                }))
                            }))
                            .child(div().h(px(1.0)).my_1().bg(crate::theme::line()))
                    })
                    .child(menu_row("more-indent", "Indent", false).on_click(cx.listener(|this, _, _, cx| this.edit(cx, |e, d| e.indent(d, 1)))))
                    .child(menu_row("more-outdent", "Outdent", false).on_click(cx.listener(|this, _, _, cx| this.edit(cx, |e, d| e.indent(d, -1)))))
                    .child(menu_row("more-undo", "Undo", false).on_click(cx.listener(|this, _, _, cx| this.edit(cx, |e, d| e.undo(d)))))
                    .child(menu_row("more-redo", "Redo", false).on_click(cx.listener(|this, _, _, cx| this.edit(cx, |e, d| e.redo(d))))),
            }
        });
        Some(
            div()
                .absolute()
                .bottom(px(20.0))
                .left_0()
                .right_0()
                .flex()
                .flex_col()
                .items_center()
                .gap_2()
                .children(menu)
                .child(pill),
        )
    }
}

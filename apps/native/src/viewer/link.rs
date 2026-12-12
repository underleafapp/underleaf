//! Cmd/Ctrl+K: link the selected text, change the address of the link at the
//! caret, or take it off (an empty address).

use gpui::{Context, Window, div, prelude::*, px};
use gpui_component::input::{Input, InputEvent, InputState};

use super::{Viewer, button};

pub struct LinkBar {
    pub open: bool,
    pub input: gpui::Entity<InputState>,
}

impl LinkBar {
    pub fn new(window: &mut Window, cx: &mut Context<Viewer>) -> LinkBar {
        let input = cx.new(|cx| InputState::new(window, cx).placeholder("Paste or type a link"));
        cx.subscribe_in(&input, window, |this, _, event: &InputEvent, window, cx| {
            if let InputEvent::PressEnter { .. } = event {
                this.apply_link(window, cx);
            }
        })
        .detach();
        LinkBar { open: false, input }
    }
}

impl Viewer {
    pub(super) fn toggle_link(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.link.open {
            self.close_link(window, cx);
            return;
        }
        let Some(document) = &self.document else { return };
        let has_text = self.editor.selection_in_block(document).is_some_and(|(r, _)| !r.is_empty());
        let current = self.editor.link(document).map(|(url, _)| url);
        if !has_text && current.is_none() {
            self.save_status = "Select some text to link".into();
            cx.notify();
            return;
        }
        let value = current.unwrap_or_default();
        self.link.open = true;
        self.link.input.update(cx, |input, cx| {
            input.set_value(value, window, cx);
            input.focus(window, cx);
        });
        cx.notify();
    }

    fn apply_link(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let url = self.link.input.read(cx).value().trim().to_string();
        let url = (!url.is_empty()).then(|| with_scheme(&url));
        self.edit(cx, |editor, document| {
            editor.set_link(document, url.as_deref());
        });
        self.close_link(window, cx);
    }

    fn close_link(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.link.open = false;
        window.focus(&self.focus, cx);
        cx.notify();
    }

    pub(super) fn link_bar(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        if !self.link.open {
            return None;
        }
        Some(
            div()
                .flex()
                .items_center()
                .gap_2()
                .px_3()
                .py_2()
                .border_b_1()
                .border_color(crate::theme::line())
                .child(div().text_xs().text_color(crate::theme::ink_muted()).child("Link"))
                .child(div().w(px(360.0)).child(Input::new(&self.link.input)))
                .child(button("Apply", cx.listener(|this, _, window, cx| this.apply_link(window, cx))))
                .child(button("Remove", cx.listener(|this, _, window, cx| {
                    this.edit(cx, |editor, document| {
                        editor.set_link(document, None);
                    });
                    this.close_link(window, cx);
                })))
                .child(button("Cancel", cx.listener(|this, _, window, cx| this.close_link(window, cx)))),
        )
    }
}

/// "underleaf.xyz" becomes "https://underleaf.xyz"; addresses with a scheme (and mail) stay as typed.
fn with_scheme(url: &str) -> String {
    if url.contains("://") || url.starts_with("mailto:") || url.starts_with('#') {
        url.to_string()
    } else if url.contains('@') && !url.contains('/') {
        format!("mailto:{url}")
    } else {
        format!("https://{url}")
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn adds_a_scheme_when_missing() {
        assert_eq!(super::with_scheme("underleaf.xyz"), "https://underleaf.xyz");
        assert_eq!(super::with_scheme("http://a.b"), "http://a.b");
        assert_eq!(super::with_scheme("me@example.com"), "mailto:me@example.com");
    }
}

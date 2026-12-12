//! The command palette (Cmd/Ctrl+Shift+P, View > Command Palette): every
//! command by name, typed to filter, Enter or a click to run it.

use gpui::{Action, Context, Window, div, px, rgba};
use gpui_component::input::{Input, InputEvent, InputState};

use super::*;

/// A command: its name, words it is also found by, and what it does.
struct Command {
    label: &'static str,
    keywords: &'static str,
    action: fn() -> Box<dyn Action>,
    /// Only while a document is open.
    document: bool,
}

const fn command(label: &'static str, keywords: &'static str, action: fn() -> Box<dyn Action>, document: bool) -> Command {
    Command { label, keywords, action, document }
}

const COMMANDS: &[Command] = &[
    command("New document", "create blank", || Box::new(NewDocument), false),
    command("Open…", "file", || Box::new(OpenFile), false),
    command("Go home", "library documents close", || Box::new(GoHome), true),
    command("Export PDF…", "print save download", || Box::new(ExportPdf), true),
    command("Find", "search", || Box::new(Find), true),
    command("Take the tour", "onboarding help chipi learn", || Box::new(TakeTour), true),
    command("Find by meaning", "search ai semantic topic", || Box::new(FindByMeaning), true),
    command("Insert link", "url address", || Box::new(InsertLink), true),
    command("Page break", "new page", || Box::new(PageBreak), true),
    command("Bold", "strong format", || Box::new(ToggleBold), true),
    command("Italic", "emphasis format", || Box::new(ToggleItalic), true),
    command("Underline", "format", || Box::new(ToggleUnderline), true),
    command("Undo", "", || Box::new(Undo), true),
    command("Redo", "", || Box::new(Redo), true),
    command("Select all", "", || Box::new(SelectAll), true),
    command("Zoom in", "bigger", || Box::new(ZoomIn), true),
    command("Zoom out", "smaller", || Box::new(ZoomOut), true),
    command("Actual size", "zoom reset 100", || Box::new(ZoomReset), true),
    command("Show or hide the outline", "headings contents", || Box::new(ToggleOutline), true),
    command("Show or hide the side panel", "sidebar agent settings", || Box::new(ToggleSidebar), true),
];

/// Commands whose name or keywords hold every typed word, names that start with the query first.
fn matches(query: &str, document: bool) -> Vec<&'static Command> {
    let query = query.trim().to_lowercase();
    let words: Vec<&str> = query.split_whitespace().collect();
    let mut found: Vec<&Command> = COMMANDS
        .iter()
        .filter(|c| document || !c.document)
        .filter(|c| {
            let haystack = format!("{} {}", c.label, c.keywords).to_lowercase();
            words.iter().all(|w| haystack.contains(w))
        })
        .collect();
    found.sort_by_key(|c| !c.label.to_lowercase().starts_with(&query));
    found
}

pub struct Palette {
    pub open: bool,
    pub input: gpui::Entity<InputState>,
    pub selected: usize,
}

impl Palette {
    pub fn new(window: &mut Window, cx: &mut Context<Viewer>) -> Palette {
        let input = cx.new(|cx| InputState::new(window, cx).placeholder("Type a command"));
        cx.subscribe_in(&input, window, |this, _, event: &InputEvent, window, cx| match event {
            InputEvent::PressEnter { .. } => this.run_command(this.palette.selected, window, cx),
            InputEvent::Change => {
                this.palette.selected = 0;
                cx.notify();
            }
            InputEvent::Blur => this.close_palette(window, cx),
            _ => {}
        })
        .detach();
        Palette { open: false, input, selected: 0 }
    }
}

impl Viewer {
    pub(super) fn toggle_palette(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.palette.open {
            self.close_palette(window, cx);
            return;
        }
        self.palette.open = true;
        self.palette.selected = 0;
        self.palette.input.update(cx, |input, cx| {
            input.set_value("", window, cx);
            input.focus(window, cx);
        });
        cx.notify();
    }

    pub(super) fn close_palette(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.palette.open {
            return;
        }
        self.palette.open = false;
        window.focus(&self.focus, cx);
        cx.notify();
    }

    /// Up and Down while the palette is open move its highlight. False when it is closed.
    pub(super) fn palette_step(&mut self, down: bool, cx: &mut Context<Self>) -> bool {
        if !self.palette.open {
            return false;
        }
        let count = matches(&self.palette.input.read(cx).value(), self.document.is_some()).len();
        if count > 0 {
            self.palette.selected = if down { (self.palette.selected + 1) % count } else { (self.palette.selected + count - 1) % count };
        }
        cx.notify();
        true
    }

    fn run_command(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) {
        let found = matches(&self.palette.input.read(cx).value(), self.document.is_some());
        let Some(command) = found.get(index) else { return };
        let action = (command.action)();
        self.close_palette(window, cx);
        window.dispatch_action(action, cx);
    }

    pub(super) fn palette_view(&self, cx: &mut Context<Self>) -> Option<impl IntoElement + use<>> {
        if !self.palette.open {
            return None;
        }
        let found = matches(&self.palette.input.read(cx).value(), self.document.is_some());
        let selected = self.palette.selected.min(found.len().saturating_sub(1));
        let rows = found.into_iter().enumerate().map(|(i, command)| {
            div()
                .id(("command", i))
                .h(px(32.0))
                .px_3()
                .flex()
                .items_center()
                .rounded(px(6.0))
                .text_sm()
                .when(i == selected, |row| row.bg(rgba(0x2f6f_ec1f)))
                .hover(|row| row.bg(crate::theme::hover()))
                .child(command.label)
                .on_click(cx.listener(move |this, _, window, cx| this.run_command(i, window, cx)))
        });
        Some(
            div().absolute().top(px(TOOLBAR_HEIGHT + 8.0)).left_0().right_0().flex().justify_center().child(
                div()
                    .id("palette-list")
                    .w(px(480.0))
                    .max_h(px(420.0))
                    .p_2()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .rounded_xl()
                    .bg(crate::theme::surface())
                    .border_1()
                    .border_color(crate::theme::line())
                    .shadow_lg()
                    .overflow_hidden()
                    .occlude()
                    .child(Input::new(&self.palette.input))
                    .child(div().id("palette-rows").flex_1().min_h_0().flex().flex_col().overflow_y_scroll().children(rows)),
            ),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::matches;

    #[test]
    fn finds_commands_by_name_and_keyword() {
        assert_eq!(matches("pdf", true)[0].label, "Export PDF…");
        assert_eq!(matches("zoom", true).len(), 3);
        assert!(matches("", false).iter().all(|c| !c.document));
        assert_eq!(matches("new", true)[0].label, "New document");
    }
}

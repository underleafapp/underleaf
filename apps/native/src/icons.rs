//! Phosphor icons (regular weight, MIT, `assets/icons/LICENSE`), the set the web editor uses.
//! They ship inside the binary and are drawn with GPUI's `svg()` in the text color.

use std::borrow::Cow;

use gpui::{AnyView, App, Hsla, IntoElement, SharedString, Styled, Svg, Window, div, prelude::*, px, svg};

/// The app's assets: the icons, by `icons/<name>.svg`.
pub struct Assets;

fn bytes(name: &str) -> Option<&'static [u8]> {
    Some(match name {
        "arrow-clockwise" => include_bytes!("../assets/icons/arrow-clockwise.svg"),
        "arrow-counter-clockwise" => include_bytes!("../assets/icons/arrow-counter-clockwise.svg"),
        "arrow-down" => include_bytes!("../assets/icons/arrow-down.svg"),
        "arrow-right" => include_bytes!("../assets/icons/arrow-right.svg"),
        "arrow-square-out" => include_bytes!("../assets/icons/arrow-square-out.svg"),
        "arrow-up" => include_bytes!("../assets/icons/arrow-up.svg"),
        "book-open" => include_bytes!("../assets/icons/book-open.svg"),
        "bookmark" => include_bytes!("../assets/icons/bookmark.svg"),
        "brackets-curly" => include_bytes!("../assets/icons/brackets-curly.svg"),
        "caret-down" => include_bytes!("../assets/icons/caret-down.svg"),
        "caret-left" => include_bytes!("../assets/icons/caret-left.svg"),
        "caret-right" => include_bytes!("../assets/icons/caret-right.svg"),
        "caret-up" => include_bytes!("../assets/icons/caret-up.svg"),
        "chart-bar" => include_bytes!("../assets/icons/chart-bar.svg"),
        "check" => include_bytes!("../assets/icons/check.svg"),
        "check-circle" => include_bytes!("../assets/icons/check-circle.svg"),
        "check-square" => include_bytes!("../assets/icons/check-square.svg"),
        "clock" => include_bytes!("../assets/icons/clock.svg"),
        "clock-counter-clockwise" => include_bytes!("../assets/icons/clock-counter-clockwise.svg"),
        "code" => include_bytes!("../assets/icons/code.svg"),
        "columns" => include_bytes!("../assets/icons/columns.svg"),
        "copy" => include_bytes!("../assets/icons/copy.svg"),
        "dots-six-vertical" => include_bytes!("../assets/icons/dots-six-vertical.svg"),
        "dots-three" => include_bytes!("../assets/icons/dots-three.svg"),
        "download-simple" => include_bytes!("../assets/icons/download-simple.svg"),
        "envelope-simple" => include_bytes!("../assets/icons/envelope-simple.svg"),
        "exam" => include_bytes!("../assets/icons/exam.svg"),
        "file-code" => include_bytes!("../assets/icons/file-code.svg"),
        "file-plus" => include_bytes!("../assets/icons/file-plus.svg"),
        "file-text" => include_bytes!("../assets/icons/file-text.svg"),
        "folder-open" => include_bytes!("../assets/icons/folder-open.svg"),
        "function" => include_bytes!("../assets/icons/function.svg"),
        "gear-six" => include_bytes!("../assets/icons/gear-six.svg"),
        "git-fork" => include_bytes!("../assets/icons/git-fork.svg"),
        "graduation-cap" => include_bytes!("../assets/icons/graduation-cap.svg"),
        "highlighter" => include_bytes!("../assets/icons/highlighter.svg"),
        "house" => include_bytes!("../assets/icons/house.svg"),
        "image" => include_bytes!("../assets/icons/image.svg"),
        "info" => include_bytes!("../assets/icons/info.svg"),
        "lifebuoy" => include_bytes!("../assets/icons/lifebuoy.svg"),
        "lightbulb" => include_bytes!("../assets/icons/lightbulb.svg"),
        "lightning" => include_bytes!("../assets/icons/lightning.svg"),
        "lightning-fill" => include_bytes!("../assets/icons/lightning-fill.svg"),
        "link-simple" => include_bytes!("../assets/icons/link-simple.svg"),
        "list" => include_bytes!("../assets/icons/list.svg"),
        "list-bullets" => include_bytes!("../assets/icons/list-bullets.svg"),
        "list-checks" => include_bytes!("../assets/icons/list-checks.svg"),
        "list-dashes" => include_bytes!("../assets/icons/list-dashes.svg"),
        "list-magnifying-glass" => include_bytes!("../assets/icons/list-magnifying-glass.svg"),
        "list-numbers" => include_bytes!("../assets/icons/list-numbers.svg"),
        "magnifying-glass" => include_bytes!("../assets/icons/magnifying-glass.svg"),
        "minus" => include_bytes!("../assets/icons/minus.svg"),
        "note-pencil" => include_bytes!("../assets/icons/note-pencil.svg"),
        "paragraph" => include_bytes!("../assets/icons/paragraph.svg"),
        "path" => include_bytes!("../assets/icons/path.svg"),
        "pen-nib" => include_bytes!("../assets/icons/pen-nib.svg"),
        "pencil-simple" => include_bytes!("../assets/icons/pencil-simple.svg"),
        "plus" => include_bytes!("../assets/icons/plus.svg"),
        "quotes" => include_bytes!("../assets/icons/quotes.svg"),
        "radical" => include_bytes!("../assets/icons/radical.svg"),
        "read-cv-logo" => include_bytes!("../assets/icons/read-cv-logo.svg"),
        "receipt" => include_bytes!("../assets/icons/receipt.svg"),
        "robot" => include_bytes!("../assets/icons/robot.svg"),
        "scissors" => include_bytes!("../assets/icons/scissors.svg"),
        "shield-check" => include_bytes!("../assets/icons/shield-check.svg"),
        "sidebar-simple" => include_bytes!("../assets/icons/sidebar-simple.svg"),
        "sigma" => include_bytes!("../assets/icons/sigma.svg"),
        "signature" => include_bytes!("../assets/icons/signature.svg"),
        "sparkle" => include_bytes!("../assets/icons/sparkle.svg"),
        "squares-four" => include_bytes!("../assets/icons/squares-four.svg"),
        "stop" => include_bytes!("../assets/icons/stop.svg"),
        "table" => include_bytes!("../assets/icons/table.svg"),
        "terminal-window" => include_bytes!("../assets/icons/terminal-window.svg"),
        "text-aa" => include_bytes!("../assets/icons/text-aa.svg"),
        "text-align-center" => include_bytes!("../assets/icons/text-align-center.svg"),
        "text-align-justify" => include_bytes!("../assets/icons/text-align-justify.svg"),
        "text-align-left" => include_bytes!("../assets/icons/text-align-left.svg"),
        "text-align-right" => include_bytes!("../assets/icons/text-align-right.svg"),
        "text-b" => include_bytes!("../assets/icons/text-b.svg"),
        "text-h-one" => include_bytes!("../assets/icons/text-h-one.svg"),
        "text-h-three" => include_bytes!("../assets/icons/text-h-three.svg"),
        "text-h-two" => include_bytes!("../assets/icons/text-h-two.svg"),
        "text-indent" => include_bytes!("../assets/icons/text-indent.svg"),
        "text-italic" => include_bytes!("../assets/icons/text-italic.svg"),
        "text-outdent" => include_bytes!("../assets/icons/text-outdent.svg"),
        "text-strikethrough" => include_bytes!("../assets/icons/text-strikethrough.svg"),
        "text-subscript" => include_bytes!("../assets/icons/text-subscript.svg"),
        "text-superscript" => include_bytes!("../assets/icons/text-superscript.svg"),
        "text-underline" => include_bytes!("../assets/icons/text-underline.svg"),
        "trash" => include_bytes!("../assets/icons/trash.svg"),
        "tray-arrow-down" => include_bytes!("../assets/icons/tray-arrow-down.svg"),
        "trend-up" => include_bytes!("../assets/icons/trend-up.svg"),
        "x" => include_bytes!("../assets/icons/x.svg"),
        _ => return None,
    })
}

impl gpui::AssetSource for Assets {
    fn load(&self, path: &str) -> anyhow::Result<Option<Cow<'static, [u8]>>> {
        Ok(path.strip_prefix("icons/").and_then(|p| p.strip_suffix(".svg")).and_then(bytes).map(Cow::Borrowed))
    }

    fn list(&self, path: &str) -> anyhow::Result<Vec<SharedString>> {
        let _ = path;
        Ok(Vec::new())
    }
}

/// Icon `name` at 16 px in `color`.
pub fn icon(name: &'static str, color: impl Into<Hsla>) -> Svg {
    debug_assert!(bytes(name).is_some(), "no icon {name}");
    svg().path(SharedString::new_static(name_path(name))).size(px(16.0)).flex_shrink_0().text_color(color)
}

fn name_path(name: &'static str) -> &'static str {
    // Paths are built once per name and kept, as GPUI caches icons by path.
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};
    static PATHS: OnceLock<Mutex<HashMap<&'static str, &'static str>>> = OnceLock::new();
    let mut paths = PATHS.get_or_init(Default::default).lock().unwrap();
    paths.entry(name).or_insert_with(|| Box::leak(format!("icons/{name}.svg").into_boxed_str()))
}

/// A small label shown on hover.
pub struct Tip(pub SharedString);

impl gpui::Render for Tip {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        div()
            .px_2()
            .py_1()
            .rounded_md()
            .text_xs()
            .bg(crate::theme::surface_raised())
            .text_color(crate::theme::ink())
            .border_1()
            .border_color(crate::theme::line())
            .shadow_md()
            .child(self.0.clone())
    }
}

/// A tooltip builder for `.tooltip(...)`.
pub fn tip(text: &'static str) -> impl Fn(&mut Window, &mut App) -> AnyView + 'static {
    move |_, cx| cx.new(|_| Tip(text.into())).into()
}

/// A tooltip with text made at run time.
pub fn tip_owned(text: impl Into<SharedString>) -> impl Fn(&mut Window, &mut App) -> AnyView + 'static {
    let text: SharedString = text.into();
    move |_, cx| cx.new(|_| Tip(text.clone())).into()
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_icon_is_an_svg() {
        for name in ["arrow-clockwise", "arrow-counter-clockwise", "arrow-down", "arrow-right", "arrow-square-out", "arrow-up", "book-open", "bookmark", "brackets-curly", "caret-down", "caret-left", "caret-right", "caret-up", "chart-bar", "check", "check-circle", "check-square", "clock", "clock-counter-clockwise", "code", "columns", "copy", "dots-six-vertical", "dots-three", "download-simple", "envelope-simple", "exam", "file-code", "file-plus", "file-text", "folder-open", "function", "gear-six", "git-fork", "graduation-cap", "highlighter", "house", "image", "info", "lifebuoy", "lightbulb", "lightning", "lightning-fill", "link-simple", "list", "list-bullets", "list-checks", "list-dashes", "list-magnifying-glass", "list-numbers", "magnifying-glass", "minus", "note-pencil", "paragraph", "path", "pen-nib", "pencil-simple", "plus", "quotes", "radical", "read-cv-logo", "receipt", "robot", "scissors", "shield-check", "sidebar-simple", "sigma", "signature", "sparkle", "squares-four", "stop", "table", "terminal-window", "text-aa", "text-align-center", "text-align-justify", "text-align-left", "text-align-right", "text-b", "text-h-one", "text-h-three", "text-h-two", "text-indent", "text-italic", "text-outdent", "text-strikethrough", "text-subscript", "text-superscript", "text-underline", "trash", "tray-arrow-down", "trend-up", "x"] {
            let svg = std::str::from_utf8(super::bytes(name).unwrap()).unwrap();
            assert!(svg.starts_with("<svg") && svg.contains("currentColor"), "{name}");
        }
    }
}

//! The app's colors, light or dark with the system (pages stay paper white,
//! as they print). The values follow the web app's tokens in src/index.css.

use std::sync::atomic::{AtomicBool, Ordering};

use gpui::{Rgba, rgb, rgba};

static DARK: AtomicBool = AtomicBool::new(false);

pub fn set_dark(dark: bool) -> bool {
    DARK.swap(dark, Ordering::Relaxed) != dark
}

pub fn dark() -> bool {
    DARK.load(Ordering::Relaxed)
}

fn pick(light: u32, dark: u32) -> Rgba {
    rgb(if self::dark() { dark } else { light })
}

fn pick_a(light: u32, dark: u32) -> Rgba {
    rgba(if self::dark() { dark } else { light })
}

/// Main's tokens (`src/index.css`, oklch converted to sRGB): body text is `--foreground`.
pub fn ink() -> Rgba {
    pick(0x161616, 0xeeeeee)
}
/// Secondary text: labels, quiet buttons.
pub fn ink_soft() -> Rgba {
    pick(0x454545, 0xc4c4c4)
}
/// Hints, counts, captions.
pub fn ink_muted() -> Rgba {
    pick(0x636363, 0x989898)
}
/// Hairlines and borders.
pub fn line() -> Rgba {
    pick_a(0x0000_0012, 0xffff_ff14)
}
pub fn line_strong() -> Rgba {
    pick_a(0x0000_001f, 0xffff_ff21)
}
/// A row or button under the pointer.
pub fn hover() -> Rgba {
    pick_a(0x0000_000b, 0xffff_ff0f)
}
pub fn pressed() -> Rgba {
    pick_a(0x0000_0014, 0xffff_ff1a)
}
/// Menus, cards and the dock.
pub fn surface() -> Rgba {
    pick(0xffffff, 0x1f1f1f)
}
/// The welcome card.
pub fn surface_raised() -> Rgba {
    pick(0xffffff, 0x222222)
}
/// Text on a selected pill.
pub fn brand_ink() -> Rgba {
    pick(0x1f4fb8, 0x9dbcff)
}
/// The accent: primary buttons, switches that are on.
pub fn brand() -> Rgba {
    pick(0x2f6fec, 0x4a82f0)
}
/// The chosen segment of a segmented control (side panel tabs).
pub fn segment() -> Rgba {
    pick(0xffffff, 0x2e2e2e)
}

/// The title face, as the web app's `font-title`: names and headings in the app's own UI.
pub const TITLE_FONT: &str = "Source Serif 4";

/// Loads the fonts the app's UI draws with (the system fonts cover the rest).
pub fn load_fonts(cx: &mut gpui::App) {
    let fonts = vec![std::borrow::Cow::Borrowed(&include_bytes!("../../../public/fonts/catalog/source-serif-4/regular.ttf")[..])];
    if let Err(error) = cx.text_system().add_fonts(fonts) {
        eprintln!("underleaf: could not load the title font: {error}");
    }
}

/// The desk the pages lie on, and the top bar above it (one color, so they read as one surface).
pub fn desk() -> Rgba {
    pick(0xf6f6f6, 0x151515)
}

/// The desk, the header and the side panel in the editor.
pub fn desk_fill() -> Rgba {
    desk()
}

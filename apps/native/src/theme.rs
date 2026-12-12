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

/// Body text.
pub fn ink() -> Rgba {
    pick(0x1f1f1f, 0xe8e8e6)
}
/// Secondary text: labels, quiet buttons.
pub fn ink_soft() -> Rgba {
    pick(0x5c5c5c, 0xb4b4b0)
}
/// Hints, counts, captions.
pub fn ink_muted() -> Rgba {
    pick(0x6b6b6b, 0x9a9a96)
}
/// Hairlines and borders.
pub fn line() -> Rgba {
    pick_a(0x0000_0014, 0xffff_ff1a)
}
pub fn line_strong() -> Rgba {
    pick(0xd4d4d4, 0x4a4a48)
}
/// A row or button under the pointer.
pub fn hover() -> Rgba {
    pick_a(0x0000_000d, 0xffff_ff12)
}
pub fn pressed() -> Rgba {
    pick_a(0x0000_001f, 0xffff_ff24)
}
/// Menus, cards and the dock.
pub fn surface() -> Rgba {
    pick(0xffffff, 0x2a2a29)
}
/// The welcome card.
pub fn surface_raised() -> Rgba {
    pick(0xfbfbfa, 0x252524)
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
    pick(0xffffff, 0x45454a)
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
    pick(0xdededc, 0x2b2b2a)
}

/// The desk, the header and the side panel in the editor: clear over the window's material
/// when the person chose Translucent (as main leaves `.bg-desk` clear), the desk color otherwise.
pub fn desk_fill() -> Rgba {
    if crate::prefs::translucent() { rgba(0) } else { desk() }
}

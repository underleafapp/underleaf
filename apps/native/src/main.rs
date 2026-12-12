//! Underleaf drawn natively with GPUI. Phase 1 of the GPUI plan: open a
//! document, lay it out with the same Typst engine that writes the PDF, and
//! show its pages on a desk with scrolling and zoom. Editing comes in phase 2.
//!
//! `underleaf-native path/to/document.underleaf`

mod agent;
mod autoformat;
mod input_log;
mod agent_setup;
mod approvals;
mod chats;
mod block_options;
mod caret;
mod chipi;
mod document;
mod editing;
mod geometry;
mod home;
mod icons;
mod inserts;
mod meaning;
mod layout;
mod menus;
mod pages;
mod prefs;
mod settings;
mod settings_window;
mod stats;
#[cfg(feature = "shots")]
mod shots;
#[cfg(feature = "shots")]
mod flow;
mod tables;
mod theme;
mod tour;
mod turn;
mod update;
mod viewer;
mod windows;

use std::path::PathBuf;

use gpui::{App, KeyBinding};

fn snapshot(input: &std::path::Path, output: &std::path::Path) -> anyhow::Result<()> {
    let started = std::time::Instant::now();
    let document = document::Document::open(input)?;
    let page = document.pages.first().ok_or_else(|| anyhow::anyhow!("the document has no pages"))?;
    let image = pages::rasterize(page, pages::Density::new(2.0 * 96.0 / 72.0));
    let size = image.size(0);
    let mut rgba = image.as_bytes(0).ok_or_else(|| anyhow::anyhow!("no image"))?.to_vec();
    for pixel in rgba.chunks_exact_mut(4) {
        pixel.swap(0, 2);
    }
    let buffer = image::RgbaImage::from_raw(size.width.0 as u32, size.height.0 as u32, rgba).ok_or_else(|| anyhow::anyhow!("bad size"))?;
    buffer.save(output)?;
    println!("{} pages, laid out in {:.0} ms, first page {}x{} in {:.0} ms total", document.pages.len(), document.layout_ms, size.width.0, size.height.0, started.elapsed().as_secs_f64() * 1e3);
    Ok(())
}

fn main() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("warn")).init();
    let args: Vec<std::ffi::OsString> = std::env::args_os().skip(1).collect();
    // `--snapshot <document> <out.png>`: lay out and rasterize the first page the
    // way the window does, without opening one (CI and headless checks).
    if args.first().is_some_and(|a| a == "--snapshot") {
        let (Some(input), Some(output)) = (args.get(1), args.get(2)) else {
            eprintln!("usage: underleaf-native --snapshot <document> <out.png>");
            std::process::exit(2);
        };
        match snapshot(input.as_ref(), output.as_ref()) {
            Ok(()) => return,
            Err(e) => {
                eprintln!("error: {e:#}");
                std::process::exit(1);
            }
        }
    }
    #[cfg(feature = "shots")]
    if args.first().is_some_and(|a| a == "--flow") {
        if let Err(e) = flow::run(args.get(1).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("flow"))) {
            eprintln!("error: {e:#}");
            std::process::exit(1);
        }
        return;
    }
    #[cfg(feature = "shots")]
    if args.first().is_some_and(|a| a == "--shots") {
        let out = args.get(1).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("shots"));
        if let Err(e) = shots::run(out, args.get(2).map(PathBuf::from), (1180.0, 860.0)) {
            eprintln!("error: {e:#}");
            std::process::exit(1);
        }
        return;
    }
    let path = args.first().map(PathBuf::from);
    let app = gpui_platform::application().with_assets(icons::Assets).with_quit_mode(gpui::QuitMode::Explicit);
    app.on_reopen(windows::reopen);
    app.run(move |cx: &mut App| {
        gpui_component::init(cx);
        theme::load_fonts(cx);
        bind_keys(cx);
        menus::install(cx);
        windows::install(cx);
        match path.clone() {
            Some(path) => windows::open_editor(cx, path),
            None => windows::show_launcher(cx),
        }
        cx.activate(true);
    });
}

/// The editor's keys (shared with the screenshot run, so its typing goes through them too).
pub fn bind_keys(cx: &mut App) {
    cx.bind_keys([
        KeyBinding::new("cmd-=", viewer::ZoomIn, None),
        KeyBinding::new("cmd-+", viewer::ZoomIn, None),
        KeyBinding::new("cmd--", viewer::ZoomOut, None),
        KeyBinding::new("ctrl-=", viewer::ZoomIn, None),
        KeyBinding::new("ctrl-+", viewer::ZoomIn, None),
        KeyBinding::new("ctrl--", viewer::ZoomOut, None),
        KeyBinding::new("cmd-\\", viewer::ToggleSidebar, None),
        KeyBinding::new("ctrl-\\", viewer::ToggleSidebar, None),
        KeyBinding::new("cmd-q", viewer::Quit, None),
        KeyBinding::new("backspace", viewer::Backspace, Some("Viewer")),
        KeyBinding::new("delete", viewer::Delete, Some("Viewer")),
        KeyBinding::new("left", viewer::Left, Some("Viewer")),
        KeyBinding::new("right", viewer::Right, Some("Viewer")),
        KeyBinding::new("up", viewer::Up, Some("Viewer")),
        KeyBinding::new("down", viewer::Down, Some("Viewer")),
        KeyBinding::new("cmd-z", viewer::Undo, Some("Viewer")),
        KeyBinding::new("cmd-shift-z", viewer::Redo, Some("Viewer")),
        KeyBinding::new("ctrl-z", viewer::Undo, Some("Viewer")),
        KeyBinding::new("ctrl-y", viewer::Redo, Some("Viewer")),
        KeyBinding::new("ctrl-shift-z", viewer::Redo, Some("Viewer")),
        KeyBinding::new("ctrl-q", viewer::Quit, None),
        KeyBinding::new("shift-left", viewer::SelectLeft, Some("Viewer")),
        KeyBinding::new("shift-right", viewer::SelectRight, Some("Viewer")),
        KeyBinding::new("shift-up", viewer::SelectUp, Some("Viewer")),
        KeyBinding::new("shift-down", viewer::SelectDown, Some("Viewer")),
        KeyBinding::new("home", viewer::LineStart, Some("Viewer")),
        KeyBinding::new("end", viewer::LineEnd, Some("Viewer")),
        KeyBinding::new("shift-home", viewer::SelectLineStart, Some("Viewer")),
        KeyBinding::new("shift-end", viewer::SelectLineEnd, Some("Viewer")),
        KeyBinding::new("enter", viewer::Newline, Some("Viewer")),
        KeyBinding::new("shift-enter", viewer::SoftBreak, Some("Viewer")),
        KeyBinding::new("tab", viewer::Indent, Some("Viewer")),
        KeyBinding::new("shift-tab", viewer::Outdent, Some("Viewer")),
    ]);
    // The platform's own modifier for the clipboard and select all.
    if cfg!(target_os = "macos") {
        cx.bind_keys([
            KeyBinding::new("cmd-o", viewer::OpenFile, None),
            KeyBinding::new("cmd-f", viewer::Find, None),
            KeyBinding::new("cmd-g", viewer::FindNext, None),
            KeyBinding::new("cmd-shift-g", viewer::FindPrevious, None),
            KeyBinding::new("cmd-shift-e", viewer::ExportPdf, None),
            KeyBinding::new("cmd-shift-o", viewer::ToggleOutline, None),
            KeyBinding::new("cmd-b", viewer::ToggleBold, Some("Viewer")),
            KeyBinding::new("cmd-i", viewer::ToggleItalic, Some("Viewer")),
            KeyBinding::new("cmd-u", viewer::ToggleUnderline, Some("Viewer")),
            KeyBinding::new("cmd-a", viewer::SelectAll, Some("Viewer")),
            KeyBinding::new("cmd-c", viewer::Copy, Some("Viewer")),
            KeyBinding::new("cmd-x", viewer::Cut, Some("Viewer")),
            KeyBinding::new("cmd-v", viewer::Paste, Some("Viewer")),
        ]);
    } else {
        cx.bind_keys([
            KeyBinding::new("ctrl-o", viewer::OpenFile, None),
            KeyBinding::new("ctrl-f", viewer::Find, None),
            KeyBinding::new("f3", viewer::FindNext, None),
            KeyBinding::new("shift-f3", viewer::FindPrevious, None),
            KeyBinding::new("ctrl-shift-e", viewer::ExportPdf, None),
            KeyBinding::new("ctrl-shift-o", viewer::ToggleOutline, None),
            KeyBinding::new("ctrl-b", viewer::ToggleBold, Some("Viewer")),
            KeyBinding::new("ctrl-i", viewer::ToggleItalic, Some("Viewer")),
            KeyBinding::new("ctrl-u", viewer::ToggleUnderline, Some("Viewer")),
            KeyBinding::new("ctrl-left", viewer::WordLeft, Some("Viewer")),
            KeyBinding::new("ctrl-right", viewer::WordRight, Some("Viewer")),
            KeyBinding::new("ctrl-shift-left", viewer::SelectWordLeft, Some("Viewer")),
            KeyBinding::new("ctrl-shift-right", viewer::SelectWordRight, Some("Viewer")),
            KeyBinding::new("ctrl-a", viewer::SelectAll, Some("Viewer")),
            KeyBinding::new("ctrl-c", viewer::Copy, Some("Viewer")),
            KeyBinding::new("ctrl-x", viewer::Cut, Some("Viewer")),
            KeyBinding::new("ctrl-v", viewer::Paste, Some("Viewer")),
        ]);
    }
    if cfg!(target_os = "macos") {
        cx.bind_keys([
            KeyBinding::new("alt-left", viewer::WordLeft, Some("Viewer")),
            KeyBinding::new("alt-right", viewer::WordRight, Some("Viewer")),
            KeyBinding::new("alt-shift-left", viewer::SelectWordLeft, Some("Viewer")),
            KeyBinding::new("alt-shift-right", viewer::SelectWordRight, Some("Viewer")),
            KeyBinding::new("cmd-left", viewer::LineStart, Some("Viewer")),
            KeyBinding::new("cmd-right", viewer::LineEnd, Some("Viewer")),
            KeyBinding::new("cmd-shift-left", viewer::SelectLineStart, Some("Viewer")),
            KeyBinding::new("cmd-shift-right", viewer::SelectLineEnd, Some("Viewer")),
        ]);
    }
    // Main's menu shortcuts (apps/tauri menu.rs), with Cmd on macOS and Ctrl elsewhere.
    let m = |keys: &str| -> &'static str { Box::leak(format!("{}-{keys}", if cfg!(target_os = "macos") { "cmd" } else { "ctrl" }).into_boxed_str()) };
    cx.bind_keys([
        KeyBinding::new("escape", viewer::Escape, Some("Viewer")),
        KeyBinding::new(m("k"), viewer::CommandPalette, None),
        KeyBinding::new(m("shift-p"), viewer::CommandPalette, None),
        KeyBinding::new(m("enter"), viewer::PageBreak, Some("Viewer")),
        KeyBinding::new(m("n"), viewer::NewDocument, None),
        KeyBinding::new(m("shift-d"), viewer::GoHome, None),
        KeyBinding::new(m("w"), viewer::CloseWindow, None),
        KeyBinding::new(m("s"), viewer::Save, None),
        KeyBinding::new(m("p"), viewer::Print, None),
        KeyBinding::new(m("alt-y"), viewer::VersionHistory, None),
        KeyBinding::new(m(","), viewer::OpenSettings, None),
        KeyBinding::new(m("alt-f"), viewer::FindReplace, None),
        KeyBinding::new(m("alt-p"), viewer::ToggleSidebar, None),
        KeyBinding::new(m("0"), viewer::ZoomFit, None),
        KeyBinding::new(m("r"), viewer::Reload, None),
        KeyBinding::new(m("shift-x"), viewer::ToggleStrikethrough, Some("Viewer")),
        KeyBinding::new(m("e"), viewer::ToggleCode, Some("Viewer")),
        KeyBinding::new(m("shift-h"), viewer::ToggleHighlight, Some("Viewer")),
        KeyBinding::new(m("d"), viewer::DuplicateBlock, Some("Viewer")),
        KeyBinding::new("alt-shift-up", viewer::MoveBlockUp, Some("Viewer")),
        KeyBinding::new("alt-shift-down", viewer::MoveBlockDown, Some("Viewer")),
    ]);
}

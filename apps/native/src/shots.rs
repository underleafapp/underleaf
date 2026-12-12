//! `underleaf-native --shots <dir> [document]` (feature `shots`): draws the
//! window off screen with the real renderer and saves PNGs, so the UI can be
//! checked where no window can open (CI, the cloud).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use gpui::{px, size, AppContext, Focusable, HeadlessAppContext};

use crate::viewer::Viewer;

/// Lets the layout thread and image decoding finish, then the app's tasks.
fn settle(cx: &mut HeadlessAppContext) {
    for _ in 0..40 {
        cx.run_until_parked();
        std::thread::sleep(Duration::from_millis(50));
    }
    cx.run_until_parked();
}

fn save(cx: &mut HeadlessAppContext, window: gpui::AnyWindowHandle, out: &Path, name: &str) -> anyhow::Result<()> {
    let image = cx.capture_screenshot(window)?;
    let path = out.join(format!("{name}.png"));
    image.save(&path)?;
    println!("{}", path.display());
    Ok(())
}

pub fn run(out: PathBuf, document: Option<PathBuf>, size_px: (f32, f32)) -> anyhow::Result<()> {
    std::fs::create_dir_all(&out)?;
    let mut cx = HeadlessAppContext::with_platform(gpui_platform::bench_text_system(), Arc::new(crate::icons::Assets), gpui_platform::current_headless_renderer);
    cx.update(|cx| {
        gpui_component::init(cx);
        crate::theme::load_fonts(cx);
        crate::bind_keys(cx);
        crate::menus::install(cx);
    });
    let window = cx.open_window(size(px(size_px.0), px(size_px.1)), |window, cx| {
        let view = cx.new(|cx| Viewer::new(document.clone(), window, cx));
        window.focus(&view.focus_handle(cx), cx);
        view
    })?;
    settle(&mut cx);
    let name = if document.is_some() { "editor" } else { "home" };
    save(&mut cx, window.into(), &out, name)?;
    if document.is_none() {
        for (step, name) in [(1, "welcome-name"), (2, "welcome-ready")] {
            cx.update_window(window.into(), |root, window, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                let home = view.read(cx).home.clone();
                home.update(cx, |home, cx| home.shots_step(step, window, cx));
            })?;
            settle(&mut cx);
            save(&mut cx, window.into(), &out, name)?;
        }
    }
    if document.is_some() {
        // Caret in the first text block, so the dock shows its text tools.
        cx.update_window(window.into(), |root, window, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, cx| viewer.shots_place_caret(window, cx));
        })?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "editor-caret")?;
        for (talk, name) in [(false, "agent-welcome"), (true, "agent-turn")] {
            cx.update_window(window.into(), |root, _, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                view.update(cx, |viewer, cx| viewer.shots_agent(talk, cx));
            })?;
            settle(&mut cx);
            save(&mut cx, window.into(), &out, name)?;
        }
        // Real keystrokes through the keymap and the text input path, as a person types.
        for key in ["enter", "h", "i", "space", "t", "h", "e", "r", "e", "enter", "o", "k"] {
            cx.update_window(window.into(), |_, window, cx| {
                let stroke = gpui::Keystroke::parse(key).expect("key");
                window.dispatch_keystroke(stroke, cx);
            })?;
            settle(&mut cx);
        }
        cx.update_window(window.into(), |root, _, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, _| eprintln!("typed: {:?}", viewer.shots_caret_text()));
        })?;
        save(&mut cx, window.into(), &out, "editor-typed")?;
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::ToggleSidebar), cx))?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "outline")?;
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::ToggleSidebar), cx))?;
        settle(&mut cx);
        for tab in ["insert", "block", "document", "history"] {
            cx.update_window(window.into(), |root, _, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                view.update(cx, |viewer, cx| viewer.shots_tab(tab, cx));
            })?;
            settle(&mut cx);
            save(&mut cx, window.into(), &out, &format!("tab-{tab}"))?;
            if tab == "document" {
                cx.update_window(window.into(), |root, _, cx| {
                    let view = root.downcast::<Viewer>().expect("viewer");
                    view.update(cx, |viewer, cx| viewer.shots_open_select(Some("typeface"), cx));
                })?;
                settle(&mut cx);
                save(&mut cx, window.into(), &out, "select-typeface")?;
                cx.update_window(window.into(), |root, _, cx| {
                    let view = root.downcast::<Viewer>().expect("viewer");
                    view.update(cx, |viewer, cx| viewer.shots_open_select(None, cx));
                })?;
            }
        }
        cx.update_window(window.into(), |root, _, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, cx| {
                viewer.insert_item(&crate::inserts::GROUPS[2].1[4], cx);
                viewer.insert_item(&crate::inserts::GROUPS[2].1[5], cx);
                viewer.insert_item(&crate::inserts::GROUPS[4].1[0], cx);
            });
        })?;
        settle(&mut cx);
        for kind in ["table", "callout", "bibliography", "barchart", "plot", "entry"] {
            cx.update_window(window.into(), |root, _, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                view.update(cx, |viewer, cx| {
                    viewer.shots_select(kind, cx);
                    viewer.shots_tab("block", cx);
                });
            })?;
            settle(&mut cx);
            save(&mut cx, window.into(), &out, &format!("block-{kind}"))?;
        }
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::CommandPalette), cx))?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "palette")?;
        cx.update_window(window.into(), |_, window, cx| {
            window.dispatch_action(Box::new(crate::viewer::Escape), cx);
            window.dispatch_action(Box::new(crate::viewer::FindByMeaning), cx);
        })?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "find-meaning")?;
    }
    Ok(())
}

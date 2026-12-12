//! `underleaf-native --shots <dir> [document]` (feature `shots`): draws the
//! window off screen with the real renderer and saves PNGs, so the UI can be
//! checked where no window can open (CI, the cloud).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use gpui::{px, size, AppContext, Focusable, HeadlessAppContext};

use crate::viewer::Viewer;

/// Lets the layout thread and image decoding finish, then the app's tasks.
pub(crate) fn settle(cx: &mut HeadlessAppContext) {
    for _ in 0..40 {
        cx.run_until_parked();
        std::thread::sleep(Duration::from_millis(50));
    }
    cx.run_until_parked();
}

pub(crate) fn save(cx: &mut HeadlessAppContext, window: gpui::AnyWindowHandle, out: &Path, name: &str) -> anyhow::Result<()> {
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
    if document.is_none() {
        // The Open browser at its fixed size: the welcome, then each list.
        let home = cx.open_window(size(px(880.0), px(540.0)), |window, cx| cx.new(|cx| crate::home::Home::new(window, cx)))?;
        settle(&mut cx);
        save(&mut cx, home.into(), &out, "welcome-hello")?;
        for (step, name) in [(1, "welcome-name"), (2, "welcome-look"), (3, "welcome-agents"), (4, "welcome-ready")] {
            cx.update_window(home.into(), |root, window, cx| {
                let view = root.downcast::<crate::home::Home>().expect("home");
                view.update(cx, |home, cx| home.shots_step(step, window, cx));
            })?;
            settle(&mut cx);
            save(&mut cx, home.into(), &out, name)?;
        }
        for (list, name) in [(0, "launcher-recents"), (1, "launcher-templates"), (2, "launcher-trash")] {
            cx.update_window(home.into(), |root, _, cx| {
                let view = root.downcast::<crate::home::Home>().expect("home");
                view.update(cx, |home, cx| home.shots_list(list, cx));
            })?;
            settle(&mut cx);
            save(&mut cx, home.into(), &out, name)?;
        }
        let settings = cx.open_window(size(px(560.0), px(440.0)), |window, cx| cx.new(|cx| crate::settings_window::SettingsWindow::new(Default::default(), window, cx)))?;
        for (section, name) in [(crate::settings_window::Section::General, "settings-general"), (crate::settings_window::Section::Agents, "settings-agents"), (crate::settings_window::Section::Help, "settings-help"), (crate::settings_window::Section::About, "settings-about")] {
            cx.update_window(settings.into(), |root, _, cx| {
                let view = root.downcast::<crate::settings_window::SettingsWindow>().expect("settings");
                view.update(cx, |s, cx| s.show(section, cx));
            })?;
            settle(&mut cx);
            save(&mut cx, settings.into(), &out, name)?;
        }
        return Ok(());
    }
    let window = cx.open_window(size(px(size_px.0), px(size_px.1)), |window, cx| {
        let view = cx.new(|cx| Viewer::new(document.clone(), window, cx));
        window.focus(&view.focus_handle(cx), cx);
        view
    })?;
    settle(&mut cx);
    save(&mut cx, window.into(), &out, "editor")?;
    if document.is_some() {
        // A real click on the page and real keys, through GPUI's hit testing as a person's go.
        let point = cx.update_window(window.into(), |root, _, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.read(cx).shots_page_point(150.0, 330.0)
        })?;
        if let Some(point) = point {
            let click = |cx: &mut HeadlessAppContext, at: gpui::Point<gpui::Pixels>| -> anyhow::Result<()> {
                cx.update_window(window.into(), |_, window, cx| {
                    window.dispatch_event(gpui::PlatformInput::MouseMove(gpui::MouseMoveEvent { position: at, modifiers: Default::default(), pressed_button: None }), cx);
                    window.dispatch_event(gpui::PlatformInput::MouseDown(gpui::MouseDownEvent { position: at, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1, first_mouse: false }), cx);
                    window.dispatch_event(gpui::PlatformInput::MouseUp(gpui::MouseUpEvent { position: at, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1 }), cx);
                })?;
                settle(cx);
                Ok(())
            };
            click(&mut cx, point)?;
            for key in ["z", "q"] {
                cx.update_window(window.into(), |_, window, cx| window.dispatch_keystroke(gpui::Keystroke::parse(key).expect("key"), cx))?;
                settle(&mut cx);
            }
            cx.update_window(window.into(), |root, window, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                let focused = view.read(cx).shots_focused(window);
                eprintln!("click test: focused {focused}, caret {:?}", view.read(cx).shots_caret_text());
            })?;
            save(&mut cx, window.into(), &out, "click-typed")?;
            // A side panel tab, then the page again.
            let tab = cx.update_window(window.into(), |root, _, cx| root.downcast::<Viewer>().expect("viewer").read(cx).shots_page_point(-1.0, -1.0))?;
            let _ = tab;
        }
        // Caret in the first text block, so the dock shows its text tools.
        cx.update_window(window.into(), |root, window, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, cx| viewer.shots_place_caret(window, cx));
        })?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "editor-caret")?;
        cx.update_window(window.into(), |root, _, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, cx| viewer.shots_hover(cx));
        })?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "block-handle")?;
        // Drag the hovered block by its handle down the page.
        let (handle, target) = cx.update_window(window.into(), |root, _, cx| {
            let v = root.downcast::<Viewer>().expect("viewer");
            let v = v.read(cx);
            eprintln!("order before drag: {:?}", v.shots_order());
            (v.shots_handle_point(), v.shots_page_point(150.0, 640.0))
        })?;
        if let (Some(from), Some(to)) = (handle, target) {
            cx.update_window(window.into(), |_, window, cx| {
                window.dispatch_event(gpui::PlatformInput::MouseMove(gpui::MouseMoveEvent { position: from, modifiers: Default::default(), pressed_button: None }), cx);
                window.dispatch_event(gpui::PlatformInput::MouseDown(gpui::MouseDownEvent { position: from, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1, first_mouse: false }), cx);
            })?;
            settle(&mut cx);
            for step in 1..=6 {
                let at = gpui::point(from.x + (to.x - from.x) * (step as f32 / 6.0), from.y + (to.y - from.y) * (step as f32 / 6.0));
                cx.update_window(window.into(), |_, window, cx| {
                    window.dispatch_event(gpui::PlatformInput::MouseMove(gpui::MouseMoveEvent { position: at, modifiers: Default::default(), pressed_button: Some(gpui::MouseButton::Left) }), cx);
                })?;
                settle(&mut cx);
            }
            save(&mut cx, window.into(), &out, "block-drag")?;
            cx.update_window(window.into(), |_, window, cx| {
                window.dispatch_event(gpui::PlatformInput::MouseUp(gpui::MouseUpEvent { position: to, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1 }), cx);
            })?;
            settle(&mut cx);
            cx.update_window(window.into(), |root, _, cx| eprintln!("order after drag: {:?}", root.downcast::<Viewer>().expect("viewer").read(cx).shots_order()))?;
        }
        // A click on the handle (no drag) opens the block menu.
        let handle = cx.update_window(window.into(), |root, _, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, cx| viewer.shots_hover(cx));
            view.read(cx).shots_handle_point()
        })?;
        settle(&mut cx);
        if let Some(at) = handle {
            cx.update_window(window.into(), |_, window, cx| {
                window.dispatch_event(gpui::PlatformInput::MouseMove(gpui::MouseMoveEvent { position: at, modifiers: Default::default(), pressed_button: None }), cx);
                window.dispatch_event(gpui::PlatformInput::MouseDown(gpui::MouseDownEvent { position: at, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1, first_mouse: false }), cx);
                window.dispatch_event(gpui::PlatformInput::MouseUp(gpui::MouseUpEvent { position: at, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1 }), cx);
            })?;
            settle(&mut cx);
            save(&mut cx, window.into(), &out, "block-menu")?;
            cx.update_window(window.into(), |root, _, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                view.update(cx, |viewer, cx| viewer.shots_close_handle_menu(cx));
            })?;
            settle(&mut cx);
            // The "+" left of the handle adds an empty paragraph below.
            let plus = gpui::point(at.x - px(22.0), at.y);
            cx.update_window(window.into(), |_, window, cx| {
                window.dispatch_event(gpui::PlatformInput::MouseMove(gpui::MouseMoveEvent { position: plus, modifiers: Default::default(), pressed_button: None }), cx);
                window.dispatch_event(gpui::PlatformInput::MouseDown(gpui::MouseDownEvent { position: plus, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1, first_mouse: false }), cx);
                window.dispatch_event(gpui::PlatformInput::MouseUp(gpui::MouseUpEvent { position: plus, button: gpui::MouseButton::Left, modifiers: Default::default(), click_count: 1 }), cx);
            })?;
            settle(&mut cx);
            cx.update_window(window.into(), |root, _, cx| eprintln!("order after plus: {:?}", root.downcast::<Viewer>().expect("viewer").read(cx).shots_order()))?;
            save(&mut cx, window.into(), &out, "block-plus")?;
        }
        for (talk, name) in [(false, "agent-welcome"), (true, "agent-turn")] {
            cx.update_window(window.into(), |root, _, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                view.update(cx, |viewer, cx| viewer.shots_agent(talk, cx));
            })?;
            settle(&mut cx);
            save(&mut cx, window.into(), &out, name)?;
        }
        for menu in ["picker", "history", ""] {
            cx.update_window(window.into(), |root, _, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                view.update(cx, |viewer, cx| viewer.shots_agent_menu(menu, cx));
            })?;
            settle(&mut cx);
            if !menu.is_empty() {
                save(&mut cx, window.into(), &out, &format!("agent-{menu}"))?;
            }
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
        for key in ["enter", "/", "h", "e"] {
            cx.update_window(window.into(), |_, window, cx| {
                window.dispatch_keystroke(gpui::Keystroke::parse(key).expect("key"), cx);
            })?;
            settle(&mut cx);
        }
        save(&mut cx, window.into(), &out, "slash")?;
        for key in ["down", "enter"] {
            cx.update_window(window.into(), |_, window, cx| {
                window.dispatch_keystroke(gpui::Keystroke::parse(key).expect("key"), cx);
            })?;
            settle(&mut cx);
        }
        save(&mut cx, window.into(), &out, "slash-picked")?;
        // Selected text gets main's floating toolbar, with AI and More.
        for key in ["w", "o", "r", "l", "d", "shift-left", "shift-left", "shift-left", "shift-left", "shift-left"] {
            cx.update_window(window.into(), |_, window, cx| {
                window.dispatch_keystroke(gpui::Keystroke::parse(key).expect("key"), cx);
            })?;
            settle(&mut cx);
        }
        save(&mut cx, window.into(), &out, "selection-bar")?;
        for menu in ["ai", "more", ""] {
            cx.update_window(window.into(), |root, window, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                view.update(cx, |viewer, cx| viewer.shots_selection_menu(menu, window, cx));
            })?;
            settle(&mut cx);
            if !menu.is_empty() {
                save(&mut cx, window.into(), &out, &format!("selection-{menu}"))?;
            }
        }
        cx.update_window(window.into(), |root, _, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, cx| viewer.shots_cell_color(cx));
        })?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "cell-color")?;
        cx.update_window(window.into(), |root, _, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, cx| viewer.shots_dock_menu_off(cx));
        })?;
        settle(&mut cx);
        let refs = |cx: &mut HeadlessAppContext, mode: &'static str| {
            cx.update_window(window.into(), |root, window, cx| {
                let view = root.downcast::<Viewer>().expect("viewer");
                view.update(cx, |viewer, cx| viewer.shots_refs(mode, window, cx));
            })
        };
        refs(&mut cx, "")?;
        refs(&mut cx, "cite")?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "cite-picker")?;
        refs(&mut cx, "ref")?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "ref-picker")?;
        cx.update_window(window.into(), |_, window, cx| window.dispatch_keystroke(gpui::Keystroke::parse("enter").expect("key"), cx))?;
        settle(&mut cx);
        refs(&mut cx, "")?;
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::ToggleSidebar), cx))?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "outline")?;
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::ToggleSidebar), cx))?;
        settle(&mut cx);
        for tab in ["insert", "block", "document", "info"] {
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
        cx.update_window(window.into(), |root, window, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, _| viewer.flush());
            window.dispatch_action(Box::new(crate::viewer::VersionHistory), cx)
        })?;
        for _ in 0..40 {
            settle(&mut cx);
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        save(&mut cx, window.into(), &out, "history")?;
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::Escape), cx))?;
        settle(&mut cx);
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::ExportPdf), cx))?;
        for _ in 0..60 {
            settle(&mut cx);
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        save(&mut cx, window.into(), &out, "download")?;
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::Escape), cx))?;
        settle(&mut cx);
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::CommandPalette), cx))?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "palette")?;
        cx.update_window(window.into(), |_, window, cx| {
            window.dispatch_action(Box::new(crate::viewer::Escape), cx);
            window.dispatch_action(Box::new(crate::viewer::FindByMeaning), cx);
        })?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "find-meaning")?;
        cx.update_window(window.into(), |_, window, cx| window.dispatch_action(Box::new(crate::viewer::FindReplace), cx))?;
        settle(&mut cx);
        cx.update_window(window.into(), |root, window, cx| {
            let view = root.downcast::<Viewer>().expect("viewer");
            view.update(cx, |viewer, cx| viewer.shots_find("attention", window, cx));
        })?;
        settle(&mut cx);
        save(&mut cx, window.into(), &out, "find-replace")?;
    }
    Ok(())
}


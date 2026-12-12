//! The app's windows, as main has them: the Open browser (a small fixed launcher
//! window: Recents, Templates, Trash), one editor window for each document, and
//! Settings in a window of its own. The launcher closes once a document is open,
//! and comes back when the last editor window closes.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use gpui::{App, AppContext, TaskExt as _, Bounds, TitlebarOptions, WindowBounds, WindowHandle, WindowKind, WindowOptions, point, px, size};

use crate::home::Home;
use crate::settings_window::{Section, SettingsWindow};
use crate::viewer::Viewer;

/// The Open browser's size: small and fixed, like an IDE's welcome window.
const LAUNCHER_SIZE: (f32, f32) = (880.0, 540.0);
const EDITOR_SIZE: (f32, f32) = (1280.0, 860.0);
const SETTINGS_SIZE: (f32, f32) = (560.0, 440.0);

/// Set while the app quits, so closing windows doesn't bring the launcher back.
static QUITTING: AtomicBool = AtomicBool::new(false);

pub fn quitting() -> bool {
    QUITTING.load(Ordering::Relaxed)
}

pub fn quit(cx: &mut App) {
    QUITTING.store(true, Ordering::Relaxed);
    for handle in cx.windows() {
        if let Some(editor) = handle.downcast::<Viewer>() {
            let _ = editor.update(cx, |viewer, _, _| viewer.flush());
        }
    }
    if crate::update::ready() {
        crate::update::apply_on_quit();
    }
    cx.quit();
}

fn titlebar(title: &str) -> TitlebarOptions {
    TitlebarOptions { title: Some(title.to_string().into()), appears_transparent: true, traffic_light_position: Some(point(px(18.0), px(18.0))) }
}

fn editors(cx: &App) -> Vec<WindowHandle<Viewer>> {
    cx.windows().into_iter().filter_map(|w| w.downcast::<Viewer>()).collect()
}

fn launchers(cx: &App) -> Vec<WindowHandle<Home>> {
    cx.windows().into_iter().filter_map(|w| w.downcast::<Home>()).collect()
}

fn same_file(a: &Path, b: &Path) -> bool {
    a == b || matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

/// Opens a document in its own window, or brings its window forward, then closes the Open browser.
pub fn open_editor(cx: &mut App, path: PathBuf) {
    let existing = editors(cx).into_iter().find(|handle| handle.read(cx).ok().and_then(|v| v.path().map(|p| same_file(p, &path))).unwrap_or(false));
    match existing {
        Some(handle) => {
            let _ = handle.update(cx, |_, window, _| window.activate_window());
        }
        None => {
            let bounds = Bounds::centered(None, size(px(EDITOR_SIZE.0), px(EDITOR_SIZE.1)), cx);
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                titlebar: Some(titlebar("Underleaf")),
                window_min_size: Some(size(px(720.0), px(480.0))),
                ..Default::default()
            };
            let opened = cx.open_window(options, |window, cx| {
                let view = cx.new(|cx| Viewer::new(Some(path), window, cx));
                crate::material::apply(window, crate::prefs::translucent());
                window.focus(&gpui::Focusable::focus_handle(view.read(cx), cx), cx);
                view
            });
            opened.detach_and_log_err(cx);
        }
    }
    for launcher in launchers(cx) {
        let _ = launcher.update(cx, |_, window, _| window.remove_window());
    }
}

/// File > Open and All Documents: the Open browser, made or brought forward.
pub fn show_launcher(cx: &mut App) {
    if let Some(handle) = launchers(cx).into_iter().next() {
        let _ = handle.update(cx, |home, window, cx| {
            home.refresh(cx);
            window.activate_window();
        });
        return;
    }
    let bounds = Bounds::centered(None, size(px(LAUNCHER_SIZE.0), px(LAUNCHER_SIZE.1)), cx);
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(bounds)),
        titlebar: Some(titlebar("Underleaf")),
        is_resizable: false,
        is_minimizable: true,
        ..Default::default()
    };
    let opened = cx.open_window(options, |window, cx| {
        let home = cx.new(|cx| Home::new(window, cx));
        // The launcher always stands on the platform's sidebar material, as in main.
        crate::material::apply(window, true);
        home
    });
    opened.detach_and_log_err(cx);
}

/// Settings in a window of its own, made or brought forward.
pub fn show_settings(cx: &mut App, section: Option<Section>) {
    if let Some(handle) = cx.windows().into_iter().find_map(|w| w.downcast::<SettingsWindow>()) {
        let _ = handle.update(cx, |settings, window, cx| {
            if let Some(section) = section {
                settings.show(section, cx);
            }
            window.activate_window();
        });
        return;
    }
    let bounds = Bounds::centered(None, size(px(SETTINGS_SIZE.0), px(SETTINGS_SIZE.1)), cx);
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(bounds)),
        titlebar: Some(titlebar("Settings")),
        is_resizable: false,
        is_minimizable: false,
        kind: WindowKind::Normal,
        ..Default::default()
    };
    let opened = cx.open_window(options, move |window, cx| {
        let view = cx.new(|cx| SettingsWindow::new(section.unwrap_or_default(), window, cx));
        crate::material::apply(window, true);
        view
    });
    opened.detach_and_log_err(cx);
}

/// File > New Document: a blank document straight into an editor window.
pub fn new_document(cx: &mut App) {
    let library = underleaf_editor::library::Library::new(crate::home::library_dir());
    match library.create("Untitled", None).and_then(|path| library.absolute(&path)) {
        Ok(path) => open_editor(cx, path),
        Err(e) => error_dialog(cx, "Underleaf could not make a document", &e.to_string()),
    }
}

/// File > Import…: a .uleaf (or .underleaf) file into the library, then opened.
pub fn import(cx: &mut App) {
    let paths = cx.prompt_for_paths(gpui::PathPromptOptions { files: true, directories: false, multiple: false, prompt: Some("Import".into()) });
    cx.spawn(async move |cx| {
        let Ok(Ok(Some(paths))) = paths.await else { return };
        let Some(path) = paths.into_iter().next() else { return };
        let _ = cx.update(|cx| match import_file(&path) {
            Ok(path) => open_editor(cx, path),
            Err(e) => error_dialog(cx, "Underleaf could not import the file", &e),
        });
    })
    .detach();
}

/// A document dropped on a window: an `.underleaf` file opens where it is, a `.uleaf` is imported first.
pub fn open_dropped(cx: &mut App, path: PathBuf) {
    if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("underleaf")) {
        open_editor(cx, path);
        return;
    }
    match import_file(&path) {
        Ok(path) => open_editor(cx, path),
        Err(e) => error_dialog(cx, "Underleaf could not import the file", &e),
    }
}

fn import_file(path: &Path) -> Result<PathBuf, String> {
    let library = underleaf_editor::library::Library::new(crate::home::library_dir());
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    let imported = library.import(&bytes).map_err(|e| e.to_string())?;
    library.absolute(&imported).map_err(|e| e.to_string())
}

/// A message in the platform's own alert, on whichever window is in front (or a new launcher).
pub fn error_dialog(cx: &mut App, title: &str, detail: &str) {
    let window = cx.active_window().or_else(|| cx.windows().into_iter().next());
    let (title, detail) = (title.to_string(), detail.to_string());
    if let Some(window) = window {
        let _ = window.update(cx, |_, window, cx| {
            let answer = window.prompt(gpui::PromptLevel::Critical, &title, Some(&detail), &["OK"], cx);
            cx.background_executor().spawn(async move { answer.await.ok() }).detach();
        });
    } else {
        log::error!("{title}: {detail}");
    }
}

/// After an editor window closes: with no window left, the Open browser comes back (as in main).
pub fn editor_closed(cx: &mut App) {
    if quitting() {
        return;
    }
    cx.defer(|cx| {
        if cx.windows().is_empty() {
            show_launcher(cx);
        }
    });
}

/// After the launcher closes with nothing else open: on Windows and Linux the app ends, as there
/// is no menu bar to come back from; on macOS it stays in the Dock.
pub fn launcher_closed(cx: &mut App) {
    if quitting() || cfg!(target_os = "macos") {
        return;
    }
    cx.defer(|cx| {
        if cx.windows().is_empty() {
            quit(cx);
        }
    });
}

/// The app-wide actions: they work from any window, and with none open (macOS).
pub fn install(cx: &mut App) {
    use crate::viewer::*;
    cx.on_action(|_: &NewDocument, cx| new_document(cx));
    cx.on_action(|_: &OpenFile, cx| show_launcher(cx));
    cx.on_action(|_: &GoHome, cx| show_launcher(cx));
    cx.on_action(|_: &Import, cx| import(cx));
    cx.on_action(|_: &OpenSettings, cx| show_settings(cx, None));
    cx.on_action(|_: &Quit, cx| quit(cx));
    cx.on_action(|action: &OpenLink, cx| cx.open_url(&action.0));
    cx.on_action(|_: &OpenAbout, cx| show_settings(cx, Some(Section::About)));
    cx.on_action(|_: &Hide, cx| cx.hide());
    cx.on_action(|_: &HideOthers, cx| cx.hide_other_apps());
    cx.on_action(|_: &ShowAll, cx| cx.unhide_other_apps());
    cx.on_action(|_: &Noop, _| {});
    cx.on_action(|_: &Minimize, cx| {
        if let Some(window) = cx.active_window() {
            let _ = window.update(cx, |_, window, _| window.minimize_window());
        }
    });
    cx.on_action(|_: &Maximize, cx| {
        if let Some(window) = cx.active_window() {
            let _ = window.update(cx, |_, window, _| window.zoom_window());
        }
    });
    cx.on_action(|_: &CloseWindow, cx| {
        if let Some(window) = cx.active_window() {
            let _ = window.update(cx, |_, window, _| window.remove_window());
        }
    });
    cx.on_action(|action: &OpenRecent, cx| open_editor(cx, PathBuf::from(&action.0)));
}

/// The Dock icon with no window open brings the Open browser back.
pub fn reopen(cx: &mut App) {
    if cx.windows().is_empty() {
        show_launcher(cx);
    }
}

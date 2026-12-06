//! The Underleaf desktop app: one window around the engine (the installed
//! `underleaf` CLI serving the editor on 127.0.0.1).

mod documents;
mod engine;
mod menu;
mod print;
mod typst;
mod updater;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, RunEvent, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use crate::engine::Engine;
use crate::menu::MenuState;
use crate::updater::{UpdateResult, Updater};

const MAIN: &str = "main";
/// The home screen's window: small and fixed, like an IDE's welcome window.
const LAUNCHER_SIZE: (f64, f64) = (880.0, 540.0);
const EDITOR_SIZE: (f64, f64) = (1280.0, 860.0);
const EDITOR_MIN: (f64, f64) = (720.0, 480.0);

#[derive(Default)]
struct App {
    engine: Option<Engine>,
    /// The engine's URL once it serves.
    url: Option<String>,
    /// Files opened before the engine was ready.
    pending: Vec<PathBuf>,
    /// Run once the next page has loaded (New Document from another page).
    after_load: Option<String>,
    updater: Updater,
    menu: MenuState,
    /// The editor window's size, kept while the window is a launcher.
    editor_size: Option<tauri::LogicalSize<f64>>,
    /// None until the page has chosen; the window starts as a launcher.
    launcher: Option<bool>,
    /// The person's choice of window material (the onboarding's "Window" step):
    /// true is a translucent macOS material, false a solid window. Translucent until chosen.
    opaque: bool,
    /// In full screen the window is solid whatever the choice: there is no desktop behind it, and a
    /// see-through window dims and flashes there when the menu bar slides in or focus changes.
    fullscreen: bool,
}

type State = Mutex<App>;

fn state(app: &AppHandle) -> std::sync::MutexGuard<'_, App> {
    app.state::<State>().inner().lock().unwrap_or_else(|e| e.into_inner())
}

fn window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

fn background(theme: Theme) -> tauri::window::Color {
    match theme {
        Theme::Dark => tauri::window::Color(0x32, 0x32, 0x32, 0xff),
        _ => tauri::window::Color(0xf8, 0xf8, 0xf8, 0xff),
    }
}

/// What the page sees of the app (src/lib/desktop-app.ts reads it).
/// `printDocument` saves a PDF made by the Typst engine (print.rs).
fn bridge_script() -> String {
    let platform = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        other => other,
    };
    let titlebar = if cfg!(target_os = "macos") { "{ height: 52, inset: 84 }" } else { "null" };
    format!(
        r#"(() => {{
  if (window.__UNDERLEAF_APP__ || !/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args)
  const listeners = new Set()
  window.__UNDERLEAF_APP__ = {{
    version: 3,
    shell: "tauri",
    platform: "{platform}",
    titlebar: {titlebar},
    setWindowMode: (mode) => invoke("set_window_mode", {{ mode }}),
    setWindowLook: (material, theme) => invoke("set_window_look", {{ material, theme }}),
    restartToUpdate: () => invoke("restart_to_update"),
    printDocument: (request) => invoke("print_document", {{ request }}),
    typst: {{
      setImage: (key, bytes) => invoke("typst_set_image", bytes, {{ headers: {{ key: encodeURIComponent(key) }} }}),
      setFigures: (assets) => invoke("typst_set_figures", {{ assets }}),
      layout: (document) => invoke("typst_layout", {{ document }}),
      pdf: (document) => invoke("typst_pdf", {{ document }}),
      png: (document, page, ppi) => invoke("typst_png", {{ document, page, ppi }}),
      pageCount: () => invoke("typst_page_count"),
    }},
    onUpdateReady: (listener) => {{ listeners.add(listener); return () => listeners.delete(listener) }},
  }}
  Object.defineProperty(window, "__underleafUpdateReady", {{ value: (version) => listeners.forEach((l) => l(version)) }})
  // Empty space marked data-app-drag moves the window like a title bar (WebKit has no app regions);
  // a double click zooms the editor window, as a title bar does. Controls and popovers opt out.
  const interactive = "button, a, input, textarea, select, label, summary, [contenteditable=''], [contenteditable='true'], [role='button'], [role='menuitem'], [role='tab'], [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox'], [data-no-drag]"
  document.addEventListener("mousedown", (event) => {{
    if (event.button !== 0 || event.defaultPrevented || !(event.target instanceof Element)) return
    if (!event.target.closest("[data-app-drag]") || event.target.closest(interactive)) return
    if (event.detail === 2) {{ if (location.pathname !== "/") invoke("plugin:window|toggle_maximize").catch(() => {{}}) }}
    else invoke("plugin:window|start_dragging").catch(() => {{}})
  }}, true)
  // The title is hidden on macOS but names the window in the Dock, taskbar and Window menu.
  let last
  const sync = () => {{
    const page = document.title.trim()
    const title = !page || page.startsWith("Underleaf") || location.pathname === "/" ? "Underleaf" : page.replace(/\s+[·|–-]\s+Underleaf$/, "")
    if (title !== last) {{ last = title; invoke("set_title", {{ title }}).catch(() => {{}}) }}
  }}
  const watch = () => {{ new MutationObserver(sync).observe(document.head, {{ subtree: true, childList: true, characterData: true }}); sync() }}
  if (document.head) watch(); else document.addEventListener("DOMContentLoaded", watch)
}})()"#
    )
}

#[tauri::command]
fn set_title(window: WebviewWindow, title: String) {
    let _ = window.set_title(&title);
}

/// The home screen is a small fixed launcher; the editor is the resizable window.
fn apply_window_mode(app: &AppHandle, launcher: bool) {
    let Some(w) = window(app) else { return };
    let scale = w.scale_factor().unwrap_or(1.0);
    {
        let mut s = state(app);
        if s.launcher == Some(launcher) {
            return;
        }
        // Leaving the editor for the launcher: keep its size for the way back.
        if launcher && s.launcher == Some(false) && !w.is_fullscreen().unwrap_or(false)
            && let Ok(size) = w.inner_size()
        {
            s.editor_size = Some(size.to_logical::<f64>(scale));
        }
        s.launcher = Some(launcher);
    }
    if launcher {
        if w.is_fullscreen().unwrap_or(false) {
            let _ = w.set_fullscreen(false);
        }
        let _ = w.unmaximize();
        let _ = w.set_min_size(None::<tauri::LogicalSize<f64>>);
        let _ = w.set_resizable(false);
        let _ = w.set_maximizable(false);
        let _ = w.set_minimizable(false);
        let _ = w.set_size(tauri::LogicalSize::new(LAUNCHER_SIZE.0, LAUNCHER_SIZE.1));
        let _ = w.center();
    } else {
        let size = state(app).editor_size.unwrap_or_else(|| tauri::LogicalSize::new(EDITOR_SIZE.0, EDITOR_SIZE.1));
        let _ = w.set_resizable(true);
        let _ = w.set_maximizable(true);
        let _ = w.set_minimizable(true);
        let _ = w.set_min_size(Some(tauri::LogicalSize::new(EDITOR_MIN.0, EDITOR_MIN.1)));
        let _ = w.set_size(size);
        let _ = w.center();
    }
    paint_window(app);
}

/// A translucent macOS material (the sidebar's) behind a page that leaves its
/// background clear, or a solid window. The launcher and the editor follow the
/// person's choice (`set_window_look`); it needs the window to be transparent.
fn paint_window(app: &AppHandle) {
    let Some(w) = window(app) else { return };
    let opaque = {
        let s = state(app);
        s.opaque || s.fullscreen
    };
    #[cfg(target_os = "macos")]
    {
        use tauri::window::{Effect, EffectState, EffectsBuilder};
        if !opaque {
            let _ = w.set_effects(EffectsBuilder::new().effect(Effect::Sidebar).state(EffectState::Active).build());
            let _ = w.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
            return;
        }
        let _ = w.set_effects(None::<tauri::utils::config::WindowEffectsConfig>);
    }
    let _ = opaque;
    let theme = w.theme().unwrap_or(Theme::Light);
    let _ = w.set_background_color(Some(background(theme)));
}

/// The window's look: material "translucent" or "opaque" (see `paint_window`) and
/// theme "light", "dark" or "system", which also sets the material's appearance.
/// Takes effect at once.
#[tauri::command]
fn set_window_look(app: AppHandle, material: String, theme: String) {
    if let Some(w) = window(&app) {
        let _ = w.set_theme(match theme.as_str() {
            "light" => Some(Theme::Light),
            "dark" => Some(Theme::Dark),
            _ => None,
        });
    }
    state(&app).opaque = material == "opaque";
    paint_window(&app);
}

#[tauri::command]
fn set_window_mode(app: AppHandle, mode: String) {
    apply_window_mode(&app, mode == "launcher");
}

#[tauri::command]
async fn print_document(app: AppHandle, request: print::PrintRequest) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || print::save_pdf(&app, request)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn restart_to_update(app: AppHandle) {
    restart(&app);
}

fn eval(app: &AppHandle, script: &str) {
    if let Some(w) = window(app) {
        let _ = w.eval(script);
    }
}

fn show_status(app: &AppHandle, text: &str) {
    let text = serde_json::to_string(text).unwrap_or_default();
    eval(app, &format!("window.showStatus && window.showStatus({text})"));
}

fn navigate(app: &AppHandle, url: &str) {
    if let (Some(w), Ok(url)) = (window(app), url.parse()) {
        let _ = w.navigate(url);
    }
}

fn is_local(url: &url::Url) -> bool {
    matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "tauri.localhost"))
        || matches!(url.scheme(), "about" | "blob" | "data" | "tauri" | "asset")
}

fn open_outside(app: &AppHandle, url: &url::Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

fn error_dialog(app: &AppHandle, title: &str, text: &str) {
    app.dialog().message(text).title(title).kind(MessageDialogKind::Error).show(|_| {});
}

// ---- engine and documents --------------------------------------------------

fn start_engine(app: AppHandle) {
    std::thread::spawn(move || {
        let root = match engine::library_dir() {
            Ok(root) => root,
            Err(e) => return show_status(&app, &format!("Underleaf could not create its library folder: {e}")),
        };
        let mut engine = Engine::default();
        match engine.start(&root) {
            Ok(url) => {
                let pending = {
                    let mut s = state(&app);
                    s.engine = Some(engine);
                    s.url = Some(url.clone());
                    std::mem::take(&mut s.pending)
                };
                if pending.is_empty() {
                    navigate(&app, &url);
                }
                for file in pending {
                    open_document(&app, file);
                }
            }
            Err(message) => {
                show_status(&app, &message);
                error_dialog(&app, "Underleaf could not start", &message);
            }
        }
    });
}

fn engine_url(app: &AppHandle) -> Option<String> {
    state(app).url.clone()
}

fn open_document(app: &AppHandle, file: PathBuf) {
    let Some(url) = engine_url(app) else {
        state(app).pending.push(file);
        return;
    };
    let app = app.clone();
    std::thread::spawn(move || match documents::import_document(&url, &file) {
        Ok(editor) => {
            apply_window_mode(&app, false);
            navigate(&app, &editor);
            if let Some(w) = window(&app) {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }
        Err(message) => error_dialog(&app, "Underleaf could not open this file", &message),
    });
}

fn open_recent(app: &AppHandle, path: String) {
    let Some(url) = engine_url(app) else { return };
    let app = app.clone();
    std::thread::spawn(move || match documents::open_library_document(&url, &path) {
        Ok(editor) => {
            apply_window_mode(&app, false);
            navigate(&app, &editor);
        }
        Err(message) => error_dialog(&app, "Underleaf could not open this document", &message),
    });
}

/// Refreshes File > Open Recent from the library, off the main thread.
fn refresh_recent(app: &AppHandle) {
    let Some(url) = engine_url(app) else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        let recent = documents::recent_documents(&url, 10);
        if state(&app).menu.recent == recent {
            return;
        }
        state(&app).menu.recent = recent;
        rebuild_menu(&app);
    });
}

fn choose_document(app: &AppHandle) {
    let handle = app.clone();
    app.dialog()
        .file()
        .set_title("Import a document")
        .add_filter("Underleaf documents", &documents::DOCUMENT_EXTENSIONS)
        .pick_file(move |file| {
            if let Some(path) = file.and_then(|f| f.into_path().ok()) {
                open_document(&handle, path);
            }
        });
}

const CREATE_ON_HOME: &str =
    "(function t(n){ if (window.underleafHome) window.underleafHome.create(); else if (n < 100) setTimeout(function(){ t(n + 1) }, 50) })(0)";

/// From the editor: make the blank document in place and open it, without passing through the launcher's window size.
const CREATE_IN_PLACE: &str = "fetch('/api/local/files',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'Untitled'})}).then(function(r){return r.json()}).then(function(d){ if (d && d.url) location.assign(d.url) })";

fn go_home(app: &AppHandle) {
    if let Some(url) = engine_url(app) {
        navigate(app, &url);
    }
}

fn new_document(app: &AppHandle) {
    let Some(url) = engine_url(app) else { return };
    let on_home = window(app).and_then(|w| w.url().ok()).is_some_and(|u| u.as_str() == url);
    if on_home {
        eval(app, CREATE_ON_HOME);
    } else if window(app).and_then(|w| w.url().ok()).is_some_and(|u| is_local(&u) && u.scheme() == "http") {
        eval(app, CREATE_IN_PLACE);
    } else {
        state(app).after_load = Some(CREATE_ON_HOME.into());
        navigate(app, &url);
    }
}

// ---- updates ----------------------------------------------------------------

fn rebuild_menu(app: &AppHandle) {
    let menu_state = state(app).menu.clone();
    if let Ok(menu) = menu::build(app, &menu_state) {
        let _ = app.set_menu(menu);
    }
}

fn check_for_updates(app: &AppHandle, interactive: bool) {
    {
        let mut s = state(app);
        if s.menu.checking {
            return;
        }
        s.menu.checking = true;
    }
    rebuild_menu(app);
    let app = app.clone();
    std::thread::spawn(move || {
        let (location, path) = {
            let s = state(&app);
            (s.engine.as_ref().and_then(|e| e.location.clone()), s.engine.as_ref().and_then(|e| e.path.clone()))
        };
        // Downloads run without the lock; the updater is moved out and back.
        let mut updater = std::mem::take(&mut state(&app).updater);
        let current = app.package_info().version.to_string();
        let result = updater.check(&current, location.as_ref(), path.as_deref());
        {
            let mut s = state(&app);
            s.updater = updater;
            s.menu.checking = false;
            if let Ok(UpdateResult::Ready(version)) = &result {
                s.menu.update_ready = Some(version.clone());
            }
        }
        rebuild_menu(&app);
        match result {
            Ok(UpdateResult::Ready(version)) => {
                let arg = serde_json::to_string(&version).unwrap_or_default();
                eval(&app, &format!("window.__underleafUpdateReady && window.__underleafUpdateReady({arg})"));
                let _ = app
                    .notification()
                    .builder()
                    .title("Underleaf update ready")
                    .body(format!("Restart Underleaf to use version {version}."))
                    .show();
            }
            Ok(UpdateResult::Current(version)) if interactive => {
                app.dialog().message(format!("Underleaf {version} is the newest version.")).title("No updates").show(|_| {});
            }
            Ok(UpdateResult::Unavailable(reason)) if interactive => {
                app.dialog().message(reason).title("Updates").show(|_| {});
            }
            Err(e) if interactive => error_dialog(&app, "Underleaf could not check for updates", &e),
            _ => {}
        }
    });
}

fn restart(app: &AppHandle) {
    let ready = state(app).updater.ready.is_some();
    if !ready {
        return;
    }
    if cfg!(windows) {
        // The staged folder is swapped in by a script once this process has exited; it relaunches.
        state(app).updater.apply_on_quit(true);
        app.exit(0);
    } else {
        app.restart();
    }
}

fn start_update_timer(app: AppHandle) {
    updater::clean_up();
    if updater::unavailable_reason().is_some() {
        return;
    }
    std::thread::spawn(move || {
        std::thread::sleep(updater::FIRST_CHECK);
        loop {
            check_for_updates(&app, false);
            std::thread::sleep(updater::CHECK_EVERY);
        }
    });
}

// ---- window ------------------------------------------------------------------

fn create_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let navigation_app = app.clone();
    let new_window_app = app.clone();
    let download_app = app.clone();
    let mut builder = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
        .title("Underleaf")
        .inner_size(LAUNCHER_SIZE.0, LAUNCHER_SIZE.1)
        .resizable(false)
        .maximizable(false)
        .center()
        .visible(false)
        .disable_drag_drop_handler()
        .initialization_script(bridge_script())
        .on_navigation(move |url| {
            if is_local(url) {
                return true;
            }
            open_outside(&navigation_app, url);
            false
        })
        .on_new_window(move |url, _features| {
            // Links to the editor stay in this window; the rest open in the browser.
            if engine_url(&new_window_app).is_some_and(|base| url.as_str().starts_with(&base)) {
                navigate(&new_window_app, url.as_str());
            } else {
                open_outside(&new_window_app, &url);
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_webview, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    let name = destination
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                        .or_else(|| url.path_segments().and_then(|mut s| s.next_back()).map(String::from))
                        .filter(|n| !n.is_empty())
                        .unwrap_or_else(|| "Download".into());
                    let folder = download_app.path().download_dir().unwrap_or_else(|_| std::env::temp_dir());
                    *destination = unique_path(&folder, &name);
                }
                DownloadEvent::Finished { path, success, .. } => {
                    if let (true, Some(path)) = (success, path) {
                        let _ = download_app.opener().reveal_item_in_dir(path);
                    }
                }
                _ => {}
            }
            true
        })
        .on_page_load(|window, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            let app = window.app_handle();
            // The window's size follows the page, however it was reached (a full load never runs the page's own cleanup).
            if let Ok(url) = window.url()
                && is_local(&url)
                && url.scheme() == "http"
            {
                apply_window_mode(app, url.path() == "/");
            }
            refresh_recent(app);
            let fullscreen = window.is_fullscreen().unwrap_or(false);
            let _ = window.eval(format!("document.documentElement.classList.toggle('mac-fullscreen', {fullscreen})"));
            let (after, ready) = {
                let mut s = state(app);
                (s.after_load.take(), s.menu.update_ready.clone())
            };
            if let Some(script) = after {
                let _ = window.eval(script);
            }
            if let Some(version) = ready {
                let arg = serde_json::to_string(&version).unwrap_or_default();
                let _ = window.eval(format!("window.__underleafUpdateReady && window.__underleafUpdateReady({arg})"));
            }
        });
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .transparent(true)
            .traffic_light_position(tauri::LogicalPosition::new(18.0, 28.0));
    }
    let theme = app.get_webview_window(MAIN).and_then(|w| w.theme().ok()).unwrap_or(Theme::Light);
    builder = builder.background_color(background(theme));
    let window = builder.build()?;
    paint_window(app);
    window.show()?;
    Ok(window)
}

fn unique_path(folder: &std::path::Path, name: &str) -> PathBuf {
    let candidate = folder.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let path = std::path::Path::new(name);
    let stem = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = path.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (2..).map(|n| folder.join(format!("{stem} ({n}){ext}"))).find(|p| !p.exists()).unwrap_or(candidate)
}

pub fn run() {
    let opened: Vec<PathBuf> = documents::document_arguments(&std::env::args().collect::<Vec<_>>()).into_iter().map(PathBuf::from).collect();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            for file in documents::document_arguments(&argv) {
                let path = PathBuf::from(&cwd).join(file);
                open_document(app, path);
            }
            if let Some(w) = window(app) {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(tauri_plugin_window_state::StateFlags::all() & !tauri_plugin_window_state::StateFlags::SIZE & !tauri_plugin_window_state::StateFlags::POSITION & !tauri_plugin_window_state::StateFlags::MAXIMIZED).build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        
        .manage(typst::Engine::default())
        .manage(Mutex::new(App { pending: opened, ..Default::default() }))
        .invoke_handler(tauri::generate_handler![set_title, set_window_mode, set_window_look, restart_to_update, print_document, typst::typst_set_image, typst::typst_set_figures, typst::typst_layout, typst::typst_pdf, typst::typst_png, typst::typst_page_count])
        .setup(|app| {
            let handle = app.handle().clone();
            app.set_menu(menu::build(&handle, &MenuState::default())?)?;
            app.on_menu_event(|app, event| match event.id().as_ref() {
                menu::NEW_DOCUMENT => new_document(app),
                menu::IMPORT => choose_document(app),
                menu::HOME => go_home(app),
                menu::RELOAD => eval(app, "location.reload()"),
                menu::SETTINGS => eval(app, "window.underleafSettings && window.underleafSettings.open()"),
                menu::SAVE => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.save')"),
                menu::EXPORT_PDF => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.export-pdf')"),
                menu::VERSION_HISTORY => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.version-history')"),
                menu::TOGGLE_PANEL => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.toggle-page-settings')"),
                menu::SEARCH => eval(app, "window.dispatchEvent(new Event('underleaf:command-menu-open'))"),
                id if id.starts_with(menu::MARK_PREFIX) => {
                    let mark = serde_json::to_string(&id[menu::MARK_PREFIX.len()..]).unwrap_or_default();
                    eval(app, &format!("window.underleafEditor && window.underleafEditor.mark({mark})"));
                }
                id if id.starts_with(menu::RECENT_PREFIX) => open_recent(app, id[menu::RECENT_PREFIX.len()..].to_string()),
                id if menu::link_url(id).is_some() => {
                    if let Some(url) = menu::link_url(id).and_then(|u| u.parse::<url::Url>().ok()) {
                        open_outside(app, &url);
                    }
                }
                menu::CHECK_UPDATES => check_for_updates(app, true),
                menu::RESTART_TO_UPDATE => restart(app),
                _ => {}
            });
            create_window(&handle)?;
            start_engine(handle.clone());
            // Parse the bundled fonts now, so the first export is quick.
            std::thread::spawn(|| {
                print::fonts();
            });
            start_update_timer(handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Underleaf could not start its window");

    app.run(|app, event| match event {
        RunEvent::WindowEvent { event: WindowEvent::Resized(_), label, .. } if label == MAIN => {
            if let Some(w) = window(app) {
                let fullscreen = w.is_fullscreen().unwrap_or(false);
                let _ = w.eval(format!("document.documentElement.classList.toggle('mac-fullscreen', {fullscreen})"));
                let changed = {
                    let mut s = state(app);
                    std::mem::replace(&mut s.fullscreen, fullscreen) != fullscreen
                };
                if changed {
                    paint_window(app);
                }
            }
        }
        RunEvent::WindowEvent { event: WindowEvent::ThemeChanged(theme), label, .. } if label == MAIN => {
            if let Some(w) = window(app) {
                let translucent = cfg!(target_os = "macos") && {
                    let s = state(app);
                    !s.opaque && !s.fullscreen
                };
                if !translucent {
                    let _ = w.set_background_color(Some(background(theme)));
                }
            }
        }
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        RunEvent::Opened { urls } => {
            for url in urls {
                if let Ok(path) = url.to_file_path()
                    && documents::is_document_file(&path)
                {
                    open_document(app, path);
                }
            }
        }
        RunEvent::Exit => {
            let mut s = state(app);
            if let Some(mut engine) = s.engine.take() {
                engine.stop();
            }
            s.updater.apply_on_quit(false);
        }
        _ => {}
    });
}

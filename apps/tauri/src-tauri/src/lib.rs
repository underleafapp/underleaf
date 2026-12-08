//! The Underleaf desktop app: windows around the app's own pages (the installed
//! `underleaf` CLI serving the editor on 127.0.0.1). The Open browser is a small
//! fixed launcher window; each document opens in its own editor window.

mod agents;
mod approvals;
mod documents;
mod editor;
mod locations;
mod marketplace;
mod pages;
mod library;
mod mcp;
mod menu;
mod print;
mod typst;
mod updater;

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;

use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use crate::menu::MenuState;
use crate::updater::{UpdateResult, Updater};

/// The Open browser's window; the editor windows are `editor`, `editor-2`, ...
const LAUNCHER: &str = "launcher";
const SETTINGS_WINDOW: &str = "settings";
const SETTINGS_SIZE: (f64, f64) = (560.0, 440.0);
const EDITOR: &str = "editor";
/// The Open browser's window: small and fixed, like an IDE's welcome window.
const LAUNCHER_SIZE: (f64, f64) = (880.0, 540.0);
const EDITOR_SIZE: (f64, f64) = (1280.0, 860.0);
const EDITOR_MIN: (f64, f64) = (720.0, 480.0);

#[derive(Default)]
struct App {
    /// Files the app was started with, opened once its windows are up.
    pending: Vec<PathBuf>,
    updater: Updater,
    menu: MenuState,
    /// The open editor windows: label and document URL.
    editors: Vec<(String, String)>,
    /// The person's choice of window material (the onboarding's "Window" step):
    /// true is a translucent macOS material, false a solid window. Translucent until chosen.
    opaque: bool,
    /// Labels of the windows in full screen. There such a window is solid whatever the choice: there is
    /// no desktop behind it, and a see-through window dims and flashes when the menu bar slides in.
    fullscreen: HashSet<String>,
}

type State = Mutex<App>;

fn state(app: &AppHandle) -> std::sync::MutexGuard<'_, App> {
    app.state::<State>().inner().lock().unwrap_or_else(|e| e.into_inner())
}

fn launcher_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(LAUNCHER)
}

fn is_editor(label: &str) -> bool {
    label == EDITOR || label.starts_with("editor-")
}

fn editor_windows(app: &AppHandle) -> Vec<WebviewWindow> {
    app.webview_windows().into_values().filter(|w| is_editor(w.label())).collect()
}

/// The window the person is in (menu actions go there), else an editor, else the launcher.
fn focused_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false))
        .or_else(|| editor_windows(app).into_iter().next())
        .or_else(|| launcher_window(app))
}

fn background(theme: Theme) -> tauri::window::Color {
    match theme {
        Theme::Dark => tauri::window::Color(0x32, 0x32, 0x32, 0xff),
        _ => tauri::window::Color(0xf8, 0xf8, 0xf8, 0xff),
    }
}

/// What the page sees of the app (src/lib/desktop-app.ts reads it).
/// `printDocument` saves a PDF made by the Typst engine (print.rs).
fn bridge_script(app_version: &str) -> String {
    let platform = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        other => other,
    };
    let titlebar = if cfg!(target_os = "macos") { "{ height: 52, inset: 84 }" } else { "null" };
    format!(
        r#"(() => {{
  if (window.__UNDERLEAF_APP__ || !/^(127\.0\.0\.1|localhost|underleaf\.localhost)$/.test(location.hostname)) return
  const invoke = (cmd, args, options) => window.__TAURI_INTERNALS__.invoke(cmd, args, options)
  // A command that streams events back over a Tauri channel; resolves when the command returns.
  const stream = (start, onEvent) => {{
    const pending = new Map()
    let next = 0
    const id = window.__TAURI_INTERNALS__.transformCallback((chunk) => {{
      pending.set(chunk.index, chunk)
      while (pending.has(next)) {{
        const item = pending.get(next)
        pending.delete(next++)
        if (!item.end) onEvent(item.message)
      }}
    }})
    return start("__CHANNEL__:" + id)
  }}
  const listeners = new Set()
  window.__UNDERLEAF_APP__ = {{
    version: 3,
    appVersion: "{app_version}",
    shell: "tauri",
    platform: "{platform}",
    titlebar: {titlebar},
    setWindowMode: (mode) => invoke("set_window_mode", {{ mode }}),
    openEditor: (url) => invoke("open_editor", {{ url }}),
    openSettings: (section) => invoke("open_settings", {{ section }}),
    setWindowLook: (material, theme) => invoke("set_window_look", {{ material, theme }}),
    restartToUpdate: () => invoke("restart_to_update"),
    closeWindow: () => invoke("close_window"),
    printDocument: (request) => invoke("print_document", {{ request }}),
    pdfSizes: (request) => invoke("pdf_sizes", {{ request }}),
    typst: {{
      setImage: (key, bytes) => invoke("typst_set_image", bytes, {{ headers: {{ key: encodeURIComponent(key) }} }}),
      setFigures: (assets) => invoke("typst_set_figures", {{ assets }}),
      layout: (document) => invoke("typst_layout", {{ document }}),
      layoutDelta: (delta) => invoke("typst_layout_delta", {{ delta }}),
      pdf: (document, documentPath) => invoke("typst_pdf", {{ document, documentPath }}),
      png: (document, page, ppi, documentPath) => invoke("typst_png", {{ document, page, ppi, documentPath }}),
      pageCount: () => invoke("typst_page_count"),
    }},
    editor: {{
      open: (path) => invoke("editor_open", {{ path }}),
      save: (path, state, baseDigest) => invoke("editor_save", {{ path, state, baseDigest }}),
      saveDelta: (path, delta, baseDigest) => invoke("editor_save_delta", {{ path, delta, baseDigest }}),
      compareVersion: (path, version, currentContent) => invoke("editor_compare_version", {{ path, version, currentContent }}),
      close: (path) => invoke("editor_close", {{ path }}),
      versions: (path, before, limit) => invoke("editor_versions", {{ path, before, limit }}),
      version: (path, version) => invoke("editor_version", {{ path, version }}),
      checkpoint: (path, label) => invoke("editor_checkpoint", {{ path, label }}),
      chats: (path) => invoke("editor_chats", {{ path }}),
      saveChats: (path, chats) => invoke("editor_save_chats", {{ path, chats }}),
      upload: (path, key, contentType, bytes) => invoke("editor_upload", bytes, {{ headers: {{ path: encodeURIComponent(path), key, "x-content-type": contentType }} }}),
      onChanged: (listener) => {{
        const handler = window.__TAURI_INTERNALS__.transformCallback((event) => listener(event.payload))
        const registered = invoke("plugin:event|listen", {{ event: "editor-changed", target: {{ kind: "Any" }}, handler }})
        return () => {{ registered.then((eventId) => invoke("plugin:event|unlisten", {{ event: "editor-changed", eventId }})).catch(() => {{}}) }}
      }},
    }},
    library: {{
      list: (trashed) => invoke("library_list", {{ trashed }}),
      preview: (path) => invoke("library_preview", {{ path }}),
      templates: () => invoke("library_templates"),
      create: (title, template) => invoke("library_create", {{ title, template }}),
      open: (path) => invoke("library_open", {{ path }}),
      rename: (path, title) => invoke("library_rename", {{ path, title }}),
      duplicate: (path) => invoke("library_duplicate", {{ path }}),
      trash: (path) => invoke("library_trash", {{ path }}),
      restore: (path) => invoke("library_restore", {{ path }}),
      delete: (path) => invoke("library_delete", {{ path }}),
      import: (bytes) => invoke("library_import", bytes),
      export: (path) => invoke("library_export", {{ path }}),
    }},
    agents: {{
      list: () => invoke("agents_list"),
      run: (request, onEvent) => stream((events) => invoke("agents_run", {{ request, events }}), onEvent),
      cancel: (sessionId) => invoke("agents_cancel", {{ sessionId }}),
      approve: (id, allow) => invoke("agents_approve", {{ id, allow }}),
      onApproval: (listener) => {{
        const listen = (event, pick) => {{
          const handler = window.__TAURI_INTERNALS__.transformCallback((e) => listener(pick(e.payload)))
          const registered = invoke("plugin:event|listen", {{ event, target: {{ kind: "Any" }}, handler }})
          return () => {{ registered.then((eventId) => invoke("plugin:event|unlisten", {{ event, eventId }})).catch(() => {{}}) }}
        }}
        const stopOpen = listen("agents-approval", (payload) => ({{ type: "ask", ...payload }}))
        const stopClosed = listen("agents-approval-closed", (payload) => ({{ type: "closed", ...payload }}))
        return () => {{ stopOpen(); stopClosed() }}
      }},
      setup: (agent, login, onEvent) => stream((events) => invoke("agents_setup", {{ agent, login, events }}), onEvent),
      cancelSetup: (agent) => invoke("agents_setup_cancel", {{ agent }}),
      inlineAi: (request) => invoke("inline_ai", {{ request }}),
    }},
    mcp: {{
      status: (agent) => invoke("mcp_status", {{ agent }}),
      connect: (agent, enable) => invoke("mcp_connect", {{ agent, enable }}),
    }},
    markdown: {{
      parsePaste: (request) => invoke("markdown_parse_paste", {{ request }}),
    }},
    telemetry: {{
      status: () => invoke("telemetry_status"),
      setEnabled: (enabled) => invoke("telemetry_set_enabled", {{ enabled }}),
    }},
    onUpdateReady: (listener) => {{ listeners.add(listener); return () => listeners.delete(listener) }},
  }}
  const syncTelemetry = (payload) => {{
    const local = window.__UNDERLEAF_LOCAL__
    if (local && typeof local === "object") {{
      if (payload && payload.telemetry) local.telemetry = payload.telemetry
      else delete local.telemetry
    }}
    window.dispatchEvent(new Event("underleaf:analytics-consent"))
  }}
  const telemetryHandler = window.__TAURI_INTERNALS__.transformCallback((event) => syncTelemetry(event.payload))
  invoke("plugin:event|listen", {{ event: "telemetry-changed", target: {{ kind: "Any" }}, handler: telemetryHandler }}).catch(() => {{}})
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

/// Older pages sized the one window; windows now have their own sizes, so there is nothing to do.
#[tauri::command]
fn set_window_mode(_mode: String) {}

/// A translucent macOS material (the sidebar's) behind a page that leaves its
/// background clear, or a solid window. The launcher and the editor follow the
/// person's choice (`set_window_look`); it needs the window to be transparent.
/// A window in full screen is always solid.
fn paint_window(app: &AppHandle, w: &WebviewWindow) {
    let opaque = state(app).opaque || w.is_fullscreen().unwrap_or(false);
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
/// Takes effect at once, in every window.
#[tauri::command]
fn set_window_look(app: AppHandle, material: String, theme: String) {
    state(&app).opaque = material == "opaque";
    for w in app.webview_windows().into_values() {
        let _ = w.set_theme(match theme.as_str() {
            "light" => Some(Theme::Light),
            "dark" => Some(Theme::Dark),
            _ => None,
        });
        paint_window(&app, &w);
    }
}

/// Opens a document in its own editor window (or brings its window forward) and
/// closes the Open browser that asked.
#[tauri::command]
async fn open_editor(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with(pages::base_url()) {
        return Err("Not a document of this app.".into());
    }
    open_editor_window(&app, &url);
    Ok(())
}

/// Settings: a small fixed window of its own, made once and brought forward after.
#[tauri::command]
fn open_settings(app: AppHandle, section: Option<String>) {
    show_settings(&app, section);
}

fn show_settings(app: &AppHandle, section: Option<String>) {
    let base = pages::base_url();
    let section = section.filter(|s| matches!(s.as_str(), "general" | "agents" | "help" | "about"));
    let address = format!("{}/settings{}", base.trim_end_matches('/'), section.map(|s| format!("?section={s}")).unwrap_or_default());
    if let Some(w) = app.get_webview_window(SETTINGS_WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        if address.contains("section=") {
            let target = serde_json::to_string(&address).unwrap_or_default();
            let _ = w.eval(format!("location.href = {target}"));
        }
        return;
    }
    let Ok(url) = address.parse() else { return };
    let app = app.clone();
    // Windows are made off the menu's thread so the event loop is never waited on.
    std::thread::spawn(move || {
        if let Some(w) = build_settings(&app, url) {
            let _ = w.show();
            let _ = w.set_focus();
        }
    });
}

fn build_settings(app: &AppHandle, url: url::Url) -> Option<WebviewWindow> {
    let built = window_builder(app, SETTINGS_WINDOW, WebviewUrl::External(url))
        .title("Settings")
        .inner_size(SETTINGS_SIZE.0, SETTINGS_SIZE.1)
        .resizable(false)
        .maximizable(false)
        .center()
        .build()
        .ok()?;
    paint_window(app, &built);
    Some(built)
}

/// Makes the Settings window, hidden, once the first window is up, so that opening it later is only a
/// `show`. Closing it hides it again (see `RunEvent`), keeping its page loaded.
fn prewarm_settings(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1500));
        if app.get_webview_window(SETTINGS_WINDOW).is_some() {
            return;
        }
        if let Ok(url) = format!("{}/settings", pages::base_url()).parse() {
            let _ = build_settings(&app, url);
        }
    });
}

/// Closes the window that asked (Escape in Settings).
#[tauri::command]
fn close_window(window: tauri::WebviewWindow) {
    let _ = window.close();
}

#[tauri::command]
async fn print_document(app: AppHandle, request: print::PrintRequest) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || print::save_pdf(&app, request)).await.map_err(|e| e.to_string())?
}

/// The PDF's size at each compression level, for the export dialog's slider.
#[tauri::command]
async fn pdf_sizes(request: print::PrintRequest) -> Result<Vec<usize>, String> {
    tauri::async_runtime::spawn_blocking(move || print::pdf_sizes(&request)).await.map_err(|e| e.to_string())?
}

/// Is Underleaf registered with this agent ("claude" or "codex")?
#[tauri::command]
async fn mcp_status(agent: String) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || mcp::status(&agent)).await.map_err(|e| e.to_string())?
}

/// Registers or removes the Underleaf MCP server for this agent.
#[tauri::command]
async fn mcp_connect(agent: String, enable: bool) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || mcp::set_connected(&agent, enable)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn restart_to_update(app: AppHandle) {
    restart(&app);
}

#[tauri::command]
fn telemetry_status(app: AppHandle) -> serde_json::Value {
    let status = underleaf_editor::telemetry::status(&locations::config_dir(), &|name| std::env::var(name).ok());
    pages::telemetry_choice(&app.package_info().version.to_string(), &status)
}

#[tauri::command]
fn telemetry_set_enabled(app: AppHandle, enabled: bool) -> Result<serde_json::Value, String> {
    let status = underleaf_editor::telemetry::set_enabled(&locations::config_dir(), enabled, &|name| std::env::var(name).ok())
        .map_err(|e| e.to_string())?;
    let payload = pages::telemetry_choice(&app.package_info().version.to_string(), &status);
    let _ = app.emit("telemetry-changed", &payload);
    Ok(payload)
}

/// Runs a script in the window the person is in.
fn eval(app: &AppHandle, script: &str) {
    if let Some(w) = focused_window(app) {
        let _ = w.eval(script);
    }
}

fn eval_everywhere(app: &AppHandle, script: &str) {
    for w in app.webview_windows().into_values() {
        let _ = w.eval(script);
    }
}

fn navigate_window(app: &AppHandle, label: &str, url: &str) {
    if let (Some(w), Ok(url)) = (app.get_webview_window(label), url.parse()) {
        let _ = w.navigate(url);
    }
}

fn is_local(url: &url::Url) -> bool {
    pages::is_own(url)
        || matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "tauri.localhost"))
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

// ---- documents ----------------------------------------------------------------

/// Opens the files the app was started with.
fn open_pending(app: &AppHandle) {
    let pending = std::mem::take(&mut state(app).pending);
    for file in pending {
        open_document(app, file);
    }
}

fn open_document(app: &AppHandle, file: PathBuf) {
    let app = app.clone();
    std::thread::spawn(move || match documents::import_document(&file) {
        Ok(editor) => open_editor_window(&app, &editor),
        Err(message) => error_dialog(&app, "Underleaf could not open this file", &message),
    });
}

fn open_recent(app: &AppHandle, path: String) {
    let app = app.clone();
    std::thread::spawn(move || match documents::open_library_document(&path) {
        Ok(editor) => open_editor_window(&app, &editor),
        Err(message) => error_dialog(&app, "Underleaf could not open this document", &message),
    });
}

/// Refreshes File > Open Recent from the library, off the main thread.
fn refresh_recent(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let recent = documents::recent_documents(10);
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

/// File > New Document: a blank document straight into an editor window, from wherever the person is.
fn new_document(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || match documents::create_library_document("Untitled") {
        Ok(editor) => open_editor_window(&app, &editor),
        Err(message) => error_dialog(&app, "Underleaf could not make a document", &message),
    });
}

/// File > Open and All Documents: the Open browser, made or brought forward.
fn show_launcher(app: &AppHandle) {
    if let Some(w) = launcher_window(app) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return;
    }
    if let Ok(w) = create_launcher(app) {
        let _ = w.set_focus();
    }
}

/// Opens (or brings forward) the editor window of a document, then closes the Open browser.
fn open_editor_window(app: &AppHandle, url: &str) {
    let existing = state(app).editors.iter().find(|(_, open)| open == url).map(|(label, _)| label.clone());
    let editor = match existing.and_then(|label| app.get_webview_window(&label)) {
        Some(w) => Some(w),
        None => create_editor(app, url).ok(),
    };
    if let Some(w) = editor {
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Some(launcher) = launcher_window(app) {
            let _ = launcher.close();
        }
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
        // Downloads run without the lock; the updater is moved out and back.
        let mut updater = std::mem::take(&mut state(&app).updater);
        let current = app.package_info().version.to_string();
        let result = updater.check(&current);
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
                eval_everywhere(&app, &format!("window.__underleafUpdateReady && window.__underleafUpdateReady({arg})"));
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

/// What every window has: the page bridge, links, downloads and page-load work.
fn window_builder<'a>(app: &'a AppHandle, label: &str, url: WebviewUrl) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let navigation_app = app.clone();
    let new_window_app = app.clone();
    let new_window_label = label.to_string();
    let download_app = app.clone();
    let mut builder = WebviewWindowBuilder::new(app, label, url)
        .title("Underleaf")
        .visible(false)
        .disable_drag_drop_handler()
        .initialization_script(bridge_script(&app.package_info().version.to_string()))
        .on_navigation(move |url| {
            if is_local(url) {
                return true;
            }
            open_outside(&navigation_app, url);
            false
        })
        .on_new_window(move |url, _features| {
            // Links to the editor stay in this window; the rest open in the browser.
            if url.as_str().starts_with(pages::base_url()) {
                navigate_window(&new_window_app, &new_window_label, url.as_str());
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
            refresh_recent(app);
            let fullscreen = window.is_fullscreen().unwrap_or(false);
            let _ = window.eval(format!("document.documentElement.classList.toggle('mac-fullscreen', {fullscreen})"));
            let ready = state(app).menu.update_ready.clone();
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
    let theme = focused_window(app).and_then(|w| w.theme().ok()).unwrap_or(Theme::Light);
    builder = builder.background_color(background(theme));
    builder
}

/// The Open browser: small, fixed, centred, with no zoom.
fn create_launcher(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let url: url::Url = format!("{}/", pages::base_url()).parse().expect("the app's own address");
    let window = window_builder(app, LAUNCHER, WebviewUrl::External(url))
        .inner_size(LAUNCHER_SIZE.0, LAUNCHER_SIZE.1)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .center()
        .build()?;
    paint_window(app, &window);
    window.show()?;
    Ok(window)
}

/// A document's own window: resizable, remembering its size and place.
fn create_editor(app: &AppHandle, url: &str) -> Result<WebviewWindow, String> {
    let parsed: url::Url = url.parse().map_err(|_| "Not a document address.".to_string())?;
    let label = {
        let open = &state(app).editors;
        (1..).map(|n| if n == 1 { EDITOR.to_string() } else { format!("{EDITOR}-{n}") }).find(|l| !open.iter().any(|(taken, _)| taken == l)).unwrap_or_else(|| EDITOR.into())
    };
    let window = window_builder(app, &label, WebviewUrl::External(parsed))
        .inner_size(EDITOR_SIZE.0, EDITOR_SIZE.1)
        .min_inner_size(EDITOR_MIN.0, EDITOR_MIN.1)
        .resizable(true)
        .center()
        .build()
        .map_err(|e| e.to_string())?;
    state(app).editors.push((label, url.to_string()));
    paint_window(app, &window);
    window.show().map_err(|e| e.to_string())?;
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
            if let Some(w) = focused_window(app) {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin({
            use tauri_plugin_window_state::StateFlags;
            // Each editor window remembers its size and place; the launcher is always the same.
            tauri_plugin_window_state::Builder::default().with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED).with_denylist(&[LAUNCHER, SETTINGS_WINDOW]).build()
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        
        .manage(typst::Engine::default())
        .register_asynchronous_uri_scheme_protocol(pages::SCHEME, pages::handle)
        .manage(editor::Sessions::default())
        .manage(agents::Agents::default())
        .manage(approvals::Approvals::default())
        .manage(Mutex::new(App { pending: opened, ..Default::default() }))
        .invoke_handler(tauri::generate_handler![set_title, set_window_mode, set_window_look, open_editor, open_settings, restart_to_update, close_window, telemetry_status, telemetry_set_enabled, print_document, pdf_sizes, mcp_status, mcp_connect, editor::editor_open, editor::editor_save, editor::editor_save_delta, editor::editor_close, editor::editor_versions, editor::editor_version, editor::editor_compare_version, editor::editor_checkpoint, editor::editor_chats, editor::editor_save_chats, editor::editor_upload, editor::markdown_parse_paste, library::library_list, library::library_preview, library::library_templates, library::library_create, library::library_open, library::library_rename, library::library_duplicate, library::library_trash, library::library_restore, library::library_delete, library::library_import, library::library_export, agents::agents_list, agents::agents_run, agents::agents_cancel, approvals::agents_approve, agents::agents_setup, agents::agents_setup_cancel, agents::inline_ai, typst::typst_set_image, typst::typst_set_figures, typst::typst_layout, typst::typst_layout_delta, typst::typst_pdf, typst::typst_png, typst::typst_page_count])
        .setup(|app| {
            let handle = app.handle().clone();
            app.set_menu(menu::build(&handle, &MenuState::default())?)?;
            app.on_menu_event(|app, event| match event.id().as_ref() {
                menu::NEW_DOCUMENT => new_document(app),
                menu::IMPORT => choose_document(app),
                menu::OPEN_BROWSER | menu::HOME => show_launcher(app),
                menu::RELOAD => eval(app, "location.reload()"),
                menu::SETTINGS => show_settings(app, None),
                menu::SAVE => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.save')"),
                menu::CLOSE_WINDOW => {
                    if let Some(w) = focused_window(app) {
                        let _ = w.close();
                    }
                }
                menu::QUIT => app.exit(0),
                menu::ZOOM_IN => eval(app, "window.underleafZoom && window.underleafZoom.step(1)"),
                menu::ZOOM_OUT => eval(app, "window.underleafZoom && window.underleafZoom.step(-1)"),
                menu::ZOOM_FIT => eval(app, "window.underleafZoom && window.underleafZoom.fit()"),
                menu::EXPORT_PDF | menu::PRINT => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.export-pdf')"),
                menu::VERSION_HISTORY => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.version-history')"),
                menu::TOGGLE_PANEL => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.toggle-page-settings')"),
                menu::TOUR => eval(app, "window.dispatchEvent(new Event('underleaf:take-tour'))"),
                menu::FIND => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.find')"),
                menu::FIND_REPLACE => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.find-replace')"),
                menu::FIND_NEXT => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.find-next')"),
                menu::FIND_PREVIOUS => eval(app, "window.underleafEditor && window.underleafEditor.run('editor.find-previous')"),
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
            // The Open browser comes up first; files passed on the command line open as editors on top
            // of it (the launcher is closed once the first one is up).
            create_launcher(&handle)?;
            open_pending(&handle);
            // Parse the bundled fonts now, so the first export is quick.
            std::thread::spawn(|| {
                print::fonts();
            });
            agents::Agents::warm_up(&handle);
            prewarm_settings(&handle);
            start_update_timer(handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Underleaf could not start its window");

    app.run(|app, event| match event {
        RunEvent::WindowEvent { event: WindowEvent::Resized(_), label, .. } => {
            if let Some(w) = app.get_webview_window(&label) {
                let fullscreen = w.is_fullscreen().unwrap_or(false);
                let _ = w.eval(format!("document.documentElement.classList.toggle('mac-fullscreen', {fullscreen})"));
                let changed = {
                    let mut s = state(app);
                    if fullscreen { s.fullscreen.insert(label.clone()) } else { s.fullscreen.remove(&label) }
                };
                if changed {
                    paint_window(app, &w);
                }
            }
        }
        RunEvent::WindowEvent { event: WindowEvent::ThemeChanged(theme), label, .. } => {
            if let Some(w) = app.get_webview_window(&label) {
                let translucent = cfg!(target_os = "macos") && !state(app).opaque && !w.is_fullscreen().unwrap_or(false);
                if !translucent {
                    let _ = w.set_background_color(Some(background(theme)));
                }
            }
        }
        // Closing the last editor brings the Open browser back, made before the editor goes so the app never has no window.
        RunEvent::WindowEvent { event: WindowEvent::CloseRequested { .. }, label, .. } if is_editor(&label) => {
            if editor_windows(app).len() <= 1 && launcher_window(app).is_none() {
                if cfg!(target_os = "macos") {
                    let _ = create_launcher(app);
                } else {
                    let handle = app.clone();
                    std::thread::spawn(move || {
                        let _ = create_launcher(&handle);
                    });
                }
            }
        }
        // Settings is kept loaded and hidden, so opening it again is instant.
        RunEvent::WindowEvent { event: WindowEvent::CloseRequested { api, .. }, label, .. } if label == SETTINGS_WINDOW => {
            api.prevent_close();
            if let Some(w) = app.get_webview_window(&label) {
                let _ = w.hide();
            }
        }
        RunEvent::WindowEvent { event: WindowEvent::Destroyed, label, .. } => {
            app.state::<typst::Engine>().close_window(&label);
            {
                let mut s = state(app);
                s.editors.retain(|(open, _)| *open != label);
                s.fullscreen.remove(&label);
            }
            // Where closing the last window quits, the hidden Settings window must not keep the app alive.
            if !cfg!(target_os = "macos") && label != SETTINGS_WINDOW && app.webview_windows().keys().all(|l| l == SETTINGS_WINDOW) {
                app.exit(0);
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
            state(app).updater.apply_on_quit(false);
        }
        _ => {}
    });
}

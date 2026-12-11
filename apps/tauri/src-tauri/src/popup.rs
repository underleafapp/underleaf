//! Menus and confirmations the page asks the system to draw: right-click and
//! button menus are real system menus (NSMenu, Win32, GTK), and a question such
//! as "Delete for good?" is a system alert. The page reaches them through
//! `window.__UNDERLEAF_APP__.native` (src/lib/native-ui.ts).

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};

use parking_lot::Mutex;
use serde::Deserialize;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, LogicalPosition, Manager, Runtime, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// Ids of popup items carry the menu's number and the page's own id after this prefix.
pub const PREFIX: &str = "popup:";

/// One row of a popup menu, as the page describes it.
#[derive(Deserialize, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PopupItem {
    /// What the call returns when this row is chosen. Rows without one are separators or submenus.
    pub id: Option<String>,
    pub label: String,
    pub separator: bool,
    pub disabled: bool,
    /// Draws a check mark beside the row.
    pub checked: Option<bool>,
    /// Shown at the end of the row, in Tauri's form ("CmdOrCtrl+D").
    pub accelerator: Option<String>,
    /// A non-empty list makes the row a submenu.
    pub items: Vec<PopupItem>,
}

/// The menus that are open and the answer each is waiting for. Only one is open at a time.
#[derive(Default)]
pub struct Popups {
    next: AtomicU64,
    waiting: Mutex<HashMap<u64, Sender<Option<String>>>>,
}

impl Popups {
    fn answer(&self, token: u64, chosen: Option<String>) {
        if let Some(sender) = self.waiting.lock().remove(&token) {
            let _ = sender.send(chosen);
        }
    }
}

/// A popup row was chosen (lib.rs routes every `popup:` menu event here).
pub fn chosen<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let Some((token, item)) = id.strip_prefix(PREFIX).and_then(|rest| rest.split_once(':')) else { return };
    let Ok(token) = token.parse() else { return };
    app.state::<Popups>().answer(token, Some(item.to_string()));
}

/// Labels are plain text: an `&` would otherwise mark a mnemonic on Windows and Linux.
fn label(text: &str) -> String {
    text.replace('&', "&&")
}

fn build_items<R: Runtime>(app: &AppHandle<R>, token: u64, items: &[PopupItem]) -> tauri::Result<Vec<Box<dyn IsMenuItem<R>>>> {
    let mut built: Vec<Box<dyn IsMenuItem<R>>> = Vec::with_capacity(items.len());
    for item in items {
        if item.separator {
            // A separator first, last or after another separator draws as an empty gap.
            let after_separator = built.last().is_none_or(|last| last.kind().as_predefined_menuitem().is_some());
            if !after_separator {
                built.push(Box::new(PredefinedMenuItem::separator(app)?));
            }
            continue;
        }
        if !item.items.is_empty() {
            let children = build_items(app, token, &item.items)?;
            let refs: Vec<&dyn IsMenuItem<R>> = children.iter().map(|c| c.as_ref()).collect();
            let submenu = Submenu::with_items(app, label(&item.label), !item.disabled, &refs)?;
            built.push(Box::new(submenu));
            continue;
        }
        let id = format!("{PREFIX}{token}:{}", item.id.as_deref().unwrap_or(&item.label));
        match item.checked {
            Some(checked) => built.push(Box::new(CheckMenuItem::with_id(app, id, label(&item.label), !item.disabled, checked, item.accelerator.as_deref())?)),
            None => built.push(Box::new(MenuItem::with_id(app, id, label(&item.label), !item.disabled, item.accelerator.as_deref())?)),
        }
    }
    if built.last().is_some_and(|last| last.kind().as_predefined_menuitem().is_some()) {
        built.pop();
    }
    Ok(built)
}

/// Shows a system menu at `x`, `y` (CSS pixels from the window's top left, which
/// are the window's logical pixels) or at the pointer, and returns the id of the
/// chosen row, or null when the menu was dismissed.
///
/// macOS and Windows hold the menu open inside the call and queue the chosen
/// row's event before it returns, so a task queued after it answers a dismissed
/// menu. GTK returns at once and never reports a dismissal; there the menu is
/// placed at the pointer and the next menu answers the last one with null.
#[tauri::command]
pub async fn native_menu(window: WebviewWindow, popups: State<'_, Popups>, items: Vec<PopupItem>, x: Option<f64>, y: Option<f64>) -> Result<Option<String>, String> {
    let token = popups.next.fetch_add(1, Ordering::Relaxed);
    let (sender, receiver) = channel();
    {
        let mut waiting = popups.waiting.lock();
        for (_, older) in waiting.drain() {
            let _ = older.send(None);
        }
        waiting.insert(token, sender);
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let shown = (|| -> tauri::Result<()> {
            let rows = build_items(&app, token, &items)?;
            let refs: Vec<&dyn IsMenuItem<_>> = rows.iter().map(|r| r.as_ref()).collect();
            let menu = Menu::with_items(&app, &refs)?;
            match (x, y) {
                (Some(x), Some(y)) if !cfg!(target_os = "linux") => window.popup_menu_at(&menu, LogicalPosition::new(x, y)),
                _ => window.popup_menu(&menu),
            }
        })();
        if shown.is_err() {
            app.state::<Popups>().answer(token, None);
        } else if !cfg!(target_os = "linux") {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || handle.state::<Popups>().answer(token, None));
        }
        receiver.recv().ok().flatten()
    })
    .await
    .map_err(|e| e.to_string())
}

/// Asks a yes or no question in a system alert attached to the window; true for the confirming button.
#[tauri::command]
pub async fn native_confirm(window: WebviewWindow, title: String, message: String, confirm: Option<String>, destructive: Option<bool>) -> Result<bool, String> {
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let confirm = confirm.unwrap_or_else(|| "OK".into());
        app.dialog()
            .message(message)
            .title(title)
            .parent(&window)
            .kind(if destructive.unwrap_or(false) { MessageDialogKind::Warning } else { MessageDialogKind::Info })
            .buttons(MessageDialogButtons::OkCancelCustom(confirm, "Cancel".into()))
            .blocking_show()
    })
    .await
    .map_err(|e| e.to_string())
}

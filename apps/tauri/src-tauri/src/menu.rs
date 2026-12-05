//! The app menu. Actions are handled in lib.rs by id.

use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};

pub const NEW_DOCUMENT: &str = "new-document";
pub const IMPORT: &str = "import";
pub const HOME: &str = "home";
pub const CHECK_UPDATES: &str = "check-updates";
pub const RESTART_TO_UPDATE: &str = "restart-to-update";
pub const RELOAD: &str = "reload";

#[derive(Clone, Default)]
pub struct MenuState {
    pub update_ready: Option<String>,
    pub checking: bool,
}

fn update_item<R: Runtime>(app: &AppHandle<R>, state: &MenuState) -> tauri::Result<MenuItem<R>> {
    match &state.update_ready {
        Some(version) => MenuItem::with_id(app, RESTART_TO_UPDATE, format!("Restart to Update to {version}"), true, None::<&str>),
        None => MenuItem::with_id(
            app,
            CHECK_UPDATES,
            if state.checking { "Checking for Updates…" } else { "Check for Updates…" },
            !state.checking,
            None::<&str>,
        ),
    }
}

pub fn build<R: Runtime>(app: &AppHandle<R>, state: &MenuState) -> tauri::Result<Menu<R>> {
    let about = PredefinedMenuItem::about(app, None, Some(AboutMetadata { name: Some("Underleaf".into()), ..Default::default() }))?;
    let sep = || PredefinedMenuItem::separator(app);

    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &MenuItem::with_id(app, NEW_DOCUMENT, "New Document", true, Some("CmdOrCtrl+N"))?,
            &MenuItem::with_id(app, IMPORT, "Import…", true, Some("CmdOrCtrl+O"))?,
            &MenuItem::with_id(app, HOME, "All Documents", true, Some("CmdOrCtrl+Shift+D"))?,
            &sep()?,
            &if cfg!(target_os = "macos") { PredefinedMenuItem::close_window(app, None)? } else { PredefinedMenuItem::quit(app, None)? },
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &sep()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[&MenuItem::with_id(app, RELOAD, "Reload", true, Some("CmdOrCtrl+R"))?, &sep()?, &PredefinedMenuItem::fullscreen(app, None)?],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?],
    )?;

    if cfg!(target_os = "macos") {
        let app_menu = Submenu::with_items(
            app,
            "Underleaf",
            true,
            &[
                &about,
                &update_item(app, state)?,
                &sep()?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &sep()?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;
        Menu::with_items(app, &[&app_menu, &file, &edit, &view, &window])
    } else {
        let help = Submenu::with_items(app, "Help", true, &[&update_item(app, state)?, &about])?;
        Menu::with_items(app, &[&file, &edit, &view, &window, &help])
    }
}

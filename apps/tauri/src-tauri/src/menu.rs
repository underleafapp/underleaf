//! The app menu. Actions are handled in lib.rs by id.

use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};

pub const NEW_DOCUMENT: &str = "new-document";
pub const IMPORT: &str = "import";
pub const OPEN_BROWSER: &str = "open-browser";
pub const HOME: &str = "home";
pub const SETTINGS: &str = "settings";
pub const CHECK_UPDATES: &str = "check-updates";
pub const RESTART_TO_UPDATE: &str = "restart-to-update";
pub const RELOAD: &str = "reload";
pub const SAVE: &str = "save";
pub const PRINT: &str = "print";
pub const CLOSE_WINDOW: &str = "close-window";
pub const QUIT: &str = "quit";
pub const ZOOM_IN: &str = "zoom-in";
pub const ZOOM_OUT: &str = "zoom-out";
pub const ZOOM_FIT: &str = "zoom-fit";
pub const EXPORT_PDF: &str = "export-pdf";
pub const VERSION_HISTORY: &str = "version-history";
pub const TOUR: &str = "tour";
pub const SEARCH: &str = "search";
pub const FIND: &str = "find";
pub const FIND_REPLACE: &str = "find-replace";
pub const FIND_NEXT: &str = "find-next";
pub const FIND_PREVIOUS: &str = "find-previous";
pub const TOGGLE_PANEL: &str = "toggle-panel";
/// Format items carry the mark they toggle after this prefix.
pub const MARK_PREFIX: &str = "mark:";
/// Open Recent items carry the document's library path after this prefix.
pub const RECENT_PREFIX: &str = "recent:";
/// Help items carry the page they open after this prefix.
pub const LINK_PREFIX: &str = "link:";

const SITE: &str = "https://underleaf.xyz";

/// Pages the Help menu opens; Settings lists the same ones (`src/features/settings/support-links.ts`).
const HELP_LINKS: [(&str, &str); 4] = [
    ("Underleaf Help", "/help"),
    ("Release Notes", "/blog"),
    ("Privacy Policy", "/privacy"),
    ("Terms of Service", "/terms"),
];

pub fn link_url(id: &str) -> Option<String> {
    let target = id.strip_prefix(LINK_PREFIX)?;
    Some(if target.starts_with('/') { format!("{SITE}{target}") } else { target.to_string() })
}

#[derive(Clone, Default)]
pub struct MenuState {
    pub update_ready: Option<String>,
    pub checking: bool,
    /// Library path and title of the most recent documents, newest first.
    pub recent: Vec<(String, String)>,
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

/// Close Window: the system's own item on macOS (Cmd+W); Ctrl+W elsewhere.
fn close_window_item<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Box<dyn tauri::menu::IsMenuItem<R>>> {
    if cfg!(target_os = "macos") {
        Ok(Box::new(PredefinedMenuItem::close_window(app, None)?))
    } else {
        Ok(Box::new(item(app, CLOSE_WINDOW, "Close Window", Some("CmdOrCtrl+W"))?))
    }
}

fn item<R: Runtime>(app: &AppHandle<R>, id: &str, label: &str, accelerator: Option<&str>) -> tauri::Result<MenuItem<R>> {
    MenuItem::with_id(app, id, label, true, accelerator)
}

pub fn build<R: Runtime>(app: &AppHandle<R>, state: &MenuState) -> tauri::Result<Menu<R>> {
    let about = PredefinedMenuItem::about(app, None, Some(AboutMetadata { name: Some("Underleaf".into()), ..Default::default() }))?;
    let sep = || PredefinedMenuItem::separator(app);

    // Open Recent: the library's newest documents, then All Documents.
    let recent = Submenu::new(app, "Open Recent", true)?;
    if state.recent.is_empty() {
        recent.append(&MenuItem::new(app, "No Recent Documents", false, None::<&str>)?)?;
    }
    for (path, title) in &state.recent {
        let label = if title.trim().is_empty() { "Untitled" } else { title.as_str() };
        recent.append(&MenuItem::with_id(app, format!("{RECENT_PREFIX}{path}"), label, true, None::<&str>)?)?;
    }
    recent.append(&sep()?)?;
    recent.append(&item(app, HOME, "All Documents", Some("CmdOrCtrl+Shift+D"))?)?;

    let mut file_items: Vec<Box<dyn tauri::menu::IsMenuItem<R>>> = vec![
        Box::new(item(app, NEW_DOCUMENT, "New Document", Some("CmdOrCtrl+N"))?),
        Box::new(item(app, OPEN_BROWSER, "Open…", Some("CmdOrCtrl+O"))?),
        Box::new(recent),
        Box::new(item(app, IMPORT, "Import…", None)?),
        Box::new(sep()?),
        close_window_item(app)?,
        Box::new(item(app, SAVE, "Save", Some("CmdOrCtrl+S"))?),
        Box::new(item(app, EXPORT_PDF, "Export as PDF…", Some("CmdOrCtrl+Shift+E"))?),
        Box::new(item(app, PRINT, "Print…", Some("CmdOrCtrl+P"))?),
        Box::new(item(app, VERSION_HISTORY, "Version History…", Some("CmdOrCtrl+Alt+Y"))?),
    ];
    if !cfg!(target_os = "macos") {
        file_items.push(Box::new(sep()?));
        file_items.push(Box::new(item(app, SETTINGS, "Settings…", Some("CmdOrCtrl+,"))?));
        file_items.push(Box::new(item(app, QUIT, "Quit", Some("CmdOrCtrl+Q"))?));
    }
    let file_refs: Vec<&dyn tauri::menu::IsMenuItem<R>> = file_items.iter().map(|i| i.as_ref()).collect();
    let file = Submenu::with_items(app, "File", true, &file_refs)?;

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
            &sep()?,
            &item(app, FIND, "Find…", Some("CmdOrCtrl+F"))?,
            &item(app, FIND_NEXT, "Find Next", Some("CmdOrCtrl+G"))?,
            &item(app, FIND_PREVIOUS, "Find Previous", Some("CmdOrCtrl+Shift+G"))?,
            &item(app, FIND_REPLACE, "Find and Replace…", Some("CmdOrCtrl+Alt+F"))?,
            &sep()?,
            &item(app, SEARCH, "Command Menu…", Some("CmdOrCtrl+K"))?,
        ],
    )?;
    let format = Submenu::with_items(
        app,
        "Format",
        true,
        &[
            &item(app, &format!("{MARK_PREFIX}bold"), "Bold", Some("CmdOrCtrl+B"))?,
            &item(app, &format!("{MARK_PREFIX}italic"), "Italic", Some("CmdOrCtrl+I"))?,
            &item(app, &format!("{MARK_PREFIX}underline"), "Underline", Some("CmdOrCtrl+U"))?,
            &item(app, &format!("{MARK_PREFIX}strikethrough"), "Strikethrough", Some("CmdOrCtrl+Shift+X"))?,
            &item(app, &format!("{MARK_PREFIX}code"), "Code", Some("CmdOrCtrl+E"))?,
            &sep()?,
            &item(app, &format!("{MARK_PREFIX}subscript"), "Subscript", None)?,
            &item(app, &format!("{MARK_PREFIX}superscript"), "Superscript", None)?,
            &item(app, &format!("{MARK_PREFIX}highlight"), "Highlight", Some("CmdOrCtrl+Shift+H"))?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &item(app, TOGGLE_PANEL, "Show or Hide Side Panel", Some("CmdOrCtrl+Alt+P"))?,
            &item(app, ZOOM_IN, "Zoom In", Some("CmdOrCtrl+="))?,
            &item(app, ZOOM_OUT, "Zoom Out", Some("CmdOrCtrl+-"))?,
            &item(app, ZOOM_FIT, "Fit to Window", Some("CmdOrCtrl+0"))?,
            &sep()?,
            &item(app, RELOAD, "Reload", Some("CmdOrCtrl+R"))?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?],
    )?;
    let help = Submenu::new(app, "Help", true)?;
    help.append(&item(app, TOUR, "Take the Tour", None)?)?;
    help.append(&sep()?)?;
    for (label, target) in HELP_LINKS {
        help.append(&item(app, &format!("{LINK_PREFIX}{target}"), label, None)?)?;
    }
    help.append(&sep()?)?;
    help.append(&item(app, &format!("{LINK_PREFIX}mailto:support@underleaf.xyz"), "Contact Support", None)?)?;
    help.append(&item(app, &format!("{LINK_PREFIX}https://github.com/underleafapp/underleaf/issues"), "Report an Issue", None)?)?;

    if cfg!(target_os = "macos") {
        let app_menu = Submenu::with_items(
            app,
            "Underleaf",
            true,
            &[
                &about,
                &update_item(app, state)?,
                &sep()?,
                &item(app, SETTINGS, "Settings…", Some("CmdOrCtrl+,"))?,
                &sep()?,
                &PredefinedMenuItem::services(app, None)?,
                &sep()?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &sep()?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;
        let menu = Menu::with_items(app, &[&app_menu, &file, &edit, &format, &view, &window, &help])?;
        #[cfg(target_os = "macos")]
        {
            let _ = window.set_as_windows_menu_for_nsapp();
            let _ = help.set_as_help_menu_for_nsapp();
        }
        Ok(menu)
    } else {
        help.append(&sep()?)?;
        help.append(&update_item(app, state)?)?;
        help.append(&about)?;
        Menu::with_items(app, &[&file, &edit, &format, &view, &window, &help])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn help_links_resolve() {
        assert_eq!(link_url("link:/help").as_deref(), Some("https://underleaf.xyz/help"));
        assert_eq!(link_url("link:mailto:support@underleaf.xyz").as_deref(), Some("mailto:support@underleaf.xyz"));
        assert_eq!(link_url("save"), None);
    }
}

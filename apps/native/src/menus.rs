//! The menu bar, item for item as main's (`apps/tauri/src-tauri/src/menu.rs`). Each item
//! runs the same action as its key, so menus and keys never disagree.

use gpui::{App, Menu, MenuItem, OsAction};

use crate::viewer::*;

/// The newest documents in the library, for File > Open Recent.
fn recent() -> Vec<(String, String)> {
    let library = underleaf_editor::library::Library::new(crate::home::library_dir());
    let listing = library.list(&[], false);
    listing["files"]
        .as_array()
        .into_iter()
        .flatten()
        .take(10)
        .filter_map(|f| {
            let path = library.absolute(f["path"].as_str()?).ok()?;
            let title = f["title"].as_str().filter(|t| !t.trim().is_empty()).unwrap_or("Untitled").to_string();
            Some((path.to_string_lossy().into_owned(), title))
        })
        .collect()
}

pub fn install(cx: &mut App) {
    let mut recent_items: Vec<MenuItem> = recent().into_iter().map(|(path, title)| MenuItem::action(title, OpenRecent(path))).collect();
    if recent_items.is_empty() {
        recent_items.push(MenuItem::action("No Recent Documents", Noop).disabled(true));
    }
    recent_items.push(MenuItem::separator());
    recent_items.push(MenuItem::action("All Documents", GoHome));

    let mut file = vec![
        MenuItem::action("New Document", NewDocument),
        MenuItem::action("Open…", OpenFile),
        MenuItem::submenu(Menu::new("Open Recent").items(recent_items)),
        MenuItem::action("Import…", Import),
        MenuItem::separator(),
        MenuItem::action("Close Window", CloseWindow),
        MenuItem::action("Save", Save),
        MenuItem::action("Export as PDF…", ExportPdf),
        MenuItem::action("Print…", Print),
        MenuItem::action("Version History…", VersionHistory),
    ];
    if !cfg!(target_os = "macos") {
        file.extend([MenuItem::separator(), MenuItem::action("Settings…", OpenSettings), MenuItem::action("Quit", Quit)]);
    }
    let link = |label: &'static str, href: &'static str| MenuItem::action(label, OpenLink(href.into()));
    let mut help = vec![
        MenuItem::action("Take the Tour", TakeTour),
        MenuItem::separator(),
        link("Underleaf Help", "https://underleaf.xyz/help"),
        link("Release Notes", "https://underleaf.xyz/blog"),
        link("Privacy Policy", "https://underleaf.xyz/privacy"),
        link("Terms of Service", "https://underleaf.xyz/terms"),
        MenuItem::separator(),
        link("Contact Support", "mailto:support@underleaf.xyz"),
        link("Report an Issue", "https://github.com/underleafapp/underleaf/issues"),
    ];
    if !cfg!(target_os = "macos") {
        help.extend([MenuItem::separator(), MenuItem::action("About Underleaf", OpenAbout)]);
    }
    let mut menus = Vec::new();
    if cfg!(target_os = "macos") {
        menus.push(Menu::new("Underleaf").items([
            MenuItem::action("About Underleaf", OpenAbout),
            MenuItem::separator(),
            MenuItem::action("Settings…", OpenSettings),
            MenuItem::separator(),
            MenuItem::os_submenu("Services", gpui::SystemMenuType::Services),
            MenuItem::separator(),
            MenuItem::action("Hide Underleaf", Hide),
            MenuItem::action("Hide Others", HideOthers),
            MenuItem::action("Show All", ShowAll),
            MenuItem::separator(),
            MenuItem::action("Quit Underleaf", Quit),
        ]));
    }
    menus.extend([
        Menu::new("File").items(file),
        Menu::new("Edit").items([
            MenuItem::os_action("Undo", Undo, OsAction::Undo),
            MenuItem::os_action("Redo", Redo, OsAction::Redo),
            MenuItem::separator(),
            MenuItem::os_action("Cut", Cut, OsAction::Cut),
            MenuItem::os_action("Copy", Copy, OsAction::Copy),
            MenuItem::os_action("Paste", Paste, OsAction::Paste),
            MenuItem::os_action("Select All", SelectAll, OsAction::SelectAll),
            MenuItem::separator(),
            MenuItem::action("Find…", Find),
            MenuItem::action("Find Next", FindNext),
            MenuItem::action("Find Previous", FindPrevious),
            MenuItem::action("Find and Replace…", FindReplace),
            MenuItem::action("Find by Meaning…", FindByMeaning),
            MenuItem::separator(),
            MenuItem::action("Command Menu…", CommandPalette),
        ]),
        Menu::new("Format").items([
            MenuItem::action("Bold", ToggleBold),
            MenuItem::action("Italic", ToggleItalic),
            MenuItem::action("Underline", ToggleUnderline),
            MenuItem::action("Strikethrough", ToggleStrikethrough),
            MenuItem::action("Code", ToggleCode),
            MenuItem::separator(),
            MenuItem::action("Subscript", ToggleSubscript),
            MenuItem::action("Superscript", ToggleSuperscript),
            MenuItem::action("Highlight", ToggleHighlight),
            MenuItem::separator(),
            MenuItem::action("Link…", InsertLink),
            MenuItem::action("Page Break", PageBreak),
        ]),
        Menu::new("View").items([
            MenuItem::action("Show or Hide Side Panel", ToggleSidebar),
            MenuItem::action("Zoom In", ZoomIn),
            MenuItem::action("Zoom Out", ZoomOut),
            MenuItem::action("Fit to Window", ZoomFit),
            MenuItem::separator(),
            MenuItem::action("Reload", Reload),
        ]),
        Menu::new("Window").items([MenuItem::action("Minimize", Minimize), MenuItem::action("Zoom", Maximize)]),
        Menu::new("Help").items(help),
    ]);
    cx.set_menus(menus);
}

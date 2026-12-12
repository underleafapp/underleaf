//! The menu bar (macOS) and the menus' shortcuts. Each item runs the same
//! action as its key, so menus and keys never disagree.

use gpui::{App, Menu, MenuItem, OsAction};

use crate::viewer::*;

pub fn install(cx: &mut App) {
    cx.set_menus([
        Menu::new("Underleaf").items([MenuItem::action("Quit Underleaf", Quit)]),
        Menu::new("File").items([
            MenuItem::action("New Document", NewDocument),
            MenuItem::action("Open…", OpenFile),
            MenuItem::action("All Documents", GoHome),
            MenuItem::separator(),
            MenuItem::action("Export PDF…", ExportPdf),
        ]),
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
            MenuItem::action("Find by Meaning…", FindByMeaning),
            MenuItem::action("Find Next", FindNext),
            MenuItem::action("Find Previous", FindPrevious),
        ]),
        Menu::new("Format").items([
            MenuItem::action("Bold", ToggleBold),
            MenuItem::action("Italic", ToggleItalic),
            MenuItem::action("Underline", ToggleUnderline),
            MenuItem::separator(),
            MenuItem::action("Link…", InsertLink),
            MenuItem::action("Page Break", PageBreak),
            MenuItem::separator(),
            MenuItem::action("Indent", Indent),
            MenuItem::action("Outdent", Outdent),
        ]),
        Menu::new("View").items([
            MenuItem::action("Command Palette", CommandPalette),
            MenuItem::separator(),
            MenuItem::action("Outline", ToggleOutline),
            MenuItem::action("Sidebar", ToggleSidebar),
            MenuItem::separator(),
            MenuItem::action("Zoom In", ZoomIn),
            MenuItem::action("Zoom Out", ZoomOut),
            MenuItem::action("Actual Size", ZoomReset),
        ]),
    ]);
}

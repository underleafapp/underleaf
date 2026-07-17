use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use tauri::{Emitter, Manager};

#[derive(Debug, Serialize, Deserialize)]
pub struct RecentFile {
    pub path: String,
    pub title: String,
    pub timestamp: u64,
}

#[tauri::command]
fn open_file_dialog(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let file = app
        .dialog()
        .file()
        .add_filter("Talex Documents", &["talex"])
        .add_filter("All Files", &["*"])
        .blocking_pick_file();
    Ok(file.and_then(|f| f.as_path().map(|p| p.to_string_lossy().to_string())))
}

#[tauri::command]
fn save_file_dialog(app: tauri::AppHandle, default_name: String) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let file = app
        .dialog()
        .file()
        .add_filter("Talex Documents", &["talex"])
        .set_file_name(&default_name)
        .blocking_save_file();
    Ok(file.and_then(|f| f.as_path().map(|p| p.to_string_lossy().to_string())))
}

#[tauri::command]
fn read_talex_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Failed to read file: {}", e))
}

#[tauri::command]
fn write_talex_file(path: String, data: String) -> Result<(), String> {
    fs::write(&path, &data).map_err(|e| format!("Failed to write file: {}", e))
}

#[tauri::command]
fn read_image_file_base64(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("Failed to read image: {}", e))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
}

#[tauri::command]
fn get_app_data_dir(app: tauri::AppHandle) -> Result<String, String> {
    let path = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to get app data dir: {}", e))?;
    fs::create_dir_all(&path).ok();
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn get_documents_dir(app: tauri::AppHandle) -> Result<String, String> {
    let path = app
        .path()
        .document_dir()
        .map_err(|e| format!("Failed to get documents dir: {}", e))?;
    let talex_dir = path.join("Talex");
    fs::create_dir_all(&talex_dir).ok();
    Ok(talex_dir.to_string_lossy().to_string())
}

#[tauri::command]
fn list_directory(path: String) -> Result<Vec<String>, String> {
    let entries = fs::read_dir(&path)
        .map_err(|e| format!("Failed to read directory: {}", e))?;
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
        if entry.path().extension().map(|e| e == "talex").unwrap_or(false) {
            files.push(entry.path().to_string_lossy().to_string());
        }
    }
    Ok(files)
}

#[tauri::command]
fn delete_file(path: String) -> Result<(), String> {
    fs::remove_file(&path).map_err(|e| format!("Failed to delete file: {}", e))
}

fn setup_menu(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::menu::*;

    let new_item = MenuItemBuilder::with_id("new-draft", "New Draft")
        .accelerator("CmdOrCtrl+N")
        .build(app)?;
    let open_item = MenuItemBuilder::with_id("open-file", "Open File…")
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let save_item = MenuItemBuilder::with_id("save", "Save")
        .accelerator("CmdOrCtrl+S")
        .build(app)?;
    let export_item = MenuItemBuilder::with_id("export-pdf", "Export PDF")
        .accelerator("CmdOrCtrl+Return")
        .build(app)?;
    let download_item = MenuItemBuilder::with_id("download-pdf", "Download PDF")
        .accelerator("CmdOrCtrl+Shift+Return")
        .build(app)?;

    let file_menu = SubmenuBuilder::new(app, "File")
        .item(&new_item)
        .separator()
        .item(&open_item)
        .separator()
        .item(&save_item)
        .separator()
        .item(&export_item)
        .item(&download_item)
        .build()?;

    let undo_item = MenuItemBuilder::with_id("undo", "Undo")
        .accelerator("CmdOrCtrl+Z")
        .build(app)?;
    let redo_item = MenuItemBuilder::with_id("redo", "Redo")
        .accelerator("CmdOrCtrl+Shift+Z")
        .build(app)?;
    let history_item = MenuItemBuilder::with_id("version-history", "Version History")
        .accelerator("CmdOrCtrl+H")
        .build(app)?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .item(&undo_item)
        .item(&redo_item)
        .separator()
        .cut()
        .copy()
        .paste()
        .separator()
        .item(&history_item)
        .build()?;

    let toggle_blocks_item = MenuItemBuilder::with_id("toggle-blocks", "Toggle Blocks Panel")
        .accelerator("CmdOrCtrl+B")
        .build(app)?;
    let toggle_preview_item = MenuItemBuilder::with_id("toggle-preview", "Toggle Preview Panel")
        .accelerator("CmdOrCtrl+J")
        .build(app)?;

    let light_theme = MenuItemBuilder::with_id("theme-light", "Light").build(app)?;
    let dark_theme = MenuItemBuilder::with_id("theme-dark", "Dark").build(app)?;
    let system_theme = MenuItemBuilder::with_id("theme-system", "System").build(app)?;
    let theme_menu = SubmenuBuilder::new(app, "Theme")
        .item(&light_theme)
        .item(&dark_theme)
        .item(&system_theme)
        .build()?;

    let toolbar_item = MenuItemBuilder::with_id("show-blocks-toolbar", "Show Blocks Toolbar").build(app)?;
    let source_item = MenuItemBuilder::with_id("show-source-tab", "Show Source Tab").build(app)?;

    let view_menu = SubmenuBuilder::new(app, "View")
        .item(&theme_menu)
        .separator()
        .item(&toolbar_item)
        .item(&source_item)
        .separator()
        .item(&toggle_blocks_item)
        .item(&toggle_preview_item)
        .build()?;

    let page_numbers = MenuItemBuilder::with_id("page-numbers", "Page Numbers").build(app)?;
    let header_item = MenuItemBuilder::with_id("header", "Header").build(app)?;
    let footer_item = MenuItemBuilder::with_id("footer", "Footer").build(app)?;
    let syntax_item = MenuItemBuilder::with_id("syntax-highlighting", "Syntax Highlighting").build(app)?;

    let doc_menu = SubmenuBuilder::new(app, "Document")
        .item(&page_numbers)
        .item(&header_item)
        .item(&footer_item)
        .item(&syntax_item)
        .build()?;

    let cover_item = MenuItemBuilder::with_id("insert-cover", "Cover Page").build(app)?;
    let toc_item = MenuItemBuilder::with_id("insert-toc", "Table of Contents").build(app)?;
    let section_item = MenuItemBuilder::with_id("insert-section", "Section").build(app)?;
    let appendix_item = MenuItemBuilder::with_id("insert-appendix", "Appendix").build(app)?;
    let pagebreak_item = MenuItemBuilder::with_id("insert-pagebreak", "Page Break").build(app)?;
    let divider_item = MenuItemBuilder::with_id("insert-hr", "Divider").build(app)?;
    let code_item = MenuItemBuilder::with_id("insert-code", "Code Block").build(app)?;
    let image_item = MenuItemBuilder::with_id("insert-image", "Image").build(app)?;
    let table_item = MenuItemBuilder::with_id("insert-table", "Table").build(app)?;
    let math_item = MenuItemBuilder::with_id("insert-math", "Math").build(app)?;
    let chart_item = MenuItemBuilder::with_id("insert-barchart", "Bar Chart").build(app)?;
    let problem_item = MenuItemBuilder::with_id("insert-problem", "Problem").build(app)?;
    let group_item = MenuItemBuilder::with_id("insert-group", "Group").build(app)?;

    let insert_menu = SubmenuBuilder::new(app, "Insert")
        .item(&cover_item)
        .item(&toc_item)
        .item(&section_item)
        .item(&appendix_item)
        .item(&pagebreak_item)
        .item(&divider_item)
        .separator()
        .item(&code_item)
        .item(&image_item)
        .item(&table_item)
        .item(&math_item)
        .item(&chart_item)
        .item(&problem_item)
        .separator()
        .item(&group_item)
        .build()?;

    let help_center = MenuItemBuilder::with_id("help-center", "Help Center")
        .accelerator("CmdOrCtrl+/")
        .build(app)?;
    let getting_started = MenuItemBuilder::with_id("getting-started", "Getting Started").build(app)?;
    let block_types = MenuItemBuilder::with_id("block-types", "Block Types Guide").build(app)?;
    let shortcuts = MenuItemBuilder::with_id("keyboard-shortcuts", "Keyboard Shortcuts").build(app)?;
    let about_item = MenuItemBuilder::with_id("about", "About Talex").build(app)?;

    let help_menu = SubmenuBuilder::new(app, "Help")
        .item(&help_center)
        .separator()
        .item(&getting_started)
        .item(&block_types)
        .item(&shortcuts)
        .separator()
        .item(&about_item)
        .build()?;

    let menu = MenuBuilder::new(app)
        .item(&file_menu)
        .item(&edit_menu)
        .item(&view_menu)
        .item(&doc_menu)
        .item(&insert_menu)
        .item(&help_menu)
        .build()?;

    app.set_menu(menu)?;
    Ok(())
}

fn handle_menu_events(app: &tauri::App) {
    let handle = app.handle().clone();
    app.on_menu_event(move |_app_handle, event| {
        let id = event.id().0.as_str();
        let window = match handle.get_webview_window("main") {
            Some(w) => w,
            None => return,
        };

        match id {
            "new-draft" | "open-file" | "save" | "save-as"
            | "export-pdf" | "download-pdf"
            | "undo" | "redo" | "version-history"
            | "toggle-blocks" | "toggle-preview"
            | "show-blocks-toolbar" | "show-source-tab"
            | "theme-light" | "theme-dark" | "theme-system"
            | "page-numbers" | "header" | "footer" | "syntax-highlighting"
            | "help-center" | "getting-started" | "block-types" | "keyboard-shortcuts" | "about"
            => { let _ = window.emit("menu-action", id); }
            id if id.starts_with("insert-") => { let _ = window.emit("menu-action", id); }
            _ => {}
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            setup_menu(app)?;
            handle_menu_events(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_file_dialog,
            save_file_dialog,
            read_talex_file,
            write_talex_file,
            read_image_file_base64,
            get_app_data_dir,
            get_documents_dir,
            list_directory,
            delete_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

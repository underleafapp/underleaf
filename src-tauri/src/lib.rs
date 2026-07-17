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

    let file_menu = SubmenuBuilder::new(app, "File")
        .text("new-draft", "New Draft")
        .separator()
        .text("open-file", "Open File…")
        .text("open-recent", "Open Recent")
        .separator()
        .text("save", "Save")
        .text("save-as", "Save As…")
        .separator()
        .text("export-pdf", "Export PDF")
        .separator()
        .quit()
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .separator()
        .text("version-history", "Version History")
        .build()?;

    let view_menu = SubmenuBuilder::new(app, "View")
        .text("toggle-blocks", "Toggle Blocks Panel")
        .text("toggle-preview", "Toggle Preview Panel")
        .build()?;

    let help_menu = SubmenuBuilder::new(app, "Help")
        .text("about", "About Talex")
        .text("check-updates", "Check for Updates…")
        .build()?;

    let menu = MenuBuilder::new(app)
        .item(&file_menu)
        .item(&edit_menu)
        .item(&view_menu)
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
            "new-draft" => { let _ = window.emit("menu-action", "new-draft"); }
            "open-file" => { let _ = window.emit("menu-action", "open-file"); }
            "save" => { let _ = window.emit("menu-action", "save"); }
            "save-as" => { let _ = window.emit("menu-action", "save-as"); }
            "export-pdf" => { let _ = window.emit("menu-action", "export-pdf"); }
            "undo" => { let _ = window.emit("menu-action", "undo"); }
            "redo" => { let _ = window.emit("menu-action", "redo"); }
            "version-history" => { let _ = window.emit("menu-action", "version-history"); }
            "toggle-blocks" => { let _ = window.emit("menu-action", "toggle-blocks"); }
            "toggle-preview" => { let _ = window.emit("menu-action", "toggle-preview"); }
            "check-updates" => {
                use tauri_plugin_updater::UpdaterExt;
                let handle_clone = handle.clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(updater) = handle_clone.updater() {
                        if let Ok(Some(update)) = updater.check().await {
                            let _ = update.download_and_install(|_, _| {}, || {}).await;
                        }
                    }
                });
            }
            "about" => { let _ = window.emit("menu-action", "about"); }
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

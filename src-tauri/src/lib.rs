use base64::Engine;
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

// ── Data types ──────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize)]
pub struct RecentFile {
    pub path: String,
    pub title: String,
    pub timestamp: u64,
}

#[derive(Serialize)]
struct RunCodeBlockResult {
    file_path: String,
    command: String,
}

struct TerminalSession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Option<Box<dyn ChildKiller + Send>>,
    reader_alive: Arc<AtomicBool>,
}

impl TerminalSession {
    /// Start a background thread that reads PTY output and emits
    /// `pty-output` / `pty-close` events to the frontend.
    fn spawn_reader(&self, app: &AppHandle) {
        self.reader_alive.store(true, Ordering::SeqCst);
        let alive = self.reader_alive.clone();
        let emit_app = app.clone();
        let reader = self
            .master
            .try_clone_reader()
            .expect("try_clone_reader should succeed on an active PTY");
        std::thread::spawn(move || {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let mut buf = [0u8; 16384];
                let mut rdr = reader;
                loop {
                    match rdr.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            let encoded =
                                base64::engine::general_purpose::STANDARD.encode(&buf[..n]);
                            let _ = emit_app.emit("pty-output", encoded);
                        }
                        Err(_) => break,
                    }
                }
                alive.store(false, Ordering::SeqCst);
            }));
            // Always signal close on exit
            let _ = emit_app.emit("pty-close", ());
            if result.is_err() {
                eprintln!("PTY reader thread panicked");
            }
        });
    }
}

pub struct AppState {
    terminal: Mutex<Option<TerminalSession>>,
}

// ── Language runner helpers ─────────────────────────────────

/// Returns (extension, run_command_template, optional_compile_command_template).
/// Templates use {file} (full path to source), {name} (full path to binary, no ext),
/// {dir} (block directory), {args} (user arguments).
fn get_runner_info(language: &str) -> Option<(&'static str, &'static str, Option<&'static str>)> {
    match language {
        "python" => Some((".py", "python3 {file} {args}", None)),
        "javascript" => Some((".js", "node {file} {args}", None)),
        "typescript" => Some((".ts", "npx tsx {file} {args}", None)),
        // Java 11+: java {file} compiles+ runs a single source file
        "java" => Some((".java", "java {file} {args}", None)),
        "cpp" => Some((".cpp", "{name} {args}", Some("g++ -o {name} {file}"))),
        "c" => Some((".c", "{name} {args}", Some("gcc -o {name} {file}"))),
        "go" => Some((".go", "go run {file} {args}", None)),
        "rust" => Some((".rs", "{name} {args}", Some("rustc -o {name} {file}"))),
        "bash" => Some((".sh", "bash {file} {args}", None)),
        "csharp" => Some((".csx", "dotnet script {file} {args}", None)),
        "sql" => Some((".sql", "sqlite3 {file} {args}", None)),
        "html" => Some((".html", "open {file}", None)),
        _ => None,
    }
}

fn code_blocks_dir(app: &AppHandle) -> PathBuf {
    let data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."));
    let dir = data_dir.join("code-blocks");
    let _ = fs::create_dir_all(&dir);
    dir
}

/// Remove stale temp files from prior sessions that may not have been
/// cleaned up (e.g. after a crash). Called once at startup.
fn cleanup_stale_code_blocks(app: &AppHandle) {
    let dir = code_blocks_dir(app);
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                let _ = fs::remove_dir_all(&path);
            } else {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

/// Single-quote escape a shell argument.
/// POSIX shells (sh, bash, zsh) treat single-quoted strings literally;
/// the only character that needs escaping inside is the single quote itself.
fn shell_escape(arg: &str) -> String {
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('\'');
    for ch in arg.chars() {
        if ch == '\'' {
            out.push_str("'\\''");
        } else {
            out.push(ch);
        }
    }
    out.push('\'');
    out
}

/// Wrap a command in `sh -c "..."` so it is executed by POSIX sh regardless
/// of what $SHELL the PTY spawned (zsh, fish, elvish, etc.).
/// Characters special inside double quotes are escaped.
fn sh_wrap(cmd: &str) -> String {
    let mut out = String::with_capacity(cmd.len() + 16);
    out.push_str("sh -c \"");
    for ch in cmd.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '$' => out.push_str("\\$"),
            '\\' => out.push_str("\\\\"),
            '`' => out.push_str("\\`"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn format_template(tmpl: &str, file: &str, name: &str, dir: &str, args: &str) -> String {
    let escaped_args = if args.trim().is_empty() {
        String::new()
    } else {
        shell_escape(args.trim())
    };
    tmpl.replace("{file}", &shell_escape(file))
        .replace("{name}", &shell_escape(name))
        .replace("{dir}", &shell_escape(dir))
        .replace("{args}", &escaped_args)
}

// ── Internal PTY helpers ────────────────────────────────────

/// Create a new PTY session. Takes `&mut Option<TerminalSession>` so
/// callers can hold their lock across the operation (avoids TOCTOU).
fn pty_start_inner(
    app: &AppHandle,
    session: &mut Option<TerminalSession>,
) -> Result<(), String> {
    // Kill existing session
    if let Some(s) = session.take() {
        if let Some(mut killer) = s.killer {
            let _ = killer.kill();
        }
    }

    let pty_system = portable_pty::native_pty_system();
    let size = PtySize {
        rows: 24,
        cols: 80,
        pixel_width: 0,
        pixel_height: 0,
    };
    let pair = pty_system
        .openpty(size)
        .map_err(|e| format!("Failed to create PTY: {}", e))?;

    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let mut cmd = CommandBuilder::new(&shell);
    cmd.env("TERM", "xterm-256color");
    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Failed to spawn shell: {}", e))?;

    let killer = child.clone_killer();
    drop(child);

    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("Failed to get PTY writer: {}", e))?;

    let ts = TerminalSession {
        master: pair.master,
        writer,
        killer: Some(killer),
        reader_alive: Arc::new(AtomicBool::new(false)),
    };
    ts.spawn_reader(app);
    *session = Some(ts);

    Ok(())
}

fn pty_start_term(app: &AppHandle, term: &Mutex<Option<TerminalSession>>) -> Result<(), String> {
    let mut guard = term.lock().map_err(|e| e.to_string())?;
    pty_start_inner(app, &mut *guard)
}

fn pty_stop(term: &Mutex<Option<TerminalSession>>) {
    if let Ok(mut guard) = term.lock() {
        if let Some(session) = guard.take() {
            if let Some(mut killer) = session.killer {
                let _ = killer.kill();
            }
        }
    }
}

fn pty_write(app: &AppHandle, term: &Mutex<Option<TerminalSession>>, data: &str) -> Result<(), String> {
    let mut guard = term.lock().map_err(|e| e.to_string())?;
    match &mut *guard {
        Some(session) => {
            // Respawn reader thread if it died (e.g. panic in the reader)
            if !session.reader_alive.load(Ordering::SeqCst) {
                session.spawn_reader(app);
            }
            session
                .writer
                .write_all(data.as_bytes())
                .map_err(|e| format!("Terminal write error: {}", e))
        }
        None => Err("Terminal is not running".into()),
    }
}

// ── Terminal commands ───────────────────────────────────────

#[tauri::command]
fn start_terminal(app: AppHandle, state: State<AppState>) -> Result<(), String> {
    pty_start_term(&app, &state.terminal)
}

#[tauri::command]
fn write_terminal(app: AppHandle, state: State<AppState>, data: String) -> Result<(), String> {
    pty_write(&app, &state.terminal, &data)
}

#[tauri::command]
fn resize_terminal(state: State<AppState>, cols: u16, rows: u16) -> Result<(), String> {
    let mut guard = state.terminal.lock().map_err(|e| e.to_string())?;
    match &mut *guard {
        Some(session) => {
            let size = PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            };
            session
                .master
                .resize(size)
                .map_err(|e| format!("Failed to resize PTY: {}", e))
        }
        None => Err("Terminal is not running".into()),
    }
}

#[tauri::command]
fn stop_terminal(state: State<AppState>) -> Result<(), String> {
    pty_stop(&state.terminal);
    Ok(())
}

// ── Code block execution ────────────────────────────────────

#[tauri::command]
fn run_code_block(
    app: AppHandle,
    state: State<AppState>,
    block_id: String,
    code: String,
    language: String,
    args: String,
) -> Result<RunCodeBlockResult, String> {
    let (ext, run_tmpl, compile_tmpl) = get_runner_info(&language)
        .ok_or_else(|| format!("Unsupported language: {}", language))?;

    // Write temp file in a per-block directory for clean teardown
    let dir = code_blocks_dir(&app);
    let block_dir = dir.join(&block_id);
    fs::create_dir_all(&block_dir)
        .map_err(|e| format!("Failed to create block directory: {}", e))?;
    let file_path = block_dir.join(format!("source{}", ext));
    fs::write(&file_path, &code)
        .map_err(|e| format!("Failed to write code file: {}", e))?;

    let file_str = file_path.to_string_lossy().to_string();
    let name_str = block_dir.join("source").to_string_lossy().to_string();
    let dir_str = block_dir.to_string_lossy().to_string();

    // Build command
    let args_trimmed = args.trim();
    let run_cmd = format_template(&run_tmpl, &file_str, &name_str, &dir_str, args_trimmed);

    let full_cmd = match compile_tmpl {
        Some(compile_tmpl) => {
            let compile_cmd =
                format_template(compile_tmpl, &file_str, &name_str, &dir_str, args_trimmed);
            format!("{} && {}", compile_cmd, run_cmd)
        }
        None => run_cmd.clone(),
    };
    // Wrap in sh -c so it works regardless of $SHELL (zsh, fish, elvish, …)
    let wrapped = sh_wrap(&full_cmd);

    // Ensure terminal is running (lock held across check + start to avoid TOCTOU)
    let mut guard = state.terminal.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        pty_start_inner(&app, &mut *guard)?;
    }

    // Send command to terminal followed by newline (same lock)
    let cmd_line = format!("{}\n", wrapped);
    match &mut *guard {
        Some(session) => session
            .writer
            .write_all(cmd_line.as_bytes())
            .map_err(|e| format!("Failed to write command to terminal: {}", e))?,
        None => return Err("Terminal was closed unexpectedly".into()),
    }

    Ok(RunCodeBlockResult {
        file_path: file_str,
        command: full_cmd,
    })
}

#[tauri::command]
fn cleanup_code_block(app: AppHandle, block_id: String) -> Result<(), String> {
    let dir = code_blocks_dir(&app);
    let block_dir = dir.join(&block_id);
    if block_dir.exists() {
        fs::remove_dir_all(&block_dir)
            .map_err(|e| format!("Failed to clean up code block: {}", e))
    } else {
        Ok(())
    }
}

// ── Existing commands ───────────────────────────────────────

#[tauri::command]
fn open_file_dialog(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let file = app
        .dialog()
        .file()
        .add_filter("Underleaf Documents", &["underleaf"])
        .add_filter("All Files", &["*"])
        .blocking_pick_file();
    Ok(file.and_then(|f| f.as_path().map(|p| p.to_string_lossy().to_string())))
}

#[tauri::command]
fn save_file_dialog(
    app: tauri::AppHandle,
    default_name: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let file = app
        .dialog()
        .file()
        .add_filter("Underleaf Documents", &["underleaf"])
        .set_file_name(&default_name)
        .blocking_save_file();
    Ok(file.and_then(|f| f.as_path().map(|p| p.to_string_lossy().to_string())))
}

#[tauri::command]
fn read_underleaf_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Failed to read file: {}", e))
}

#[tauri::command]
fn write_underleaf_file(path: String, data: String) -> Result<(), String> {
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
    let underleaf_dir = path.join("Underleaf");
    fs::create_dir_all(&underleaf_dir).ok();
    Ok(underleaf_dir.to_string_lossy().to_string())
}

#[tauri::command]
fn list_directory(path: String) -> Result<Vec<String>, String> {
    let entries = fs::read_dir(&path).map_err(|e| format!("Failed to read directory: {}", e))?;
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
        if entry
            .path()
            .extension()
            .map(|e| e == "underleaf")
            .unwrap_or(false)
        {
            files.push(entry.path().to_string_lossy().to_string());
        }
    }
    Ok(files)
}

#[tauri::command]
fn delete_file(path: String) -> Result<(), String> {
    fs::remove_file(&path).map_err(|e| format!("Failed to delete file: {}", e))
}

// ── Menu setup ──────────────────────────────────────────────

fn setup_menu(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::menu::*;

    let app_menu = SubmenuBuilder::new(app, "Underleaf")
        .about(None)
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let new_item = MenuItemBuilder::with_id("new-draft", "New Draft")
        .accelerator("CmdOrCtrl+Alt+N")
        .build(app)?;
    let open_item = MenuItemBuilder::with_id("open-file", "Open File…")
        .accelerator("CmdOrCtrl+Alt+O")
        .build(app)?;
    let save_item = MenuItemBuilder::with_id("save", "Save")
        .accelerator("CmdOrCtrl+S")
        .build(app)?;
    let save_as_item = MenuItemBuilder::with_id("save-as", "Save As…")
        .accelerator("CmdOrCtrl+Shift+S")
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
        .item(&save_as_item)
        .separator()
        .item(&export_item)
        .item(&download_item)
        .separator()
        .close_window()
        .build()?;

    let undo_item = MenuItemBuilder::with_id("undo", "Undo")
        .accelerator("CmdOrCtrl+Z")
        .build(app)?;
    let redo_item = MenuItemBuilder::with_id("redo", "Redo")
        .accelerator("CmdOrCtrl+Shift+Z")
        .build(app)?;
    let history_item = MenuItemBuilder::with_id("version-history", "Version History")
        .accelerator("CmdOrCtrl+Alt+Y")
        .build(app)?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .item(&undo_item)
        .item(&redo_item)
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&history_item)
        .build()?;

    let light_theme = MenuItemBuilder::with_id("theme-light", "Light").build(app)?;
    let dark_theme = MenuItemBuilder::with_id("theme-dark", "Dark").build(app)?;
    let system_theme = MenuItemBuilder::with_id("theme-system", "System").build(app)?;
    let theme_menu = SubmenuBuilder::new(app, "Theme")
        .item(&light_theme)
        .item(&dark_theme)
        .item(&system_theme)
        .build()?;

    let toolbar_item = MenuItemBuilder::with_id("show-blocks-toolbar", "Show Blocks Toolbar")
        .build(app)?;
    let source_item = MenuItemBuilder::with_id("show-source-tab", "Show Source Tab")
        .build(app)?;

    let view_menu = SubmenuBuilder::new(app, "View")
        .item(&theme_menu)
        .separator()
        .item(&toolbar_item)
        .item(&source_item)
        .build()?;

    let page_numbers = MenuItemBuilder::with_id("page-numbers", "Page Numbers").build(app)?;
    let header_item = MenuItemBuilder::with_id("header", "Header").build(app)?;
    let footer_item = MenuItemBuilder::with_id("footer", "Footer").build(app)?;
    let syntax_item = MenuItemBuilder::with_id("syntax-highlighting", "Syntax Highlighting")
        .build(app)?;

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
    let getting_started = MenuItemBuilder::with_id("getting-started", "Getting Started")
        .build(app)?;
    let block_types = MenuItemBuilder::with_id("block-types", "Block Types Guide").build(app)?;
    let shortcuts = MenuItemBuilder::with_id("keyboard-shortcuts", "Keyboard Shortcuts")
        .build(app)?;
    let check_updates =
        MenuItemBuilder::with_id("check-for-updates", "Check for Updates…").build(app)?;
    let about_item = MenuItemBuilder::with_id("about", "About Underleaf").build(app)?;

    let help_menu = SubmenuBuilder::new(app, "Help")
        .item(&help_center)
        .separator()
        .item(&getting_started)
        .item(&block_types)
        .item(&shortcuts)
        .separator()
        .item(&check_updates)
        .separator()
        .item(&about_item)
        .build()?;

    let menu = MenuBuilder::new(app)
        .item(&app_menu)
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
            | "show-blocks-toolbar" | "show-source-tab"
            | "theme-light" | "theme-dark" | "theme-system"
            | "page-numbers" | "header" | "footer" | "syntax-highlighting"
            | "help-center" | "getting-started" | "block-types"
            | "keyboard-shortcuts" | "check-for-updates" | "about" => {
                let _ = window.emit("menu-action", id);
            }
            id if id.starts_with("insert-") => {
                let _ = window.emit("menu-action", id);
            }
            _ => {}
        }
    });
}

// ── App entry ───────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .manage(AppState {
            terminal: Mutex::new(None),
        })
        .setup(|app| {
            setup_menu(app)?;
            handle_menu_events(app);
            // Wipe leftover temp files from previous sessions
            cleanup_stale_code_blocks(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_file_dialog,
            save_file_dialog,
            read_underleaf_file,
            write_underleaf_file,
            read_image_file_base64,
            get_app_data_dir,
            get_documents_dir,
            list_directory,
            delete_file,
            start_terminal,
            write_terminal,
            resize_terminal,
            stop_terminal,
            run_code_block,
            cleanup_code_block,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

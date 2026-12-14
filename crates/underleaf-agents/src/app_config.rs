//! Adds Underleaf's MCP server to apps that keep their servers in a JSON file rather than behind a
//! command: the Claude desktop app (`claude_desktop_config.json`) and Cursor (`~/.cursor/mcp.json`).
//! Both read `{"mcpServers": {"<name>": {"command", "args"}}}`. The file belongs to the person and to
//! the other app, so only the `underleaf` entry is touched: every other key, server and the key order
//! stay as they were, a file that is not a JSON object is left alone with an error, the first change
//! keeps a copy of the original beside it, and the new file replaces the old one in a single rename.

use std::path::{Path, PathBuf};

use serde_json::{json, Map, Value};

use crate::commands::McpCommand;

pub const SERVER_NAME: &str = "underleaf";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum App {
    ClaudeDesktop,
    Cursor,
}

impl App {
    pub fn name(self) -> &'static str {
        match self {
            App::ClaudeDesktop => "Claude",
            App::Cursor => "Cursor",
        }
    }
}

/// Where the app keeps its configuration on this computer.
pub struct Places {
    pub home: PathBuf,
    /// `%APPDATA%` (Windows roaming app data).
    pub app_data: Option<PathBuf>,
    /// `%LOCALAPPDATA%` (Windows; the Microsoft Store build of Claude keeps its files under `Packages`).
    pub local_app_data: Option<PathBuf>,
    /// `$XDG_CONFIG_HOME`, else `~/.config` (Linux).
    pub config_home: Option<PathBuf>,
}

impl Places {
    pub fn of_this_computer(home: PathBuf) -> Self {
        let var = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from);
        Places { app_data: var("APPDATA"), local_app_data: var("LOCALAPPDATA"), config_home: var("XDG_CONFIG_HOME"), home }
    }
}

/// The app's configuration files, most likely first. Claude from the Microsoft Store reads its own
/// copy inside its package folder, so on Windows both are kept.
pub fn config_files(app: App, places: &Places) -> Vec<PathBuf> {
    match app {
        App::Cursor => vec![places.home.join(".cursor").join("mcp.json")],
        App::ClaudeDesktop => {
            let file = "claude_desktop_config.json";
            if cfg!(target_os = "macos") {
                return vec![places.home.join("Library/Application Support/Claude").join(file)];
            }
            if cfg!(windows) {
                let mut files = Vec::new();
                if let Some(local) = &places.local_app_data {
                    if let Ok(entries) = std::fs::read_dir(local.join("Packages")) {
                        let mut packages: Vec<PathBuf> = entries
                            .flatten()
                            .filter(|e| e.file_name().to_string_lossy().starts_with("Claude_"))
                            .map(|e| e.path().join("LocalCache").join("Roaming").join("Claude").join(file))
                            .collect();
                        packages.sort();
                        files.extend(packages);
                    }
                }
                let roaming = places.app_data.clone().unwrap_or_else(|| places.home.join("AppData").join("Roaming"));
                files.push(roaming.join("Claude").join(file));
                return files;
            }
            let config = places.config_home.clone().unwrap_or_else(|| places.home.join(".config"));
            vec![config.join("Claude").join(file)]
        }
    }
}

/// Whether the app looks installed: it has made its configuration folder, or (macOS) its bundle is in
/// Applications.
pub fn installed(app: App, places: &Places) -> bool {
    let folders = config_files(app, places).iter().any(|f| f.parent().is_some_and(Path::is_dir));
    folders
        || (cfg!(target_os = "macos")
            && match app {
                App::ClaudeDesktop => Path::new("/Applications/Claude.app").is_dir() || places.home.join("Applications/Claude.app").is_dir(),
                App::Cursor => Path::new("/Applications/Cursor.app").is_dir() || places.home.join("Applications/Cursor.app").is_dir(),
            })
}

fn entry_for(server: &McpCommand) -> Value {
    json!({ "command": server.command, "args": server.args })
}

/// The file as a JSON object; `None` when it does not exist (or is empty). A file that is not a JSON
/// object is an error, so it is never overwritten.
fn read_object(file: &Path) -> Result<Option<Map<String, Value>>, String> {
    let text = match std::fs::read_to_string(file) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Underleaf could not read {}: {e}", file.display())),
    };
    if text.trim().is_empty() {
        return Ok(None);
    }
    match serde_json::from_str::<Value>(&text) {
        Ok(Value::Object(map)) => Ok(Some(map)),
        _ => Err(format!("{} is not valid JSON, so Underleaf left it as it is. Fix or remove it, then try again.", file.display())),
    }
}

fn write_object(file: &Path, object: &Map<String, Value>) -> Result<(), String> {
    let folder = file.parent().ok_or_else(|| format!("{} has no folder.", file.display()))?;
    std::fs::create_dir_all(folder).map_err(|e| format!("Underleaf could not create {}: {e}", folder.display()))?;
    if file.is_file() {
        let backup = file.with_extension("json.before-underleaf");
        if !backup.exists() {
            std::fs::copy(file, &backup).map_err(|e| format!("Underleaf could not back up {}: {e}", file.display()))?;
        }
    }
    let mut text = serde_json::to_string_pretty(object).map_err(|e| e.to_string())?;
    text.push('\n');
    let mut temp = tempfile::NamedTempFile::new_in(folder).map_err(|e| format!("Underleaf could not write in {}: {e}", folder.display()))?;
    std::io::Write::write_all(&mut temp, text.as_bytes()).map_err(|e| e.to_string())?;
    temp.persist(file).map_err(|e| format!("Underleaf could not save {}: {}", file.display(), e.error))?;
    Ok(())
}

/// What the file says about Underleaf: `None` (no entry), `Some(true)` (it starts this server),
/// `Some(false)` (an entry that starts something else, such as an app that has moved).
fn entry_state(file: &Path, server: &McpCommand) -> Result<Option<bool>, String> {
    let Some(object) = read_object(file)? else { return Ok(None) };
    let Some(entry) = object.get("mcpServers").and_then(|s| s.get(SERVER_NAME)) else { return Ok(None) };
    Ok(Some(entry.get("command") == Some(&json!(server.command)) && entry.get("args") == Some(&json!(server.args))))
}

/// Puts (or, with `server` absent, takes out) the `underleaf` entry, leaving the rest of the file as it was.
pub fn set_entry(file: &Path, server: Option<&McpCommand>) -> Result<(), String> {
    let existing = read_object(file)?;
    if existing.is_none() && server.is_none() {
        return Ok(());
    }
    let mut object = existing.unwrap_or_default();
    let servers = object.entry("mcpServers").or_insert_with(|| json!({}));
    let Value::Object(servers) = servers else {
        return Err(format!("\"mcpServers\" in {} is not an object, so Underleaf left the file as it is.", file.display()));
    };
    match server {
        Some(server) => {
            servers.insert(SERVER_NAME.into(), entry_for(server));
        }
        None => {
            if servers.shift_remove(SERVER_NAME).is_none() {
                return Ok(());
            }
        }
    }
    write_object(file, &object)
}

/// `{ available, configured, current, files }`: `configured` when any of the app's files has the
/// entry, `current` when every such entry starts this server.
pub fn status(app: App, places: &Places, server: &McpCommand) -> Result<Value, String> {
    let files = config_files(app, places);
    let mut configured = false;
    let mut current = true;
    for file in &files {
        if let Some(same) = entry_state(file, server)? {
            configured = true;
            current &= same;
        }
    }
    Ok(json!({
        "name": SERVER_NAME,
        "available": installed(app, places),
        "configured": configured,
        "current": configured && current,
        "files": files.iter().map(|f| f.to_string_lossy()).collect::<Vec<_>>(),
    }))
}

/// Adds Underleaf to (or removes it from) every configuration file the app may read.
pub fn set_connected(app: App, enable: bool, places: &Places, server: &McpCommand) -> Result<Value, String> {
    let files = config_files(app, places);
    for (index, file) in files.iter().enumerate() {
        // The Store copy is written only where the app already made its folder; the usual file always.
        let last = index + 1 == files.len();
        if !enable || last || file.parent().is_some_and(Path::is_dir) {
            set_entry(file, enable.then_some(server))?;
        }
    }
    status(app, places, server)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn server() -> McpCommand {
        McpCommand { command: "/Applications/Underleaf.app/Contents/MacOS/underleaf-mcp".into(), args: vec!["--root".into(), "/Users/a/Underleaf".into()] }
    }

    fn places(home: &Path) -> Places {
        Places { home: home.to_path_buf(), app_data: Some(home.join("roaming")), local_app_data: Some(home.join("local")), config_home: Some(home.join("config")) }
    }

    #[test]
    fn keeps_everything_else_in_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Claude").join("claude_desktop_config.json");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        let before = r#"{"globalShortcut":"Ctrl+Space","mcpServers":{"other":{"command":"npx","args":["x"],"env":{"K":"V"}}},"zeta":1}"#;
        std::fs::write(&file, before).unwrap();

        set_entry(&file, Some(&server())).unwrap();
        let after: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(after["globalShortcut"], "Ctrl+Space");
        assert_eq!(after["zeta"], 1);
        assert_eq!(after["mcpServers"]["other"]["env"]["K"], "V");
        assert_eq!(after["mcpServers"]["underleaf"]["command"], server().command);
        let keys: Vec<&String> = after.as_object().unwrap().keys().collect();
        assert_eq!(keys, ["globalShortcut", "mcpServers", "zeta"]);
        assert_eq!(std::fs::read_to_string(file.with_extension("json.before-underleaf")).unwrap(), before);
        assert_eq!(entry_state(&file, &server()).unwrap(), Some(true));

        set_entry(&file, None).unwrap();
        let removed: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert!(removed["mcpServers"].get("underleaf").is_none());
        assert_eq!(removed["mcpServers"]["other"]["command"], "npx");
    }

    #[test]
    fn creates_a_missing_file_and_never_overwrites_a_broken_one() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("new").join("mcp.json");
        set_entry(&file, Some(&server())).unwrap();
        let written: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(written, json!({ "mcpServers": { "underleaf": { "command": server().command, "args": server().args } } }));

        let broken = dir.path().join("broken.json");
        std::fs::write(&broken, "{ \"mcpServers\": { oops").unwrap();
        assert!(set_entry(&broken, Some(&server())).unwrap_err().contains("not valid JSON"));
        assert_eq!(std::fs::read_to_string(&broken).unwrap(), "{ \"mcpServers\": { oops");

        let odd = dir.path().join("odd.json");
        std::fs::write(&odd, r#"{"mcpServers":[1]}"#).unwrap();
        assert!(set_entry(&odd, Some(&server())).is_err());
        assert_eq!(std::fs::read_to_string(&odd).unwrap(), r#"{"mcpServers":[1]}"#);

        // Removing from a file that never had it writes nothing.
        let absent = dir.path().join("absent.json");
        set_entry(&absent, None).unwrap();
        assert!(!absent.exists());
    }

    #[test]
    fn status_notices_an_entry_for_another_copy() {
        let dir = tempfile::tempdir().unwrap();
        let places = places(dir.path());
        let before = status(App::Cursor, &places, &server()).unwrap();
        assert_eq!(before["configured"], false);
        assert_eq!(before["available"], false);

        set_connected(App::Cursor, true, &places, &server()).unwrap();
        let now = status(App::Cursor, &places, &server()).unwrap();
        assert_eq!((now["available"].clone(), now["configured"].clone(), now["current"].clone()), (json!(true), json!(true), json!(true)));

        let moved = McpCommand { command: "/elsewhere/underleaf-mcp".into(), args: server().args };
        let stale = status(App::Cursor, &places, &moved).unwrap();
        assert_eq!((stale["configured"].clone(), stale["current"].clone()), (json!(true), json!(false)));

        let off = set_connected(App::Cursor, false, &places, &server()).unwrap();
        assert_eq!(off["configured"], false);
    }

    #[test]
    fn claude_desktop_writes_where_claude_reads() {
        let dir = tempfile::tempdir().unwrap();
        let places = places(dir.path());
        let files = config_files(App::ClaudeDesktop, &places);
        assert!(files.iter().all(|f| f.ends_with("Claude/claude_desktop_config.json")));
        set_connected(App::ClaudeDesktop, true, &places, &server()).unwrap();
        assert_eq!(entry_state(files.last().unwrap(), &server()).unwrap(), Some(true));
    }
}

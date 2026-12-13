//! Where the app keeps things: the library of documents, its settings and the PATH the agents run with.

use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

/// Where the app keeps its documents: <data dir>/Underleaf/Documents (on macOS,
/// ~/Library/Application Support/Underleaf/Documents). UNDERLEAF_USER_DATA
/// gives a separate library and settings, for trying a build.
pub fn user_data_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("UNDERLEAF_USER_DATA") {
        return std::path::absolute(PathBuf::from(dir)).unwrap_or_default();
    }
    dirs::data_dir().unwrap_or_else(std::env::temp_dir).join("Underleaf")
}

pub fn library_dir() -> std::io::Result<PathBuf> {
    let dir = user_data_dir().join("Documents");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Settings and state shared with the headless MCP server: `UNDERLEAF_CONFIG_DIR`, else `~/.config/underleaf`.
pub fn config_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("UNDERLEAF_CONFIG_DIR") {
        return dir.into();
    }
    dirs::home_dir().unwrap_or_else(std::env::temp_dir).join(".config").join("underleaf")
}

/// The app's own PATH followed by the login shell's folders it lacks. Apps opened from Finder or a desktop
/// launcher get a bare PATH and agents (claude, codex) live on the login shell's; a PATH the app was started
/// with (a terminal, a test) still comes first, so what it names is what runs.
pub fn agent_path() -> Option<String> {
    let shell = login_shell_path()?;
    let own = std::env::var_os("PATH").unwrap_or_default();
    let mut folders: Vec<std::path::PathBuf> = std::env::split_paths(&own).filter(|p| !p.as_os_str().is_empty()).collect();
    for folder in std::env::split_paths(&shell) {
        if !folder.as_os_str().is_empty() && !folders.contains(&folder) {
            folders.push(folder);
        }
    }
    std::env::join_paths(folders).ok().map(|joined| joined.to_string_lossy().into_owned())
}

fn login_shell_path() -> Option<String> {
    if cfg!(windows) {
        return None;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| if cfg!(target_os = "macos") { "/bin/zsh".into() } else { "/bin/sh".into() });
    let mut child = Command::new(shell)
        .args(["-ilc", "printf '__UNDERLEAF_PATH__%s' \"$PATH\""])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut out = String::new();
        let _ = stdout.read_to_string(&mut out);
        let _ = tx.send(out);
    });
    let out = rx.recv_timeout(Duration::from_secs(4)).ok();
    let _ = child.kill();
    let _ = child.wait();
    let out = out?;
    let value = out.split_once("__UNDERLEAF_PATH__")?.1.trim();
    (!value.is_empty()).then(|| value.to_string())
}


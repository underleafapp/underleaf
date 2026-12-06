//! The engine is the underleaf CLI (a Bun executable) running
//! `open --root <library> --no-launch`. The app finds the installed CLI so the
//! app and `underleaf update` stay on one version; a development build can
//! point at its own with UNDERLEAF_ENGINE. Release builds carry the engine
//! inside the app (a sidecar beside the app's executable), so one install is
//! all there is and the app never meets a stale engine.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

#[cfg(windows)]
const EXE: &str = "underleaf.exe";
#[cfg(not(windows))]
const EXE: &str = "underleaf";

pub const INSTALL_HINT: &str = if cfg!(windows) {
    "powershell -c \"irm https://underleaf.xyz/install.ps1 | iex\""
} else {
    "curl -fsSL https://underleaf.xyz/install.sh | sh"
};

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

/// Apps opened from Finder or a desktop launcher get a bare PATH; agents
/// (claude, codex) live on the login shell's.
pub fn login_shell_path() -> Option<String> {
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

fn executable(file: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        file.metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    {
        file.is_file()
    }
}

#[derive(Clone, Debug)]
pub struct EngineLocation {
    pub file: PathBuf,
    /// The engine inside the app, or a development engine (UNDERLEAF_ENGINE): never updated on its own.
    pub bundled: bool,
}

/// The engine shipped inside the app: `underleaf-engine` beside the app's executable.
/// Not `underleaf`: macOS and Windows file systems ignore case, and the app's own
/// executable is `Underleaf`.
#[cfg(windows)]
const SIDECAR: &str = "underleaf-engine.exe";
#[cfg(not(windows))]
const SIDECAR: &str = "underleaf-engine";

fn sidecar() -> Option<PathBuf> {
    let file = std::env::current_exe().ok()?.parent()?.join(SIDECAR);
    executable(&file).then_some(file)
}

/// UNDERLEAF_ENGINE, else the engine inside the app, else ~/.underleaf/bin,
/// else the first `underleaf` on PATH.
pub fn find_engine(search_path: Option<&str>) -> Option<EngineLocation> {
    if let Some(file) = std::env::var_os("UNDERLEAF_ENGINE").map(PathBuf::from)
        && executable(&file)
    {
        return Some(EngineLocation { file, bundled: true });
    }
    // Updated with the app, never by `underleaf update`.
    if let Some(file) = sidecar() {
        return Some(EngineLocation { file, bundled: true });
    }
    let mut candidates = vec![];
    if let Some(home) = dirs::home_dir() {
        candidates.push(home.join(".underleaf").join("bin").join(EXE));
    }
    if let Some(path) = search_path {
        candidates.extend(std::env::split_paths(path).map(|dir| dir.join(EXE)));
    }
    candidates.into_iter().find(|f| executable(f)).map(|file| EngineLocation { file, bundled: false })
}

/// Finds `http://127.0.0.1:<port>/` in a line of the engine's output.
fn engine_url(line: &str) -> Option<String> {
    let start = line.find("http://127.0.0.1:")?;
    let rest = &line[start + "http://127.0.0.1:".len()..];
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    (!digits.is_empty() && rest[digits.len()..].starts_with('/')).then(|| format!("http://127.0.0.1:{digits}/"))
}

#[derive(Default)]
pub struct Engine {
    child: Option<Child>,
    pub url: Option<String>,
    pub location: Option<EngineLocation>,
    /// PATH for the engine and the agents it starts.
    pub path: Option<String>,
}

impl Engine {
    /// Starts the engine on `root` and waits for the URL it serves.
    pub fn start(&mut self, root: &Path) -> Result<String, String> {
        self.stop();
        self.path = login_shell_path().or_else(|| std::env::var("PATH").ok());
        let location = find_engine(self.path.as_deref()).ok_or_else(|| {
            format!("Underleaf could not find its engine, which ships inside the app. Reinstall the app, or install the command-line tool with:\n\n{INSTALL_HINT}")
        })?;
        let mut command = Command::new(&location.file);
        command
            .args(["open", "--root"])
            .arg(root)
            .arg("--no-launch")
            .current_dir(root)
            // Closing stdin stops the engine, even if this process dies first.
            .env("UNDERLEAF_EXIT_WITH_STDIN", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(path) = &self.path {
            command.env("PATH", path);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let mut child = command.spawn().map_err(|e| format!("Underleaf could not start {}: {e}", location.file.display()))?;
        self.location = Some(location);

        // Read both streams; the first URL wins. Keep the tail for errors.
        let (tx, rx) = mpsc::channel::<Result<String, String>>();
        for stream in [child.stdout.take().map(|s| Box::new(s) as Box<dyn Read + Send>), child.stderr.take().map(|s| Box::new(s) as Box<dyn Read + Send>)]
            .into_iter()
            .flatten()
        {
            let tx = tx.clone();
            std::thread::spawn(move || {
                let mut tail: Vec<String> = vec![];
                for line in BufReader::new(stream).lines().map_while(Result::ok) {
                    if let Some(url) = engine_url(&line) {
                        let _ = tx.send(Ok(url));
                    }
                    tail.push(line);
                    if tail.len() > 4 {
                        tail.remove(0);
                    }
                }
                let _ = tx.send(Err(tail.join("\n")));
            });
        }
        drop(tx);
        let mut detail = String::new();
        let deadline = std::time::Instant::now() + Duration::from_secs(90);
        loop {
            let left = deadline.saturating_duration_since(std::time::Instant::now());
            match rx.recv_timeout(left) {
                Ok(Ok(url)) => {
                    self.child = Some(child);
                    self.url = Some(url.clone());
                    return Ok(url);
                }
                // One stream closed; the other may still print the URL.
                Ok(Err(tail)) => {
                    if !tail.is_empty() {
                        detail = tail;
                    }
                }
                Err(_) => break,
            }
        }
        let _ = child.kill();
        let status = child.wait().map(|s| s.to_string()).unwrap_or_default();
        Err(format!("Underleaf could not start ({status}).\n\n{detail}"))
    }

    pub fn stop(&mut self) {
        self.url = None;
        if let Some(mut child) = self.child.take() {
            drop(child.stdin.take());
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::engine_url;

    #[test]
    fn finds_the_engine_url() {
        assert_eq!(engine_url("Underleaf is open at http://127.0.0.1:41234/ (Ctrl+C)"), Some("http://127.0.0.1:41234/".into()));
        assert_eq!(engine_url("http://127.0.0.1:/"), None);
        assert_eq!(engine_url("http://127.0.0.1:80"), None);
        assert_eq!(engine_url("nothing here"), None);
    }
}

//! Starting the agents' commands: finding them, the environment they run in, and running one to the
//! end with a way to stop it.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::setup::{unix_extra_folders, windows_extra_folders};

const STDERR_TAIL: usize = 8 * 1024;

/// A request to stop what is running; cloned into whatever watches for it.
#[derive(Clone, Default)]
pub struct Cancel(Arc<AtomicBool>);

impl Cancel {
    pub fn new() -> Cancel {
        Cancel::default()
    }

    pub fn cancel(&self) {
        self.0.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

pub type Environment = HashMap<String, String>;

/// The process's environment. Claude refuses to start inside another Claude session, which it detects
/// from two variables; the agent started here is a separate session.
pub fn child_environment() -> Environment {
    std::env::vars().filter(|(k, _)| k != "CLAUDECODE" && k != "CLAUDE_CODE_ENTRYPOINT").collect()
}

/// `env` with the folders the vendors' installers use added to PATH, so a tool installed a moment ago runs.
pub fn with_install_folders(mut env: Environment) -> Environment {
    // Windows names the variable `Path`, and a map keyed by exact text must not end up with both.
    let key = env.keys().find(|k| k.eq_ignore_ascii_case("PATH")).cloned();
    let current = key.and_then(|k| env.remove(&k)).unwrap_or_default();
    let mut folders: Vec<PathBuf> = std::env::split_paths(&current).filter(|p| !p.as_os_str().is_empty()).collect();
    let extra = if cfg!(windows) {
        let mut extra = windows_registry_path();
        extra.extend(windows_extra_folders(|name| env.get(name).cloned().or_else(|| std::env::var(name).ok())));
        extra
    } else {
        unix_extra_folders(env.get("HOME").map(String::as_str))
    };
    for folder in extra {
        if !folders.contains(&folder) {
            folders.push(folder);
        }
    }
    if let Ok(joined) = std::env::join_paths(folders) {
        env.insert("PATH".into(), joined.to_string_lossy().into_owned());
    }
    env
}

/// The PATH Windows holds now (user, then machine), which a running app never sees change: an installer's
/// edit reaches only programs started afterwards.
#[cfg(windows)]
fn windows_registry_path() -> Vec<PathBuf> {
    use std::os::windows::process::CommandExt;
    let mut out = Vec::new();
    for key in [r"HKCU\Environment", r"HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment"] {
        let Ok(result) = std::process::Command::new("reg").args(["query", key, "/v", "Path"]).creation_flags(0x0800_0000).output() else { continue };
        let text = String::from_utf8_lossy(&result.stdout).into_owned();
        for line in text.lines() {
            let Some((_, rest)) = line.trim().split_once("REG_EXPAND_SZ").or_else(|| line.trim().split_once("REG_SZ")) else { continue };
            for part in rest.trim().split(';').filter(|p| !p.is_empty()) {
                out.push(PathBuf::from(expand_percent(part)));
            }
        }
    }
    out
}

#[cfg(not(windows))]
fn windows_registry_path() -> Vec<PathBuf> {
    Vec::new()
}

/// `%NAME%` replaced by the variable's value, as the registry's expandable strings need.
#[cfg(windows)]
fn expand_percent(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) => {
                match std::env::var(&after[..end]) {
                    Ok(value) => out.push_str(&value),
                    Err(_) => out.push_str(&rest[start..start + end + 2]),
                }
                rest = &after[end + 1..];
            }
            None => {
                out.push_str(&rest[start..]);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    out
}

/// The first executable named `command` on PATH, then in the folders the vendors' installers use.
pub fn find_on_path(command: &str, env: &Environment) -> Option<PathBuf> {
    let path = with_install_folders(env.clone()).remove("PATH").or_else(|| env.get("Path").cloned())?;
    which::which_in(command, Some(path), std::env::current_dir().ok()?).ok()
}

fn tail(mut text: String) -> String {
    if text.len() > STDERR_TAIL {
        let mut start = text.len() - STDERR_TAIL;
        while !text.is_char_boundary(start) {
            start += 1;
        }
        text = text[start..].to_string();
    }
    text
}

/// The line of what a command printed that says why it failed: the last one, past a crash's stack frames
/// and Node's version line.
pub fn last_line(text: &str) -> Option<String> {
    let trace = |l: &str| (l.starts_with([' ', '\t']) && l.trim_start().starts_with("at ")) || l.starts_with("Node.js v");
    let mut lines = text.trim().lines().rev().filter(|l| !l.trim().is_empty());
    let last = lines.clone().next();
    lines.find(|l| !trace(l)).or(last).map(|l| l.trim().to_string())
}

pub fn spawn(program: &Path, args: &[String], cwd: &Path, env: &Environment, stdin: bool) -> std::io::Result<Child> {
    let mut command = Command::new(program);
    command.args(args).current_dir(cwd).env_clear().envs(env).stdin(if stdin { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    // Its own process group, so stopping the agent also stops what it started.
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    command.spawn()
}

/// On Unix, a watcher in the agent's process group that stops the group once this process's end of a pipe
/// closes: if the engine dies (the app was force-quit or crashed), the agent, its MCP server and what it ran go
/// too, instead of writing on to a document nobody has open. Dropping it after the agent ended is harmless.
pub struct ParentWatch(Option<Child>);

impl Drop for ParentWatch {
    fn drop(&mut self) {
        if let Some(mut watcher) = self.0.take() {
            drop(watcher.stdin.take());
            std::thread::spawn(move || {
                let _ = watcher.wait();
            });
        }
    }
}

#[cfg(unix)]
pub fn watch_parent(pid: u32) -> ParentWatch {
    let mut watcher = Command::new("sh");
    watcher
        .args(["-c", "trap '' TERM; read _ignored; kill -TERM -\"$0\" 2>/dev/null || exit 0; sleep 3; kill -KILL -\"$0\" 2>/dev/null", &pid.to_string()])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    std::os::unix::process::CommandExt::process_group(&mut watcher, pid as i32);
    ParentWatch(watcher.spawn().ok())
}

#[cfg(not(unix))]
pub fn watch_parent(_pid: u32) -> ParentWatch {
    ParentWatch(None)
}

/// Signals the process and everything it started: first politely, then for good after a grace period.
fn terminate(pid: u32) {
    #[cfg(unix)]
    {
        let group = -(pid as i32);
        // SAFETY: signalling a process group we created.
        unsafe { libc::kill(group, libc::SIGTERM) };
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(3));
            // SAFETY: as above; a group that already ended makes this a harmless error.
            unsafe { libc::kill(group, libc::SIGKILL) };
        });
    }
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
}

/// Stops the process when `cancel` is raised (or after `timeout`), until the returned sender is used.
fn watch(pid: u32, cancel: Cancel, timeout: Option<Duration>) -> std::sync::mpsc::Sender<()> {
    let (done, finished) = channel::<()>();
    std::thread::spawn(move || {
        let started = Instant::now();
        loop {
            match finished.recv_timeout(Duration::from_millis(100)) {
                Err(RecvTimeoutError::Timeout) => {
                    if cancel.is_cancelled() || timeout.is_some_and(|t| started.elapsed() > t) {
                        terminate(pid);
                        return;
                    }
                }
                _ => return,
            }
        }
    });
    done
}

pub struct Exit {
    pub code: Option<i32>,
    /// The signal that ended it, on Unix (a crash, a kill).
    pub signal: Option<i32>,
    pub stderr: String,
    pub cancelled: bool,
}

impl Exit {
    /// How it ended, for a sentence such as "Claude exited with status 2."
    pub fn describe(&self, name: &str) -> String {
        match (self.code, self.signal) {
            (Some(code), _) => format!("{name} exited with status {code}."),
            (None, Some(11)) => format!("{name} crashed (signal 11, a segmentation fault)."),
            (None, Some(9)) => format!("{name} was killed (signal 9), perhaps for using too much memory."),
            (None, Some(signal)) => format!("{name} was stopped by signal {signal}."),
            (None, None) => format!("{name} stopped without an exit status."),
        }
    }
}

fn signal_of(status: &std::process::ExitStatus) -> Option<i32> {
    #[cfg(unix)]
    {
        std::os::unix::process::ExitStatusExt::signal(status)
    }
    #[cfg(not(unix))]
    {
        let _ = status;
        None
    }
}

/// Runs a command with `input` on stdin, calling `on_line` for each line it prints, until it exits.
pub fn run_streaming(program: &Path, args: &[String], input: &str, cwd: &Path, env: &Environment, cancel: &Cancel, timeout: Option<Duration>, on_line: &mut dyn FnMut(&str)) -> Result<Exit, String> {
    let mut child = spawn(program, args, cwd, env, true).map_err(|e| e.to_string())?;
    let _parent_watch = watch_parent(child.id());
    let mut stdin = child.stdin.take();
    let stdout = child.stdout.take();
    let mut stderr = child.stderr.take();
    let done = watch(child.id(), cancel.clone(), timeout);
    let error_reader = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(stream) = stderr.as_mut() {
            let _ = stream.read_to_string(&mut text);
        }
        tail(text)
    });
    let input = input.to_string();
    // The agent may exit before reading everything; that shows up as its exit status.
    let writer = std::thread::spawn(move || {
        if let Some(mut pipe) = stdin.take() {
            let _ = pipe.write_all(input.as_bytes());
        }
    });
    if let Some(stdout) = stdout {
        for line in BufReader::new(stdout).lines() {
            match line {
                Ok(line) => on_line(&line),
                Err(_) => break,
            }
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let _ = done.send(());
    let _ = writer.join();
    let stderr = error_reader.join().unwrap_or_default();
    Ok(Exit { code: status.code(), signal: signal_of(&status), stderr, cancelled: cancel.is_cancelled() })
}

/// Runs a command to exit with `input` on stdin; its stdout, or the last stderr line if it printed none.
pub fn run_to_completion(program: &Path, args: &[String], input: &str, cwd: &Path, env: &Environment, cancel: &Cancel, timeout: Duration) -> Result<String, String> {
    let mut output = String::new();
    let exit = run_streaming(program, args, input, cwd, env, cancel, Some(timeout), &mut |line| {
        output.push_str(line);
        output.push('\n');
    })?;
    if exit.cancelled {
        return Err("Cancelled.".into());
    }
    if exit.code == Some(0) || !output.trim().is_empty() {
        return Ok(output);
    }
    Err(last_line(&exit.stderr).unwrap_or_else(|| exit.describe("The agent")))
}

/// Runs a command with no stdin, relaying every line it prints on stdout or stderr as it arrives.
pub fn run_streaming_merged(program: &Path, args: &[String], env: &Environment, cancel: &Cancel, timeout: Option<Duration>, on_line: &mut dyn FnMut(&str)) -> Result<Exit, String> {
    let cwd = std::env::current_dir().unwrap_or_else(|_| std::env::temp_dir());
    let mut child = spawn(program, args, &cwd, env, false).map_err(|e| e.to_string())?;
    let _parent_watch = watch_parent(child.id());
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let done = watch(child.id(), cancel.clone(), timeout);
    let (lines, received) = channel::<String>();
    let mut readers = Vec::new();
    for stream in [stdout.map(|s| Box::new(s) as Box<dyn Read + Send>), stderr.map(|s| Box::new(s) as Box<dyn Read + Send>)].into_iter().flatten() {
        let lines = lines.clone();
        readers.push(std::thread::spawn(move || {
            for line in BufReader::new(stream).lines().map_while(Result::ok) {
                if lines.send(line).is_err() {
                    break;
                }
            }
        }));
    }
    drop(lines);
    for line in received.iter() {
        on_line(&line);
    }
    for reader in readers {
        let _ = reader.join();
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let _ = done.send(());
    Ok(Exit { code: status.code(), signal: signal_of(&status), stderr: String::new(), cancelled: cancel.is_cancelled() })
}

#[cfg(test)]
mod tests {
    use super::last_line;

    #[test]
    fn a_crash_says_what_went_wrong_not_where() {
        let crash = "TypeError: boom\n    at x (cli.js:1:1)\n    at async y (cli.js:2:2)\n\nNode.js v22.1.0\n";
        assert_eq!(last_line(crash).as_deref(), Some("TypeError: boom"));
        assert_eq!(last_line("warning\nerror: not signed in\n").as_deref(), Some("error: not signed in"));
        assert_eq!(last_line("    at x (cli.js:1:1)").as_deref(), Some("at x (cli.js:1:1)"));
        assert_eq!(last_line(" \n"), None);
    }
}

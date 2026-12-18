//! `underleaf_run`: lets an agent run a command in the document's folder and read what it printed, so a
//! terminal block can hold real output. It is offered only when the app starts the server with
//! `--commands ask|turbo`. "ask" sends every command to the app first and waits for the person's answer
//! over a loopback socket (`--approval host:port`); "turbo" runs it without asking.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::result::ToolOutput;

pub const TOOL: &str = "underleaf_run";
const DEFAULT_TIMEOUT_SECONDS: u64 = 120;
const MAX_TIMEOUT_SECONDS: u64 = 900;
const KEEP_HEAD: usize = 20_000;
const KEEP_TAIL: usize = 40_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Ask,
    Turbo,
}

impl Mode {
    pub fn parse(text: &str) -> Option<Mode> {
        match text {
            "ask" => Some(Mode::Ask),
            "turbo" => Some(Mode::Turbo),
            _ => None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct CommandConfig {
    pub mode: Mode,
    /// `host:port` of the app's approval socket; without it "ask" refuses everything.
    pub approval: Option<String>,
    /// Names the run to the app, so cancelling it can refuse what is waiting.
    pub session: String,
    /// The secret the app gave this run (read from `--approval-key <file>`); the app answers no request without it.
    pub key: Option<String>,
}

/// Why a command must be shown to the person even in Turbo, if it must: the agent may change only the open
/// document through Underleaf's own tools, so a shell command that names a document, a document's history,
/// or deletes with wildcards or outside the folder asks first.
pub fn needs_approval_in_turbo(command: &str) -> Option<&'static str> {
    static DOCUMENTS: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"(?i)\.(underleaf|uleaf)\b|\.history\b").unwrap());
    static DELETES: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"(?i)(^|[\s;&|(`$])(rm|rmdir|unlink|shred|del|erase|rd|Remove-Item|trash)(\s|$)|\s-delete\b").unwrap());
    if DOCUMENTS.is_match(command) {
        return Some("it names an Underleaf document or its history");
    }
    if DELETES.is_match(command) && (command.contains('*') || command.contains('?') || command.contains("..") || command.contains('~') || command.split_whitespace().any(|w| w.starts_with('/') || w.contains(":\\"))) {
        return Some("it deletes with a wildcard or outside the document's folder");
    }
    None
}

/// Longest command line accepted, in characters.
const MAX_COMMAND_CHARS: usize = 20_000;

/// A character that would let a command look different from what runs: controls (other than tab and line
/// feed), line and paragraph separators, direction overrides and isolates, and zero-width characters.
pub fn hidden_character(text: &str) -> Option<char> {
    text.chars().find(|&c| {
        (c.is_control() && c != '\n' && c != '\t')
            || matches!(c, '\u{2028}' | '\u{2029}' | '\u{061C}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{2069}' | '\u{FEFF}' | '\u{FFF9}'..='\u{FFFB}')
    })
}

pub fn definition() -> Value {
    json!({
        "name": TOOL,
        "description": "Run a shell command in the document's folder and return its exit code and combined output (colors kept as ANSI escapes). Use it to run the code or command a document is about, then paste the real output into a ```terminal block (underleaf://guide/visuals); never invent output. The person may be asked to approve each command, and may refuse: then change nothing and say so.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "command": { "type": "string", "description": "The command line, run by the system shell (sh, or cmd on Windows)." },
                "cwd": { "type": "string", "description": "A folder inside the document's folder; default is the document's folder." },
                "timeoutSeconds": { "type": "integer", "minimum": 1, "maximum": MAX_TIMEOUT_SECONDS, "description": "Stop the command after this long (default 120)." }
            },
            "required": ["command"],
            "additionalProperties": false
        }
    })
}

fn failure(message: impl Into<String>) -> ToolOutput {
    ToolOutput { text: message.into(), structured: None, is_error: true }
}

/// Asks the app whether this command may run. `Err` carries the reason it may not.
fn approved(config: &CommandConfig, command: &str, cwd: &Path) -> Result<(), String> {
    let Some(address) = config.approval.as_deref() else { return Err("Commands need the person's approval and this session has no way to ask. Nothing was run.".into()) };
    let mut stream = TcpStream::connect(address).map_err(|_| "The app could not be reached to ask the person, so nothing was run.".to_string())?;
    let request = json!({ "session": config.session, "key": config.key, "command": command, "cwd": cwd.to_string_lossy() });
    writeln!(stream, "{request}").map_err(|e| e.to_string())?;
    let mut line = String::new();
    BufReader::new(stream).read_line(&mut line).map_err(|e| e.to_string())?;
    let answer: Value = serde_json::from_str(&line).map_err(|_| "The person did not answer, so nothing was run.".to_string())?;
    if answer["allow"] == Value::Bool(true) {
        Ok(())
    } else {
        Err("The person refused to run this command. Nothing was run; do not try another way to run it.".into())
    }
}

/// What a command printed: the first `KEEP_HEAD` bytes and the last `KEEP_TAIL`, kept as it streams so a
/// command that prints without end can't fill memory.
#[derive(Default)]
struct Output {
    head: Vec<u8>,
    tail: std::collections::VecDeque<u8>,
    cut: usize,
}

impl Output {
    fn push(&mut self, mut chunk: &[u8]) {
        if self.head.len() < KEEP_HEAD {
            let take = chunk.len().min(KEEP_HEAD - self.head.len());
            self.head.extend_from_slice(&chunk[..take]);
            chunk = &chunk[take..];
        }
        self.tail.extend(chunk);
        if self.tail.len() > KEEP_TAIL {
            let extra = self.tail.len() - KEEP_TAIL;
            self.tail.drain(..extra);
            self.cut += extra;
        }
    }

    fn text(&self) -> String {
        let tail: Vec<u8> = self.tail.iter().copied().collect();
        if self.cut == 0 {
            let mut all = self.head.clone();
            all.extend(tail);
            return String::from_utf8_lossy(&all).into_owned();
        }
        format!("{}\n[... {} bytes of output cut ...]\n{}", String::from_utf8_lossy(&self.head), self.cut, String::from_utf8_lossy(&tail))
    }
}

fn pump(mut source: impl Read + Send + 'static, sink: mpsc::SyncSender<Vec<u8>>) {
    std::thread::spawn(move || {
        let mut buffer = [0u8; 8192];
        while let Ok(n) = source.read(&mut buffer) {
            if n == 0 || sink.send(buffer[..n].to_vec()).is_err() {
                break;
            }
        }
    });
}

/// Stops the command and everything it started (its process group on Unix, its process tree on Windows).
fn kill_tree(child: &mut std::process::Child) {
    #[cfg(unix)]
    unsafe {
        // SAFETY: killpg only sends a signal; the group is the one the command was started in.
        libc::killpg(child.id() as libc::pid_t, libc::SIGKILL);
    }
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill").args(["/PID", &child.id().to_string(), "/T", "/F"]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
    let _ = child.kill();
}

/// On Unix, a watcher in the command's own process group that kills the group once this server's end of a
/// pipe closes: when the agent is stopped, the app quits or this server is killed, the command goes too.
#[cfg(unix)]
fn watch_group(group: u32) -> Option<std::process::Child> {
    let mut watcher = Command::new("sh");
    watcher.args(["-c", "read _ignored; kill -KILL -\"$0\" 2>/dev/null", &group.to_string()]).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null());
    std::os::unix::process::CommandExt::process_group(&mut watcher, group as i32);
    watcher.spawn().ok()
}

pub fn run(config: &CommandConfig, root: &Path, arguments: &Value) -> ToolOutput {
    let Some(command) = arguments.get("command").and_then(Value::as_str).map(str::trim).filter(|c| !c.is_empty()) else {
        return failure("command is required: the command line to run.");
    };
    if let Some(c) = hidden_character(command) {
        return failure(format!("The command holds an invisible or direction-changing character (U+{:04X}), so the person could not see what would run. Nothing was run; write the command in plain text.", c as u32));
    }
    if command.chars().count() > MAX_COMMAND_CHARS {
        return failure(format!("The command is longer than {MAX_COMMAND_CHARS} characters. Nothing was run; write a script file first and run that."));
    }
    let cwd = match arguments.get("cwd").and_then(Value::as_str).filter(|c| !c.is_empty()) {
        None => root.to_path_buf(),
        Some(relative) => {
            let joined = root.join(relative);
            match joined.canonicalize() {
                Ok(path) if path.starts_with(root) && path.is_dir() => path,
                _ => return failure("cwd must be an existing folder inside the document's folder."),
            }
        }
    };
    let timeout = Duration::from_secs(arguments.get("timeoutSeconds").and_then(Value::as_u64).unwrap_or(DEFAULT_TIMEOUT_SECONDS).clamp(1, MAX_TIMEOUT_SECONDS));
    if config.mode == Mode::Ask || needs_approval_in_turbo(command).is_some() {
        if let Err(reason) = approved(config, command, &cwd) {
            return failure(match needs_approval_in_turbo(command) {
                Some(why) if config.mode == Mode::Turbo => format!("This command needs the person's approval even in Turbo mode, because {why}. {reason}"),
                _ => reason,
            });
        }
    }

    let mut shell = if cfg!(windows) {
        let mut c = Command::new("cmd");
        c.args(["/C", command]);
        c
    } else {
        let mut c = Command::new("sh");
        c.args(["-c", command]);
        c
    };
    shell.current_dir(&cwd).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    shell.env("FORCE_COLOR", "1").env("CLICOLOR_FORCE", "1").env("TERM", "xterm-256color").env_remove("NO_COLOR");
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut shell, 0);
    let mut child = match shell.spawn() {
        Ok(child) => child,
        Err(e) => return failure(format!("The command could not be started: {e}")),
    };
    #[cfg(unix)]
    let _watcher = watch_group(child.id());
    // A bounded channel: a command that prints faster than it is read waits rather than filling memory.
    let (sink, source) = mpsc::sync_channel(64);
    if let Some(out) = child.stdout.take() {
        pump(out, sink.clone());
    }
    if let Some(err) = child.stderr.take() {
        pump(err, sink.clone());
    }
    drop(sink);

    let started = Instant::now();
    let mut output = Output::default();
    let mut timed_out = false;
    let status = loop {
        while let Ok(chunk) = source.try_recv() {
            output.push(&chunk);
        }
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if started.elapsed() >= timeout => {
                timed_out = true;
                kill_tree(&mut child);
                break child.wait().ok();
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(30)),
            Err(_) => break None,
        }
    };
    // What the command printed just before it ended may still be in flight; a background job it left
    // printing would keep the pipes open forever, so the wait is bounded and the job is stopped.
    let drain_until = Instant::now() + Duration::from_millis(500);
    while let Some(left) = drain_until.checked_duration_since(Instant::now()) {
        match source.recv_timeout(left.min(Duration::from_millis(300))) {
            Ok(chunk) => output.push(&chunk),
            Err(mpsc::RecvTimeoutError::Timeout) => break,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    kill_tree(&mut child);
    #[cfg(unix)]
    if let Some(mut watcher) = _watcher {
        let _ = watcher.wait();
    }

    let code = status.and_then(|s| s.code());
    let head = match (timed_out, code) {
        (true, _) => format!("Stopped after {} seconds (timeout).", timeout.as_secs()),
        (false, Some(code)) => format!("Exit code {code}."),
        (false, None) => "The command ended without an exit code.".to_string(),
    };
    ToolOutput { text: format!("{head}\n\n{}", output.text()), structured: None, is_error: false }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn turbo() -> CommandConfig {
        CommandConfig { mode: Mode::Turbo, approval: None, session: "s".into(), key: None }
    }

    #[cfg(unix)]
    #[test]
    fn runs_a_command_and_reports_its_output_and_exit_code() {
        let dir = tempfile::tempdir().unwrap();
        let out = run(&turbo(), &dir.path().canonicalize().unwrap(), &json!({ "command": "echo hi; echo oops >&2; exit 3" }));
        assert!(!out.is_error);
        assert!(out.text.starts_with("Exit code 3."), "{}", out.text);
        assert!(out.text.contains("hi") && out.text.contains("oops"), "{}", out.text);
    }

    #[cfg(unix)]
    #[test]
    fn stops_a_command_that_runs_too_long() {
        let dir = tempfile::tempdir().unwrap();
        let started = Instant::now();
        let out = run(&turbo(), &dir.path().canonicalize().unwrap(), &json!({ "command": "sleep 30", "timeoutSeconds": 1 }));
        assert!(out.text.starts_with("Stopped after 1 seconds"), "{}", out.text);
        assert!(started.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn turbo_still_asks_before_touching_other_documents() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("b.underleaf"), "{}").unwrap();
        for command in ["rm -f b.underleaf .b.underleaf.history -r", "mv b.underleaf x", "rm -rf *", "rm -rf ../other", "find . -name x -delete -o -name '*'"] {
            let out = run(&turbo(), &dir.path().canonicalize().unwrap(), &json!({ "command": command }));
            assert!(out.is_error && out.text.contains("even in Turbo"), "{command}: {}", out.text);
        }
        assert!(dir.path().join("b.underleaf").exists());
        for command in ["echo hi", "rm -f build.log", "cargo run", "python3 plot.py"] {
            assert!(needs_approval_in_turbo(command).is_none(), "{command}");
        }
    }

    #[test]
    fn asking_without_a_way_to_ask_runs_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let config = CommandConfig { mode: Mode::Ask, approval: None, session: "s".into(), key: None };
        let out = run(&config, &dir.path().canonicalize().unwrap(), &json!({ "command": "touch ran" }));
        assert!(out.is_error);
        assert!(!dir.path().join("ran").exists());
    }

    #[cfg(unix)]
    #[test]
    fn asks_the_app_and_obeys_its_answer() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let answers = std::thread::spawn(move || {
            for allow in [false, true] {
                let (stream, _) = listener.accept().unwrap();
                let mut line = String::new();
                BufReader::new(stream.try_clone().unwrap()).read_line(&mut line).unwrap();
                assert!(line.contains("touch ran"));
                writeln!(&stream, "{}", json!({ "allow": allow })).unwrap();
            }
        });
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let config = CommandConfig { mode: Mode::Ask, approval: Some(address), session: "s".into(), key: Some("k".into()) };
        let refused = run(&config, &root, &json!({ "command": "touch ran" }));
        assert!(refused.is_error && !root.join("ran").exists());
        let allowed = run(&config, &root, &json!({ "command": "touch ran" }));
        assert!(!allowed.is_error && root.join("ran").exists());
        answers.join().unwrap();
    }

    #[test]
    fn cwd_cannot_leave_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let out = run(&turbo(), &dir.path().canonicalize().unwrap(), &json!({ "command": "echo x", "cwd": ".." }));
        assert!(out.is_error);
    }

    #[cfg(unix)]
    #[test]
    fn keeps_only_the_head_and_tail_of_endless_output() {
        let dir = tempfile::tempdir().unwrap();
        let out = run(&turbo(), &dir.path().canonicalize().unwrap(), &json!({ "command": "yes", "timeoutSeconds": 2 }));
        assert!(out.text.starts_with("Stopped after 2 seconds"), "{}", &out.text[..80]);
        assert!(out.text.len() < KEEP_HEAD + KEEP_TAIL + 200);
        assert!(out.text.contains("bytes of output cut"));
    }

    #[cfg(unix)]
    #[test]
    fn stops_background_jobs_and_returns_while_they_print() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let started = Instant::now();
        let out = run(&turbo(), &root, &json!({ "command": "(while true; do echo tick; sleep 0.1; done) & (sleep 5; touch late) & echo started", "timeoutSeconds": 3 }));
        assert!(started.elapsed() < Duration::from_secs(5), "took {:?}", started.elapsed());
        assert!(out.text.contains("started"), "{}", out.text);
        std::thread::sleep(Duration::from_secs(6));
        assert!(!root.join("late").exists(), "a background job outlived the command");
    }

    #[cfg(unix)]
    #[test]
    fn a_timeout_stops_the_whole_group() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        run(&turbo(), &root, &json!({ "command": "sh -c 'sleep 3; touch late' ; echo never", "timeoutSeconds": 1 }));
        std::thread::sleep(Duration::from_secs(4));
        assert!(!root.join("late").exists());
    }

    #[test]
    fn refuses_commands_that_could_look_different_from_what_runs() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        for command in ["echo ok \u{202E}txt.exe", "echo a\u{2028}touch b", "echo \u{2066}x\u{2069}", "echo \u{200B}", "echo \u{1b}[2J"] {
            let out = run(&turbo(), &root, &json!({ "command": command }));
            assert!(out.is_error, "{command:?} ran");
        }
        assert!(!run(&turbo(), &root, &json!({ "command": "printf 'a\\tb'\necho c" })).is_error);
    }
}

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
    let request = json!({ "session": config.session, "command": command, "cwd": cwd.to_string_lossy() });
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

fn clip(bytes: &[u8]) -> String {
    if bytes.len() <= KEEP_HEAD + KEEP_TAIL {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    let cut = bytes.len() - KEEP_HEAD - KEEP_TAIL;
    format!("{}\n[... {cut} bytes of output cut ...]\n{}", String::from_utf8_lossy(&bytes[..KEEP_HEAD]), String::from_utf8_lossy(&bytes[bytes.len() - KEEP_TAIL..]))
}

fn pump(mut source: impl Read + Send + 'static, sink: mpsc::Sender<Vec<u8>>) {
    std::thread::spawn(move || {
        let mut buffer = [0u8; 8192];
        while let Ok(n) = source.read(&mut buffer) {
            if n == 0 || sink.send(buffer[..n].to_vec()).is_err() {
                break;
            }
        }
    });
}

fn kill_tree(child: &mut std::process::Child) {
    #[cfg(unix)]
    {
        let _ = Command::new("kill").args(["-KILL", &format!("-{}", child.id())]).status();
    }
    let _ = child.kill();
}

pub fn run(config: &CommandConfig, root: &Path, arguments: &Value) -> ToolOutput {
    let Some(command) = arguments.get("command").and_then(Value::as_str).map(str::trim).filter(|c| !c.is_empty()) else {
        return failure("command is required: the command line to run.");
    };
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
    if config.mode == Mode::Ask {
        if let Err(reason) = approved(config, command, &cwd) {
            return failure(reason);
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
    let (sink, source) = mpsc::channel();
    if let Some(out) = child.stdout.take() {
        pump(out, sink.clone());
    }
    if let Some(err) = child.stderr.take() {
        pump(err, sink.clone());
    }
    drop(sink);

    let started = Instant::now();
    let mut output: Vec<u8> = Vec::new();
    let mut timed_out = false;
    let status = loop {
        while let Ok(chunk) = source.try_recv() {
            output.extend(chunk);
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
    // What the command printed just before it ended may still be in flight.
    while let Ok(chunk) = source.recv_timeout(Duration::from_millis(300)) {
        output.extend(chunk);
    }

    let code = status.and_then(|s| s.code());
    let head = match (timed_out, code) {
        (true, _) => format!("Stopped after {} seconds (timeout).", timeout.as_secs()),
        (false, Some(code)) => format!("Exit code {code}."),
        (false, None) => "The command ended without an exit code.".to_string(),
    };
    ToolOutput { text: format!("{head}\n\n{}", clip(&output)), structured: None, is_error: false }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn turbo() -> CommandConfig {
        CommandConfig { mode: Mode::Turbo, approval: None, session: "s".into() }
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
    fn asking_without_a_way_to_ask_runs_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let config = CommandConfig { mode: Mode::Ask, approval: None, session: "s".into() };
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
        let config = CommandConfig { mode: Mode::Ask, approval: Some(address), session: "s".into() };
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
}

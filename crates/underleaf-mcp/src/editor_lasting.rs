//! What keeps an `underleaf open` address working when the program serving it ends (editor_server.rs).
//!
//! - **The same address next time.** The port is kept in the state folder with the documents served on it,
//!   so the next server (a restarted MCP server, another `underleaf open`) listens there again with the same
//!   key and serves those documents again: a page left open carries on.
//! - **Handing over.** When that port is held by another Underleaf server of this user's (same key), the new
//!   one asks it to hand over (`POST /api/handoff`): the old one answers with the documents it serves, stops
//!   listening and closes its connections, and the new one takes the port and serves them all. Two agents'
//!   servers for the same document trade the port back and forth this way and the address never changes.
//!   A port held by anything else is left alone: the server takes another and remembers that one.
//! - **A grace period.** An MCP server whose client goes away (it closed stdin, or stopped it to save
//!   resources) while a page is open hands its port to a small detached process of its own (`underleaf-mcp
//!   editor-linger --port <n>`), which serves on until no page has asked anything for a few minutes.

use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

/// A document served on the kept port is served there again for this long after it was last opened.
const REMEMBER_FOR: Duration = Duration::from_secs(7 * 24 * 60 * 60);
/// At most this many documents are kept.
const REMEMBER_AT_MOST: usize = 100;
/// How long to wait for a server that agreed to hand over to free its port.
const HANDOFF_WAIT: Duration = Duration::from_secs(3);

/// The kept port and the documents served on it, with when each was last opened (seconds since 1970).
#[derive(Default, Debug, PartialEq)]
pub struct Kept {
    pub port: Option<u16>,
    pub documents: BTreeMap<String, u64>,
}

fn file() -> PathBuf {
    crate::state_directory().join("editor-server.json")
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

impl Kept {
    pub fn load() -> Kept {
        std::fs::read(file()).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()).map(|v| Kept::from_value(&v)).unwrap_or_default()
    }

    fn from_value(value: &Value) -> Kept {
        let port = value["port"].as_u64().and_then(|p| u16::try_from(p).ok()).filter(|p| *p != 0);
        let documents = value["documents"].as_object().map(|d| d.iter().filter_map(|(path, at)| Some((path.clone(), at.as_u64()?))).collect()).unwrap_or_default();
        Kept { port, documents }
    }

    /// The documents still worth serving on the kept port: opened lately and still there.
    pub fn recent_documents(&self) -> Vec<String> {
        let oldest = now().saturating_sub(REMEMBER_FOR.as_secs());
        self.documents.iter().filter(|(path, at)| **at >= oldest && std::path::Path::new(path).is_file()).map(|(path, _)| path.clone()).collect()
    }

    /// Notes that `documents` are served on `port` now. Another port forgets the documents of the old one,
    /// whose addresses no longer lead here.
    pub fn note(port: u16, documents: &[String]) {
        let mut kept = Kept::load();
        if kept.port != Some(port) {
            kept = Kept { port: Some(port), documents: BTreeMap::new() };
        }
        let at = now();
        for path in documents {
            kept.documents.insert(path.clone(), at);
        }
        let oldest = at.saturating_sub(REMEMBER_FOR.as_secs());
        kept.documents.retain(|_, when| *when >= oldest);
        while kept.documents.len() > REMEMBER_AT_MOST {
            let Some(stalest) = kept.documents.iter().min_by_key(|(_, when)| **when).map(|(path, _)| path.clone()) else { break };
            kept.documents.remove(&stalest);
        }
        kept.save();
    }

    fn save(&self) {
        let folder = crate::state_directory();
        if std::fs::create_dir_all(&folder).is_err() {
            return;
        }
        let body = json!({ "port": self.port, "documents": self.documents }).to_string();
        // Written beside it and renamed over it, so a reader never sees half of it.
        let temporary = folder.join(format!(".editor-server.{}.tmp", std::process::id()));
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let written = options.open(&temporary).and_then(|mut out| out.write_all(body.as_bytes()));
        if written.is_err() || std::fs::rename(&temporary, file()).is_err() {
            let _ = std::fs::remove_file(&temporary);
        }
    }
}

/// Asks the server on `port` to hand it over. `Some(documents it served)` once it agreed (it then frees the
/// port within a moment); `None` when nothing answers there as an Underleaf editor with this key.
pub fn ask_handoff(port: u16, key: &str) -> Option<Vec<String>> {
    let address = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(2)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let request = format!("POST /api/handoff HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nX-Underleaf-Key: {key}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).ok()?;
    let mut answer = Vec::new();
    // Bounded: whatever else listens there may send anything.
    stream.take(1024 * 1024).read_to_end(&mut answer).ok()?;
    let answer = String::from_utf8_lossy(&answer);
    if !answer.starts_with("HTTP/1.1 200") {
        return None;
    }
    let body: Value = serde_json::from_str(answer.split_once("\r\n\r\n")?.1).ok()?;
    if body["handedOff"] != json!(true) {
        return None;
    }
    Some(body["documents"].as_array()?.iter().filter_map(|d| d.as_str().map(str::to_string)).collect())
}

/// Binds 127.0.0.1:`port` while a server that agreed to hand it over lets it go.
pub fn bind_after_handoff(port: u16) -> Option<std::net::TcpListener> {
    let deadline = std::time::Instant::now() + HANDOFF_WAIT;
    loop {
        match std::net::TcpListener::bind(("127.0.0.1", port)) {
            Ok(listener) => return Some(listener),
            Err(_) if std::time::Instant::now() < deadline => std::thread::sleep(Duration::from_millis(40)),
            Err(_) => return None,
        }
    }
}

/// Starts `underleaf-mcp editor-linger --port <port>` detached from this process (its own session, no
/// console, no standard streams), so it outlives the agent's app stopping this server.
pub fn spawn_linger(port: u16) -> bool {
    let Ok(program) = std::env::current_exe() else { return false };
    let mut command = std::process::Command::new(program);
    command.arg("editor-linger").arg("--port").arg(port.to_string());
    command.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt as _;
        // SAFETY: setsid is async-signal-safe and touches nothing of the parent's.
        unsafe {
            command.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
        command.spawn().is_ok()
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt as _;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        // Out of the agent app's job when it allows that (a job that kills its processes on close would take this too).
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB);
        if command.spawn().is_ok() {
            return true;
        }
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
        command.spawn().is_ok()
    }
    #[cfg(not(any(unix, windows)))]
    command.spawn().is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kept_state_reads_what_it_can() {
        assert_eq!(Kept::from_value(&json!({})), Kept::default());
        assert_eq!(Kept::from_value(&json!({ "port": 0 })).port, None);
        assert_eq!(Kept::from_value(&json!({ "port": 70000 })).port, None);
        let kept = Kept::from_value(&json!({ "port": 4729, "documents": { "/a.underleaf": 5, "/b": "x" } }));
        assert_eq!(kept.port, Some(4729));
        assert_eq!(kept.documents.len(), 1);
    }

    #[test]
    fn handoff_is_refused_by_anything_else() {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut buffer = [0u8; 512];
                let _ = stream.read(&mut buffer);
                let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
            }
        });
        assert_eq!(ask_handoff(port, "k"), None);
    }
}

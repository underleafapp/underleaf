//! Asks the person before an agent runs a command. The agent's `underleaf_run` tool (in `underleaf-mcp`)
//! connects to a loopback socket here, sends one JSON line `{session, command, cwd}` and waits for one
//! line `{allow}`. Each request goes to the windows as an `agents-approval` event; the page answers with
//! `agents_approve`. A run that is cancelled refuses what it was waiting on.
//!
//! Each run gets its own secret, handed to its `underleaf-mcp` in a file only this user can read; a request
//! without the secret of a run that is going on now is dropped unanswered, so no other program can put a
//! question in front of the person. Requests are size- and time-limited, and a run can't stack them.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::{self, Sender};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde_json::{json, Value};

/// How long a command waits for an answer before it is refused.
const WAIT: Duration = Duration::from_secs(15 * 60);
/// Longest request line, and how long a connection may take to send it.
const MAX_REQUEST: u64 = 64 * 1024;
const READ_WAIT: Duration = Duration::from_secs(10);
/// Connections served at once, and questions one run may have waiting.
const MAX_CONNECTIONS: usize = 32;
const MAX_WAITING_PER_RUN: usize = 4;

struct Pending {
    session: String,
    answer: Sender<bool>,
}

#[derive(Default)]
pub struct Approvals {
    address: OnceLock<String>,
    pending: Arc<Mutex<HashMap<String, Pending>>>,
    /// The secret of each run going on now, to its session.
    keys: Arc<Mutex<HashMap<String, String>>>,
    connections: Arc<AtomicUsize>,
}

/// A run's secret, kept in a file only this user can read for as long as the run goes on.
pub struct RunKey {
    pub file: PathBuf,
    key: String,
    keys: Arc<Mutex<HashMap<String, String>>>,
}

impl Drop for RunKey {
    fn drop(&mut self) {
        self.keys.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.key);
        let _ = std::fs::remove_file(&self.file);
    }
}

fn write_private(file: &std::path::Path, text: &str) -> std::io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(file)?.write_all(text.as_bytes())
}

impl Approvals {
    /// `host:port` of the approval socket, started on first use.
    pub fn address(&self) -> Option<String> {
        if let Some(address) = self.address.get() {
            return Some(address.clone());
        }
        let listener = TcpListener::bind("127.0.0.1:0").ok()?;
        let address = listener.local_addr().ok()?.to_string();
        let pending = self.pending.clone();
        let keys = self.keys.clone();
        let connections = self.connections.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                if connections.fetch_add(1, Ordering::SeqCst) >= MAX_CONNECTIONS {
                    connections.fetch_sub(1, Ordering::SeqCst);
                    continue;
                }
                let (pending, keys, connections) = (pending.clone(), keys.clone(), connections.clone());
                std::thread::spawn(move || {
                    serve(stream, &pending, &keys);
                    connections.fetch_sub(1, Ordering::SeqCst);
                });
            }
        });
        Some(self.address.get_or_init(|| address).clone())
    }

    /// A new secret for one run, written to a private file whose path goes to the run's `underleaf-mcp`.
    pub fn key_for(&self, session: &str) -> Option<RunKey> {
        let key = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
        let file = std::env::temp_dir().join(format!("underleaf-run-{}.key", uuid::Uuid::new_v4().simple()));
        write_private(&file, &key).ok()?;
        self.keys.lock().unwrap_or_else(|e| e.into_inner()).insert(key.clone(), session.to_string());
        Some(RunKey { file, key, keys: self.keys.clone() })
    }

    /// The person's answer to one request.
    pub fn answer(&self, id: &str, allow: bool) {
        if let Some(pending) = self.pending.lock().unwrap_or_else(|e| e.into_inner()).remove(id) {
            let _ = pending.answer.send(allow);
        }
    }

    /// Refuses everything a run is waiting on (it was cancelled).
    pub fn refuse_session(&self, session: &str) {
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        let ids: Vec<String> = pending.iter().filter(|(_, p)| p.session == session).map(|(id, _)| id.clone()).collect();
        for id in ids {
            if let Some(p) = pending.remove(&id) {
                let _ = p.answer.send(false);
            }
        }
    }
}

fn serve(stream: TcpStream, pending: &Mutex<HashMap<String, Pending>>, keys: &Mutex<HashMap<String, String>>) {
    let mut line = String::new();
    let _ = stream.set_read_timeout(Some(READ_WAIT));
    let Ok(clone) = stream.try_clone() else { return };
    if BufReader::new(clone.take(MAX_REQUEST)).read_line(&mut line).is_err() || !line.ends_with('\n') {
        return;
    }
    let Ok(request) = serde_json::from_str::<Value>(&line) else { return };
    // The session is the one the secret was made for, whatever the request says.
    let Some(session) = request["key"].as_str().and_then(|key| keys.lock().unwrap_or_else(|e| e.into_inner()).get(key).cloned()) else { return };
    let (Some(command), Some(cwd)) = (request["command"].as_str(), request["cwd"].as_str()) else { return };
    let id = uuid::Uuid::new_v4().to_string();
    let (answer, wait) = mpsc::channel();
    {
        let mut waiting = pending.lock().unwrap_or_else(|e| e.into_inner());
        if waiting.values().filter(|p| p.session == session).count() >= MAX_WAITING_PER_RUN {
            drop(waiting);
            let mut stream = stream;
            let _ = writeln!(stream, "{}", json!({ "allow": false }));
            return;
        }
        waiting.insert(id.clone(), Pending { session: session.clone(), answer });
    }
    let request = json!({ "command": command, "cwd": cwd });
    crate::emit("agents-approval", json!({ "id": id, "session": session, "command": request["command"], "cwd": request["cwd"] }));
    let allow = wait.recv_timeout(WAIT).unwrap_or(false);
    pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
    // Tell the page the question is closed, however it ended.
    crate::emit("agents-approval-closed", json!({ "id": id }));
    let mut stream = stream;
    let _ = writeln!(stream, "{}", json!({ "allow": allow }));
}

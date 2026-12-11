//! Asks the person before an agent runs a command. The agent's `underleaf_run` tool (in `underleaf-mcp`)
//! connects to a loopback socket here, sends one JSON line `{session, command, cwd}` and waits for one
//! line `{allow}`. Each request is shown to the page as an `agents-approval` event; the page answers with
//! `agents_approve`. A run that is cancelled refuses what it was waiting on.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

/// How long a command waits for an answer before it is refused.
const WAIT: Duration = Duration::from_secs(15 * 60);

struct Pending {
    session: String,
    answer: Sender<bool>,
}

#[derive(Default)]
pub struct Approvals {
    address: OnceLock<String>,
    pending: Arc<Mutex<HashMap<String, Pending>>>,
}

impl Approvals {
    /// `host:port` of the approval socket, started on first use.
    pub fn address(&self, app: &AppHandle) -> Option<String> {
        if let Some(address) = self.address.get() {
            return Some(address.clone());
        }
        let listener = TcpListener::bind("127.0.0.1:0").ok()?;
        let address = listener.local_addr().ok()?.to_string();
        let pending = self.pending.clone();
        let app = app.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (pending, app) = (pending.clone(), app.clone());
                std::thread::spawn(move || serve(stream, &pending, &app));
            }
        });
        Some(self.address.get_or_init(|| address).clone())
    }

    /// The person's answer to one request.
    pub fn answer(&self, id: &str, allow: bool) {
        if let Some(pending) = self.pending.lock().unwrap().remove(id) {
            let _ = pending.answer.send(allow);
        }
    }

    /// Refuses everything a run is waiting on (it was cancelled).
    pub fn refuse_session(&self, session: &str) {
        let mut pending = self.pending.lock().unwrap();
        let ids: Vec<String> = pending.iter().filter(|(_, p)| p.session == session).map(|(id, _)| id.clone()).collect();
        for id in ids {
            if let Some(p) = pending.remove(&id) {
                let _ = p.answer.send(false);
            }
        }
    }
}

fn serve(stream: TcpStream, pending: &Mutex<HashMap<String, Pending>>, app: &AppHandle) {
    let mut line = String::new();
    let Ok(clone) = stream.try_clone() else { return };
    if BufReader::new(clone).read_line(&mut line).is_err() {
        return;
    }
    let Ok(request) = serde_json::from_str::<Value>(&line) else { return };
    let id = uuid::Uuid::new_v4().to_string();
    let session = request["session"].as_str().unwrap_or("").to_string();
    let (answer, wait) = mpsc::channel();
    pending.lock().unwrap().insert(id.clone(), Pending { session: session.clone(), answer });
    let event = json!({ "id": id, "session": session, "command": request["command"], "cwd": request["cwd"] });
    if app.emit("agents-approval", event).is_err() {
        pending.lock().unwrap().remove(&id);
        return;
    }
    let allow = wait.recv_timeout(WAIT).unwrap_or(false);
    pending.lock().unwrap().remove(&id);
    // Tell the page the question is closed, however it ended.
    let _ = app.emit("agents-approval-closed", json!({ "id": id }));
    let mut stream = stream;
    let _ = writeln!(stream, "{}", json!({ "allow": allow }));
}

/// The person's answer to a command an agent wants to run.
#[tauri::command]
pub fn agents_approve(approvals: tauri::State<'_, Approvals>, id: String, allow: bool) {
    approvals.answer(&id, allow);
}

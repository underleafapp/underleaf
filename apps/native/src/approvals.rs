//! Asks the person before an agent runs a command, as the Tauri app does
//! (`apps/tauri/src-tauri/src/approvals.rs`): `underleaf-mcp`'s `underleaf_run`
//! connects to a loopback socket here, sends one JSON line `{session, command, cwd}`
//! and waits for one line `{allow}`. Each request goes to the Agent tab.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use futures::channel::mpsc::UnboundedSender;
use serde_json::{Value, json};

/// How long a command waits for an answer before it is refused.
const WAIT: Duration = Duration::from_secs(15 * 60);

/// A command an agent wants to run.
#[derive(Clone, Debug)]
pub struct Request {
    pub id: String,
    pub command: String,
    pub cwd: String,
}

struct Pending {
    session: String,
    answer: mpsc::Sender<bool>,
}

#[derive(Clone, Default)]
pub struct Approvals {
    address: Arc<OnceLock<String>>,
    pending: Arc<Mutex<HashMap<String, Pending>>>,
}

impl Approvals {
    /// `host:port` of the socket, started on first use; requests go to `requests`.
    pub fn address(&self, requests: UnboundedSender<Request>) -> Option<String> {
        if let Some(address) = self.address.get() {
            return Some(address.clone());
        }
        let listener = TcpListener::bind("127.0.0.1:0").ok()?;
        let address = listener.local_addr().ok()?.to_string();
        let pending = self.pending.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (pending, requests) = (pending.clone(), requests.clone());
                std::thread::spawn(move || serve(stream, &pending, &requests));
            }
        });
        Some(self.address.get_or_init(|| address).clone())
    }

    pub fn answer(&self, id: &str, allow: bool) {
        if let Some(pending) = self.pending.lock().unwrap().remove(id) {
            let _ = pending.answer.send(allow);
        }
    }

    /// Refuses everything a run is waiting on (it was stopped).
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

fn serve(stream: TcpStream, pending: &Mutex<HashMap<String, Pending>>, requests: &UnboundedSender<Request>) {
    let mut line = String::new();
    let Ok(clone) = stream.try_clone() else { return };
    if BufReader::new(clone).read_line(&mut line).is_err() {
        return;
    }
    let Ok(request) = serde_json::from_str::<Value>(&line) else { return };
    let id = crate::editing::new_id();
    let text = |key: &str| request[key].as_str().unwrap_or("").to_string();
    let (answer, wait) = mpsc::channel();
    pending.lock().unwrap().insert(id.clone(), Pending { session: text("session"), answer });
    if requests.unbounded_send(Request { id: id.clone(), command: text("command"), cwd: text("cwd") }).is_err() {
        pending.lock().unwrap().remove(&id);
        return;
    }
    let allow = wait.recv_timeout(WAIT).unwrap_or(false);
    pending.lock().unwrap().remove(&id);
    let mut stream = stream;
    let _ = writeln!(stream, "{}", json!({ "allow": allow }));
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures::StreamExt;

    #[test]
    fn asks_and_answers_over_the_socket() {
        let approvals = Approvals::default();
        let (sender, mut requests) = futures::channel::mpsc::unbounded();
        let address = approvals.address(sender).unwrap();
        let client = std::thread::spawn(move || {
            let mut stream = TcpStream::connect(address).unwrap();
            writeln!(stream, "{}", json!({"session": "s", "command": "ls", "cwd": "/tmp"})).unwrap();
            let mut line = String::new();
            BufReader::new(stream).read_line(&mut line).unwrap();
            line
        });
        let request = futures::executor::block_on(requests.next()).unwrap();
        assert_eq!(request.command, "ls");
        approvals.answer(&request.id, true);
        assert_eq!(serde_json::from_str::<Value>(&client.join().unwrap()).unwrap()["allow"], true);
    }
}

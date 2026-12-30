//! The desktop app's engine. The app's window process (Electron, `apps/desktop`) starts
//! `underleaf-mcp engine` once and talks to it in JSON lines:
//!
//! - in: `{"id": 1, "cmd": "editor_open", "args": {...}}`
//! - out: `{"id": 1, "ok": <value>}` or `{"id": 1, "err": "<message>"}`, once per request
//! - out: `{"id": 1, "event": <value>}` for commands that stream (`agents_run`, `agents_setup`)
//! - out: `{"emit": "editor-changed", "payload": <value>}` for events every window hears
//!
//! Each request runs on its own thread, so a slow agent never holds up a save.

mod agents;
mod approvals;
mod editor;
pub mod loopback;
mod library;
pub use library::{editor_url, encode_component, new_document_publishing};
pub mod locations;
mod marketplace;
mod mcp;
pub mod share;
pub mod review;
pub mod review_changes;

use std::io::{BufRead, Write};
use std::sync::{Mutex, OnceLock};

use serde_json::{json, Value};

/// What the engine keeps between requests.
#[derive(Default)]
pub struct Engine {
    pub sessions: editor::Sessions,
    pub agents: agents::Agents,
    pub approvals: approvals::Approvals,
}

pub fn engine() -> &'static Engine {
    static ENGINE: OnceLock<Engine> = OnceLock::new();
    ENGINE.get_or_init(Engine::default)
}

fn write_line(value: &Value) {
    static OUT: Mutex<()> = Mutex::new(());
    let _guard = OUT.lock().unwrap_or_else(|e| e.into_inner());
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{value}");
    let _ = out.flush();
}

/// Where events go when the engine runs inside another program (`underleaf open` serves them to a
/// browser tab) instead of answering the app on stdout.
type Sink = Box<dyn Fn(&str, &Value) + Send + Sync>;
static SINK: OnceLock<Sink> = OnceLock::new();

/// Sends the engine's events to `sink` instead of stdout. Only the first call counts.
pub fn set_event_sink(sink: impl Fn(&str, &Value) + Send + Sync + 'static) {
    let _ = SINK.set(Box::new(sink));
}

/// Sends an event to every window.
pub fn emit(name: &str, payload: Value) {
    match SINK.get() {
        Some(sink) => sink(name, &payload),
        None => write_line(&json!({ "emit": name, "payload": payload })),
    }
}

/// Streams one event of request `id`.
pub fn stream(id: &Value, event: Value) {
    write_line(&json!({ "id": id, "event": event }));
}

fn arg<T: serde::de::DeserializeOwned>(args: &Value, name: &str) -> Result<T, String> {
    serde_json::from_value(args.get(name).cloned().unwrap_or(Value::Null)).map_err(|e| format!("{name}: {e}"))
}

fn bytes(args: &Value) -> Result<Vec<u8>, String> {
    use base64::Engine as _;
    let text = args.get("bytes").and_then(Value::as_str).ok_or("expected the file's bytes")?;
    base64::engine::general_purpose::STANDARD.decode(text).map_err(|e| e.to_string())
}

fn telemetry_json(status: underleaf_editor::telemetry::Status) -> Value {
    json!({ "enabled": status.enabled, "locked": status.locked, "installId": status.install_id })
}

/// Answers one command.
pub fn dispatch(id: &Value, cmd: &str, args: &Value) -> Result<Value, String> {
    let e = engine();
    let to = |r: Result<(), String>| r.map(|()| Value::Null);
    match cmd {
        "ping" => Ok(json!("pong")),
        "telemetry_status" => {
            let status = underleaf_editor::telemetry::status(&locations::config_dir(), &|name| std::env::var(name).ok());
            Ok(telemetry_json(status))
        }
        "telemetry_set" => {
            let enabled: bool = arg(args, "enabled")?;
            let status = underleaf_editor::telemetry::set_enabled(&locations::config_dir(), enabled, &|name| std::env::var(name).ok()).map_err(|e| e.to_string())?;
            Ok(telemetry_json(status))
        }
        "editor_open" => editor::open(&e.sessions, arg(args, "path")?),
        "editor_save_delta" => editor::save_delta(&e.sessions, arg(args, "path")?, arg(args, "delta")?, arg(args, "baseDigest")?),
        "editor_close" => {
            e.sessions.close_path(std::path::Path::new(&arg::<String>(args, "path")?));
            Ok(Value::Null)
        }
        "editor_open_paths" => Ok(json!(e.sessions.open_paths())),
        "editor_review" => review::command(&arg::<std::path::PathBuf>(args, "path")?, &args["request"], false),
        "editor_versions" => editor::versions(arg(args, "path")?, arg(args, "before")?, arg(args, "limit")?),
        "editor_version" => editor::version(arg(args, "path")?, arg(args, "version")?),
        "editor_checkpoint" => to(editor::checkpoint(arg(args, "path")?, arg(args, "label")?)),
        "editor_chats" => editor::chats(arg(args, "path")?).map(|c| c.unwrap_or(Value::Null)),
        "editor_save_chats" => to(editor::save_chats(arg(args, "path")?, arg(args, "chats")?)),
        "agents_attach" => editor::attach(arg(args, "path")?, arg::<Option<String>>(args, "name")?.unwrap_or_default(), arg::<Option<String>>(args, "contentType")?.unwrap_or_default(), bytes(args)?),
        "editor_upload" => editor::upload(arg(args, "path")?, arg::<Option<String>>(args, "key")?.unwrap_or_default(), arg::<Option<String>>(args, "contentType")?.unwrap_or_default(), bytes(args)?),
        "markdown_parse_paste" => Ok(underleaf_markdown::paste::parse_paste(&arg(args, "request")?)),
        "markdown_export" => Ok(underleaf_markdown::export::export_markdown(args.get("request").unwrap_or(&Value::Null))),
        "document_parse_bibtex" => Ok(underleaf_document::bibtex::parse_bibtex_request(args.get("request").unwrap_or(&Value::Null))),
        "document_compile_drawing_shapes" => Ok(underleaf_document::drawing_shapes::compile_drawing_shapes_request(args.get("request").unwrap_or(&Value::Null))),
        "library_list" => library::list(&e.sessions, arg(args, "trashed")?),
        "library_search" => library::search(arg(args, "query")?),
        "library_preview" => library::preview(arg(args, "path")?),
        "library_templates" => library::templates(),
        "library_template" => library::template(arg(args, "template")?),
        "library_defaults" => Ok(library::defaults()),
        "library_set_defaults" => library::set_defaults(arg(args, "publishing")?),
        "library_create" => library::create(arg(args, "title")?, arg(args, "template")?),
        "library_open" => library::open(arg(args, "path")?),
        "library_rename" => library::rename(&e.sessions, arg(args, "path")?, arg(args, "title")?),
        "library_duplicate" => library::duplicate(arg(args, "path")?),
        "library_trash" => library::trash(arg(args, "path")?),
        "library_restore" => library::restore(arg(args, "path")?),
        "library_delete" => library::delete(&e.sessions, arg(args, "path")?),
        "library_import" => library::import(bytes(args)?, &arg::<Option<String>>(args, "name")?.unwrap_or_default(), None),
        "library_import_file" => library::import_file(arg(args, "file")?),
        "library_export" => library::export(&e.sessions, arg(args, "path")?),
        "library_recent" => Ok(library::recent(arg::<Option<usize>>(args, "limit")?.unwrap_or(10))),
        "agents_list" => Ok(e.agents.list()),
        "agents_run" => to(e.agents.run(&e.approvals, arg(args, "request")?, &mut |event| stream(id, event))),
        "agents_cancel" => {
            let session: String = arg(args, "sessionId")?;
            e.approvals.refuse_session(&session);
            e.agents.cancel(&session);
            Ok(Value::Null)
        }
        "agents_approve" => {
            e.approvals.answer(&arg::<String>(args, "id")?, arg(args, "allow")?);
            Ok(Value::Null)
        }
        "agents_setup" => to(e.agents.setup(arg(args, "agent")?, arg::<Option<bool>>(args, "login")?.unwrap_or(false), &mut |event| stream(id, event))),
        "agents_setup_cancel" => {
            e.agents.cancel_setup(&arg::<String>(args, "agent")?);
            Ok(Value::Null)
        }
        "inline_ai" => e.agents.inline_ai(arg(args, "request")?),
        "inline_ai_cancel" => {
            e.agents.cancel_inline(&arg::<String>(args, "id")?);
            Ok(Value::Null)
        }
        "mcp_server" => mcp::server_line(),
        "account_status" => Ok(share::status()),
        // The shell opens the address in the browser when it sees this event (apps/desktop/src/main.ts).
        "account_sign_in" => share::sign_in(&|url| stream(id, json!({ "kind": "open", "url": url }))),
        "account_sign_out" => share::sign_out(),
        "account_delete" => share::delete_account(),
        "share_list" => share::list(),
        "share_turn_off" => share::turn_off(&arg::<String>(args, "id")?),
        "share_status" => Ok(share::share_status(std::path::Path::new(&arg::<String>(args, "path")?))),
        "share_publish" => share::publish(std::path::Path::new(&arg::<String>(args, "path")?)),
        "share_unpublish" => share::unpublish(std::path::Path::new(&arg::<String>(args, "path")?)),
        other => Err(format!("Unknown command \"{other}\".")),
    }
}

/// Reads requests from stdin until it closes.
pub fn run() {
    // Read the login shell's PATH before the Agent tab asks (it takes seconds). The agents themselves are not run
    // until the Agent tab or Settings asks for them: running `claude` writes its own files in the home folder.
    std::thread::spawn(|| {
        let _ = crate::locations::agent_path();
    });
    let stdin = std::io::stdin();
    let mut running = Vec::new();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let Ok(request) = serde_json::from_str::<Value>(&line) else { continue };
        running.retain(|h: &std::thread::JoinHandle<()>| !h.is_finished());
        running.push(std::thread::spawn(move || {
            let id = request.get("id").cloned().unwrap_or(Value::Null);
            let cmd = request.get("cmd").and_then(Value::as_str).unwrap_or("");
            let args = request.get("args").cloned().unwrap_or_else(|| json!({}));
            let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| dispatch(&id, cmd, &args)))
                .unwrap_or_else(|_| Err(format!("The engine failed on \"{cmd}\".")));
            match outcome {
                Ok(value) => write_line(&json!({ "id": id, "ok": value })),
                Err(error) => write_line(&json!({ "id": id, "err": error })),
            }
        }));
    }
    // The window closed its end (the app quit or was killed): stop the agents, so none goes on writing to a
    // document nobody has open, give them a few seconds to end, then stop.
    engine().agents.cancel_all();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while running.iter().any(|h| !h.is_finished()) && std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
}

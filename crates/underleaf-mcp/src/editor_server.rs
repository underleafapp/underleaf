//! `underleaf open <file>`: the editor as a web page on this computer, for a browser, or the browser
//! built into an agent's app, to open. The pages are the app's own (packed into this binary by
//! `build.rs`, or `UNDERLEAF_PAGES`); the page reads, saves and watches the file through the same
//! engine commands the app uses (`underleaf-engine`), sent here over HTTP instead of the app's pipe
//! (`src/lib/served-app.ts`), so an agent's writes to the file show in the page within a second and
//! the page's edits are saved to the file, merged by block as in the app.
//!
//! The server listens on 127.0.0.1 only. The address it prints carries a key; the page that opens with
//! it keeps the key in a cookie, and every command and every image beside the document asks for it.
//! Requests whose Host is not this server's (DNS rebinding) are refused. Only the documents opened
//! here can be read or written, and only the editor's commands are answered (no library, no agents).

use std::collections::BTreeMap;
use std::collections::{BTreeSet, HashMap, VecDeque};
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use underleaf_service::contracts::AgentError;

use crate::editor_selection::OpenDocument;
use crate::http::{Request, Response};

const VERSION: &str = match option_env!("UNDERLEAF_VERSION") {
    Some(version) => version,
    None => env!("CARGO_PKG_VERSION"),
};

/// The pages, packed at build time (empty when they were not built first).
static PACKED_PAGES: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/pages.zip"));

/// A page that asked anything this recently is open (it asks for events at least every `EVENT_WAIT`).
const PAGE_OPEN_WITHIN: Duration = Duration::from_secs(60);
/// After its MCP server ends, a lingering server stops once no page has asked anything for this long.
const LINGER_IDLE: Duration = Duration::from_secs(15 * 60);
/// And at the latest after this long, whatever a tab left open does.
const LINGER_AT_MOST: Duration = Duration::from_secs(24 * 60 * 60);

/// How long a request for events waits for one before answering with none.
const EVENT_WAIT: Duration = Duration::from_secs(25);
/// Events kept for a page that comes back after a moment away.
const EVENT_LOG: usize = 64;

/// The engine commands a served page may send, and only for the documents opened here.
const COMMANDS: &[&str] = &[
    "editor_open",
    "editor_save",
    "editor_save_delta",
    "editor_close",
    "editor_review",
    "editor_versions",
    "editor_version",
    "editor_compare_version",
    "editor_checkpoint",
    "editor_upload",
    "markdown_parse_paste",
    "markdown_export",
    "telemetry_status",
];

enum Pages {
    Folder(PathBuf),
    Packed(Mutex<zip::ZipArchive<Cursor<&'static [u8]>>>),
}

impl Pages {
    fn find() -> Result<Pages, String> {
        if let Some(folder) = std::env::var_os("UNDERLEAF_PAGES").map(PathBuf::from) {
            if folder.join("app.html").is_file() || folder.join("index.html").is_file() {
                return Ok(Pages::Folder(folder));
            }
            return Err(format!("UNDERLEAF_PAGES is {}, which has no built pages (app.html).", folder.display()));
        }
        let archive = zip::ZipArchive::new(Cursor::new(PACKED_PAGES)).map_err(|e| e.to_string())?;
        if archive.index_for_name("app.html").is_none() {
            return Err("This build of Underleaf has no editor pages. Build them (`bun run build`) and point UNDERLEAF_PAGES at the dist folder.".into());
        }
        Ok(Pages::Packed(Mutex::new(archive)))
    }

    fn read(&self, name: &str) -> Option<Vec<u8>> {
        if name.split('/').any(|part| part.is_empty() || part == "." || part == "..") || name.contains('\\') {
            return None;
        }
        match self {
            Pages::Folder(folder) => {
                let file = folder.join(name);
                if name == "app.html" && !file.is_file() {
                    return std::fs::read(folder.join("index.html")).ok();
                }
                std::fs::read(file).ok()
            }
            Pages::Packed(archive) => {
                let mut archive = archive.lock().ok()?;
                let mut file = archive.by_name(name).ok()?;
                let mut bytes = Vec::with_capacity(file.size() as usize);
                file.read_to_end(&mut bytes).ok()?;
                Some(bytes)
            }
        }
    }
}

/// The key the addresses carry: kept (readable by this user only) in the state folder, so a page left
/// open across a restart of `underleaf open` on the same port reconnects and saves what it holds,
/// instead of being refused for a key that changed. A kept key that others could read (the file's mode
/// lets the group or anyone read it, or it is a link) is thrown away and replaced; a fresh random key when
/// none can be kept.
fn lasting_key() -> String {
    let fresh = || uuid::Uuid::new_v4().simple().to_string();
    let folder = crate::state_directory();
    let file = folder.join("editor-key");
    if private_file(&file) {
        if let Ok(text) = std::fs::read_to_string(&file) {
            let text = text.trim();
            if text.len() == 32 && text.bytes().all(|b| b.is_ascii_hexdigit()) {
                return text.to_string();
            }
        }
    }
    let _ = std::fs::remove_file(&file);
    let key = fresh();
    if std::fs::create_dir_all(&folder).is_ok() {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        if let Ok(mut out) = options.open(&file) {
            use std::io::Write as _;
            let _ = out.write_all(key.as_bytes());
        }
    }
    key
}

/// A plain file only its owner, this user, can read.
fn private_file(file: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(file) else { return false };
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt as _;
        // SAFETY: getuid has no preconditions.
        let me = unsafe { libc::getuid() };
        meta.file_type().is_file() && meta.mode() & 0o077 == 0 && meta.uid() == me
    }
    #[cfg(not(unix))]
    meta.file_type().is_file()
}

const PICTURES: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg", "tif", "tiff", "heic", "heif", "ico"];
const MAX_PICTURE_BYTES: u64 = 64 * 1024 * 1024;

/// `relative` inside `folder` when it is a picture a page may load (see `document_asset`).
pub fn picture_beside(folder: &Path, relative: &str) -> Option<PathBuf> {
    let parts: Vec<&str> = relative.split('/').collect();
    if parts.iter().any(|p| p.is_empty() || *p == "." || *p == ".." || p.contains('\0')) || relative.contains('\\') {
        return None;
    }
    let extension = Path::new(relative).extension()?.to_string_lossy().to_lowercase();
    if !PICTURES.contains(&extension.as_str()) {
        return None;
    }
    let root = std::fs::canonicalize(folder).ok()?;
    let file = std::fs::canonicalize(parts.iter().fold(folder.to_path_buf(), |path, part| path.join(part))).ok()?;
    let meta = std::fs::metadata(&file).ok()?;
    (file.starts_with(&root) && file != root && meta.is_file() && meta.len() <= MAX_PICTURE_BYTES).then_some(file)
}

/// The engine's events for the open documents, numbered, for pages that ask for those after a number.
#[derive(Default)]
struct Events {
    log: Mutex<(u64, VecDeque<(u64, Value)>)>,
    arrived: Condvar,
    /// Set when the server hands over: waiting pages are answered at once.
    stopped: AtomicBool,
}

impl Events {
    fn push(&self, event: Value) {
        let Ok(mut log) = self.log.lock() else { return };
        log.0 += 1;
        let number = log.0;
        log.1.push_back((number, event));
        while log.1.len() > EVENT_LOG {
            log.1.pop_front();
        }
        self.arrived.notify_all();
    }

    /// The events after `after`, waiting up to `wait` for one; and the number to ask after next. A number
    /// this server never gave (the page's last server counted further) is answered as a first request.
    fn after(&self, after: Option<u64>, wait: Duration) -> (u64, Vec<Value>) {
        let Ok(mut log) = self.log.lock() else { return (0, vec![]) };
        let Some(after) = after.filter(|after| *after <= log.0) else { return (log.0, vec![]) };
        let deadline = Instant::now() + wait;
        while log.0 <= after && !self.stopped.load(Ordering::SeqCst) {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                break;
            }
            log = match self.arrived.wait_timeout(log, left.min(Duration::from_secs(1))) {
                Ok((log, _)) => log,
                Err(_) => return (after, vec![]),
            };
        }
        let events = log.1.iter().filter(|(n, _)| *n > after).map(|(_, e)| e.clone()).collect();
        (log.0, events)
    }

    fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.arrived.notify_all();
    }
}

struct Editor {
    port: u16,
    key: String,
    /// This server's own id: a page that sees another one knows it reached a new server and reads the file again.
    instance: String,
    /// Set once the server handed its port to another (editor_lasting.rs): it then answers nothing more.
    stop: Arc<AtomicBool>,
    /// When a page last asked anything with the key.
    last_page: Mutex<Instant>,
    pages: Pages,
    documents: Mutex<BTreeMap<String, OpenDocument>>,
    events: Events,
    /// PDFs printed for Download, by token: the folder holding the file, and the name to save it as.
    pdfs: Mutex<HashMap<String, (tempfile::TempDir, String)>>,
}

/// One server per process, started by the first document opened.
static EDITOR: Mutex<Option<Arc<Editor>>> = Mutex::new(None);
static SINK: OnceLock<()> = OnceLock::new();

/// A document being served: the address to open it at.
pub struct Opened {
    pub url: String,
    pub port: u16,
    /// What `close` takes to stop serving this document.
    pub session_id: String,
}

/// Stops serving the document opened as `session_id`: its pages can no longer read or save it (the file
/// keeps what was last saved). False when no document was opened with that id.
pub fn close(session_id: &str) -> bool {
    let Some(editor) = EDITOR.lock().ok().and_then(|e| e.clone()) else { return false };
    let Ok(mut documents) = editor.documents.lock() else { return false };
    let count = documents.len();
    documents.retain(|_, document| !document.session_id.eq_ignore_ascii_case(session_id));
    documents.len() != count
}

/// Serves `document` (an existing `.underleaf` file), starting the server on `port` (0: any free port)
/// if this process has none yet. Returns the address that opens it in the editor.
pub fn open(document: &Path, port: u16) -> Result<Opened, String> {
    let document = std::fs::canonicalize(document).map_err(|_| format!("There is no document at {}.", document.display()))?;
    if !document.is_file() {
        return Err(format!("{} is not a document.", document.display()));
    }
    let path = plain_path(&document);
    // The page opens it the same way, so a file that is not a document fails here and not in the page.
    underleaf_engine::dispatch(&Value::Null, "editor_open", &json!({ "path": path }))?;
    let editor = start(port)?;
    let session_id = editor.documents.lock().map_err(|e| e.to_string())?
        .entry(path.clone()).or_insert_with(OpenDocument::new).session_id.clone();
    crate::editor_lasting::Kept::note(editor.port, std::slice::from_ref(&path));
    let url = format!("http://127.0.0.1:{}{}?key={}", editor.port, underleaf_engine_editor_url(&path), editor.key);
    Ok(Opened { url, port: editor.port, session_id })
}

/// `canonicalize` on Windows gives `\\?\C:\...`; the page and the engine use `C:\...`.
fn plain_path(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    text.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(text)
}

fn underleaf_engine_editor_url(path: &str) -> String {
    let id = format!("file:{path}");
    let encoded: String = id.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    format!("/live/{encoded}")
}

/// The port this process serves on, while it does.
pub fn serving_port() -> Option<u16> {
    EDITOR.lock().ok().and_then(|e| e.as_ref().map(|e| e.port))
}

/// Whether a page has asked this process's server anything lately (one is open).
pub fn page_open() -> bool {
    EDITOR.lock().ok().and_then(|e| e.clone()).and_then(|e| e.last_page.lock().ok().map(|at| at.elapsed() < PAGE_OPEN_WITHIN)).unwrap_or(false)
}

/// Listens on `port` (0: the port kept from last time, else any free one), taking it over from another
/// Underleaf server of this user's that holds it. Returns the listener and the documents taken over with it.
/// `exact`: that port or an error, never another.
fn listen(port: u16, key: &str, exact: bool) -> Result<(std::net::TcpListener, Vec<String>), String> {
    let wanted = if port != 0 { port } else { crate::editor_lasting::Kept::load().port.unwrap_or(0) };
    let any = || std::net::TcpListener::bind(("127.0.0.1", 0)).map_err(|e| format!("Could not start the editor's server: {e}"));
    if wanted == 0 {
        return Ok((any()?, vec![]));
    }
    let refused = match std::net::TcpListener::bind(("127.0.0.1", wanted)) {
        Ok(listener) => return Ok((listener, vec![])),
        Err(error) => error,
    };
    if refused.kind() == std::io::ErrorKind::AddrInUse {
        if let Some(documents) = crate::editor_lasting::ask_handoff(wanted, key) {
            if let Some(listener) = crate::editor_lasting::bind_after_handoff(wanted) {
                return Ok((listener, documents));
            }
        }
    }
    if exact || port != 0 {
        return Err(format!("Could not listen on port {wanted}: {refused}. Pick another with --port, or leave it out for any free port."));
    }
    // Something else has the kept port now: take another and keep that one instead.
    Ok((any()?, vec![]))
}

fn start(port: u16) -> Result<Arc<Editor>, String> {
    start_with(port, false, None)
}

/// A killed MCP process cannot hand off its listener. Recover a free port before the
/// browser restores its tabs, without displacing another agent or a live linger process.
pub(crate) fn resume(rt: &crate::Runtime) {
    if rt.only.is_some() { return; }
    let kept = crate::editor_lasting::Kept::load();
    let Some(port) = kept.port else { return };
    let documents: BTreeSet<_> = kept.recent_documents().into_iter().filter(|path| {
        rt.resolve(path).is_ok_and(|resolved| plain_path(&resolved) == *path)
    }).collect();
    if documents.is_empty() { return; }
    let Ok(listener) = std::net::TcpListener::bind(("127.0.0.1", port)) else { return };
    let _ = start_with(port, true, Some((listener, documents)));
}

type Restored = (std::net::TcpListener, BTreeSet<String>);

fn start_with(port: u16, exact: bool, restored: Option<Restored>) -> Result<Arc<Editor>, String> {
    let mut running = EDITOR.lock().map_err(|e| e.to_string())?;
    if let Some(editor) = running.as_ref() {
        return Ok(editor.clone());
    }
    let pages = Pages::find()?;
    let key = lasting_key();
    // A restart alone must not renew the seven-day window for old documents.
    let (listener, documents) = if let Some(restored) = restored {
        restored
    } else {
        let (listener, taken_over) = listen(port, &key, exact)?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        // The documents a page may still be open on: those the last server here served, and those it handed over.
        let kept = crate::editor_lasting::Kept::load();
        let mut documents: BTreeSet<String> = if kept.port == Some(port) { kept.recent_documents().into_iter().collect() } else { BTreeSet::new() };
        documents.extend(taken_over.into_iter().filter(|path| Path::new(path).is_file()));
        crate::editor_lasting::Kept::note(port, &documents.iter().cloned().collect::<Vec<_>>());
        (listener, documents)
    };
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let stop = Arc::new(AtomicBool::new(false));
    let editor = Arc::new(Editor {
        port,
        key,
        instance: uuid::Uuid::new_v4().simple().to_string(),
        stop: stop.clone(),
        last_page: Mutex::new(Instant::now() - PAGE_OPEN_WITHIN),
        pages,
        documents: Mutex::new(documents.into_iter().map(|path| (path, OpenDocument::new())).collect()),
        events: Events::default(),
        pdfs: Mutex::new(HashMap::new()),
    });
    // The engine tells every window when a file changes; here that goes to the pages that ask.
    if SINK.set(()).is_ok() {
        underleaf_engine::set_event_sink(|name, payload| {
            let Some(editor) = EDITOR.lock().ok().and_then(|e| e.clone()) else { return };
            let path = payload.get("path").and_then(Value::as_str).unwrap_or_default();
            if name == "editor-changed" && editor.allowed(path) {
                editor.events.push(json!({ "name": name, "payload": payload }));
            }
        });
    }
    let serving = editor.clone();
    std::thread::spawn(move || crate::http::serve_until(listener, stop, move |request| serving.answer(request)));
    *running = Some(editor.clone());
    Ok(editor)
}

/// `underleaf-mcp editor-linger --port <n>`: takes the port over from the MCP server that started it (which
/// ended while a page was open) and serves its documents until no page has asked anything for a while,
/// or another server takes the port.
pub fn linger(port: u16) -> std::process::ExitCode {
    let Ok(editor) = start_with(port, true, None) else { return std::process::ExitCode::FAILURE };
    if let Ok(mut at) = editor.last_page.lock() {
        *at = Instant::now();
    }
    let started = Instant::now();
    loop {
        std::thread::sleep(Duration::from_secs(2));
        let idle = editor.last_page.lock().map(|at| at.elapsed()).unwrap_or(LINGER_IDLE);
        if editor.stop.load(Ordering::SeqCst) || idle >= LINGER_IDLE || started.elapsed() >= LINGER_AT_MOST {
            return std::process::ExitCode::SUCCESS;
        }
    }
}

/// Called as an MCP server ends: when a page is open on this process's editor, a detached process of ours
/// takes the port over (`linger`) so the page keeps saving. Waits (briefly) until it has.
pub fn hand_to_linger() {
    let Some(port) = serving_port() else { return };
    if !page_open() || !crate::editor_lasting::spawn_linger(port) {
        return;
    }
    let deadline = Instant::now() + Duration::from_secs(5);
    while serving_port().is_some() && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Whether this process still serves (false once it handed its port to another).
pub fn serving() -> bool {
    serving_port().is_some()
}

fn typed(bytes: Vec<u8>, status: u16, kind: &str) -> Response {
    Response::new(status, bytes).header("Content-Type", kind).header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "no-referrer")
}

fn text(status: u16, message: &str) -> Response {
    typed(message.as_bytes().to_vec(), status, "text/plain; charset=utf-8")
}

fn json_error(status: u16, message: &str) -> Response {
    typed(json!({ "err": message }).to_string().into_bytes(), status, "application/json").header("Cache-Control", "no-store")
}

fn json_answer(value: &Value) -> Response {
    typed(value.to_string().into_bytes(), 200, "application/json").header("Cache-Control", "no-store")
}

fn type_of(name: &str) -> &'static str {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "wasm" => "application/wasm",
        "txt" => "text/plain; charset=utf-8",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

fn decode(segment: &str) -> String {
    let bytes = segment.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Some(byte) = std::str::from_utf8(&bytes[i + 1..i + 3]).ok().and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The names of the query's parameters.
fn query_names(url: &str) -> Vec<String> {
    let Some((_, query)) = url.split_once('?') else { return vec![] };
    query.split('&').filter(|pair| !pair.is_empty()).map(|pair| decode(pair.split('=').next().unwrap_or(""))).collect()
}

fn query<'a>(url: &'a str, name: &str) -> Option<&'a str> {
    let (_, query) = url.split_once('?')?;
    query.split('&').find_map(|pair| pair.strip_prefix(name).and_then(|rest| rest.strip_prefix('=')))
}

impl Editor {
    fn cookie_name(&self) -> String {
        format!("underleaf-{}", self.port)
    }

    fn host_is_ours(&self, request: &Request) -> bool {
        let Some(host) = request.header("Host").map(str::to_ascii_lowercase) else { return false };
        ["127.0.0.1", "localhost", "[::1]"].iter().any(|name| host == format!("{name}:{}", self.port))
    }

    fn has_key(&self, request: &Request) -> bool {
        let wanted = format!("{}={}", self.cookie_name(), self.key);
        request.header("X-Underleaf-Key") == Some(self.key.as_str())
            || request.headers_named("Cookie").any(|cookie| cookie.split(';').any(|c| c.trim() == wanted))
    }

    /// A command from another site's page (its Origin is not this server) is refused.
    fn same_origin(&self, request: &Request) -> bool {
        match request.header("Origin").map(str::to_ascii_lowercase) {
            None => true,
            Some(origin) => ["127.0.0.1", "localhost", "[::1]"].iter().any(|name| origin == format!("http://{name}:{}", self.port)),
        }
    }

    fn answer(&self, request: &Request) -> Response {
        if !self.host_is_ours(request) {
            return text(403, "Not this server.");
        }
        if self.stop.load(Ordering::SeqCst) {
            // Handed over: the page asks again, on a new connection, and reaches the server that has the port now.
            return text(503, "This editor moved to another Underleaf process. Ask again.");
        }
        let url = request.target.as_str();
        if self.has_key(request) {
            if let Ok(mut at) = self.last_page.lock() {
                *at = Instant::now();
            }
        }
        let path = url.split('?').next().unwrap_or("/");
        let segments: Vec<String> = path.trim_start_matches('/').split('/').map(decode).collect();
        let refused = || text(403, "Open the address `underleaf open` printed.");
        match (request.method.as_str(), segments.first().map(String::as_str)) {
            // Another Underleaf server of this user's wants the port (editor_lasting.rs): only with the key in the
            // header (a page from another site cannot send one without asking first, which is refused) and no Origin.
            ("POST", Some("api")) if segments.len() == 2 && segments[1] == "handoff" => {
                if request.header("Origin").is_some() || request.header("X-Underleaf-Key") != Some(self.key.as_str()) {
                    return refused();
                }
                self.hand_over()
            }
            // A page that lost its server asks this until one answers that serves its documents.
            ("GET", Some("api")) if segments.len() == 2 && segments[1] == "hello" => {
                if !self.has_key(request) {
                    return refused();
                }
                let documents: Vec<String> = self.documents.lock().map(|d| d.keys().cloned().collect()).unwrap_or_default();
                // `events`: the count to ask for events after, taken before the page reads its files again, so no change between is lost.
                let events = self.events.after(None, Duration::ZERO).0;
                // `sessions`: each document's editor session on this server, for the selection a page shares.
                let sessions: BTreeMap<String, String> = self.documents.lock().map(|d| d.iter().map(|(path, document)| (path.clone(), document.session_id.clone())).collect()).unwrap_or_default();
                json_answer(&json!({ "instance": self.instance, "version": VERSION, "documents": documents, "sessions": sessions, "events": events }))
            }
            ("POST", Some("api")) if segments.len() == 3 && segments[1] == "call" => {
                if !self.same_origin(request) {
                    return text(403, "Only the editor page this server serves may call it; requests from other sites are refused.");
                }
                if !self.has_key(request) {
                    return refused();
                }
                let args: Value = if request.body.iter().all(u8::is_ascii_whitespace) {
                    json!({})
                } else {
                    match serde_json::from_slice::<Value>(&request.body) {
                        Ok(args) if args.is_object() => args,
                        Ok(_) => return json_error(400, "The request body must be a JSON object of the command's arguments."),
                        Err(error) => return json_error(400, &format!("The request body is not valid JSON: {error}.")),
                    }
                };
                json_answer(&match self.call(&segments[2], &args) {
                    Ok(value) => json!({ "ok": value }),
                    Err(error) => json!({ "err": error }),
                })
            }
            ("GET", Some("api")) if segments.get(1).map(String::as_str) == Some("events") => {
                if !self.has_key(request) {
                    return refused();
                }
                // Only `after` (and the key) are understood: a page asking with another name would otherwise spin.
                if let Some(unknown) = query_names(url).into_iter().find(|name| name != "after" && name != "key") {
                    return json_error(400, &format!("Unknown parameter `{unknown}`: ask for events with ?after=<the last `next`>."));
                }
                let after = match query(url, "after") {
                    None => None,
                    Some(n) => match n.parse::<u64>() {
                        Ok(n) => Some(n),
                        Err(_) => return json_error(400, "`after` must be a whole number: the `next` of the last answer."),
                    },
                };
                let (next, events) = self.events.after(after, EVENT_WAIT);
                json_answer(&json!({ "next": next, "events": events, "instance": self.instance }))
            }
            ("GET", Some("api")) if segments.len() == 3 && segments[1] == "pdf" => {
                if self.has_key(request) { self.pdf(&segments[2]) } else { refused() }
            }
            // A file beside the document (`/live/pic.png`) or in a folder there (`/live/<name>.assets/x.png`); the
            // editor's own address is `/live/file:<path>`.
            ("GET" | "HEAD", Some("live")) if segments.len() > 2 || (segments.len() == 2 && !segments[1].starts_with("file:")) => {
                if self.has_key(request) { self.document_asset(&segments[1..].join("/")) } else { refused() }
            }
            ("GET" | "HEAD", _) => self.page(request, url, &segments),
            _ => text(405, "Not allowed."),
        }
    }

    fn page(&self, request: &Request, url: &str, segments: &[String]) -> Response {
        let wanted = segments.join("/");
        let is_document = segments.first().map(String::as_str) == Some("live");
        if !wanted.is_empty() && !is_document {
            if let Some(bytes) = self.pages.read(&wanted) {
                let response = typed(bytes, 200, type_of(&wanted));
                // Built files carry a hash of their content in the name, so they may be kept.
                return if wanted.starts_with("assets/") { response.header("Cache-Control", "public, max-age=31536000, immutable") } else { response.header("Cache-Control", "no-cache") };
            }
            if segments.last().is_some_and(|s| s.contains('.')) {
                return text(404, "Not found.");
            }
        }
        let key_in_url = query(url, "key") == Some(self.key.as_str());
        if !key_in_url && !self.has_key(request) {
            return text(403, "This page is for the address `underleaf open` printed, with its key.");
        }
        // Any other address is a page of the editor; the bare address goes to the first document.
        if !is_document {
            if let Some(first) = self.documents.lock().ok().and_then(|d| d.keys().next().cloned()) {
                return text(302, "").header("Location", &underleaf_engine_editor_url(&first));
            }
        }
        let Some(shell) = self.pages.read("app.html") else { return text(404, "The editor is not part of this build.") };
        let mut html = String::from_utf8_lossy(&shell).into_owned();
        let telemetry = underleaf_engine::dispatch(&Value::Null, "telemetry_status", &json!({})).ok();
        let events = self.events.after(None, Duration::ZERO).0;
        let mut marker = json!({ "apiVersion": 1, "served": { "key": self.key, "version": VERSION, "events": events, "instance": self.instance } });
        if let Some(path) = segments.get(1).and_then(|id| id.strip_prefix("file:"))
            && let Ok(documents) = self.documents.lock()
            && let Some(document) = documents.get(path)
        {
            marker["served"]["editorSessionId"] = json!(document.session_id);
        }
        if let Some(status) = telemetry.filter(|s| s["enabled"] == json!(true)) {
            marker["telemetry"] = json!({ "installId": status["installId"], "version": VERSION });
        }
        // JSON in a script element: "<" must never close it.
        let script = format!("<script>window.__UNDERLEAF_LOCAL__={}</script>", marker.to_string().replace('<', "\\u003c"));
        html = if html.contains("<head>") { html.replacen("<head>", &format!("<head>{script}"), 1) } else { format!("{script}{html}") };
        typed(html.into_bytes(), 200, "text/html; charset=utf-8")
            .header("Cache-Control", "no-store")
            .header("Set-Cookie", &format!("{}={}; Path=/; HttpOnly; SameSite=Strict", self.cookie_name(), self.key))
    }

    /// Gives the port up to the server that asked: says which documents it served, then stops listening,
    /// answers waiting pages and closes every connection, so their next request reaches the new server.
    fn hand_over(&self) -> Response {
        let documents: Vec<String> = self.documents.lock().map(|d| d.keys().cloned().collect()).unwrap_or_default();
        self.stop.store(true, Ordering::SeqCst);
        self.events.stop();
        if let Ok(mut running) = EDITOR.lock() {
            if running.as_ref().is_some_and(|e| e.instance == self.instance) {
                *running = None;
            }
        }
        // The listener closes once its loop wakes: a connection wakes it.
        let port = self.port;
        std::thread::spawn(move || {
            let _ = std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_secs(1));
        });
        json_answer(&json!({ "handedOff": true, "documents": documents, "version": VERSION }))
    }

    /// A picture beside an open document, which the page refers to by relative path. Only plain files of a
    /// picture type inside the document's folder (never through a link out of it, never a pipe or device).
    fn document_asset(&self, relative: &str) -> Response {
        let folders: BTreeSet<PathBuf> = self.documents.lock().map(|d| d.keys().filter_map(|p| Path::new(p).parent().map(Path::to_path_buf)).collect()).unwrap_or_default();
        for folder in folders {
            if let Some(file) = picture_beside(&folder, relative) {
                if let Ok(bytes) = std::fs::read(&file) {
                    return typed(bytes, 200, type_of(relative)).header("Cache-Control", "no-cache");
                }
            }
        }
        text(404, "Not found.")
    }

    fn allowed(&self, path: &str) -> bool {
        self.documents.lock().map(|d| d.contains_key(path)).unwrap_or(false)
    }

    fn call(&self, cmd: &str, args: &Value) -> Result<Value, String> {
        if cmd == "pdf_render" {
            return self.render_pdf(args.get("request").unwrap_or(&Value::Null));
        }
        if matches!(cmd, "editor_set_selection" | "editor_context") {
            let path = args["path"].as_str().ok_or("Which document?")?;
            let mut documents = self.documents.lock().map_err(|e| e.to_string())?;
            let document = documents.get_mut(path).ok_or("Only documents opened here can share a selection.")?;
            if cmd == "editor_context" { document.update_context(args)?; }
            else { document.update_selection(args)?; }
            return Ok(Value::Null);
        }
        if !COMMANDS.contains(&cmd) {
            return Err(format!("\"{cmd}\" is not available in a browser."));
        }
        if let Some(path) = args.get("path") {
            if !path.as_str().is_some_and(|p| self.allowed(p)) {
                return Err("Only the documents opened with `underleaf open` can be read or written here.".into());
            }
        } else if cmd.starts_with("editor_") {
            return Err("Which document?".into());
        }
        underleaf_engine::dispatch(&Value::Null, cmd, args)
    }

    /// Prints what the editor shows, with the app (export_pdf.rs), for the Download dialog.
    fn render_pdf(&self, request: &Value) -> Result<Value, String> {
        let document_path = request.get("documentPath").and_then(Value::as_str).unwrap_or_default();
        if !self.allowed(document_path) {
            return Err("Only the documents opened with `underleaf open` can be printed here.".into());
        }
        let title = request.get("title").and_then(Value::as_str).filter(|t| !t.trim().is_empty()).unwrap_or("Untitled document").to_string();
        let document = request.get("document").cloned().unwrap_or(Value::Null);
        if !document.is_object() {
            return Err("There is no document to print.".into());
        }
        let folder = tempfile::Builder::new().prefix("underleaf-pdf-").tempdir().map_err(|e| e.to_string())?;
        let output = folder.path().join("document.pdf");
        let printed = crate::export_pdf::render(&title, document, Path::new(document_path), &output, Some(1), &|line| eprintln!("{line}")).map_err(|e| e.message)?;
        let token = uuid::Uuid::new_v4().simple().to_string();
        let name: String = title.chars().map(|c| if "/\\:*?\"<>|".contains(c) || c.is_control() { '-' } else { c }).collect();
        self.pdfs.lock().map_err(|e| e.to_string())?.insert(token.clone(), (folder, format!("{}.pdf", name.trim())));
        Ok(json!({ "token": token, "pageCount": printed.page_count, "byteLength": printed.byte_length, "preview": printed.preview.unwrap_or_default() }))
    }

    fn pdf(&self, token: &str) -> Response {
        let Ok(pdfs) = self.pdfs.lock() else { return text(500, "") };
        let Some((folder, name)) = pdfs.get(token) else { return text(404, "This PDF is gone. Download it again.") };
        let Ok(bytes) = std::fs::read(folder.path().join("document.pdf")) else { return text(404, "This PDF is gone. Download it again.") };
        let ascii: String = name.chars().map(|c| if c.is_ascii() && c != '"' { c } else { '_' }).collect();
        let encoded: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
        typed(bytes, 200, "application/pdf").header("Content-Disposition", &format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn segments_are_decoded() {
        assert_eq!(decode("file%3A%2Ftmp%2Fa%20b.underleaf"), "file:/tmp/a b.underleaf");
        assert_eq!(decode("100%"), "100%");
        assert_eq!(decode("%zz"), "%zz");
    }

    #[test]
    fn events_wait_for_the_next_one() {
        let events = Arc::new(Events::default());
        let (start, none) = events.after(None, Duration::ZERO);
        assert!(none.is_empty());
        let later = events.clone();
        let waiter = std::thread::spawn(move || later.after(Some(start), Duration::from_secs(5)));
        std::thread::sleep(Duration::from_millis(50));
        events.push(json!({ "name": "editor-changed" }));
        let (next, got) = waiter.join().unwrap();
        assert_eq!((next, got.len()), (start + 1, 1));
        assert_eq!(events.after(Some(next), Duration::from_millis(10)).1.len(), 0);
    }

    fn get(port: u16, request: &str) -> String {
        use std::io::Write;
        let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(request.as_bytes()).unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        answer
    }

    #[test]
    fn a_document_is_served_only_with_its_key_and_only_to_this_host() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("app.html"), "<html><head></head><body>editor</body></html>").unwrap();
        // SAFETY: no other test reads or writes UNDERLEAF_PAGES or UNDERLEAF_CONFIG_DIR. The kept key and port go to a
        // folder of the test's own, never the person's (whose kept port may be a server they have open).
        let state = tempfile::tempdir().unwrap();
        unsafe {
            std::env::set_var("UNDERLEAF_PAGES", dir.path());
            std::env::set_var("UNDERLEAF_CONFIG_DIR", state.path());
        }
        let now = "2026-01-01T00:00:00.000Z";
        let doc = |title: &str| json!({ "version": 2, "schemaRevision": 2, "id": uuid::Uuid::new_v4().to_string(), "title": title, "content": [{ "id": "p1", "type": "p", "children": [{ "text": "Hello" }] }], "variables": [], "publishing": {}, "createdAt": now, "updatedAt": now }).to_string();
        std::fs::write(dir.path().join("paper.underleaf"), doc("Paper")).unwrap();
        std::fs::write(dir.path().join("other.underleaf"), doc("Other")).unwrap();

        // The MCP action serves it from this process and names the address.
        let runtime = crate::Runtime::new(dir.path().to_path_buf());
        let output = runtime.call("underleaf_document", &json!({ "action": "open", "target": { "kind": "local", "path": "paper.underleaf" } }));
        assert!(!output.is_error, "{}", output.text);
        let url = output.structured.as_ref().and_then(|v| v["editorUrl"].as_str()).unwrap_or_default().to_string();
        let port: u16 = url.trim_start_matches("http://127.0.0.1:").split('/').next().unwrap().parse().unwrap();
        let key = query(&url, "key").unwrap().to_string();
        let target = url.trim_start_matches(&format!("http://127.0.0.1:{port}"));

        let page = get(port, &format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"));
        assert!(page.starts_with("HTTP/1.1 200"), "{page}");
        assert!(page.contains(&format!("Set-Cookie: underleaf-{port}={key}; Path=/; HttpOnly; SameSite=Strict")));
        assert!(page.contains("\"served\":{") && page.contains("editor"));
        let bare = target.split('?').next().unwrap();
        assert!(get(port, &format!("GET {bare} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n")).starts_with("HTTP/1.1 403"));
        assert!(get(port, &format!("GET {target} HTTP/1.1\r\nHost: evil.example:{port}\r\nConnection: close\r\n\r\n")).starts_with("HTTP/1.1 403"));

        let call = |cmd: &str, args: Value, extra: &str| {
            let body = args.to_string();
            get(port, &format!("POST /api/call/{cmd} HTTP/1.1\r\nHost: localhost:{port}\r\n{extra}Content-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()))
        };
        let paper = plain_path(&std::fs::canonicalize(dir.path().join("paper.underleaf")).unwrap());
        let other = plain_path(&std::fs::canonicalize(dir.path().join("other.underleaf")).unwrap());
        let with_key = format!("X-Underleaf-Key: {key}\r\n");
        assert!(call("editor_open", json!({ "path": paper }), "").starts_with("HTTP/1.1 403"));
        assert!(call("editor_open", json!({ "path": paper }), &format!("{with_key}Origin: https://evil.example\r\n")).starts_with("HTTP/1.1 403"));
        assert!(call("editor_open", json!({ "path": paper }), &with_key).contains("\"title\":\"Paper\""));
        assert!(call("editor_open", json!({ "path": other }), &with_key).contains("Only the documents opened"));
        assert!(call("library_list", json!({}), &format!("Cookie: a=b; underleaf-{port}={key}\r\n")).contains("not available in a browser"));
        assert!(call("agents_run", json!({ "request": {} }), &with_key).contains("not available in a browser"));
        assert!(get(port, &format!("GET /live/..%2F..%2Fetc%2Fpasswd/x HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n{with_key}Connection: close\r\n\r\n")).starts_with("HTTP/1.1 404"));

        let read_selection = |target: Option<&str>| {
            let mut input = json!({ "action": "editor_context" });
            if let Some(target) = target {
                input["target"] = json!({ "kind": "local", "path": target });
            }
            let output = runtime.call_mcp("underleaf_read", &input);
            assert!(!output.is_error, "{}", output.text);
            output.structured.unwrap()
        };
        let session = output.structured.unwrap()["sessionId"].as_str().unwrap().to_string();
        assert!(page.contains(&format!("\"editorSessionId\":\"{session}\"")));
        let page_id = uuid::Uuid::new_v4();
        let highlight = json!({ "text": "ell", "blockIds": ["p1"], "truncated": false });
        let update = |sequence, selection: Value| json!({
            "path": paper, "sessionId": session, "pageId": page_id.to_string(),
            "sequence": sequence, "selection": selection,
        });

        assert_eq!(read_selection(None)["status"], "none");
        assert!(call("editor_set_selection", update(1, highlight.clone()), "").starts_with("HTTP/1.1 403"));
        assert!(call("editor_set_selection", update(1, highlight.clone()), &with_key).contains("\"ok\":null"));
        assert_eq!(read_selection(None)["selection"], highlight);
        assert_eq!(read_selection(Some("paper.underleaf"))["selection"], highlight);
        assert_eq!(read_selection(Some("other.underleaf"))["status"], "none");

        let other_doc = open(Path::new(&other), 0).unwrap();
        let other_update = json!({
            "path": other, "sessionId": other_doc.session_id, "pageId": uuid::Uuid::new_v4().to_string(),
            "sequence": 1, "selection": { "text": "Hello", "blockIds": ["p1"], "truncated": false },
        });
        assert!(call("editor_set_selection", other_update, &with_key).contains("\"ok\":null"));
        let ambiguous = read_selection(None);
        assert_eq!(ambiguous["status"], "multiple");
        assert_eq!(ambiguous["targets"].as_array().unwrap().len(), 2);
        assert!(ambiguous.get("selection").is_none());

        assert!(call("editor_set_selection", update(3, Value::Null), &with_key).contains("\"ok\":null"));
        assert!(call("editor_set_selection", update(2, highlight.clone()), &with_key).contains("\"ok\":null"));
        assert_eq!(read_selection(Some("paper.underleaf"))["status"], "none");
        // One context call supplies everything needed to edit the only remaining highlight.
        let context = read_selection(None);
        assert_eq!(context["selection"]["text"], "Hello");
        let selected = context["documents"].as_array().unwrap().iter()
            .find(|d| d["target"] == context["target"]).unwrap();
        assert_eq!(selected["passage"]["verified"], true);
        let changed = runtime.call_mcp("underleaf_apply", &json!({
            "action":"operations", "target":context["target"], "expectedRevision":context["expectedRevision"],
            "operations":[{"name":"replaceText","args":{"nodeId":context["selection"]["blockIds"][0],
                "find":context["selection"]["text"],"replace":"Welcome"}}]
        }));
        assert!(!changed.is_error && changed.text.contains("Welcome"), "{}", changed.text);
        assert_eq!(read_selection(None)["documents"][0]["passage"]["verified"], false);
        assert!(close(&other_doc.session_id));
        assert_eq!(read_selection(None)["status"], "none");
        assert!(close(&session));
        assert!(call("editor_set_selection", update(4, highlight), &with_key).contains("\"err\""));
        // Served again for what follows.
        open(Path::new(&paper), 0).unwrap();

        // A page that lost its server asks this one whether it serves its document.
        let hello = get(port, &format!("GET /api/hello HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n{with_key}Connection: close\r\n\r\n"));
        assert!(hello.contains("\"instance\"") && hello.contains(&paper), "{hello}");
        // Only another Underleaf with the key in the header, and no page of any site, may take the port over.
        let handoff = |extra: &str| get(port, &format!("POST /api/handoff HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n{extra}Content-Length: 0\r\nConnection: close\r\n\r\n"));
        assert!(handoff("").starts_with("HTTP/1.1 403"));
        assert!(handoff(&format!("Cookie: underleaf-{port}={key}\r\n")).starts_with("HTTP/1.1 403"));
        assert!(handoff(&format!("{with_key}Origin: http://127.0.0.1:{port}\r\n")).starts_with("HTTP/1.1 403"));
        assert!(serving());
        let handed = crate::editor_lasting::ask_handoff(port, &key).expect("hands over");
        assert_eq!(handed, vec![paper.clone()]);
        let listener = crate::editor_lasting::bind_after_handoff(port).expect("the port is free once handed over");
        assert!(!serving());
        drop(listener);
    }

    #[test]
    fn a_count_from_another_server_starts_again() {
        let events = Events::default();
        events.push(json!({ "name": "editor-changed" }));
        // A page whose last server counted to 40 asks this one, which has given 1.
        let (next, got) = events.after(Some(40), Duration::from_secs(5));
        assert_eq!((next, got.len()), (1, 0));
    }

    #[cfg(unix)]
    #[test]
    fn only_pictures_inside_the_folder_are_served() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("pic.png"), b"png").unwrap();
        std::fs::write(dir.path().join("secret.txt"), b"no").unwrap();
        std::fs::write(dir.path().join("paper.underleaf"), b"{}").unwrap();
        std::fs::write(outside.path().join("passwd.png"), b"no").unwrap();
        std::os::unix::fs::symlink(outside.path().join("passwd.png"), dir.path().join("lnk.png")).unwrap();
        std::os::unix::fs::symlink("/dev/zero", dir.path().join("zero.png")).unwrap();
        assert!(picture_beside(dir.path(), "pic.png").is_some());
        for name in ["secret.txt", "paper.underleaf", "lnk.png", "zero.png", "../x.png", "a/../pic.png"] {
            assert!(picture_beside(dir.path(), name).is_none(), "{name}");
        }
    }

    #[test]
    fn queries_are_read() {
        assert_eq!(query("/live/x?key=abc&y=1", "key"), Some("abc"));
        assert_eq!(query("/live/x?keys=abc", "key"), None);
    }
}

pub(crate) fn context(rt: &crate::Runtime, target: Option<&Path>) -> Result<Value, AgentError> {
    let target = target.map(plain_path);
    let editor = EDITOR.lock().ok().and_then(|e| e.clone());
    let mut active = Vec::new();
    if let Some(editor) = editor {
        let docs = editor.documents.lock().map_err(|_| AgentError::new("INTERNAL_ERROR", "Editor busy."))?;
        for (path, doc) in docs.iter() {
            if target.as_ref().is_some_and(|p| p != path) || rt.only.as_deref().is_some_and(|p| plain_path(p) != *path) { continue; }
            let context = doc.context.as_ref().filter(|(_,_,seen,_)| seen.elapsed().as_secs() < 90);
            if context.is_some() || doc.selection().is_some() {
                let mut value = context.map(|(_,_,_,value)| value.clone()).unwrap_or_else(|| json!({}));
                value["selection"] = json!(doc.selection());
                active.push((path.clone(), value));
            }
        }
    }
    let mut documents = Vec::new();
    for (path, mut value) in active {
        let Ok(snapshot) = rt.capture(&path) else { continue };
        let id = value["selection"]["blockIds"].get(0).unwrap_or(&value["visibleBlocks"][0]);
        let blocks = &snapshot.document.content;
        if let Some(i) = blocks.iter().position(|b| b["id"] == *id)
            && let Some(h) = blocks[..=i].iter().rev().find(|b| crate::outline::level(b).is_some()) {
            value["currentSection"] = json!({"headingId": h["id"], "title":crate::outline::plain(h)});
        }
        value["target"] = json!({"kind":"local","path":path});
        value["title"] = json!(snapshot.document.title);
        value["expectedRevision"] = json!({"fileDigest":snapshot.file_digest});
        if !value["selection"].is_null() {
            value["passage"] = underleaf_engine::review::selection_context(&snapshot, &value["selection"]);
        }
        if let Ok(notes) = underleaf_engine::review::command(Path::new(&path), &json!({"action":"comment_list"}), true) {
            value["unresolvedComments"] = json!(notes["threads"].as_array().into_iter().flatten().filter(|t| t["resolved"]!=true).count());
        }
        documents.push(value);
    }
    let selected: Vec<_> = documents.iter().filter(|d| !d["selection"].is_null()).collect();
    let mut result = match selected.as_slice() {
        [] => json!({"status":"none"}),
        [doc] => json!({"status":"selected","selection":doc["selection"],"target":doc["target"],"expectedRevision":doc["expectedRevision"]}),
        _ => json!({"status":"multiple","targets":selected.iter().map(|d| &d["target"]).collect::<Vec<_>>()})
    };
    result["documents"] = Value::Array(documents);
    Ok(result)
}

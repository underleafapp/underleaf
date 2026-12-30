//! HTTP routes for the local editor. Server lifetime is owned by the parent module.
use super::*;
use crate::http::{EditorRequest as Request, read_body};
use axum::{Extension, Router};
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};

#[derive(Clone, Copy)]
enum Api {
    Handoff,
    Hello,
    Call,
    Events,
    Pdf,
}

pub(super) fn router(editor: Arc<Editor>) -> Router {
    Router::new()
        .route("/api/handoff", post(dispatch).layer(Extension(Api::Handoff)))
        .route("/api/hello", get(dispatch).layer(Extension(Api::Hello)))
        .route("/api/call/{command}", post(dispatch).layer(Extension(Api::Call)))
        .route("/api/events", get(dispatch).layer(Extension(Api::Events)))
        .route("/api/pdf/{token}", get(dispatch).layer(Extension(Api::Pdf)))
        .fallback(dispatch)
        .with_state(editor)
}

async fn dispatch(
    State(editor): State<Arc<Editor>>,
    api: Option<Extension<Api>>,
    request: axum::extract::Request,
) -> Response {
    let api = api.map(|Extension(api)| api);
    let headers = request.headers();
    if !editor.host_is_ours(headers) {
        return text(403, "Not this server.");
    }
    let has_key = editor.has_key(headers);
    match api {
        Some(Api::Handoff) if headers.contains_key(header::ORIGIN)
            || request_header(headers, EDITOR_KEY) != Some(editor.key.as_str()) => return refused(),
        Some(Api::Call) if !editor.same_origin(headers) => {
            return text(403, "Only the editor page this server serves may call it; requests from other sites are refused.");
        }
        Some(_) if !has_key => return refused(),
        _ => {}
    }
    let request = match read_body(request).await {
        Ok(request) => request,
        Err(status) => return status.into_response(),
    };
    // Engine calls, asset reads and the events long poll are blocking.
    tokio::task::spawn_blocking(move || editor.answer(&request, api, has_key))
        .await.unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

/// The engine commands a served page may send, and only for the documents opened here.
const COMMANDS: &[&str] = &[
    "editor_open",
    "editor_save_delta",
    "editor_close",
    "editor_review",
    "editor_versions",
    "editor_version",
    "editor_checkpoint",
    "editor_upload",
    "markdown_parse_paste",
    "markdown_export",
    "document_parse_bibtex",
    "document_compile_drawing_shapes",
    "telemetry_status",
];

fn typed(bytes: Vec<u8>, status: u16, kind: &str) -> Response {
    let status = StatusCode::from_u16(status).expect("editor response status");
    (status, [
        (header::CONTENT_TYPE, kind),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::REFERRER_POLICY, "no-referrer"),
    ], bytes).into_response()
}

fn text(status: u16, message: &str) -> Response {
    typed(message.as_bytes().to_vec(), status, "text/plain; charset=utf-8")
}

fn refused() -> Response {
    text(403, "Open the address `underleaf open` printed.")
}

fn json_error(status: u16, message: &str) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], typed(json!({ "err": message }).to_string().into_bytes(), status, "application/json")).into_response()
}

fn json_answer(value: &Value) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], typed(value.to_string().into_bytes(), 200, "application/json")).into_response()
}

fn request_header(headers: &HeaderMap, name: header::HeaderName) -> Option<&str> {
    headers.get(name)?.to_str().ok()
}

const EDITOR_KEY: header::HeaderName = header::HeaderName::from_static("x-underleaf-key");

fn type_of(name: &str) -> &'static str {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "wasm" => "application/wasm",
        "txt" => "text/plain; charset=utf-8",
        "pdf" => "application/pdf",
        _ => underleaf_store::uleaf::image_mime(Path::new(name)).unwrap_or("application/octet-stream"),
    }
}

/// The names of the query's parameters.
fn query_names(url: &str) -> Vec<String> {
    let Some((_, query)) = url.split_once('?') else { return vec![] };
    query.split('&').filter(|pair| !pair.is_empty()).map(|pair| underleaf_document::percent_decode(pair.split('=').next().unwrap_or(""))).collect()
}

pub(super) fn query<'a>(url: &'a str, name: &str) -> Option<&'a str> {
    let (_, query) = url.split_once('?')?;
    query.split('&').find_map(|pair| pair.strip_prefix(name).and_then(|rest| rest.strip_prefix('=')))
}

impl Editor {
    fn cookie_name(&self) -> String {
        format!("underleaf-{}", self.port)
    }

    fn host_is_ours(&self, headers: &HeaderMap) -> bool {
        let Some(host) = request_header(headers, header::HOST).map(str::to_ascii_lowercase) else { return false };
        ["127.0.0.1", "localhost", "[::1]"].iter().any(|name| host == format!("{name}:{}", self.port))
    }

    fn has_key(&self, headers: &HeaderMap) -> bool {
        let wanted = format!("{}={}", self.cookie_name(), self.key);
        request_header(headers, EDITOR_KEY) == Some(self.key.as_str())
            || headers.get_all(header::COOKIE).iter().filter_map(|value| value.to_str().ok())
                .any(|cookie| cookie.split(';').any(|c| c.trim() == wanted))
    }

    /// A command from another site's page (its Origin is not this server) is refused.
    fn same_origin(&self, headers: &HeaderMap) -> bool {
        match request_header(headers, header::ORIGIN).map(str::to_ascii_lowercase) {
            None => true,
            Some(origin) => ["127.0.0.1", "localhost", "[::1]"].iter().any(|name| origin == format!("http://{name}:{}", self.port)),
        }
    }

    fn answer(&self, request: &Request, api: Option<Api>, has_key: bool) -> Response {
        if self.stop.is_cancelled() {
            // Handed over: the page asks again, on a new connection, and reaches the server that has the port now.
            return text(503, "This editor moved to another Underleaf process. Ask again.");
        }
        let url = request.uri().path_and_query().map_or("/", |target| target.as_str());
        if has_key {
            if let Ok(mut at) = self.last_page.lock() {
                *at = Instant::now();
            }
        }
        let path = request.uri().path();
        let segments: Vec<String> = path.trim_start_matches('/').split('/').map(underleaf_document::percent_decode).collect();
        match api {
            Some(Api::Handoff) => self.hand_over(),
            // A page that lost its server asks this until one answers that serves its documents.
            Some(Api::Hello) => {
                let documents: Vec<String> = self.documents.lock().map(|d| d.keys().cloned().collect()).unwrap_or_default();
                // `events`: the count to ask for events after, taken before the page reads its files again, so no change between is lost.
                let events = self.events.after(None, Duration::ZERO).0;
                // `sessions`: each document's editor session on this server, for the selection a page shares.
                let sessions: BTreeMap<String, String> = self.documents.lock().map(|d| d.iter().map(|(path, document)| (path.clone(), document.session_id.clone())).collect()).unwrap_or_default();
                json_answer(&json!({ "instance": self.instance, "version": VERSION, "documents": documents, "sessions": sessions, "events": events }))
            }
            Some(Api::Call) => {
                let args: Value = if request.body().iter().all(u8::is_ascii_whitespace) {
                    json!({})
                } else {
                    match serde_json::from_slice::<Value>(request.body()) {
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
            Some(Api::Events) => {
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
            Some(Api::Pdf) => self.pdf(&segments[2]),
            // A file beside the document (`/live/pic.png`) or in a folder there (`/live/<name>.assets/x.png`); the
            // editor's own address is `/live/file:<path>`.
            None => match (request.method().as_str(), segments.first().map(String::as_str)) {
                ("GET" | "HEAD", Some("live")) if segments.len() > 2 || (segments.len() == 2 && !segments[1].starts_with("file:")) => {
                    if has_key { self.document_asset(&segments[1..].join("/")) } else { refused() }
                }
                ("GET" | "HEAD", _) => self.page(has_key, url, &segments),
                _ => text(405, "Not allowed."),
            },
        }
    }

    fn page(&self, has_key: bool, url: &str, segments: &[String]) -> Response {
        let wanted = segments.join("/");
        let is_document = segments.first().map(String::as_str) == Some("live");
        if !wanted.is_empty() && !is_document {
            if let Some(bytes) = self.pages.read(&wanted) {
                let response = typed(bytes, 200, type_of(&wanted));
                // Built files carry a hash of their content in the name, so they may be kept.
                let cache = if wanted.starts_with("assets/") { "public, max-age=31536000, immutable" } else { "no-cache" };
                return ([(header::CACHE_CONTROL, cache)], response).into_response();
            }
            if segments.last().is_some_and(|s| s.contains('.')) {
                return text(404, "Not found.");
            }
        }
        let key_in_url = query(url, "key") == Some(self.key.as_str());
        if !key_in_url && !has_key {
            return text(403, "This page is for the address `underleaf open` printed, with its key.");
        }
        // Any other address is a page of the editor; the bare address goes to the first document.
        if !is_document {
            if let Some(first) = self.documents.lock().ok().and_then(|d| d.keys().next().cloned()) {
                return ([(header::LOCATION, editor_url(Path::new(&first)))], text(302, "")).into_response();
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
        let cookie = format!("{}={}; Path=/; HttpOnly; SameSite=Strict", self.cookie_name(), self.key);
        ([(header::CACHE_CONTROL, "no-store"), (header::SET_COOKIE, &cookie)], typed(html.into_bytes(), 200, "text/html; charset=utf-8")).into_response()
    }

    /// Gives the port up to the server that asked: says which documents it served, then stops listening,
    /// answers waiting pages and closes every connection, so their next request reaches the new server.
    fn hand_over(&self) -> Response {
        let documents: Vec<String> = self.documents.lock().map(|d| d.keys().cloned().collect()).unwrap_or_default();
        self.stop.cancel();
        self.events.stop();
        if let Ok(mut running) = EDITOR.lock() {
            if running.as_ref().is_some_and(|e| e.instance == self.instance) {
                *running = None;
            }
        }
        json_answer(&json!({ "handedOff": true, "documents": documents, "version": VERSION }))
    }

    /// A picture beside an open document, which the page refers to by relative path. Only plain files of a
    /// picture type inside the document's folder (never through a link out of it, never a pipe or device).
    fn document_asset(&self, relative: &str) -> Response {
        let folders: BTreeSet<PathBuf> = self.documents.lock().map(|d| d.keys().filter_map(|p| Path::new(p).parent().map(Path::to_path_buf)).collect()).unwrap_or_default();
        for folder in folders {
            if let Some(file) = picture_beside(&folder, relative) {
                if let Ok(bytes) = std::fs::read(&file) {
                    return ([(header::CACHE_CONTROL, "no-cache")], typed(bytes, 200, type_of(relative))).into_response();
                }
            }
        }
        text(404, "Not found.")
    }

    pub(super) fn allowed(&self, path: &str) -> bool {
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
        let ascii: String = name.chars().map(|c| match c {
            '"' | '\\' => '_',
            ' '..='~' => c,
            _ => '_',
        }).collect();
        let encoded = encode_component(&name);
        let disposition = format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}");
        ([(header::CONTENT_DISPOSITION, disposition)], typed(bytes, 200, "application/pdf")).into_response()
    }
}

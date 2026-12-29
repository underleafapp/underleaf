//! HTTP routes for the local editor. Server lifetime is owned by the parent module.
use super::*;
use crate::http::{Request, Response};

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

    pub(super) fn answer(&self, request: &Request) -> Response {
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
        let segments: Vec<String> = path.trim_start_matches('/').split('/').map(underleaf_document::percent_decode).collect();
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
                return text(302, "").header("Location", &editor_url(Path::new(&first)));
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
        let ascii: String = name.chars().map(|c| if c.is_ascii() && c != '"' { c } else { '_' }).collect();
        let encoded = encode_component(&name);
        typed(bytes, 200, "application/pdf").header("Content-Disposition", &format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}"))
    }
}

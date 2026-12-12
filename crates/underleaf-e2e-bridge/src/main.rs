//! The end-to-end editor tests' stand-in for the desktop app (e2e/README.md). It serves the built
//! pages (`dist/`) as the app's `underleaf` scheme does, with the local marker, and answers the
//! app's commands over HTTP with the same engine crates: `/__tauri/invoke/<command>` takes the
//! arguments as JSON (or the raw bytes, with the command's headers) and returns JSON or bytes.
//! `e2e/tauri-shim.js` routes `window.__TAURI_INTERNALS__.invoke` here, and the app's own
//! `bridge.js` builds `window.__UNDERLEAF_APP__` on top, so the page runs the app's code paths.
//!
//! `underleaf-e2e-bridge <dist> [port]` prints `listening on http://127.0.0.1:<port>`.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use parking_lot::Mutex;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use tiny_http::{Header, Method, Request, Response, Server};
use underleaf_document::delta::{BlockPatch, DeltaDocument, DocumentDelta};
use underleaf_document::state::Variable;
use underleaf_editor::Editor;
use underleaf_markdown::parse::{parse_underleaf_markdown, ParseContext};
use underleaf_render::live::{Figures, LayoutDeltaRequest, LiveEngine};

const BRIDGE: &str = include_str!("../../../apps/tauri/src-tauri/src/bridge.js");

struct State {
    dist: PathBuf,
    /// One layout session per page load (the app keeps one per window), keyed by `x-underleaf-window`.
    engines: Mutex<HashMap<String, Arc<Mutex<LiveEngine>>>>,
    live: Mutex<HashMap<String, DeltaDocument>>,
    /// Folders of the documents opened, for `/live/<name>.assets/<file>`.
    folders: Mutex<Vec<PathBuf>>,
    /// PDFs the page asked to save (`print_document`), newest last; `GET /__e2e/printed` returns the last.
    printed: Mutex<Vec<Vec<u8>>>,
}

enum Reply {
    Json(Value),
    Bytes(Vec<u8>),
}

type Outcome = Result<Reply, String>;

fn split(path: &str) -> Result<(PathBuf, String), String> {
    let file = Path::new(path);
    let name = file.file_name().and_then(|n| n.to_str()).ok_or("The document path has no file name.")?.to_string();
    let directory = file.parent().filter(|p| !p.as_os_str().is_empty()).map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
    Ok((directory, name))
}

fn editor_for(path: &str) -> Result<(Editor, String), String> {
    let (directory, name) = split(path)?;
    Ok((Editor::new(directory), name))
}

fn arg<T: for<'de> Deserialize<'de>>(args: &Value, name: &str) -> Result<T, String> {
    serde_json::from_value(args.get(name).cloned().unwrap_or(Value::Null)).map_err(|e| format!("argument {name}: {e}"))
}

fn json<T: serde::Serialize>(value: T) -> Outcome {
    serde_json::to_value(value).map(Reply::Json).map_err(|e| e.to_string())
}

fn error(e: underleaf_service::contracts::AgentError) -> String {
    e.message
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveDelta {
    #[serde(default)]
    reset: bool,
    order: Option<Vec<String>>,
    #[serde(default)]
    updated: Vec<BlockPatch>,
    title: Option<String>,
    publishing: Option<Map<String, Value>>,
    variables: Option<Vec<Variable>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PasteRequest {
    markdown: String,
    #[serde(default)]
    existing_ids: Vec<String>,
    #[serde(default)]
    citation_keys: Vec<String>,
    #[serde(default)]
    has_bibliography: bool,
}

fn sync_live(live: &mut DeltaDocument, saved: &underleaf_editor::Saved, fallback: Option<&Value>) {
    if let Some(merged) = saved.merged.as_ref() {
        live.replace_from_value(json!({ "title": merged["title"], "content": merged["content"], "publishing": merged["publishing"], "variables": merged["variables"] }));
    } else if let Some(state) = fallback {
        live.replace_from_value(state.clone());
    }
}

fn invoke(state: &State, command: &str, args: Value, body: Vec<u8>, headers: &HashMap<String, String>) -> Outcome {
    let window = headers.get("x-underleaf-window").cloned().unwrap_or_default();
    let slot = state.engines.lock().entry(window).or_insert_with(|| Arc::new(Mutex::new(LiveEngine::new()))).clone();
    let engine = &*slot;
    match command {
        "typst_set_image" => {
            let key = headers.get("key").map(|k| percent_decode(k)).filter(|k| !k.is_empty()).ok_or("Missing image key")?;
            engine.lock().set_image(key, body)?;
            json(Value::Null)
        }
        "typst_set_figures" => {
            engine.lock().set_figures(arg::<Figures>(&args, "assets")?);
            json(Value::Null)
        }
        "typst_layout" => json(engine.lock().layout(&arg::<String>(&args, "document")?)?),
        "typst_layout_delta" => json(engine.lock().layout_delta(arg::<LayoutDeltaRequest>(&args, "delta")?)?),
        "typst_pdf" => Ok(Reply::Bytes(engine.lock().pdf(&arg::<String>(&args, "document")?, arg(&args, "documentPath")?)?)),
        "typst_png" => Ok(Reply::Bytes(engine.lock().png(
            &arg::<String>(&args, "document")?,
            arg(&args, "page")?,
            arg(&args, "ppi")?,
            arg(&args, "documentPath")?,
        )?)),
        "typst_page_count" => json(engine.lock().page_count()),
        "typst_figure" => json(engine.lock().figure(&arg::<String>(&args, "id")?)),
        "editor_open" => {
            let path: String = arg(&args, "path")?;
            let (editor, name) = editor_for(&path)?;
            let opened = editor.open(&name).map_err(error)?;
            let (directory, _) = split(&path)?;
            let mut folders = state.folders.lock();
            if !folders.contains(&directory) {
                folders.push(directory);
            }
            json(json!({ "document": opened.document, "fileDigest": opened.file_digest }))
        }
        "editor_save" => {
            let path: String = arg(&args, "path")?;
            let doc: Value = arg(&args, "state")?;
            let (editor, name) = editor_for(&path)?;
            let saved = editor.save(&name, &doc, &arg::<String>(&args, "baseDigest")?).map_err(error)?;
            sync_live(state.live.lock().entry(path).or_default(), &saved, Some(&doc));
            json(Editor::result_json(&saved))
        }
        "editor_save_delta" => {
            let path: String = arg(&args, "path")?;
            let delta: SaveDelta = arg(&args, "delta")?;
            let (editor, name) = editor_for(&path)?;
            let mut docs = state.live.lock();
            let live = docs.entry(path).or_default();
            live.apply_delta(DocumentDelta {
                reset: delta.reset,
                order: delta.order,
                updated: delta.updated,
                title: delta.title,
                publishing: delta.publishing,
                variables: delta.variables,
            })
            .map_err(|e| e.to_string())?;
            match editor.save(&name, &live.value, &arg::<String>(&args, "baseDigest")?) {
                Ok(saved) => {
                    sync_live(live, &saved, None);
                    json(Editor::result_json(&saved))
                }
                Err(err) => {
                    live.initialized = false;
                    Err(error(err))
                }
            }
        }
        "editor_close" => {
            state.live.lock().remove(&arg::<String>(&args, "path")?);
            json(Value::Null)
        }
        "editor_versions" => {
            let (editor, name) = editor_for(&arg::<String>(&args, "path")?)?;
            let before = arg::<Option<String>>(&args, "before")?.and_then(|b| b.parse::<u64>().ok());
            json(editor.versions(&name, before, arg::<Option<usize>>(&args, "limit")?.unwrap_or(50)).map_err(error)?)
        }
        "editor_version" => {
            let (editor, name) = editor_for(&arg::<String>(&args, "path")?)?;
            json(editor.version(&name, arg(&args, "version")?).map_err(error)?)
        }
        "editor_compare_version" => {
            let path: String = arg(&args, "path")?;
            let (editor, name) = editor_for(&path)?;
            let blocks = match arg::<Option<Vec<Value>>>(&args, "currentContent")? {
                Some(blocks) => blocks,
                None => editor.open(&name).map_err(error)?.document.get("content").and_then(Value::as_array).cloned().unwrap_or_default(),
            };
            json(editor.compare_version(&name, arg(&args, "version")?, &blocks).map_err(error)?)
        }
        "editor_checkpoint" => {
            let (editor, name) = editor_for(&arg::<String>(&args, "path")?)?;
            editor.checkpoint(&name, &arg::<String>(&args, "label")?).map_err(error)?;
            json(Value::Null)
        }
        "editor_chats" => {
            let (editor, name) = editor_for(&arg::<String>(&args, "path")?)?;
            json(editor.chats(&name).map_err(error)?)
        }
        "editor_save_chats" => {
            let (editor, name) = editor_for(&arg::<String>(&args, "path")?)?;
            editor.save_chats(&name, &arg::<Value>(&args, "chats")?).map_err(error)?;
            json(Value::Null)
        }
        "editor_upload" => {
            let path = headers.get("path").map(|p| percent_decode(p)).ok_or("missing document path")?;
            let key: String = headers.get("key").cloned().unwrap_or_default().chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').collect();
            let content_type = headers.get("x-content-type").cloned().unwrap_or_default();
            let extension = content_type.strip_prefix("image/").map(|e| if e == "jpeg" { "jpg" } else if e == "svg+xml" { "svg" } else { e }).ok_or("Only image files can be added to a document.")?.to_string();
            let (directory, name) = split(&path)?;
            let stem = name.strip_suffix(".underleaf").or_else(|| name.strip_suffix(".uleaf")).unwrap_or(&name).to_string();
            let key = if key.is_empty() { format!("image{}", body.len()) } else { key };
            let relative = format!("{stem}.assets/{key}.{extension}");
            std::fs::create_dir_all(directory.join(format!("{stem}.assets"))).map_err(|e| e.to_string())?;
            std::fs::write(directory.join(&relative), &body).map_err(|e| e.to_string())?;
            json(json!({ "url": relative, "contentType": content_type, "key": key }))
        }
        "markdown_parse_paste" => {
            let request: PasteRequest = arg(&args, "request")?;
            let result = parse_underleaf_markdown(
                &request.markdown,
                &ParseContext {
                    existing_ids: request.existing_ids,
                    citation_keys: request.citation_keys,
                    has_bibliography: request.has_bibliography,
                    id_factory: None,
                    known_bare_citations_only: true,
                    regenerate_conflicts: true,
                    chat_export: false,
                    known_ids: vec![],
                },
            );
            let invalid = result.diagnostics.iter().any(|d| d.severity == "error" && d.code == "markdown-invalid-content");
            if invalid || (result.content.is_empty() && result.bibtex_imports.is_empty()) {
                return json(Value::Null);
            }
            json(json!({ "nodes": result.content, "bibtexImports": result.bibtex_imports }))
        }
        "print_document" => {
            let request: Value = arg(&args, "request")?;
            let document = request.get("document").cloned().unwrap_or(Value::Null);
            let path = request.get("documentPath").and_then(Value::as_str).map(str::to_string);
            let figures: Figures = serde_json::from_value(json!({ "figures": request.get("figures").cloned().unwrap_or(json!({})) })).map_err(|e| e.to_string())?;
            let mut engine = LiveEngine::new();
            engine.set_figures(figures);
            let bytes = engine.pdf(&document.to_string(), path)?;
            state.printed.lock().push(bytes);
            json(true)
        }
        "pdf_sizes" => json(Vec::<usize>::new()),
        "agents_list" => json(json!({ "enabled": true, "agents": [] })),
        "mcp_status" => json(json!({ "configured": false })),
        "set_title" | "set_window_mode" | "set_window_look" | "close_window" | "open_settings" | "open_editor" | "restart_to_update" => json(Value::Null),
        "plugin:event|listen" => json(1),
        "plugin:event|unlisten" | "plugin:window|start_dragging" | "plugin:window|toggle_maximize" => json(Value::Null),
        other => Err(format!("The test bridge does not answer `{other}`.")),
    }
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 3 <= bytes.len()
            && let Ok(byte) = u8::from_str_radix(&value[i + 1..i + 3], 16)
        {
            out.push(byte);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn mime_of(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("valid header")
}

fn page(state: &State) -> Response<std::io::Cursor<Vec<u8>>> {
    let shell = std::fs::read_to_string(state.dist.join("index.html")).unwrap_or_default();
    // As pages.rs serves it: the local marker first, then (the app injects these as init scripts)
    // the IPC shim and the app's bridge.
    let bridge = BRIDGE.replace("__APP_VERSION__", "0.0.0-e2e").replace("__PLATFORM__", "linux").replace("__TITLEBAR__", "null");
    let shim = include_str!("../../../e2e/tauri-shim.js");
    let head = format!("<head><script>window.__UNDERLEAF_LOCAL__={{\"apiVersion\":1}}</script><script>{shim}</script><script>{bridge}</script>");
    Response::from_data(shell.replacen("<head>", &head, 1).into_bytes()).with_header(header("Content-Type", "text/html; charset=utf-8"))
}

fn handle(state: &State, mut request: Request) {
    let url = request.url().to_string();
    let path = url.split('?').next().unwrap_or("/").to_string();
    if let Some(command) = path.strip_prefix("/__tauri/invoke/") {
        let command = percent_decode(command);
        let headers: HashMap<String, String> = request.headers().iter().map(|h| (h.field.as_str().as_str().to_ascii_lowercase(), h.value.as_str().to_string())).collect();
        let mut body = Vec::new();
        let _ = request.as_reader().read_to_end(&mut body);
        let raw = headers.get("content-type").is_some_and(|t| t.starts_with("application/octet-stream"));
        let args = if raw || body.is_empty() { Value::Object(Map::new()) } else { serde_json::from_slice(&body).unwrap_or(Value::Null) };
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| invoke(state, &command, args, if raw { body } else { Vec::new() }, &headers)))
            .unwrap_or_else(|_| Err(format!("`{command}` panicked")));
        let response = match outcome {
            Ok(Reply::Json(value)) => Response::from_data(value.to_string().into_bytes()).with_header(header("Content-Type", "application/json")),
            Ok(Reply::Bytes(bytes)) => Response::from_data(bytes).with_header(header("Content-Type", "application/octet-stream")),
            Err(message) => Response::from_data(Value::String(message).to_string().into_bytes()).with_status_code(400).with_header(header("Content-Type", "application/json")),
        };
        let _ = request.respond(response);
        return;
    }
    if path == "/__e2e/printed" {
        let last = state.printed.lock().last().cloned().unwrap_or_default();
        let _ = request.respond(Response::from_data(last).with_header(header("Content-Type", "application/pdf")));
        return;
    }
    if request.method() != &Method::Get {
        let _ = request.respond(Response::from_string("Not found").with_status_code(404));
        return;
    }
    let decoded = percent_decode(path.trim_start_matches('/'));
    if decoded.split('/').any(|part| part == "..") {
        let _ = request.respond(Response::from_string("Not found").with_status_code(404));
        return;
    }
    // Images stored beside an open document: /live/<name>.assets/<file>.
    // Split before decoding, as pages.rs does: a document's id holds encoded slashes.
    let segments: Vec<&str> = path.trim_start_matches('/').split('/').collect();
    if segments.first() == Some(&"live") && segments.len() > 2 {
        let relative = percent_decode(&segments[1..].join("/"));
        let found = state.folders.lock().iter().find_map(|folder| std::fs::read(folder.join(&relative)).ok().map(|b| (folder.join(&relative), b)));
        let response = match found {
            Some((file, bytes)) => Response::from_data(bytes).with_header(header("Content-Type", mime_of(&file))),
            None => Response::from_data(b"Not found".to_vec()).with_status_code(404),
        };
        let _ = request.respond(response);
        return;
    }
    let file = state.dist.join(&decoded);
    if !decoded.is_empty() && file.is_file() {
        let bytes = std::fs::read(&file).unwrap_or_default();
        let _ = request.respond(Response::from_data(bytes).with_header(header("Content-Type", mime_of(&file))));
        return;
    }
    if segments.first() != Some(&"live") && segments.last().is_some_and(|s| s.contains('.')) {
        let _ = request.respond(Response::from_string("Not found").with_status_code(404));
        return;
    }
    let _ = request.respond(page(state));
}

fn main() {
    let mut args = std::env::args().skip(1);
    let dist = PathBuf::from(args.next().unwrap_or_else(|| "dist".into()));
    let port: u16 = args.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let server = Server::http(("127.0.0.1", port)).expect("bind the test bridge");
    let address = server.server_addr().to_ip().expect("an IP address");
    println!("listening on http://{address}");
    let state = Arc::new(State {
        dist,
        engines: Mutex::new(HashMap::new()),
        live: Mutex::new(HashMap::new()),
        folders: Mutex::new(Vec::new()),
        printed: Mutex::new(Vec::new()),
    });
    for request in server.incoming_requests() {
        let state = state.clone();
        std::thread::spawn(move || handle(&state, request));
    }
}

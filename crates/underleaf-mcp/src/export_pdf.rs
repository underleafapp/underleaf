//! PDFs without the editor: `underleaf export` and the MCP action `underleaf_document` `export_pdf`.
//!
//! The PDF comes from the same place as Export in the app: the desktop app's Chromium prints the
//! editor's own pages (apps/desktop/src/print.ts), started headless for one document
//! (`--underleaf-export=<request.json>`, apps/desktop/src/export.ts). It shows no window, runs beside
//! an open app, and on Linux needs no display. The app used is, in order: `UNDERLEAF_APP`, the app
//! this program ships inside, the installed app, or a copy of this version's app downloaded once into
//! the cache folder (for machines that have only the command line).

use crate::VERSION;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use underleaf_service::contracts::AgentError;
use crate::runtime::Runtime;

const RELEASES: &str = "https://github.com/underleafapp/underleaf/releases";
/// How long a print may take: three minutes, and four more for each MiB of document (a 240-page paragraph of a
/// million characters takes several), up to twenty.
fn print_timeout(document_bytes: usize) -> Duration {
    let mib = document_bytes as f64 / (1024.0 * 1024.0);
    Duration::from_secs_f64((180.0 + 240.0 * mib).min(1200.0))
}

/// Options controlling what the headless desktop printer produces.
#[derive(Default, Clone, PartialEq)]
pub struct RenderOptions {
    pub quality: bool,
    pub preview_page: Option<u64>,
    pub preview_pages: Option<Vec<u64>>,
    pub contact_sheet: bool,
    pub layout_only: bool,
    pub skip_pdf: bool,
    pub use_warm: bool,
}

/// A PDF (or layout/preview) written by [`print`] or [`render_with_options`].
#[derive(Clone)]
pub struct Printed {
    pub output: PathBuf,
    pub page_count: u64,
    pub byte_length: u64,
    /// The first page (or requested page) as a PNG data URL (apps from before `underleaf open` leave it out).
    pub preview: Option<String>,
    /// Multi-page previews (`(page, data_url)`), when `preview_pages` was requested.
    pub previews: Vec<(u64, String)>,
    /// Combined contact-sheet PNG data URL, when `contact_sheet` was requested.
    pub contact_sheet: Option<String>,
    pub layout: Value,
    /// What the page could not draw as written (`{blockId, message}`), as the printing app saw it.
    pub problems: Vec<serde_json::Value>,
}

fn failed(message: impl Into<String>) -> AgentError {
    AgentError::new("EXPORT_FAILED", message.into())
}

/// `paper.underleaf` -> `paper.pdf`, beside it.
pub fn default_output(document: &Path) -> PathBuf {
    document.with_extension("pdf")
}

/// Prints the `.underleaf` file at `document` to `output`. `log` hears what takes a while (a first download).
pub fn print(document: &Path, output: &Path, log: &dyn Fn(&str)) -> Result<Printed, AgentError> {
    let document = std::path::absolute(document).map_err(|e| failed(e.to_string()))?;
    let output = std::path::absolute(output).map_err(|e| failed(e.to_string()))?;
    if output.extension().and_then(|e| e.to_str()).map(str::to_lowercase).as_deref() != Some("pdf") {
        return Err(AgentError::new("INVALID_INPUT", "The output file must end in .pdf."));
    }
    let (folder, name) = match (document.parent(), document.file_name().and_then(|n| n.to_str())) {
        (Some(folder), Some(name)) => (folder.to_path_buf(), name.to_string()),
        _ => return Err(AgentError::new("INVALID_INPUT", "The document path has no file name.")),
    };
    let rt = Runtime::new(&folder);
    let snapshot = rt.capture(&name)?;
    // An editor can save again while Chromium is printing. Check exactly what we send.
    let diagnostics = rt.document_diagnostics(&name, &snapshot.document);
    let mut printed = print_snapshot(&snapshot.document, &document, &output, log)?;
    printed.problems = Runtime::combine_problems(diagnostics, &printed.problems);
    Ok(printed)
}

pub(crate) fn print_snapshot(
    snapshot: &underleaf_document::UnderleafDocument,
    document: &Path,
    output: &Path,
    log: &dyn Fn(&str),
) -> Result<Printed, AgentError> {
    let value = serde_json::to_value(snapshot).map_err(|e| failed(e.to_string()))?;
    let options = RenderOptions { use_warm: true, ..Default::default() };
    render_with_options(&snapshot.title, value, document, output, options, log)
}

/// Prints `value`, a document as the engine reads it, that is stored at `document` (its images resolve
/// beside it), to `output`.
pub(crate) fn render(title: &str, value: Value, document: &Path, output: &Path, preview_page: Option<u64>, log: &dyn Fn(&str)) -> Result<Printed, AgentError> {
    render_with_options(title, value, document, output, RenderOptions { preview_page, ..Default::default() }, log)
}

struct WarmPrinter {
    app: PathBuf,
    child: std::process::Child,
    stdin: std::process::ChildStdin,
    replies: std::sync::mpsc::Receiver<Value>,
    _profile: tempfile::TempDir,
    next_id: u64,
}

static WARM_PRINTER: std::sync::LazyLock<std::sync::Mutex<Option<WarmPrinter>>> = std::sync::LazyLock::new(|| std::sync::Mutex::new(None));
static WARM_UNAVAILABLE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
// A one-shot CLI invocation cannot reuse a worker. Only a long-lived server owns one.
pub(crate) static WARM_ENABLED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

impl Drop for WarmPrinter {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Stops the shared layout, preview and PDF worker if one is running.
pub fn stop_warm_printer() {
    if let Ok(mut guard) = WARM_PRINTER.lock() {
        if let Some(mut worker) = guard.take() {
            let _ = writeln!(worker.stdin, r#"{{"id":0,"quit":true}}"#);
            let _ = worker.stdin.flush();
            let deadline = Instant::now() + Duration::from_secs(2);
            while Instant::now() < deadline && matches!(worker.child.try_wait(), Ok(None)) {
                std::thread::sleep(Duration::from_millis(25));
            }
        }
    }
}

fn spawn_warm_printer(app: &Path, request_file: &Path) -> Option<WarmPrinter> {
    use std::io::BufRead;
    let profile = tempfile::Builder::new().prefix("underleaf-export-warm-").tempdir().ok()?;
    let mut command = Command::new(app);
    command.arg("--underleaf-export-server").arg(format!("--underleaf-export={}", request_file.display()));
    command.env("UNDERLEAF_EXPORT_PROFILE", profile.path().join("profile")).env("UNDERLEAF_EXPORT_PARENT", std::process::id().to_string());
    if cfg!(target_os = "linux") {
        command.args(["--ozone-platform=headless", "--no-sandbox"]);
    }
    command.env_remove("ELECTRON_RUN_AS_NODE").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut child = command.spawn().ok()?;
    let stdin = child.stdin.take()?;
    let stdout = std::io::BufReader::new(child.stdout.take()?);
    let (send, replies) = std::sync::mpsc::sync_channel(4);
    let worker = WarmPrinter { app: app.to_path_buf(), child, stdin, replies, _profile: profile, next_id: 1 };
    // read_line can block forever before the first byte. Keep it off the request
    // thread, and discard unrelated Chromium logging without extending deadlines.
    std::thread::spawn(move || {
        for line in stdout.lines().map_while(Result::ok) {
            let Ok(reply) = serde_json::from_str::<Value>(&line) else { continue };
            if (reply["ready"] == true || reply["id"].is_u64()) && send.send(reply).is_err() {
                break;
            }
        }
    });
    let ready = worker.replies.recv_timeout(Duration::from_secs(20)).ok()?;
    (ready["ready"] == true).then_some(worker)
}

fn try_run_warm(app: &Path, request_file: &Path, result_file: &Path, limit: Duration) -> Option<Result<(), AgentError>> {
    if WARM_UNAVAILABLE.load(std::sync::atomic::Ordering::Relaxed) {
        return None;
    }
    let mut guard = WARM_PRINTER.lock().ok()?;
    if guard.as_mut().is_some_and(|w| w.app != app || !matches!(w.child.try_wait(), Ok(None))) {
        guard.take();
    }
    if guard.is_none() {
        match spawn_warm_printer(app, request_file) {
            Some(worker) => *guard = Some(worker),
            None => {
                WARM_UNAVAILABLE.store(true, std::sync::atomic::Ordering::Relaxed);
                // An older app may already have completed the one-shot request.
                return result_file.is_file().then_some(Ok(()));
            }
        }
    }
    let worker = guard.as_mut()?;
    let id = worker.next_id;
    worker.next_id += 1;
    let payload = json!({ "id": id, "requestFile": request_file.to_string_lossy() });
    if writeln!(worker.stdin, "{payload}").and_then(|_| worker.stdin.flush()).is_err() {
        guard.take();
        return None;
    }
    match worker.replies.recv_timeout(limit) {
        Ok(v) if v["id"].as_u64() == Some(id) => {
            Some(if v["ok"] == true { Ok(()) } else { Err(failed(v["error"].as_str().unwrap_or("Export failed."))) })
        }
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
            guard.take();
            Some(Err(failed(format!("The printer did not respond in {} seconds and was stopped.", limit.as_secs()))))
        }
        _ => {
            guard.take();
            None
        }
    }
}

/// Runs the headless desktop printer with explicit layout/preview/PDF options.
pub(crate) fn render_with_options(title: &str, mut value: Value, document: &Path, output: &Path, options: RenderOptions, log: &dyn Fn(&str)) -> Result<Printed, AgentError> {
    let document = std::path::absolute(document).map_err(|e| failed(e.to_string()))?;
    let output = std::path::absolute(output).map_err(|e| failed(e.to_string()))?;
    // Drawings an older engine saved as shapes only are rebuilt, as the editor does when it opens a file.
    underleaf_document::drawing_shapes::compile_missing_drawings(&mut value);
    let skip_pdf = options.skip_pdf || options.layout_only;
    let staged = if skip_pdf {
        None
    } else {
        let folder = output.parent().map(Path::to_path_buf).unwrap_or_default();
        std::fs::create_dir_all(&folder).map_err(|e| failed(format!("Could not make the folder {} for the PDF: {}", folder.display(), plain_io(&e))))?;
        // Written beside the output and renamed onto it at the end: a folder the PDF cannot go to fails now, not after
        // printing, and two exports to one path each leave a whole PDF (the later one).
        Some(tempfile::Builder::new().prefix(".underleaf-pdf-").suffix(".tmp").tempfile_in(&folder).map_err(|e| failed(format!("Could not write the PDF in {}: {}", folder.display(), plain_io(&e))))?)
    };

    let app = printer(log)?;
    sweep_stale_work();
    let work = tempfile::Builder::new().prefix("underleaf-export-").tempdir().map_err(|e| failed(e.to_string()))?;
    let (request_file, result_file, printed_file) = (work.path().join("request.json"), work.path().join("result.json"), work.path().join("document.pdf"));
    let mut request = json!({
        "title": title,
        "document": value,
        "documentPath": document.to_string_lossy(),
        "output": printed_file.to_string_lossy(),
        "result": result_file.to_string_lossy(),
    });
    if options.quality { request["quality"] = json!(true); }
    if let Some(page) = options.preview_page { request["previewPage"] = json!(page); }
    if let Some(pages) = &options.preview_pages { request["previewPages"] = json!(pages); }
    if options.contact_sheet { request["contactSheet"] = json!(true); }
    if options.layout_only {
        request["layoutOnly"] = json!(true);
        // Printers predating layoutOnly return positions only with previewPage.
        request["previewPage"] = json!(1);
    }
    if skip_pdf { request["skipPdf"] = json!(true); }
    // Plain PDF exports have no consumer for a first-page PNG.
    if !skip_pdf && options.preview_page.is_none() && options.preview_pages.is_none() && !options.contact_sheet {
        request["skipPreview"] = json!(true);
    }
    let bytes = serde_json::to_vec(&request).unwrap_or_default();
    std::fs::write(&request_file, &bytes).map_err(|e| failed(e.to_string()))?;

    // Serialize both warm and one-shot renders across processes.
    let lock = std::fs::OpenOptions::new().create(true).truncate(false).write(true).open(std::env::temp_dir().join("underleaf-export.lock"))
        .map_err(|e| failed(format!("Cannot open the shared printer lock: {e}")))?;
    let deadline = Instant::now() + print_timeout(bytes.len());
    let mut waiting = false;
    loop {
        match lock.try_lock() {
            Ok(()) => break,
            Err(std::fs::TryLockError::Error(e)) => return Err(failed(format!("Cannot lock the printer: {e}"))),
            Err(std::fs::TryLockError::WouldBlock) => {
                if Instant::now() >= deadline { return Err(failed("Timed out waiting for another print job. Retry when it finishes.")); }
                if !waiting { log("Waiting for another print job on this computer to finish…"); }
                waiting = true;
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }
    let mut stderr = String::new();
    let handled_warm = if options.use_warm && WARM_ENABLED.load(std::sync::atomic::Ordering::Relaxed) {
        try_run_warm(&app, &request_file, &result_file, print_timeout(bytes.len()))
    } else { None };
    match handled_warm {
        Some(Ok(())) => {}
        Some(Err(err)) => return Err(err),
        None => {
            stderr = run_app(&app, &request_file, &work.path().join("profile"), print_timeout(bytes.len()))?;
        }
    }
    drop(lock);
    let result: Value = std::fs::read(&result_file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).ok_or_else(|| {
        let detail = stderr.lines().filter(|l| !l.trim().is_empty() && !l.contains(":ERROR:") && !l.contains(":WARNING:")).last().unwrap_or("").trim().to_string();
        let tail: String = if detail.is_empty() { stderr.lines().rev().take(3).collect::<Vec<_>>().join(" ").chars().take(400).collect() } else { detail };
        failed(format!("The Underleaf app at {} stopped before printing.{}", app.display(), if tail.is_empty() { String::new() } else { format!(" It said: {tail}") }))
    })?;
    if let Some(error) = result.get("error").and_then(Value::as_str) {
        return Err(failed(error.to_string()));
    }
    // Older printers can silently tile the first 24 pages regardless of the
    // selection. Only label a selected sheet when the printer confirms it.
    if options.contact_sheet && let Some(pages) = &options.preview_pages
        && result["contactSheetPages"] != json!(pages)
    {
        return Err(failed("Update the Underleaf desktop printer to tile selected pages, or omit pages to preview the first 24."));
    }
    if let Some(staged) = staged {
        let write = |e: std::io::Error| failed(format!("Could not write the PDF to {}: {}", output.display(), plain_io(&e)));
        std::fs::copy(&printed_file, staged.path()).map_err(write)?;
        staged.persist(&output).map_err(|e| write(e.error))?;
    }
    let previews = result["previews"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| Some((item["page"].as_u64()?, item["dataUrl"].as_str()?.to_string())))
        .collect();
    Ok(Printed {
        output,
        page_count: result["pageCount"].as_u64().unwrap_or(0),
        byte_length: result["byteLength"].as_u64().unwrap_or(0),
        layout: result["layout"].clone(),
        preview: result["preview"].as_str().map(str::to_string),
        previews,
        contact_sheet: result["contactSheet"].as_str().map(str::to_string),
        problems: result["problems"].as_array().cloned().unwrap_or_default(),
    })
}

static INTERRUPTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static PRINTING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// For `underleaf export` at a terminal: Ctrl+C stops the print and removes its work folder before the
/// command line exits, instead of leaving the folder (and, without the app's own watch, the app) behind.
/// The MCP server does not call this: there Ctrl+C belongs to whoever runs the server.
pub fn stop_on_ctrl_c() {
    use std::sync::atomic::Ordering;
    std::thread::spawn(|| {
        let Ok(runtime) = tokio::runtime::Builder::new_current_thread().enable_io().build() else { return };
        runtime.block_on(async {
            loop {
                if tokio::signal::ctrl_c().await.is_err() {
                    return;
                }
                INTERRUPTED.store(true, Ordering::SeqCst);
                if !PRINTING.load(Ordering::SeqCst) {
                    std::process::exit(130);
                }
            }
        });
    });
}

/// Marks the print as over when dropped.
struct Printing;

impl Drop for Printing {
    fn drop(&mut self) {
        PRINTING.store(false, std::sync::atomic::Ordering::SeqCst);
    }
}

/// Removes work folders an export killed outright left in the temp folder (a print never runs an hour).
fn sweep_stale_work() {
    let Ok(entries) = std::fs::read_dir(std::env::temp_dir()) else { return };
    for entry in entries.flatten() {
        let stale = entry.file_name().to_string_lossy().starts_with("underleaf-export-")
            && entry.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|age| age > Duration::from_secs(3600));
        if stale && entry.path().is_dir() {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

/// An OS error without its "(os error N)" tail.
fn plain_io(error: &std::io::Error) -> String {
    let text = error.to_string();
    text.split(" (os error").next().unwrap_or(&text).to_string()
}

/// Starts the app for one document and waits for it; returns what it wrote on stderr.
fn run_app(app: &Path, request: &Path, profile: &Path, limit: Duration) -> Result<String, AgentError> {
    let mut command = Command::new(app);
    command.arg(format!("--underleaf-export={}", request.display()));
    // The app's Chromium profile goes in the work folder, removed with it once the app has exited, and the
    // app stops by itself if this process is killed (see apps/desktop/src/export.ts).
    command.env("UNDERLEAF_EXPORT_PROFILE", profile).env("UNDERLEAF_EXPORT_PARENT", std::process::id().to_string());
    // Chromium draws into memory, so a machine with no display prints too (the app also asks for this),
    // and without the sandbox, as the app's own launcher starts it (and as root, in a container, it must).
    if cfg!(target_os = "linux") {
        command.args(["--ozone-platform=headless", "--no-sandbox"]);
    }
    command.env_remove("ELECTRON_RUN_AS_NODE").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|e| failed(format!("Could not start the Underleaf app at {}: {e}", app.display())))?;
    let pipe = child.stderr.take();
    let (sender, stderr) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut tail = Vec::new();
        if let Some(mut pipe) = pipe {
            let mut buf = [0; 8192];
            while let Ok(n) = pipe.read(&mut buf) {
                if n == 0 { break; }
                tail.extend_from_slice(&buf[..n]);
                if tail.len() > 65536 { tail.drain(..tail.len() - 65536); }
            }
        }
        let _ = sender.send(String::from_utf8_lossy(&tail).into_owned());
    });
    let started = Instant::now();
    use std::sync::atomic::Ordering;
    PRINTING.store(true, Ordering::SeqCst);
    let _printing = Printing;
    loop {
        if INTERRUPTED.load(Ordering::SeqCst) {
            // The app heard Ctrl+C too and is quitting; give it a moment, then make sure.
            let deadline = Instant::now() + Duration::from_secs(5);
            while Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) {
                std::thread::sleep(Duration::from_millis(50));
            }
            let _ = child.kill();
            let _ = child.wait();
            return Err(failed("Stopped (Ctrl+C); no PDF was written."));
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                #[cfg(unix)]
                if let Some(signal) = std::os::unix::process::ExitStatusExt::signal(&status) {
                    let reason = if signal == 9 { " This is what the system does when it runs out of memory; close other apps or print fewer documents at once." } else { "" };
                    return Err(failed(format!("The Underleaf app was stopped by signal {signal} while printing.{reason}")));
                }
                let _ = status;
                break;
            }
            Ok(None) if started.elapsed() > limit => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(failed(format!("Printing took more than {} minutes and was stopped.", limit.as_secs().div_ceil(60))));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(50)),
            Err(e) => return Err(failed(e.to_string())),
        }
    }
    // A Chromium helper can inherit stderr and outlive the printer.
    Ok(stderr.recv_timeout(Duration::from_secs(1)).unwrap_or_default())
}

// ---- finding the app ---------------------------------------------------------------------------

/// The app's executable inside an install folder: `Underleaf.app` (macOS) or `Underleaf/` (Linux, Windows).
fn executable_in(install: &Path) -> PathBuf {
    if cfg!(target_os = "macos") {
        install.join("Underleaf.app").join("Contents").join("MacOS").join("Underleaf")
    } else if cfg!(windows) {
        install.join("Underleaf").join("Underleaf.exe")
    } else {
        install.join("Underleaf").join("underleaf-desktop-bin")
    }
}

/// The app's executable in a folder that holds it directly (where `underleaf-mcp` sits beside it).
fn executable_beside(folder: &Path) -> PathBuf {
    folder.join(if cfg!(target_os = "macos") { "Underleaf" } else if cfg!(windows) { "Underleaf.exe" } else { "underleaf-desktop-bin" })
}

/// Apps that print from the command line answer `underleaf-mcp --version` (the engine beside them);
/// older ones would open their window instead, so they are passed over.
fn can_export(executable: &Path) -> bool {
    if !executable.is_file() {
        return false;
    }
    let Some(folder) = executable.parent() else { return false };
    let engine = folder.join(if cfg!(windows) { "underleaf-mcp.exe" } else { "underleaf-mcp" });
    let Ok(mut child) = Command::new(engine).arg("--version").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn() else { return false };
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(10) {
        if let Ok(Some(_)) = child.try_wait() {
            let mut out = String::new();
            let _ = child.stdout.take().map(|mut s| s.read_to_string(&mut out));
            return out.starts_with("underleaf-mcp ");
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let _ = child.kill();
    false
}

fn installed_apps() -> Vec<PathBuf> {
    let home = dirs::home_dir().unwrap_or_default();
    if cfg!(target_os = "macos") {
        vec![executable_in(&home.join("Applications")), executable_in(Path::new("/Applications"))]
    } else if cfg!(windows) {
        dirs::data_local_dir().map(|local| vec![executable_in(&local.join("Programs"))]).unwrap_or_default()
    } else {
        let data = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".local").join("share"));
        vec![executable_in(&data.join("underleaf"))]
    }
}

/// The app that will print, downloading this version's app into the cache when none is installed.
fn printer(log: &dyn Fn(&str)) -> Result<PathBuf, AgentError> {
    if let Some(app) = std::env::var_os("UNDERLEAF_APP").filter(|v| !v.is_empty()) {
        let app = PathBuf::from(app);
        let app = if app.extension().is_some_and(|e| e == "app") { app.join("Contents").join("MacOS").join("Underleaf") } else { app };
        return if app.is_file() { Ok(app) } else { Err(failed(format!("UNDERLEAF_APP names no program: {}", app.display()))) };
    }
    // The engine inside the app (the MCP server agents in the app get) prints with that app. Only
    // `underleaf-mcp` looks beside itself: on macOS and Windows file names ignore case, so beside the
    // `underleaf` command line "Underleaf" would be the command line itself.
    // `underleaf` on the PATH may be a link to the app's own `underleaf-mcp`, so the link is followed first.
    if let Ok(exe) = std::env::current_exe().and_then(|exe| exe.canonicalize()) {
        if exe.file_stem().is_some_and(|stem| stem.eq_ignore_ascii_case("underleaf-mcp")) {
            let beside = exe.parent().map(executable_beside);
            if let Some(beside) = beside.filter(|b| b.is_file()) {
                return Ok(beside);
            }
        }
    }
    if let Some(app) = installed_apps().into_iter().find(|app| can_export(app)) {
        return Ok(app);
    }
    downloaded_app(log)
}

// ---- the downloaded app --------------------------------------------------------------------------

fn platform() -> Result<(&'static str, &'static str), AgentError> {
    let os = if cfg!(target_os = "macos") { "darwin" } else if cfg!(windows) { "win32" } else if cfg!(target_os = "linux") { "linux" } else { return Err(failed("Underleaf has no app for this system.")) };
    let cpu = match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        other => return Err(failed(format!("Underleaf has no app for {other} processors."))),
    };
    Ok((os, cpu))
}

/// Downloads go through the system's certificate store (the Keychain, Windows' store, the distribution's
/// CA bundle), so a company proxy or antivirus that inspects TLS with its own root is trusted as the
/// browser trusts it; `HTTPS_PROXY` / `ALL_PROXY` are honored too.
fn config() -> ureq::config::ConfigBuilder<ureq::typestate::AgentScope> {
    let tls = ureq::tls::TlsConfig::builder().root_certs(ureq::tls::RootCerts::PlatformVerifier).build();
    ureq::Agent::config_builder().tls_config(tls).http_status_as_error(false)
}

fn agent() -> ureq::Agent {
    config().timeout_connect(Some(Duration::from_secs(20))).max_redirects(10).build().into()
}

/// This build's version, or the latest release for a build from source (0.0.0).
fn wanted_version(releases: &str) -> Result<String, AgentError> {
    if VERSION != "0.0.0" {
        return Ok(VERSION.to_string());
    }
    let no_redirects: ureq::Agent = config().max_redirects(0).timeout_global(Some(Duration::from_secs(20))).build().into();
    let response = no_redirects.get(&format!("{releases}/latest")).call().map_err(|e| failed(format!("Could not reach {releases}: {e}")))?;
    let location = response.headers().get("location").and_then(|v| v.to_str().ok()).unwrap_or_default();
    location.rsplit("/tag/").next().filter(|_| location.contains("/tag/")).map(|tag| tag.trim_start_matches('v').to_string()).ok_or_else(|| failed(format!("Could not find the latest release at {releases}.")))
}

fn cache_root() -> PathBuf {
    dirs::cache_dir().unwrap_or_else(std::env::temp_dir).join("underleaf").join("printer")
}

fn downloaded_app(log: &dyn Fn(&str)) -> Result<PathBuf, AgentError> {
    let releases = std::env::var("UNDERLEAF_RELEASES_URL").ok().filter(|v| !v.is_empty()).unwrap_or_else(|| RELEASES.to_string());
    let releases = releases.trim_end_matches('/').to_string();
    let root = cache_root();
    // A copy downloaded earlier is used without going online (the newest, for a build from source).
    if VERSION != "0.0.0" {
        let app = executable_in(&root.join(VERSION));
        if app.is_file() {
            return Ok(app);
        }
    } else if let Some(app) = std::fs::read_dir(&root).ok().into_iter().flatten().flatten().map(|e| executable_in(&e.path())).filter(|a| a.is_file()).max() {
        return Ok(app);
    }
    let version = wanted_version(&releases)?;
    let install = root.join(&version);
    let app = executable_in(&install);
    if app.is_file() {
        return Ok(app);
    }
    let (os, cpu) = platform()?;
    let asset = format!("underleaf-desktop-{os}-{cpu}.{}", if os == "win32" { "zip" } else { "tar.gz" });
    let base = format!("{releases}/download/v{version}");
    let agent = agent();
    let sums = agent.get(&format!("{base}/SHA256SUMS")).call().map_err(|e| failed(format!("Could not reach {releases}: {e}")))?;
    if sums.status() != 200 {
        return Err(failed(format!("Underleaf {version} has no release at {releases}.")));
    }
    let sums = sums.into_body().read_to_string().map_err(|e| failed(e.to_string()))?;
    let expected = sums.lines().find_map(|line| {
        let mut parts = line.split_whitespace();
        let (hash, name) = (parts.next()?, parts.next()?);
        (name.trim_start_matches('*') == asset).then(|| hash.to_lowercase())
    });
    let expected = expected.ok_or_else(|| failed(format!("Underleaf {version} has no app for {os}-{cpu}.")))?;

    std::fs::create_dir_all(&root).map_err(|e| failed(e.to_string()))?;
    let partial = tempfile::Builder::new().prefix(".download-").tempdir_in(&root).map_err(|e| failed(e.to_string()))?;
    let archive = partial.path().join(&asset);
    let response = agent.get(&format!("{base}/{asset}")).call().map_err(|e| failed(format!("Could not download the Underleaf app: {e}")))?;
    if response.status() != 200 {
        return Err(failed(format!("Could not download the Underleaf app ({} from {base}/{asset}).", response.status())));
    }
    let total: u64 = response.headers().get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(0);
    log(&format!(
        "PDFs are printed by the Underleaf app, which is not installed. Downloading it once ({}) to {}",
        if total > 0 { format!("{} MB", total / 1_000_000) } else { "about 140 MB".into() },
        root.display()
    ));
    let mut body = response.into_body().into_reader();
    let mut file = std::fs::File::create(&archive).map_err(|e| failed(e.to_string()))?;
    let (mut hasher, mut got, mut buffer, mut told) = (Sha256::new(), 0u64, vec![0u8; 256 * 1024], 0u64);
    loop {
        let read = body.read(&mut buffer).map_err(|e| failed(format!("The download stopped: {e}")))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        file.write_all(&buffer[..read]).map_err(|e| failed(e.to_string()))?;
        got += read as u64;
        if total > 0 && got * 4 / total > told {
            told = got * 4 / total;
            log(&format!("  {}%", told * 25));
        }
    }
    drop(file);
    let digest: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if digest != expected {
        return Err(failed("The downloaded app does not match its checksum; nothing was kept."));
    }
    let unpacked = partial.path().join("app");
    std::fs::create_dir_all(&unpacked).map_err(|e| failed(e.to_string()))?;
    // tar ships with macOS, Linux and Windows 10 and later (where bsdtar also reads the .zip).
    let tar = if cfg!(windows) { std::env::var_os("SystemRoot").map(|r| PathBuf::from(r).join("System32").join("tar.exe")).unwrap_or_else(|| "tar".into()) } else { PathBuf::from("tar") };
    let status = Command::new(tar).arg(if os == "win32" { "-xf" } else { "-xzf" }).arg(&archive).arg("-C").arg(&unpacked).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
    if !status.is_ok_and(|s| s.success()) || !executable_in(&unpacked).is_file() {
        return Err(failed("Could not unpack the downloaded app."));
    }
    let _ = std::fs::remove_dir_all(&install);
    std::fs::rename(&unpacked, &install).map_err(|e| failed(format!("Could not keep the downloaded app: {e}")))?;
    // Older copies are no longer needed.
    for entry in std::fs::read_dir(&root).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name != version && !name.starts_with('.') {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
    log("  Done; later exports start at once.");
    Ok(app)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downloads_trust_the_system_certificates() {
        // A proxy that inspects TLS with its own root (in the system store) must be trusted.
        let agent = agent();
        assert!(matches!(agent.config().tls_config().root_certs(), ureq::tls::RootCerts::PlatformVerifier));
    }

    #[test]
    fn the_pdf_goes_beside_the_document_by_default() {
        assert_eq!(default_output(Path::new("/docs/paper.underleaf")), PathBuf::from("/docs/paper.pdf"));
    }

    #[test]
    fn only_pdf_files_are_written() {
        let error = print(Path::new("/nowhere/paper.underleaf"), Path::new("/nowhere/paper.txt"), &|_| {}).err().unwrap();
        assert_eq!(error.code, "INVALID_INPUT");
    }

    #[test]
    fn a_missing_document_is_named() {
        let dir = tempfile::tempdir().unwrap();
        let error = print(&dir.path().join("gone.underleaf"), &dir.path().join("gone.pdf"), &|_| {}).err().unwrap();
        assert_eq!(error.code, "TARGET_NOT_FOUND");
    }
}

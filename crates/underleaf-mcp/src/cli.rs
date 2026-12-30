//! One program for the command line, the MCP server and the desktop app's engine. The app ships it
//! as `underleaf-mcp` beside its executable and links `underleaf` to that same file, so the command
//! line a person types, the server agents start and the engine behind the app's windows are one
//! build: a fix in any of them reaches all three, and updating the app updates the command line.
//!
//!   underleaf mcp serve [--root <folder>]      serve MCP on stdin and stdout
//!   underleaf tool <name> [<json>]             call one tool (the input is JSON, or `-` for stdin)
//!   underleaf read <file> [--format markdown|json]          the document's blocks
//!   underleaf check <file>                     compile-free diagnostics
//!   underleaf export <file> [--out <file.pdf>]  print a PDF, exactly as Export in the app does
//!   underleaf open <file> [--port <n>] [--browser]  the editor as a web page on this computer, live with the file
//!   underleaf engine                           the desktop app's engine (JSON lines on stdin and stdout)
//!
//! Called as `underleaf-mcp` with no command (`underleaf-mcp --root <folder> [--commands ...]`), it is the
//! MCP server, as agents' settings and the app's Agent tab start it.
//!
//! Paths are relative to `--root` (default: the current folder; read, check, export and a tool call naming a document default to the document's folder). The exit status is 1 when a tool fails.

use std::io::{Read, Write};
use std::process::ExitCode;

use serde_json::{json, Value};
use crate::runtime::Runtime;
mod arguments;
use arguments::{Command, Range};

const USAGE: &str = r#"underleaf mcp serve [--root <folder>]
underleaf tool <name> [<json>|-]
underleaf read <file> [--format markdown|json|compact] [--offset <n>] [--limit <n>]
underleaf check <file>   (exits 2 when the document has errors)
underleaf build <file.md|brief.json|-> [--format markdown|json] [--out <file.underleaf>] [--title <title>] [--pdf [<file.pdf>]]   (stdin detects JSON briefs or Markdown and requires --out; exits 2 on document errors)
  Markdown and structured JSON use the same document defaults. Example JSON: {"title":"Saturday workshop","pages":1,"summary":"Both classes filled.","metrics":[{"value":"42","label":"Waitlisted readers"}]}
  Optional pages requests measured layout trials; check layout.targetMet and layout.issues.
underleaf layout <file> [--quality] [--offset <n>] [--limit <n>]   (follow nextOffset for more blocks)
underleaf optimize <file> [--target-pages <n>] [--dry-run | --apply]   (dry run unless --apply)
underleaf preview <file> [--page <n> | --contact-sheet | --pages 1,3,5 | --review] [--out <file.png>]   (--review tiles only flagged pages)
underleaf export <file> [--out <file.pdf>]   (a PDF, as Export in the app makes it)
underleaf open <file>... [--port <n>] [--browser] [--continuous]   (the editor at a local address, for any browser; saves go to the file)
underleaf skill [install [--agent auto|opencode|claude|codex|all] | show]   (install the Underleaf skill for your agent)
underleaf login | logout | whoami   (your Underleaf account, for share links)
underleaf share <file> [--off]   (a read-only link anyone can open; sharing again updates it, --off turns it off)

Global: --root <folder> (default: current folder or the named document's folder). Authoring examples: underleaf tool underleaf_read '{"action":"reference","topic":"quick"}'."#;

struct Args {
    root: std::path::PathBuf,
    /// Whether `--root` was given; without it, a file named on the command line is its own root.
    root_given: bool,
}

impl Args {
    fn new(root: Option<std::path::PathBuf>) -> Args {
        let root_given = root.is_some();
        let root = match root {
            Some(path) => std::path::absolute(&path).unwrap_or(path),
            None => std::env::current_dir().unwrap_or_else(|_| ".".into()),
        };
        Args { root, root_given }
    }

    /// The root for a command on one file: `--root` when given, else the file's own folder, so
    /// `underleaf read ~/Papers/a.underleaf` works from anywhere, as a person at a terminal expects.
    fn root_for(&self, file: &str) -> std::path::PathBuf {
        if self.root_given {
            return self.root.clone();
        }
        let path = self.root.join(file);
        path.parent().map(std::path::Path::to_path_buf).filter(|p| p.is_dir()).unwrap_or_else(|| self.root.clone())
    }

}

fn print_output(output: crate::result::ToolOutput) -> ExitCode {
    let text = output.structured.as_ref().map(|v| serde_json::to_string_pretty(v).unwrap_or_default()).unwrap_or(output.text);
    // A closed pipe (`underleaf read a.underleaf | head`) is not an error worth a panic.
    let _ = writeln!(std::io::stdout().lock(), "{text}");
    if output.is_error { ExitCode::FAILURE } else { ExitCode::SUCCESS }
}

/// The system's default browser, for a person at a terminal (`--browser`).
fn open_in_browser(url: &str) {
    let mut command = if cfg!(target_os = "macos") {
        std::process::Command::new("open")
    } else if cfg!(windows) {
        let mut command = std::process::Command::new("rundll32");
        command.arg("url.dll,FileProtocolHandler");
        command
    } else {
        std::process::Command::new("xdg-open")
    };
    if command.arg(url).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().is_err() {
        eprintln!("Could not open a browser; open the address above yourself.");
    }
}

/// `file` as an absolute path (relative ones are taken from the current folder or `--root`).
fn abs(args: &Args, file: &str) -> String {
    args.root.join(file).to_string_lossy().into_owned()
}

/// The root for `underleaf tool`: `--root` when given; else, as for read and check, the folder of the document the
/// input names (its `target.path`, or a create's `scope.rootPath`), with that path made absolute. A relative path
/// then means the same in `tool` as in `read` (`tool` refused `../a.underleaf` that `read` opened).
fn tool_root(args: &Args, mut input: Value) -> (std::path::PathBuf, Value) {
    if args.root_given {
        return (args.root.clone(), input);
    }
    if let Some(path) = input["target"].as_str().or_else(|| input.pointer("/target/path").and_then(Value::as_str)).map(String::from) {
        if input["target"].is_string() {
            input["target"] = abs(args, &path).into();
        } else {
            input["target"]["path"] = abs(args, &path).into();
        }
        return (args.root_for(&path), input);
    }
    if let Some(folder) = input.pointer("/scope/rootPath").and_then(Value::as_str).map(String::from) {
        let folder = args.root.join(folder);
        if folder.is_dir() {
            input["scope"]["rootPath"] = folder.to_string_lossy().into_owned().into();
            return (folder, input);
        }
    }
    (args.root.clone(), input)
}

/// Check even an output whose parent has not been created yet. Use the
/// resolved path for I/O, so symlinks and `..` are interpreted just once.
fn checked_path(args: &Args, path: std::path::PathBuf, output: bool) -> Option<std::path::PathBuf> {
    if output && path.is_symlink() {
        eprintln!("Choose an output file instead of a symbolic link: {}", path.display());
        return None;
    }
    if !args.root_given { return Some(path); }
    match underleaf_store::paths::resolve_project_path(&args.root, &path.to_string_lossy(), output) {
        Ok(resolved) => Some(resolved),
        Err(error) => {
            eprintln!("{}: {error}", path.display());
            None
        }
    }
}

fn has_extension(path: &std::path::Path, extension: &str) -> bool {
    path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case(extension))
}

fn read(args: &Args, range: &Range, format: Option<&str>, quality: bool) -> ExitCode {
    let action = if format.is_some() { "document_read" } else { "document_layout" };
    let mut req = json!({"action":action,"target":{"kind":"local","path":abs(args, &range.file)}});
    if let Some(format) = format { req["format"] = json!(format); }
    if quality { req["quality"] = json!(true); }
    if let Some(offset) = range.offset { req["offset"] = json!(offset); }
    if let Some(limit) = range.limit { req["limit"] = json!(limit); }
    print_output(Runtime::new(args.root_for(&range.file)).call("underleaf_read", &req))
}

fn command_line() -> ExitCode {
    let cli = match arguments::parse() {
        Ok(cli) => cli,
        Err(code) => return code,
    };
    let args = Args::new(cli.root);
    let command = match cli.command {
        Some(command) => command,
        None => {
            eprintln!("{USAGE}");
            return ExitCode::FAILURE;
        }
    };
    let target = |file: &str| json!({ "kind": "local", "path": file });
    match &command {
        Command::Mcp { .. } => {
            serve(args.root, None, Default::default())
        }
        Command::Tool { name, input } => {
            let mut stdin = String::new();
            let raw = if input == "-" {
                let _ = std::io::stdin().read_to_string(&mut stdin);
                &stdin
            } else { input };
            match serde_json::from_str::<Value>(raw) {
                Ok(input) => {
                    let (root, input) = tool_root(&args, input);
                    print_output(Runtime::new(root).call(name, &input))
                }
                Err(error) => {
                    // The same envelope the tool answers with, so a script reads one shape. JSON text with a
                    // lone surrogate (\ud800) is not valid here, as in JSON parsers generally.
                    let message = if error.to_string().contains("hex escape") || error.to_string().contains("surrogate") {
                        format!("The input is not valid JSON: {error}. A \\uD800-\\uDFFF escape must be half of a surrogate pair.")
                    } else {
                        format!("The input is not valid JSON: {error}.")
                    };
                    println!("{}", serde_json::to_string_pretty(&json!({ "apiVersion": 1, "ok": false, "error": { "code": "INVALID_INPUT", "message": message, "retryable": false } })).unwrap_or_default());
                    ExitCode::FAILURE
                }
            }
        }
        Command::Check { file } => {
            let runtime = Runtime::new(args.root_for(file));
            let output = runtime.call("underleaf_read", &json!({ "action": "document_check", "target": target(&abs(&args, file)) }));
            // A script or CI step gates on the exit status: 2 when the document has errors (what prints wrongly).
            let errors = output.structured.as_ref().and_then(|v| v["diagnostics"].as_array()).is_some_and(|d| d.iter().any(|d| d["severity"] == "error"));
            let printed = print_output(output);
            if errors { ExitCode::from(2) } else { printed }
        }
        Command::Build { file, out, title: requested_title, pdf, format } => {
            let source = args.root.join(file);
            let out_path = match out {
                Some(out) => args.root.join(out),
                _ if *file == "-" => {
                    eprintln!("Building from stdin needs --out <file.underleaf>.");
                    return ExitCode::FAILURE;
                }
                _ => source.with_extension("underleaf"),
            };
            let source = if *file == "-" { source } else {
                let Some(path) = checked_path(&args, source, false) else { return ExitCode::FAILURE };
                path
            };
            let Some(out_path) = checked_path(&args, out_path, true) else { return ExitCode::FAILURE };
            if has_extension(&source, "underleaf") || !has_extension(&out_path, "underleaf") {
                eprintln!("Build takes Markdown or a JSON brief and writes a .underleaf output. Use export to print an existing document.");
                return ExitCode::FAILURE;
            }
            let pdf_output = if let Some(pdf) = pdf {
                let path = pdf.as_deref().map(|p| args.root.join(p)).unwrap_or_else(|| crate::export_pdf::default_output(&out_path));
                let Some(path) = checked_path(&args, path, true) else { return ExitCode::FAILURE };
                if !has_extension(&path, "pdf") || path == source {
                    eprintln!("Choose a separate .pdf output file.");
                    return ExitCode::FAILURE;
                }
                Some(path)
            } else { None };
            let read = if *file == "-" { std::io::read_to_string(std::io::stdin().lock()) } else { std::fs::read_to_string(&source) };
            let markdown = match read {
                Ok(text) => text,
                Err(error) => {
                    eprintln!("Could not read {}: {error}", source.display());
                    return ExitCode::FAILURE;
                }
            };
            let out_dir = out_path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or_else(|| std::path::Path::new(".")).to_path_buf();
            if let Err(error) = std::fs::create_dir_all(&out_dir) {
                eprintln!("Could not create {}: {error}", out_dir.display());
                return ExitCode::FAILURE;
            }
            let stem = out_path.file_stem().and_then(|s| s.to_str()).unwrap_or("document");
            let title = requested_title.as_deref().unwrap_or(stem);
            // Keep temporary history, lifecycle and operation receipts together.
            // Only the compiled document is published, on the same filesystem.
            let work = match tempfile::Builder::new().prefix(".underleaf-build-").tempdir_in(&out_dir) {
                Ok(dir) => dir,
                Err(error) => {
                    eprintln!("Cannot stage the document in {}: {error}", out_dir.display());
                    return ExitCode::FAILURE;
                }
            };
            let temp_name = "build.underleaf";
            let rt = Runtime::new(work.path());
            let mut request = json!({
                "action": "create",
                "title": title,
                "fileName": temp_name,
                "open": false,
            });
            let is_brief = match format.as_deref() {
                Some("json") => true,
                Some("markdown") => false,
                Some(_) => { eprintln!("Use --format markdown or --format json for build."); return ExitCode::FAILURE; }
                None if *file == "-" => markdown.trim_start().starts_with('{') &&
                    serde_json::from_str::<Value>(&markdown).is_ok_and(|v| v.get("title").is_some() &&
                        ["intent","audience","pages","decision","summary","metrics","comparison","chart","highlight","sections"]
                            .iter().any(|k| v.get(*k).is_some())),
                None => has_extension(&source, "json"),
            };
            if is_brief {
                let mut brief = match serde_json::from_str::<Value>(&markdown) {
                    Ok(Value::Object(brief)) => brief,
                    Ok(_) => { eprintln!("A brief must be a JSON object."); return ExitCode::FAILURE; }
                    Err(e) => { eprintln!("Invalid brief JSON: {e}"); return ExitCode::FAILURE; }
                };
                if requested_title.is_some() { brief.insert("title".into(), json!(title)); }
                request["brief"] = Value::Object(brief);
            } else {
                request["markdown"] = markdown.into();
            }
            let created = rt.call("underleaf_document", &request);
            if created.is_error {
                return print_output(created);
            }
            let built = created.structured.unwrap_or_default();
            let temp_file = work.path().join(temp_name);
            if let Err(error) = std::fs::rename(&temp_file, &out_path) {
                let _ = std::fs::remove_file(&temp_file);
                eprintln!("Could not write {}: {error}", out_path.display());
                return ExitCode::FAILURE;
            }
            let rt = Runtime::new(&out_dir);
            let path = out_path.to_string_lossy();
            let snapshot = match rt.capture(&path) {
                Ok(snapshot) => snapshot,
                Err(error) => return print_output(crate::result::failure(&error)),
            };
            // Source-only diagnostics (e.g. refused YAML) cannot be reconstructed from the saved file.
            let mut diagnostics = built["diagnostics"].as_array().cloned().unwrap_or_default();
            let checked = rt.document_diagnostics(&path, &snapshot.document);
            for diagnostic in &checked {
                if !diagnostics.contains(diagnostic) { diagnostics.push(diagnostic.clone()); }
            }
            let mut summary = json!({
                "path": out_path.to_string_lossy(),
                "target": target(&path),
                "expectedRevision": { "fileDigest": snapshot.file_digest },
            });
            if let Some(layout) = built.get("layout") { summary["layout"] = layout.clone(); }
            if let Some(pdf_out) = pdf_output {
                crate::export_pdf::stop_on_ctrl_c();
                match crate::export_pdf::print_snapshot(&snapshot.document, &out_path, &pdf_out, &|line| eprintln!("{line}")) {
                    Ok(printed) => {
                        for problem in Runtime::combine_problems(checked, &printed.problems) {
                            if !diagnostics.contains(&problem) { diagnostics.push(problem); }
                        }
                        summary["pdf"] = json!({
                            "path": printed.output.to_string_lossy(),
                            "pageCount": printed.page_count,
                            "byteLength": printed.byte_length,
                        });
                    }
                    Err(error) => {
                        summary["diagnostics"] = json!(diagnostics);
                        summary["pdfError"] = json!(error.message);
                        println!("{summary}");
                        eprintln!("{}", error.message);
                        return ExitCode::FAILURE;
                    }
                }
            }
            let has_errors = diagnostics.iter().any(|d| d["severity"] == "error");
            summary["diagnostics"] = Value::Array(diagnostics);
            println!("{}", serde_json::to_string_pretty(&summary).unwrap_or_default());
            if has_errors { ExitCode::from(2) } else { ExitCode::SUCCESS }
        }
        Command::Optimize { file, target_pages, apply, .. } => {
            let rt = Runtime::new(args.root_for(file));
            let path = abs(&args, file);
            let mut req = json!({"action":"optimize_layout","target":target(&path),"dryRun":!apply});
            if let Some(n) = target_pages {
                req["targetPages"] = json!(n);
            }
            match rt.capture(&path) {
                Ok(snapshot) => req["expectedRevision"] = json!({"fileDigest":snapshot.file_digest}),
                Err(e) => return print_output(crate::result::failure(&e)),
            }
            print_output(rt.call("underleaf_apply", &req))
        }
        Command::Read { range, format, compact } => {
            let format = format.as_deref().unwrap_or(if *compact { "compact" } else { "json" });
            read(&args, range, Some(format), false)
        }
        Command::Layout { range, quality } => read(&args, range, None, *quality),
        Command::Preview { file, page, pages, review, contact_sheet, out } => {
            let contact_sheet = *review || *contact_sheet || !pages.is_empty();
            if let Some(out) = out && !has_extension(out, "png") {
                eprintln!("Preview output must end in .png.");
                return ExitCode::FAILURE;
            }
            let page = page.unwrap_or(1);
            let mut req = if contact_sheet {
                json!({ "action": "document_preview", "target": target(&abs(&args, file)), "contactSheet": true })
            } else {
                json!({ "action": "document_preview", "target": target(&abs(&args, file)), "page": page })
            };
            if *review {
                req["action"] = json!("document_layout");
                req["quality"] = json!(true);
            }
            if !pages.is_empty() {
                req["pages"] = json!(pages);
            }
            let doc_path = args.root.join(file);
            let default_name = if contact_sheet {
                format!("{}-preview.png", doc_path.file_stem().and_then(|s| s.to_str()).unwrap_or("document"))
            } else {
                format!("{}-page-{page}.png", doc_path.file_stem().and_then(|s| s.to_str()).unwrap_or("document"))
            };
            let out_path = out.as_ref().map(|p| args.root.join(p)).unwrap_or_else(|| doc_path.with_file_name(default_name));
            let Some(out_path) = checked_path(&args, out_path, true) else { return ExitCode::FAILURE };
            let output = Runtime::new(args.root_for(file)).call("underleaf_read", &req);
            if output.is_error {
                return print_output(output);
            }
            let data = output.structured.unwrap_or_default();
            let Some(png_b64) = data["png"].as_str() else {
                if *review && data["reviewPages"] == json!([]) {
                    println!("No pages flagged. No image written.");
                    return ExitCode::SUCCESS;
                }
                eprintln!("No preview image was returned.");
                return ExitCode::FAILURE;
            };
            use base64::Engine;
            let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(png_b64) else {
                eprintln!("Could not decode preview PNG.");
                return ExitCode::FAILURE;
            };
            if let Err(error) = underleaf_store::io::write_atomic(&out_path, &bytes, &underleaf_store::io::WriteOptions { overwrite: true, ..Default::default() }) {
                eprintln!("Could not write {}: {error}", out_path.display());
                return ExitCode::FAILURE;
            }
            println!("Wrote {} ({} pages)", out_path.display(), data["pageCount"].as_u64().unwrap_or(0));
            ExitCode::SUCCESS
        }
        Command::Skill { action, .. } if action == "show" => {
            print!("{}", crate::skill::SKILL_MD);
            ExitCode::SUCCESS
        }
        Command::Skill { agent, .. } => {
            let Some(home) = dirs::home_dir() else {
                eprintln!("Could not determine home directory.");
                return ExitCode::FAILURE;
            };
            match crate::skill::install(agent, &home) {
                Ok(written) if written.is_empty() => {
                    println!("No supported agent config folders (~/.config/opencode, ~/.claude, ~/.codex) were found. Pass --agent all, opencode, claude, or codex.");
                    ExitCode::SUCCESS
                }
                Ok(written) => {
                    for (target, path) in written {
                        println!("Installed {} skill at {}", target.name(), path.display());
                    }
                    ExitCode::SUCCESS
                }
                Err(error) => {
                    eprintln!("{error}");
                    ExitCode::FAILURE
                }
            }
        }
        Command::Export { file, out } => {
            let Some(document) = checked_path(&args, args.root.join(file), false) else { return ExitCode::FAILURE };
            let output = match out {
                Some(out) => args.root.join(out),
                _ => crate::export_pdf::default_output(&document),
            };
            // A folder that is not there is made, and said so: a typo in --out should not go unseen.
            let Some(output) = checked_path(&args, output, true) else { return ExitCode::FAILURE };
            let new_folder = output.parent().filter(|folder| !folder.as_os_str().is_empty() && !folder.exists()).map(std::path::Path::to_path_buf);
            crate::export_pdf::stop_on_ctrl_c();
            match crate::export_pdf::print(&document, &output, &|line| eprintln!("{line}")) {
                Ok(printed) => {
                    let pages = if printed.page_count == 1 { "1 page".to_string() } else { format!("{} pages", printed.page_count) };
                    let made = new_folder.map(|folder| format!("; made the folder {}", folder.display())).unwrap_or_default();
                    println!("Wrote {} ({pages}{made})", printed.output.display());
                    // The same errors document_check reports: what prints wrongly in this PDF.
                    let problems = &printed.problems;
                    if !problems.is_empty() {
                        eprintln!("{} wrongly (underleaf check {file} lists them):", if problems.len() == 1 { "1 problem prints".to_string() } else { format!("{} problems print", problems.len()) });
                        for problem in problems.iter().take(10) {
                            eprintln!("  {}", problem["message"].as_str().unwrap_or(""));
                        }
                    }
                    ExitCode::SUCCESS
                }
                Err(error) => {
                    eprintln!("{}", error.message);
                    // Stopped by Ctrl+C: the shell's usual status for an interrupt (128 + SIGINT).
                    if error.message.contains("Ctrl+C") { ExitCode::from(130) } else { ExitCode::FAILURE }
                }
            }
        }
        Command::Open { files, port, browser, continuous } => {
            // Several documents share one server, one key and one port.
            let mut opened = vec![];
            for file in files {
                let Some(path) = checked_path(&args, args.root.join(file), false) else { return ExitCode::FAILURE };
                match crate::editor_server::open(&path, *port) {
                    Ok(document) => opened.push((file, document.url)),
                    Err(error) => {
                        eprintln!("{file}: {error}");
                        return ExitCode::FAILURE;
                    }
                }
            }
            // `--continuous`: one long page with no page breaks, like a web page (the editor's view setting, for this tab).
            if *continuous {
                for (_, url) in opened.iter_mut() {
                    url.push_str("&view=continuous");
                }
            }
            for (_, url) in &opened {
                println!("{url}");
            }
            let names: Vec<&str> = opened.iter().map(|(file, _)| file.as_str()).collect();
            let (what, at) = if names.len() == 1 { (names[0].to_string(), "the address above") } else { (names.join(", "), "the addresses above") };
            eprintln!("Editing {what} at {at}, in any browser. Edits are saved to the file, and changes made to it (by you, an agent or git) show there. Ctrl+C stops.");
            if *browser {
                for (_, url) in &opened {
                    open_in_browser(url);
                }
            }
            // Until Ctrl+C, or until another Underleaf takes the address over (it then serves these documents).
            while crate::editor_server::serving() {
                std::thread::park_timeout(std::time::Duration::from_secs(1));
            }
            eprintln!("Another Underleaf process took over this address and serves these documents now; the page carries on there.");
            ExitCode::SUCCESS
        }
        Command::Login => {
            let signed = underleaf_engine::share::sign_in(&|url| {
                eprintln!("Opening Google sign-in in your browser. If it does not open, go to:\n  {url}");
                open_in_browser(url);
            });
            match signed {
                Ok(status) => {
                    println!("Signed in as {}.", status["email"].as_str().unwrap_or("?"));
                    ExitCode::SUCCESS
                }
                Err(error) => {
                    eprintln!("{error}");
                    ExitCode::FAILURE
                }
            }
        }
        Command::Logout => match underleaf_engine::share::sign_out() {
            Ok(_) => {
                println!("Signed out.");
                ExitCode::SUCCESS
            }
            Err(error) => {
                eprintln!("{error}");
                ExitCode::FAILURE
            }
        },
        Command::Whoami => {
            let status = underleaf_engine::share::status();
            match status["email"].as_str() {
                Some(email) => println!("{email}"),
                None => println!("Not signed in. Run `underleaf login` to share documents."),
            }
            ExitCode::SUCCESS
        }
        Command::Share { file, off: unshare } => {
            let output = Runtime::new(args.root_for(file)).call("underleaf_document", &json!({
                "action": "share", "enabled": !unshare,
                "target": target(&abs(&args, file)),
            }));
            let result = output.structured.unwrap_or_default();
            if output.is_error {
                eprintln!("{}", result["error"]["message"].as_str().unwrap_or(&output.text));
                return ExitCode::FAILURE;
            }
            if *unshare {
                println!("{}", if result["removed"].is_string() { "The link is off." } else { "This document has no link." });
            } else if let Some(url) = result["shareUrl"].as_str() {
                println!("{url}");
                eprintln!("{}", if result["updated"] == true { "Updated the link: it shows the document as it is now." } else { "Anyone with this link can read the document. Run this again to update it, or add --off to turn it off." });
            } else {
                eprintln!("The share service did not return a link. Run the command again.");
                return ExitCode::FAILURE;
            }
            ExitCode::SUCCESS
        }
        Command::Version => {
            println!("underleaf {}", crate::VERSION);
            ExitCode::SUCCESS
        }
        Command::Help => {
            println!("{USAGE}");
            ExitCode::SUCCESS
        }
    }
}

/// Whether this program was started under the server's name (`underleaf-mcp`, `underleaf-mcp.exe`).
fn called_as_server() -> bool {
    std::env::args_os().next().map(std::path::PathBuf::from).and_then(|p| p.file_stem().map(|s| s.to_string_lossy().to_lowercase())).is_some_and(|s| s == "underleaf-mcp")
}

/// The one entry point of both binaries.
pub fn main() -> ExitCode {
    let first = std::env::args().nth(1);
    match first.as_deref() {
        Some("engine") => {
            underleaf_engine::run();
            ExitCode::SUCCESS
        }
        // Started by an MCP server that ended while a page was open on its editor (editor_lasting.rs).
        Some("editor-linger") => match std::env::args().skip(2).collect::<Vec<_>>().as_slice() {
            [flag, port] if flag == "--port" => port.parse::<u16>().map(crate::editor_server::linger).unwrap_or(ExitCode::FAILURE),
            _ => ExitCode::FAILURE,
        },
        // `underleaf export` asks this of the engine beside an installed app: one that answers can print headless.
        Some("--version") if called_as_server() => {
            println!("underleaf-mcp {}", crate::VERSION);
            ExitCode::SUCCESS
        }
        // Even a mistyped command goes to the CLI; the server takes only options.
        Some(word) if !word.starts_with('-') => command_line(),
        _ if called_as_server() => mcp_server(),
        _ => command_line(),
    }
}

/// `underleaf-mcp [--root <folder>] [--commands ask|turbo ...] [--sources <folder>]... [--document <file>]`.
fn mcp_server() -> ExitCode {
    let mut args = std::env::args().skip(1);
    let mut root = std::env::current_dir().unwrap_or_else(|_| ".".into());
    let (mut mode, mut approval, mut session, mut key) = (None, None, String::new(), None);
    let mut sources = crate::sources::SourcesConfig::default();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--root" => {
                if let Some(value) = args.next() {
                    root = value.into();
                }
            }
            "--commands" => mode = args.next().and_then(|m| crate::run_command::Mode::parse(&m)),
            "--approval" => approval = args.next(),
            // The app's secret for this run, in a file only this user can read (not in the arguments, which `ps` shows).
            "--approval-key" => key = args.next().and_then(|file| std::fs::read_to_string(file).ok()).map(|k| k.trim().to_string()),
            "--session" => session = args.next().unwrap_or_default(),
            "--sources" => sources.folders.extend(args.next().map(std::path::PathBuf::from)),
            "--document" => sources.document = args.next().map(std::path::PathBuf::from),
            "--help" | "-h" => {
                eprintln!("underleaf-mcp [--root <folder>] [--commands ask|turbo --approval <host:port> --approval-key <file> --session <name>] [--sources <folder>]... [--document <file>]\nServes Underleaf over MCP on stdin and stdout. The same program is the `underleaf` command line: underleaf-mcp help.");
                return ExitCode::SUCCESS;
            }
            // Agents' settings written for other versions may pass more; serve anyway, but say so.
            other => eprintln!("underleaf-mcp: ignoring unknown option {other}"),
        }
    }
    serve(root, mode.map(|mode| crate::run_command::CommandConfig { mode, approval, session, key }), sources)
}

/// Serves MCP on stdin and stdout until the client goes away.
fn serve(root: std::path::PathBuf, commands: Option<crate::run_command::CommandConfig>, sources: crate::sources::SourcesConfig) -> ExitCode {
    crate::export_pdf::WARM_ENABLED.store(true, std::sync::atomic::Ordering::Relaxed);
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("the async runtime starts");
    let result = runtime.block_on(crate::serve_stdio_full(root, commands, sources));
    // The stdin reader may still be blocked: let it go rather than wait for it.
    runtime.shutdown_background();
    crate::export_pdf::stop_warm_printer();
    // The client went away (or stopped this server): a page open on its editor keeps its address and saves.
    crate::editor_server::hand_to_linger();
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("Underleaf MCP server stopped: {error}");
            ExitCode::FAILURE
        }
    }
}

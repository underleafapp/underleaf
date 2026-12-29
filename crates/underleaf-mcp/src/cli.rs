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

const USAGE: &str = r#"underleaf mcp serve [--root <folder>]
underleaf tool <name> [<json>|-]
underleaf read <file> [--format markdown|json|compact] [--offset <n>] [--limit <n>]
underleaf check <file>   (exits 2 when the document has errors)
underleaf build <file.md|brief.json|-> [--format markdown|json] [--out <file.underleaf>] [--title <title>] [--pdf [<file.pdf>]]   (stdin detects JSON briefs or Markdown and requires --out; exits 2 on document errors)
  For a designed one-page PDF use brief.json (plain text, omit unused fields): {"title":"Add a Saturday workshop","intent":"proposal","pages":1,"audience":"Library board","decision":"Fund a weekend class.","summary":"Both classes filled.","metrics":[{"value":"42","label":"Waitlisted readers"}],"comparison":{"title":"Enrollment","headers":["Class","Seats"],"rows":[["Art","24"],["Music","30"]]},"chart":{"title":"Waitlist by class","labels":["Art","Music"],"values":[26,16]},"highlight":"Art has the longer waitlist.","sections":[{"heading":"Next step","text":"Confirm room availability."}]}
  Intents: decision-memo, proposal, report, technical, lesson. pages requests measured layout trials; check layout.targetMet and layout.issues.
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
    words: Vec<String>,
    flags: Vec<(String, Option<String>)>,
}

impl Args {
    fn parse() -> Args {
        let mut root = std::env::current_dir().unwrap_or_else(|_| ".".into());
        let (mut words, mut flags) = (vec![], vec![]);
        let mut root_given = false;
        let mut it = std::env::args().skip(1).peekable();
        while let Some(arg) = it.next() {
            match arg.as_str() {
                "--root" => match it.next_if(|v| !v.starts_with("--")) {
                    Some(v) => {
                        root = std::path::absolute(&v).unwrap_or_else(|_| v.into());
                        root_given = true;
                    }
                    None => flags.push(("--root".into(), None)),
                },
                "--out" | "--format" | "--port" | "--page" | "--pages" | "--offset" | "--limit" | "--agent" | "--title" | "--target-pages" =>
                    flags.push((arg.clone(), it.next_if(|v| !v.starts_with("--")))),
                "--pdf" => {
                    let val = it.peek().filter(|next| !next.starts_with("--")).cloned();
                    if val.is_some() {
                        it.next();
                    }
                    flags.push((arg.clone(), val));
                }
                a if a.starts_with("--") => flags.push((arg.clone(), None)),
                _ => words.push(arg),
            }
        }
        Args { root, root_given, words, flags }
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

    fn flag(&self, name: &str) -> Option<&Option<String>> {
        self.flags.iter().find(|(n, _)| n == name).map(|(_, v)| v)
    }
}

fn print_output(output: crate::result::ToolOutput) -> ExitCode {
    let text = output.structured.as_ref().map(|v| serde_json::to_string_pretty(v).unwrap_or_default()).unwrap_or(output.text);
    // A closed pipe (`underleaf read a.underleaf | head`) is not an error worth a panic.
    let _ = writeln!(std::io::stdout().lock(), "{text}");
    if output.is_error { ExitCode::FAILURE } else { ExitCode::SUCCESS }
}

/// What a person meant by a command that does not exist: the closest one, two typos away at most.
fn closest_command(word: &str) -> Option<&'static str> {
    let word = word.to_lowercase();
    COMMANDS
        .iter()
        .map(|command| (strsim::osa_distance(&word, command), *command))
        .filter(|(distance, command)| *distance <= 2 && *distance < command.len() - 1)
        .min()
        .map(|(_, command)| command)
}

/// The usage line of one command, for a command typed without what it needs or with too much.
fn usage_of(command: &str) -> Option<&'static str> {
    match command {
        "version" => Some("underleaf version"),
        "help" => Some("underleaf help"),
        "logout" | "whoami" => USAGE.lines().find(|line| line.contains(command)),
        _ => USAGE.lines().find(|line| line.split(' ').nth(1) == Some(command)),
    }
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

/// The options the commands read; anything else is a typo the person should hear about.
const KNOWN_FLAGS: &[&str] = &["--out", "--format", "--port", "--compact", "--browser", "--version", "--help", "--root", "--off", "--continuous", "--pdf", "--page", "--contact-sheet", "--agent", "--title", "--pages", "--offset", "--limit", "--quality", "--target-pages", "--apply", "--dry-run", "--review"];

fn has_extension(path: &std::path::Path, extension: &str) -> bool {
    path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case(extension))
}

fn command_line() -> ExitCode {
    let args = Args::parse();
    if args.flag("--help").is_some() || args.words.iter().any(|w| w == "-h") {
        println!("{USAGE}");
        return ExitCode::SUCCESS;
    }
    if let Some((unknown, _)) = args.flags.iter().find(|(name, _)| !KNOWN_FLAGS.contains(&name.as_str())) {
        eprintln!("Unknown option {unknown}.\n\n{USAGE}");
        return ExitCode::FAILURE;
    }
    if let Some((name, None)) = args.flags.iter().find(|(name, value)| matches!(name.as_str(), "--root" | "--out" | "--port" | "--format" | "--page" | "--pages" | "--offset" | "--limit" | "--agent" | "--title" | "--target-pages") && value.is_none()) {
        eprintln!("{name} needs a value.\n\n{USAGE}");
        return ExitCode::FAILURE;
    }
    let words: Vec<&str> = args.words.iter().map(String::as_str).collect();
    let allowed: &[&str] = match words.first().copied() {
        Some("build") => &["--out", "--pdf", "--title", "--format"],
        Some("layout") => &["--offset", "--limit", "--quality"],
        Some("optimize") => &["--target-pages", "--apply", "--dry-run"],
        Some("preview") => &["--page", "--pages", "--contact-sheet", "--out", "--review"],
        Some("read") => &["--format", "--compact", "--offset", "--limit"],
        Some("check") => &[],
        Some("export") => &["--out"],
        _ => KNOWN_FLAGS,
    };
    if let Some((flag, _)) = args.flags.iter().find(|(flag, _)| !allowed.contains(&flag.as_str())) {
        eprintln!("{flag} is not an option for {}.\n{}", words[0], usage_of(words[0]).unwrap_or(USAGE));
        return ExitCode::FAILURE;
    }
    let target = |file: &str| json!({ "kind": "local", "path": file });
    match words.as_slice() {
        ["mcp", "serve"] | ["mcp"] => {
            serve(args.root, None, Default::default())
        }
        ["tool", _, _, extra, ..] => {
            eprintln!("underleaf tool takes a tool name and one JSON input; {extra} is one argument too many (quote the JSON).\n\n{USAGE}");
            ExitCode::FAILURE
        }
        ["read" | "check" | "export" | "share" | "build" | "layout" | "preview" | "optimize", _, extra, ..] => {
            eprintln!("{} takes one document; {extra} is one argument too many.\n\n{USAGE}", words[0]);
            ExitCode::FAILURE
        }
        ["tool", name, rest @ ..] => {
            let mut raw = rest.first().map(|s| s.to_string()).unwrap_or_else(|| "{}".into());
            if raw == "-" {
                raw.clear();
                let _ = std::io::stdin().read_to_string(&mut raw);
            }
            match serde_json::from_str::<Value>(&raw) {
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
        ["check", file] => {
            let runtime = Runtime::new(args.root_for(file));
            let output = runtime.call("underleaf_read", &json!({ "action": "document_check", "target": target(&abs(&args, file)) }));
            // A script or CI step gates on the exit status: 2 when the document has errors (what prints wrongly).
            let errors = output.structured.as_ref().and_then(|v| v["diagnostics"].as_array()).is_some_and(|d| d.iter().any(|d| d["severity"] == "error"));
            let printed = print_output(output);
            if errors { ExitCode::from(2) } else { printed }
        }
        ["build", file] => {
            let source = args.root.join(file);
            let out_path = match args.flag("--out") {
                Some(Some(out)) => args.root.join(out),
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
            let pdf_output = if let Some(pdf) = args.flag("--pdf") {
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
            let title = args.flag("--title").and_then(Option::as_deref).unwrap_or(stem);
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
            let is_brief = match args.flag("--format").and_then(Option::as_deref) {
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
                if args.flag("--title").is_some() { brief.insert("title".into(), json!(title)); }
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
        ["optimize", file] => {
            let apply = args.flag("--apply").is_some();
            if apply && args.flag("--dry-run").is_some() {
                eprintln!("Choose either --dry-run or --apply.");
                return ExitCode::FAILURE;
            }
            let rt = Runtime::new(args.root_for(file));
            let path = abs(&args, file);
            let mut req = json!({"action":"optimize_layout","target":target(&path),"dryRun":!apply});
            if let Some(Some(raw)) = args.flag("--target-pages") {
                let Ok(n) = raw.parse::<u64>() else {
                    eprintln!("--target-pages takes a positive integer.");
                    return ExitCode::FAILURE;
                };
                req["targetPages"] = json!(n);
            }
            match rt.capture(&path) {
                Ok(snapshot) => req["expectedRevision"] = json!({"fileDigest":snapshot.file_digest}),
                Err(e) => return print_output(crate::result::failure(&e)),
            }
            print_output(rt.call("underleaf_apply", &req))
        }
        [command @ ("read" | "layout"), file] => {
            let mut req = json!({ "action": format!("document_{command}"), "target": target(&abs(&args, file)) });
            if args.flag("--quality").is_some() { req["quality"] = json!(true); }
            if *command == "read" {
                req["format"] = args.flag("--format").and_then(Option::as_deref).unwrap_or(if args.flag("--compact").is_some() { "compact" } else { "json" }).into();
            }
            for key in ["offset", "limit"] {
                if let Some(Some(raw)) = args.flag(&format!("--{key}")) {
                    let Ok(n) = raw.parse::<u64>() else {
                        eprintln!("--{key} takes a non-negative integer.");
                        return ExitCode::FAILURE;
                    };
                    req[key] = json!(n);
                }
            }
            let output = Runtime::new(args.root_for(file)).call("underleaf_read", &req);
            print_output(output)
        }
        ["preview", file] => {
            let review = args.flag("--review").is_some();
            if review && args.flag("--pages").is_some() {
                eprintln!("Choose --review for automatic selection or --pages for specific pages.");
                return ExitCode::FAILURE;
            }
            let contact_sheet = review || args.flag("--contact-sheet").is_some() || args.flag("--pages").is_some();
            if contact_sheet && args.flag("--page").is_some() {
                eprintln!("Use --page for a single image or --pages 1,3,5 for a contact sheet.");
                return ExitCode::FAILURE;
            }
            if let Some(Some(out)) = args.flag("--out") && !has_extension(std::path::Path::new(out), "png") {
                eprintln!("Preview output must end in .png.");
                return ExitCode::FAILURE;
            }
            let page = match args.flag("--page") {
                Some(Some(raw)) => match raw.parse::<u64>().ok().filter(|n| *n >= 1) {
                    Some(n) => n,
                    None => {
                        eprintln!("--page takes a positive page number, like 1.");
                        return ExitCode::FAILURE;
                    }
                },
                _ => 1,
            };
            let mut req = if contact_sheet {
                json!({ "action": "document_preview", "target": target(&abs(&args, file)), "contactSheet": true })
            } else {
                json!({ "action": "document_preview", "target": target(&abs(&args, file)), "page": page })
            };
            if review {
                req["action"] = json!("document_layout");
                req["quality"] = json!(true);
            }
            if let Some(Some(raw)) = args.flag("--pages") {
                let Ok(pages) = raw.split(',').map(|s| s.trim().parse::<u64>()).collect::<Result<Vec<_>, _>>() else {
                    eprintln!("--pages takes comma-separated page numbers, e.g. --pages 1,3,5.");
                    return ExitCode::FAILURE;
                };
                req["pages"] = json!(pages);
            }
            let doc_path = args.root.join(file);
            let default_name = if contact_sheet {
                format!("{}-preview.png", doc_path.file_stem().and_then(|s| s.to_str()).unwrap_or("document"))
            } else {
                format!("{}-page-{page}.png", doc_path.file_stem().and_then(|s| s.to_str()).unwrap_or("document"))
            };
            let out_path = args.flag("--out").and_then(Option::as_deref).map(|p| args.root.join(p)).unwrap_or_else(|| doc_path.with_file_name(default_name));
            let Some(out_path) = checked_path(&args, out_path, true) else { return ExitCode::FAILURE };
            let output = Runtime::new(args.root_for(file)).call("underleaf_read", &req);
            if output.is_error {
                return print_output(output);
            }
            let data = output.structured.unwrap_or_default();
            let Some(png_b64) = data["png"].as_str() else {
                if review && data["reviewPages"] == json!([]) {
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
        ["skill"] | ["skill", "install"] => {
            let Some(home) = dirs::home_dir() else {
                eprintln!("Could not determine home directory.");
                return ExitCode::FAILURE;
            };
            let spec = args.flag("--agent").and_then(Option::as_deref).unwrap_or("auto");
            match crate::skill::install(spec, &home) {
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
        ["skill", "show"] => {
            print!("{}", crate::skill::SKILL_MD);
            ExitCode::SUCCESS
        }
        ["export", file] => {
            let Some(document) = checked_path(&args, args.root.join(file), false) else { return ExitCode::FAILURE };
            let output = match args.flag("--out") {
                Some(Some(out)) => args.root.join(out),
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
        ["open", files @ ..] if !files.is_empty() => {
            let port = match args.flag("--port") {
                Some(Some(port)) => match port.parse::<u16>() {
                    Ok(port) => port,
                    Err(_) => {
                        eprintln!("--port takes a number, like 4729.");
                        return ExitCode::FAILURE;
                    }
                },
                _ => 0,
            };
            // Several documents share one server, one key and one port.
            let mut opened = vec![];
            for file in files {
                let Some(path) = checked_path(&args, args.root.join(file), false) else { return ExitCode::FAILURE };
                match crate::editor_server::open(&path, port) {
                    Ok(document) => opened.push((file, document.url)),
                    Err(error) => {
                        eprintln!("{file}: {error}");
                        return ExitCode::FAILURE;
                    }
                }
            }
            // `--continuous`: one long page with no page breaks, like a web page (the editor's view setting, for this tab).
            if args.flag("--continuous").is_some() {
                for (_, url) in opened.iter_mut() {
                    url.push_str("&view=continuous");
                }
            }
            for (_, url) in &opened {
                println!("{url}");
            }
            let names: Vec<&str> = opened.iter().map(|(file, _)| **file).collect();
            let (what, at) = if names.len() == 1 { (names[0].to_string(), "the address above") } else { (names.join(", "), "the addresses above") };
            eprintln!("Editing {what} at {at}, in any browser. Edits are saved to the file, and changes made to it (by you, an agent or git) show there. Ctrl+C stops.");
            if args.flag("--browser").is_some() {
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
        ["login"] => {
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
        ["logout"] => match underleaf_engine::share::sign_out() {
            Ok(_) => {
                println!("Signed out.");
                ExitCode::SUCCESS
            }
            Err(error) => {
                eprintln!("{error}");
                ExitCode::FAILURE
            }
        },
        ["whoami"] => {
            let status = underleaf_engine::share::status();
            match status["email"].as_str() {
                Some(email) => println!("{email}"),
                None => println!("Not signed in. Run `underleaf login` to share documents."),
            }
            ExitCode::SUCCESS
        }
        ["share", file] => {
            let unshare = args.flag("--off").is_some();
            let output = Runtime::new(args.root_for(file)).call("underleaf_document", &json!({
                "action": "share", "enabled": !unshare,
                "target": target(&abs(&args, file)),
            }));
            let result = output.structured.unwrap_or_default();
            if output.is_error {
                eprintln!("{}", result["error"]["message"].as_str().unwrap_or(&output.text));
                return ExitCode::FAILURE;
            }
            if unshare {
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
        ["version"] => {
            println!("underleaf {}", crate::VERSION);
            ExitCode::SUCCESS
        }
        [] if args.flag("--version").is_some() => {
            println!("underleaf {}", crate::VERSION);
            ExitCode::SUCCESS
        }
        _ => {
            if words == ["help"] {
                println!("{USAGE}");
                return ExitCode::SUCCESS;
            }
            match words.first() {
                None => eprintln!("{USAGE}"),
                Some(word) => match usage_of(word).filter(|_| COMMANDS.contains(word)) {
                    Some(usage) => eprintln!("Use it like this:\n  {usage}"),
                    None => {
                        let meant = closest_command(word).map(|command| format!(" Did you mean {command}?")).unwrap_or_default();
                        eprintln!("There is no command \"{word}\".{meant}\nRun underleaf help to see them all.");
                    }
                },
            }
            ExitCode::FAILURE
        }
    }
}

/// The commands the command line answers; anything else, as `underleaf-mcp`, is the MCP server's flags.
const COMMANDS: [&str; 17] = ["mcp", "tool", "read", "check", "build", "layout", "preview", "optimize", "export", "open", "skill", "version", "help", "login", "logout", "whoami", "share"];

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
        Some(word) if COMMANDS.contains(&word) => command_line(),
        // A mistyped command, not a server to start and wait on (the server takes only options).
        Some(word) if called_as_server() && !word.starts_with('-') => command_line(),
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

#[cfg(test)]
mod tests {
    use super::{closest_command, usage_of, COMMANDS};

    #[test]
    fn a_mistyped_command_finds_the_one_meant() {
        for (typed, meant) in [("chekc", "check"), ("exprot", "export"), ("raed", "read"), ("Open", "open"), ("logn", "login")] {
            assert_eq!(closest_command(typed), Some(meant), "{typed}");
        }
        assert_eq!(closest_command("frobnicate"), None);
        assert_eq!(closest_command("x"), None);
    }

    #[test]
    fn a_command_without_its_file_shows_its_own_line() {
        for command in COMMANDS {
            assert!(usage_of(command).unwrap().contains(command), "{command}");
        }
    }
}

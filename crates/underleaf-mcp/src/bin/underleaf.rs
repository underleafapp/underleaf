//! `underleaf`: the command line over the same tools the MCP server offers.
//!
//!   underleaf mcp serve [--root <folder>]      serve MCP on stdin and stdout
//!   underleaf tool <name> [<json>]             call one tool (the input is JSON, or `-` for stdin)
//!   underleaf read <file> [--compact]          the document's blocks
//!   underleaf check <file>                     compile-free diagnostics
//!
//! Paths are relative to `--root` (default: the current folder). The exit status is 1 when a tool fails.

use std::io::Read;
use std::process::ExitCode;

use serde_json::{json, Value};
use underleaf_mcp::runtime::Runtime;

const USAGE: &str = "underleaf mcp serve [--root <folder>]\nunderleaf tool <name> [<json>|-]\nunderleaf read <file> [--compact]\nunderleaf check <file>\n\nGlobal: --root <folder> (default: the current folder). Tool names and inputs: underleaf tool underleaf_read '{\"action\":\"capabilities\"}'.";

struct Args {
    root: std::path::PathBuf,
    words: Vec<String>,
    flags: Vec<(String, Option<String>)>,
}

impl Args {
    fn parse() -> Args {
        let mut root = std::env::current_dir().unwrap_or_else(|_| ".".into());
        let (mut words, mut flags) = (vec![], vec![]);
        let mut it = std::env::args().skip(1).peekable();
        while let Some(arg) = it.next() {
            match arg.as_str() {
                "--root" => {
                    if let Some(v) = it.next() {
                        root = v.into();
                    }
                }
                "--against" | "--out" | "--format" => flags.push((arg.clone(), it.next())),
                a if a.starts_with("--") => flags.push((arg.clone(), None)),
                _ => words.push(arg),
            }
        }
        Args { root, words, flags }
    }

    fn flag(&self, name: &str) -> Option<&Option<String>> {
        self.flags.iter().find(|(n, _)| n == name).map(|(_, v)| v)
    }
}

fn run(runtime: &Runtime, tool: &str, input: Value) -> ExitCode {
    let output = runtime.call(tool, &input);
    println!("{}", output.structured.as_ref().map(|v| serde_json::to_string_pretty(v).unwrap_or_default()).unwrap_or(output.text));
    if output.is_error { ExitCode::FAILURE } else { ExitCode::SUCCESS }
}

fn main() -> ExitCode {
    let args = Args::parse();
    let words: Vec<&str> = args.words.iter().map(String::as_str).collect();
    let target = |file: &str| json!({ "kind": "local", "path": file });
    match words.as_slice() {
        ["mcp", "serve"] | ["mcp"] => {
            let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("the async runtime starts");
            match runtime.block_on(underleaf_mcp::serve_stdio(args.root)) {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("Underleaf MCP server stopped: {error}");
                    ExitCode::FAILURE
                }
            }
        }
        ["tool", name, rest @ ..] => {
            let mut raw = rest.first().map(|s| s.to_string()).unwrap_or_else(|| "{}".into());
            if raw == "-" {
                raw.clear();
                let _ = std::io::stdin().read_to_string(&mut raw);
            }
            match serde_json::from_str::<Value>(&raw) {
                Ok(input) => run(&Runtime::new(args.root), name, input),
                Err(error) => {
                    eprintln!("The input is not valid JSON: {error}");
                    ExitCode::FAILURE
                }
            }
        }
        ["read", file] => {
            let compact = args.flag("--compact").is_some();
            run(&Runtime::new(args.root), "underleaf_read", json!({ "action": "document_read", "target": target(file), "format": if compact { "compact" } else { "json" } }))
        }
        ["check", file] => run(&Runtime::new(args.root.clone()), "underleaf_read", json!({ "action": "document_check", "target": target(file) })),
        ["version"] | ["--version"] => {
            println!("underleaf {}", option_env!("UNDERLEAF_VERSION").unwrap_or(env!("CARGO_PKG_VERSION")));
            ExitCode::SUCCESS
        }
        _ => {
            eprintln!("{USAGE}");
            if words.is_empty() && (args.flag("--help").is_some() || args.flag("-h").is_some()) { ExitCode::SUCCESS } else { ExitCode::FAILURE }
        }
    }
}

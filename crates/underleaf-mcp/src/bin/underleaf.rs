//! `underleaf`: the command line over the same tools the MCP server offers.
//!
//!   underleaf mcp serve [--root <folder>]      serve MCP on stdin and stdout
//!   underleaf tool <name> [<json>]             call one tool (the input is JSON, or `-` for stdin)
//!   underleaf read <file> [--compact]          the document's blocks
//!   underleaf check <file> [--against <spec>] [--no-render]
//!   underleaf render <file> --out <path> [--format pdf|png]
//!   underleaf telemetry [status|on|off]        show or change anonymous usage analytics
//!
//! Paths are relative to `--root` (default: the current folder). The exit status is 1 when a tool fails.

use std::io::Read;
use std::path::Path;
use std::process::ExitCode;

use serde_json::{json, Value};
use underleaf_mcp::runtime::Runtime;

const USAGE: &str = "underleaf mcp serve [--root <folder>]\nunderleaf tool <name> [<json>|-]\nunderleaf read <file> [--compact]\nunderleaf check <file> [--against <spec>] [--no-render]\nunderleaf render <file> --out <path> [--format pdf|png]\nunderleaf telemetry [status|on|off]\n\nGlobal: --root <folder> (default: the current folder). Tool names and inputs: underleaf tool underleaf_read '{\"action\":\"capabilities\"}'.";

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
        ["check", file] => {
            let runtime = Runtime::new(args.root.clone());
            match args.flag("--against") {
                Some(Some(spec)) => {
                    let spec: Value = if spec.trim_start().starts_with('{') {
                        serde_json::from_str(spec).unwrap_or(Value::String(spec.clone()))
                    } else if spec.ends_with(".json") {
                        std::fs::read_to_string(args.root.join(spec)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::String(spec.clone()))
                    } else {
                        Value::String(spec.clone())
                    };
                    run(&runtime, "underleaf_read", json!({ "action": "document_check_against", "target": target(file), "spec": spec, "measure": args.flag("--no-render").is_none() }))
                }
                _ => run(&runtime, "underleaf_read", json!({ "action": "document_check", "target": target(file) })),
            }
        }
        ["render", file] => {
            let Some(Some(out)) = args.flag("--out") else {
                eprintln!("render needs --out <path>");
                return ExitCode::FAILURE;
            };
            let format = match args.flag("--format") {
                Some(Some(f)) => f.clone(),
                _ => if out.ends_with(".png") { "png".into() } else { "pdf".into() },
            };
            run(&Runtime::new(args.root.clone()), "underleaf_render", json!({ "target": target(file), "format": format, "out": out }))
        }
        ["telemetry"] | ["telemetry", "status"] => run_telemetry(None, &underleaf_editor::telemetry::config_dir(), &|k| std::env::var(k).ok()),
        ["telemetry", "on"] => run_telemetry(Some(true), &underleaf_editor::telemetry::config_dir(), &|k| std::env::var(k).ok()),
        ["telemetry", "off"] => run_telemetry(Some(false), &underleaf_editor::telemetry::config_dir(), &|k| std::env::var(k).ok()),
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

fn telemetry_output(enable: Option<bool>, dir: &Path, env: &dyn Fn(&str) -> Option<String>) -> Result<Value, String> {
    let status = match enable {
        Some(value) => underleaf_editor::telemetry::set_enabled(dir, value, env).map_err(|e| e.to_string())?,
        None => underleaf_editor::telemetry::status(dir, env),
    };
    Ok(json!({ "enabled": status.enabled, "locked": status.locked }))
}

fn run_telemetry(enable: Option<bool>, dir: &Path, env: &dyn Fn(&str) -> Option<String>) -> ExitCode {
    match telemetry_output(enable, dir, env) {
        Ok(value) => {
            println!("{}", serde_json::to_string_pretty(&value).unwrap_or_default());
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("Could not update telemetry setting: {error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn none(_: &str) -> Option<String> {
        None
    }

    #[test]
    fn telemetry_command_reads_and_updates_setting() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(telemetry_output(None, dir.path(), &none).unwrap(), json!({ "enabled": true, "locked": false }));
        assert_eq!(telemetry_output(Some(false), dir.path(), &none).unwrap(), json!({ "enabled": false, "locked": false }));
        assert_eq!(telemetry_output(None, dir.path(), &none).unwrap(), json!({ "enabled": false, "locked": false }));
        assert_eq!(
            telemetry_output(Some(true), dir.path(), &|k| (k == "DO_NOT_TRACK").then(|| "1".to_string())).unwrap(),
            json!({ "enabled": false, "locked": true })
        );
    }
}

//! Registers Underleaf's headless MCP server with Claude or Codex so they can read and edit documents
//! with the app closed (`packages/cli/src/commands/connect.ts`): `claude mcp add --scope user underleaf`
//! and `codex mcp add underleaf`, plus the Underleaf skill for Claude.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{json, Value};

use crate::commands::McpCommand;
use crate::process::{find_on_path, run_streaming, Cancel, Environment};
use crate::Agent;

const SKILL: &str = include_str!("../assets/skill.md");
const TIMEOUT: Duration = Duration::from_secs(30);

struct Outcome {
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

fn run(agent: Agent, env: &Environment, args: &[&str]) -> Result<Outcome, String> {
    let program = find_on_path(agent.command(), env).ok_or_else(|| format!("The '{}' command was not found on PATH. Install {} or add it to PATH, then try again.", agent.command(), agent.name()))?;
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    let mut stdout = String::new();
    let cwd = std::env::temp_dir();
    let exit = run_streaming(&program, &args, "", &cwd, env, &Cancel::new(), Some(TIMEOUT), &mut |line| {
        stdout.push_str(line);
        stdout.push('\n');
    })?;
    Ok(Outcome { code: exit.code, stdout, stderr: exit.stderr })
}

fn failure(agent: Agent, outcome: &Outcome) -> String {
    let detail = outcome.stderr.trim().lines().last().unwrap_or("");
    let status = outcome.code.map(|c| c.to_string()).unwrap_or_else(|| "unknown status".into());
    if detail.is_empty() { format!("The {} MCP command failed ({status}).", agent.name()) } else { format!("The {} MCP command failed ({status}): {detail}", agent.name()) }
}

fn skill_file(home: &Path) -> PathBuf {
    home.join(".claude").join("skills").join("underleaf").join("SKILL.md")
}

/// `{ available, configured, scope?, skillInstalled?, warning? }`; `available` is false when the agent's command is not installed.
pub fn status(agent: Agent, env: &Environment, home: &Path) -> Result<Value, String> {
    if find_on_path(agent.command(), env).is_none() {
        return Ok(json!({ "name": "underleaf", "available": false, "configured": false }));
    }
    let mut out = status_of_installed(agent, env, home)?;
    out["available"] = json!(true);
    Ok(out)
}

fn status_of_installed(agent: Agent, env: &Environment, home: &Path) -> Result<Value, String> {
    match agent {
        Agent::Claude => {
            let outcome = run(agent, env, &["mcp", "get", "underleaf"])?;
            let configured = outcome.code == Some(0);
            if !configured && outcome.code != Some(1) {
                return Err(failure(agent, &outcome));
            }
            let scope = regex::Regex::new(r"Scope:\s*(\w+)").ok().and_then(|re| re.captures(&outcome.stdout).map(|c| c[1].to_lowercase())).filter(|_| configured);
            let mut out = json!({ "name": "underleaf", "configured": configured, "skillInstalled": skill_file(home).is_file() });
            if let Some(scope) = scope {
                out["scope"] = json!(scope);
                if scope != "user" {
                    out["warning"] = json!(format!("Underleaf is registered at {scope} scope, so it only loads in one project. Connect it again to register it for every folder."));
                }
            }
            Ok(out)
        }
        _ => {
            let outcome = run(agent, env, &["mcp", "get", "underleaf", "--json"])?;
            if outcome.code == Some(0) {
                let valid = serde_json::from_str::<Value>(outcome.stdout.trim()).ok().is_some_and(|v| v["name"] == "underleaf" && v["transport"].is_object());
                if !valid {
                    return Err("Codex returned an invalid MCP server configuration.".into());
                }
                return Ok(json!({ "name": "underleaf", "configured": true }));
            }
            if outcome.code == Some(1) && outcome.stderr.trim() == "Error: No MCP server named 'underleaf' found." {
                return Ok(json!({ "name": "underleaf", "configured": false }));
            }
            Err(failure(agent, &outcome))
        }
    }
}

/// Registers (or removes) Underleaf with the agent. `server` is the headless MCP server to start.
pub fn set_connected(agent: Agent, enable: bool, server: &McpCommand, env: &Environment, home: &Path) -> Result<Value, String> {
    let check = |outcome: Outcome| if outcome.code == Some(0) { Ok(()) } else { Err(failure(agent, &outcome)) };
    match (agent, enable) {
        (Agent::Claude, false) => {
            check(run(agent, env, &["mcp", "remove", "underleaf", "--scope", "user"])?)?;
            let _ = std::fs::remove_dir_all(skill_file(home).parent().unwrap_or(home));
            Ok(json!({ "name": "underleaf", "configured": false, "removed": true }))
        }
        (_, false) => {
            check(run(agent, env, &["mcp", "remove", "underleaf"])?)?;
            Ok(json!({ "name": "underleaf", "configured": false, "removed": true }))
        }
        (Agent::Claude, true) => {
            // `claude mcp add` refuses to overwrite, so replace any earlier user-scope entry.
            let _ = run(agent, env, &["mcp", "remove", "underleaf", "--scope", "user"]);
            let mut args = vec!["mcp", "add", "--scope", "user", "underleaf", "--", server.command.as_str()];
            args.extend(server.args.iter().map(String::as_str));
            check(run(agent, env, &args)?)?;
            let file = skill_file(home);
            std::fs::create_dir_all(file.parent().unwrap_or(home)).map_err(|e| e.to_string())?;
            std::fs::write(&file, SKILL).map_err(|e| e.to_string())?;
            Ok(json!({ "name": "underleaf", "configured": true, "scope": "user", "skillPath": file.to_string_lossy() }))
        }
        (_, true) => {
            let mut args = vec!["mcp", "add", "underleaf", "--", server.command.as_str()];
            args.extend(server.args.iter().map(String::as_str));
            check(run(agent, env, &args)?)?;
            Ok(json!({ "name": "underleaf", "configured": true }))
        }
    }
}

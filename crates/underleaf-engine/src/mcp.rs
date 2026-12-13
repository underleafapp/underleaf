//! Lets people drive Underleaf from Claude or Codex: registers the app's headless MCP server
//! (`underleaf-mcp`, shipped beside the app) with the agent, so the agent and the app always run the
//! same version and the agent can edit documents with the app closed.

use underleaf_agents::connect;
use underleaf_agents::process::child_environment;
use underleaf_agents::Agent;
use underleaf_agents::commands::McpCommand;

use crate::locations::{library_dir, login_shell_path};

fn agent_named(agent: &str) -> Result<Agent, String> {
    match agent {
        "claude" => Ok(Agent::Claude),
        "codex" => Ok(Agent::Codex),
        other => Err(format!("Unknown agent: {other}")),
    }
}

/// `underleaf-mcp` beside the app, else on PATH.
pub fn server(root: &std::path::Path) -> McpCommand {
    let name = if cfg!(windows) { "underleaf-mcp.exe" } else { "underleaf-mcp" };
    let beside = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|d| d.join(name))).filter(|p| p.exists());
    McpCommand { command: beside.map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|| name.to_string()), args: vec!["--root".into(), root.to_string_lossy().into_owned()] }
}

/// The same, offering the agent a tool that runs commands: `mode` is "ask" (the app asks the person at
/// `approval` first) or "turbo" (no asking); `session` names the run to the app.
pub fn server_with_commands(root: &std::path::Path, mode: &str, approval: Option<String>, session: &str) -> McpCommand {
    let mut command = server(root);
    command.args.extend(["--commands".to_string(), mode.to_string(), "--session".to_string(), session.to_string()]);
    if let Some(address) = approval {
        command.args.extend(["--approval".to_string(), address]);
    }
    command
}

/// Apps opened from Finder get a bare PATH; the agents live on the login shell's.
fn environment() -> underleaf_agents::process::Environment {
    let mut env = child_environment();
    if let Some(path) = login_shell_path() {
        env.insert("PATH".into(), path);
    }
    env
}

fn home() -> std::path::PathBuf {
    dirs::home_dir().unwrap_or_else(std::env::temp_dir)
}

/// Whether Underleaf is registered with this agent ("claude" or "codex").
pub fn status(agent: &str) -> Result<serde_json::Value, String> {
    connect::status(agent_named(agent)?, &environment(), &home())
}

/// Registers or removes the Underleaf MCP server for this agent. Agents may read and write documents in the app's library.
pub fn set_connected(agent: &str, enable: bool) -> Result<serde_json::Value, String> {
    let root = library_dir().map_err(|e| e.to_string())?;
    connect::set_connected(agent_named(agent)?, enable, &server(&root), &environment(), &home())
}

#[cfg(test)]
mod tests {
    use super::agent_named;

    #[test]
    fn only_known_agents() {
        assert!(agent_named("claude").is_ok());
        assert!(agent_named("codex").is_ok());
        assert!(agent_named("rm -rf").is_err());
    }
}

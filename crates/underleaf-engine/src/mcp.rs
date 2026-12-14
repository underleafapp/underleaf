//! Lets people drive Underleaf from other AI apps: registers the app's headless MCP server
//! (`underleaf-mcp`, shipped beside the app) with Claude Code or Codex (through their own `mcp add`),
//! or writes it into the Claude desktop app's or Cursor's configuration file, so the other app and
//! Underleaf always run the same version and documents can be edited with Underleaf closed.

use underleaf_agents::app_config::{self, App, Places};
use underleaf_agents::connect;
use underleaf_agents::process::child_environment;
use underleaf_agents::Agent;
use underleaf_agents::commands::McpCommand;

use crate::locations::{agent_path, library_dir};

/// Where Underleaf can be added: an agent with its own `mcp` command, or an app with a config file.
enum Client {
    Command(Agent),
    File(App),
}

fn client_named(client: &str) -> Result<Client, String> {
    match client {
        "claude" => Ok(Client::Command(Agent::Claude)),
        "codex" => Ok(Client::Command(Agent::Codex)),
        "claude-desktop" => Ok(Client::File(App::ClaudeDesktop)),
        "cursor" => Ok(Client::File(App::Cursor)),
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
    if let Some(path) = agent_path() {
        env.insert("PATH".into(), path);
    }
    env
}

fn home() -> std::path::PathBuf {
    dirs::home_dir().unwrap_or_else(std::env::temp_dir)
}

/// Whether Underleaf is registered with this client ("claude", "codex", "claude-desktop" or "cursor").
/// Also carries `server` (`{command, args}`), the line the page puts in a setup prompt to paste into the agent.
pub fn status(client: &str) -> Result<serde_json::Value, String> {
    let server = server(&library()?);
    let mut out = match client_named(client)? {
        Client::Command(agent) => connect::status(agent, &environment(), &home())?,
        Client::File(app) => app_config::status(app, &Places::of_this_computer(home()), &server)?,
    };
    out["server"] = serde_json::json!({ "command": server.command, "args": server.args });
    Ok(out)
}

/// Registers or removes the Underleaf MCP server for this client. It may read and write documents in the app's library.
pub fn set_connected(client: &str, enable: bool) -> Result<serde_json::Value, String> {
    let root = library()?;
    match client_named(client)? {
        Client::Command(agent) => connect::set_connected(agent, enable, &server(&root), &environment(), &home()),
        Client::File(app) => app_config::set_connected(app, enable, &Places::of_this_computer(home()), &server(&root)),
    }
}

fn library() -> Result<std::path::PathBuf, String> {
    library_dir().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::client_named;

    #[test]
    fn only_known_clients() {
        for name in ["claude", "codex", "claude-desktop", "cursor"] {
            assert!(client_named(name).is_ok());
        }
        assert!(client_named("rm -rf").is_err());
    }
}

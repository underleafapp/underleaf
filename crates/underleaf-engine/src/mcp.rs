//! The app's headless MCP server (`underleaf-mcp`, shipped beside the app), as the Agent panel starts
//! it and as Settings names it in the setup prompt people paste into their own agents (Claude, Cowork,
//! Claude Code, Codex, Cursor…), which add it the way their app does. Underleaf never edits another
//! app's settings itself.

use underleaf_agents::commands::McpCommand;

use crate::locations::library_dir;

/// `underleaf-mcp` beside the app, else on PATH.
pub fn server(root: &std::path::Path) -> McpCommand {
    let name = if cfg!(windows) { "underleaf-mcp.exe" } else { "underleaf-mcp" };
    let beside = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|d| d.join(name))).filter(|p| p.exists());
    McpCommand { command: beside.map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|| name.to_string()), args: vec!["--root".into(), root.to_string_lossy().into_owned()] }
}

/// The same, offering the agent a tool that runs commands: `mode` is "ask" (the app asks the person at
/// `approval` first) or "turbo" (no asking); `session` names the run to the app.
pub fn server_with_commands(root: &std::path::Path, mode: &str, approval: Option<(String, &std::path::Path)>, session: &str) -> McpCommand {
    let mut command = server(root);
    command.args.extend(["--commands".to_string(), mode.to_string(), "--session".to_string(), session.to_string()]);
    if let Some((address, key)) = approval {
        command.args.extend(["--approval".to_string(), address, "--approval-key".to_string(), key.to_string_lossy().into_owned()]);
    }
    command
}

/// `{command, args}`: the server for the library, which the setup prompt names.
pub fn server_line() -> Result<serde_json::Value, String> {
    let server = server(&library_dir().map_err(|e| e.to_string())?);
    Ok(serde_json::json!({ "command": server.command, "args": server.args }))
}

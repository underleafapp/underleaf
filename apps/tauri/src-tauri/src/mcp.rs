//! Lets people drive Underleaf from Claude or Codex: registers the engine's
//! `mcp serve` command with the agent (`underleaf connect <agent>`). The
//! registration points at the engine that ships inside this app, so the agent
//! and the app always run the same version.

use std::path::Path;
use std::process::{Command, Stdio};

use serde_json::Value;

use crate::engine::{EngineLocation, library_dir};

fn agent_name(agent: &str) -> Result<&'static str, String> {
    match agent {
        "claude" => Ok("claude"),
        "codex" => Ok("codex"),
        other => Err(format!("Unknown agent: {other}")),
    }
}

fn run(location: &EngineLocation, path: Option<&str>, root: &Path, args: &[&str]) -> Result<Value, String> {
    let mut command = Command::new(&location.file);
    command
        .args(args)
        .arg("--json")
        .current_dir(root)
        // The agent starts `<this executable> mcp serve`, never a stale install.
        .env("UNDERLEAF_EXECUTABLE", &location.file)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(path) = path {
        command.env("PATH", path);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let output = command.output().map_err(|e| format!("Underleaf could not run {}: {e}", location.file.display()))?;
    let text = String::from_utf8_lossy(&output.stdout);
    let value: Option<Value> = serde_json::from_str(text.trim()).ok();
    if output.status.success() {
        return Ok(value.unwrap_or(Value::Null));
    }
    let message = value
        .as_ref()
        .and_then(|v| v.pointer("/error/message").or_else(|| v.get("message")))
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| String::from_utf8_lossy(&output.stderr).trim().to_string());
    Err(if message.is_empty() { format!("`underleaf {}` failed ({})", args.join(" "), output.status) } else { message })
}

/// Whether Underleaf is registered with the agent.
pub fn status(location: &EngineLocation, path: Option<&str>, agent: &str) -> Result<Value, String> {
    let agent = agent_name(agent)?;
    run(location, path, &library_dir().map_err(|e| e.to_string())?, &["connect", agent, "--check"])
}

/// Registers (or removes) Underleaf with the agent. Agents may read and write
/// documents in the app's library.
pub fn set_connected(location: &EngineLocation, path: Option<&str>, agent: &str, enable: bool) -> Result<Value, String> {
    let agent = agent_name(agent)?;
    let root = library_dir().map_err(|e| e.to_string())?;
    if enable {
        let root_arg = root.to_string_lossy().into_owned();
        run(location, path, &root, &["connect", agent, "--root", &root_arg])
    } else {
        run(location, path, &root, &["connect", agent, "--remove"])
    }
}

#[cfg(test)]
mod tests {
    use super::agent_name;

    #[test]
    fn only_known_agents() {
        assert!(agent_name("claude").is_ok());
        assert!(agent_name("codex").is_ok());
        assert!(agent_name("rm -rf").is_err());
    }
}

#![cfg(unix)]
use std::os::unix::fs::PermissionsExt;

use underleaf_agents::commands::McpCommand;
use underleaf_agents::connect::{set_connected, status};
use underleaf_agents::process::Environment;
use underleaf_agents::Agent;

/// A fake agent command that logs its arguments and answers `mcp get` like the real ones.
/// The tests write stub scripts and run them; run one at a time so a fork in one
/// test never holds another's script open for writing ("Text file busy").
fn serial() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn stub(dir: &std::path::Path, name: &str, get: &str) {
    let file = dir.join(name);
    std::fs::write(&file, format!("#!/bin/sh\necho \"$@\" >> \"$0.log\"\nif [ \"$2\" = get ]; then\n{get}\nfi\n")).unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
}

fn env(dir: &std::path::Path) -> Environment {
    [("PATH".to_string(), dir.to_string_lossy().into_owned())].into()
}

fn server() -> McpCommand {
    McpCommand { command: "/app/underleaf-mcp".into(), args: vec!["--root".into(), "/docs".into()] }
}

#[test]
fn claude_is_registered_at_user_scope_with_the_skill() {
    let _serial = serial();
    let dir = tempfile::tempdir().unwrap();
    let home = tempfile::tempdir().unwrap();
    stub(dir.path(), "claude", "echo 'underleaf:'; echo '  Scope: Local config'; exit 0");
    let status = status(Agent::Claude, &env(dir.path()), home.path()).unwrap();
    assert_eq!(status["configured"], true);
    assert_eq!(status["scope"], "local");
    assert!(status["warning"].as_str().unwrap().contains("local scope"));
    let done = set_connected(Agent::Claude, true, &server(), &env(dir.path()), home.path()).unwrap();
    assert_eq!(done["scope"], "user");
    let log = std::fs::read_to_string(dir.path().join("claude.log")).unwrap();
    assert!(log.contains("mcp remove underleaf --scope user"), "{log}");
    assert!(log.contains("mcp add --scope user underleaf -- /app/underleaf-mcp --root /docs"), "{log}");
    assert!(std::fs::read_to_string(home.path().join(".claude/skills/underleaf/SKILL.md")).unwrap().starts_with("---\nname: underleaf"));
    set_connected(Agent::Claude, false, &server(), &env(dir.path()), home.path()).unwrap();
    assert!(!home.path().join(".claude/skills/underleaf").exists());
}

#[test]
fn codex_reports_a_missing_server_as_not_configured() {
    let _serial = serial();
    let dir = tempfile::tempdir().unwrap();
    let home = tempfile::tempdir().unwrap();
    stub(dir.path(), "codex", "echo \"Error: No MCP server named 'underleaf' found.\" >&2; exit 1");
    assert_eq!(status(Agent::Codex, &env(dir.path()), home.path()).unwrap()["configured"], false);
    set_connected(Agent::Codex, true, &server(), &env(dir.path()), home.path()).unwrap();
    assert!(std::fs::read_to_string(dir.path().join("codex.log")).unwrap().contains("mcp add underleaf -- /app/underleaf-mcp --root /docs"));
}

#[test]
fn a_missing_command_says_how_to_fix_it() {
    let _serial = serial();
    let dir = tempfile::tempdir().unwrap();
    // Settings shows a missing agent as not installed rather than as a failure.
    let missing = status(Agent::Codex, &env(dir.path()), dir.path()).unwrap();
    assert_eq!((missing["available"].clone(), missing["configured"].clone()), (serde_json::json!(false), serde_json::json!(false)));
    let error = set_connected(Agent::Codex, true, &server(), &env(dir.path()), dir.path()).unwrap_err();
    assert!(error.contains("not found on PATH"), "{error}");
}

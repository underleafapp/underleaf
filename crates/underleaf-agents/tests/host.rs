#![cfg(unix)]
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::Duration;

use underleaf_agents::commands::McpCommand;
use underleaf_agents::events::{AgentEvent, SetupEvent};
use underleaf_agents::host::{Host, RunRequest};
use underleaf_agents::models::Env;
use underleaf_agents::process::{child_environment, Cancel};
use underleaf_agents::Agent;

fn script(dir: &Path, name: &str, body: &str) {
    let file = dir.join(name);
    std::fs::write(&file, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
}

fn host(dir: &Path) -> Host {
    host_with_env(dir, child_environment())
}

fn host_with_env(dir: &Path, mut env: underleaf_agents::process::Environment) -> Host {
    env.insert("PATH".into(), format!("{}:/usr/bin:/bin", dir.display()));
    env.insert("HOME".into(), dir.display().to_string());
    Host::new(McpCommand { command: "/bin/underleaf-mcp".into(), args: vec!["--root".into(), "/lib".into()] }).with_environment(env, Env { home: Some(dir.into()), ..Default::default() })
}

/// The search also covers the system-wide install folders, which a test can't empty: an agent
/// installed there is found, and would really be run.
fn installed_system_wide(agents: &[Agent]) -> bool {
    ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].iter().any(|folder| agents.iter().any(|a| Path::new(folder).join(a.command()).exists()))
}

fn request(agent: Agent, file: &Path) -> RunRequest {
    RunRequest { agent, file: file.into(), prompt: "Shorten the intro".into(), model: None, effort: None, resume: None, selection: None }
}

#[test]
fn a_claude_turn_streams_events_and_ends_with_done() {
    let dir = tempfile::tempdir().unwrap();
    script(
        dir.path(),
        "claude",
        r#"cat > "$0.stdin"
echo '{"type":"system","subtype":"init","session_id":"s1"}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Shortened."},{"type":"tool_use","id":"t1","name":"mcp__underleaf__underleaf_apply","input":{"action":"operations"}}]}}'
echo '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"ok"}]}}'
echo '{"type":"result","is_error":false}'"#,
    );
    let mut events = Vec::new();
    host(dir.path()).run(request(Agent::Claude, &dir.path().join("a.underleaf")), &mut |e| events.push(e), &Cancel::new());
    assert_eq!(events.first(), Some(&AgentEvent::Session { id: "s1".into() }));
    assert!(events.contains(&AgentEvent::Tool { id: "t1".into(), name: "underleaf_apply".into(), action: Some("operations".into()) }));
    assert_eq!(events.last(), Some(&AgentEvent::done_ok()));
    assert_eq!(events.iter().filter(|e| matches!(e, AgentEvent::Done { .. })).count(), 1);
    let stdin = std::fs::read_to_string(dir.path().join("claude.stdin")).unwrap();
    assert!(stdin.contains("Shorten the intro") && stdin.contains("a.underleaf"));
}

#[test]
fn a_missing_agent_says_so() {
    if installed_system_wide(&[Agent::Codex]) {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let mut events = Vec::new();
    host(dir.path()).run(request(Agent::Codex, &dir.path().join("a.underleaf")), &mut |e| events.push(e), &Cancel::new());
    assert_eq!(events, vec![AgentEvent::failed("Codex was not found on this computer. Install it and sign in, then try again.")]);
}

#[test]
fn a_failing_agent_reports_its_last_error_line() {
    let dir = tempfile::tempdir().unwrap();
    script(dir.path(), "codex", "cat >/dev/null\necho 'first' >&2\necho 'not logged in' >&2\nexit 3");
    let mut events = Vec::new();
    host(dir.path()).run(request(Agent::Codex, &dir.path().join("a.underleaf")), &mut |e| events.push(e), &Cancel::new());
    assert_eq!(events, vec![AgentEvent::failed("not logged in")]);
}

#[test]
fn cancelling_stops_the_agent() {
    let dir = tempfile::tempdir().unwrap();
    script(dir.path(), "claude", "cat >/dev/null\nsleep 30");
    let cancel = Cancel::new();
    let stopper = cancel.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        stopper.cancel();
    });
    let started = std::time::Instant::now();
    let mut events = Vec::new();
    host(dir.path()).run(request(Agent::Claude, &dir.path().join("a.underleaf")), &mut |e| events.push(e), &cancel);
    assert!(started.elapsed() < Duration::from_secs(10));
    assert_eq!(events, vec![AgentEvent::cancelled()]);
}

#[test]
fn a_completion_returns_the_agents_answer() {
    let dir = tempfile::tempdir().unwrap();
    script(dir.path(), "claude", r#"cat >/dev/null; echo '{"type":"result","result":"Hello"}'"#);
    assert_eq!(host(dir.path()).complete(Some(Agent::Claude), "Say hi", &Cancel::new()).unwrap(), "Hello");
    if installed_system_wide(&Agent::ALL) {
        return;
    }
    let none = tempfile::tempdir().unwrap();
    assert!(host(none.path()).complete(None, "Say hi", &Cancel::new()).unwrap_err().starts_with("AI needs Claude, Codex, Antigravity or OpenCode"));
}

#[test]
fn signing_in_relays_the_vendors_output_and_link() {
    let dir = tempfile::tempdir().unwrap();
    script(dir.path(), "claude", r#"echo "Opening https://claude.ai/login?code=1."; echo done"#);
    let mut events = Vec::new();
    host(dir.path()).setup(Agent::Claude, true, &mut |e| events.push(e), &Cancel::new());
    assert!(events.contains(&SetupEvent::Link { url: "https://claude.ai/login?code=1".into() }));
    assert_eq!(events.last(), Some(&SetupEvent::Done { ok: true, error: None }));
}

#[test]
fn an_antigravity_turn_runs_over_acp() {
    if std::process::Command::new("python3").arg("--version").output().is_err() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("agy.py"),
        r#"import json, sys
def send(m): sys.stdout.write(json.dumps(m) + "\n"); sys.stdout.flush()
for line in sys.stdin:
    m = json.loads(line)
    method, i = m.get("method"), m.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": i, "result": {"protocolVersion": 1, "agentCapabilities": {"loadSession": False}}})
    elif method == "session/new":
        send({"jsonrpc": "2.0", "id": i, "result": {"sessionId": "sess-1"}})
    elif method == "session/prompt":
        sid = m["params"]["sessionId"]
        send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": sid, "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Looking. "}}}})
        send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": sid, "update": {"sessionUpdate": "tool_call", "toolCallId": "c1", "title": "Run mcp_underleaf_underleaf_read", "kind": "other", "status": "completed", "rawInput": {"action": "document_read"}}}})
        send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": sid, "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Done."}}}})
        send({"jsonrpc": "2.0", "id": i, "result": {"stopReason": "end_turn"}})
        break
"#,
    )
    .unwrap();
    script(dir.path(), "agy", r#"exec python3 "$0.py" "$@""#);
    let mut events = Vec::new();
    host(dir.path()).run(request(Agent::Antigravity, &dir.path().join("a.underleaf")), &mut |e| events.push(e), &Cancel::new());
    assert_eq!(events.first(), Some(&AgentEvent::Session { id: "sess-1".into() }), "{events:?}");
    assert!(events.contains(&AgentEvent::Text { text: "Looking. ".into(), append: true }), "{events:?}");
    assert!(events.contains(&AgentEvent::Tool { id: "c1".into(), name: "underleaf_read".into(), action: Some("document_read".into()) }), "{events:?}");
    assert!(events.contains(&AgentEvent::ToolResult { id: "c1".into(), ok: true, error: None }), "{events:?}");
    assert!(events.contains(&AgentEvent::Text { text: "Done.".into(), append: true }), "{events:?}");
    assert_eq!(events.last(), Some(&AgentEvent::done_ok()), "{events:?}");
}

/// `agy` ends a turn normally after giving up on a tool call; that must not read as done.
#[test]
fn an_antigravity_breakdown_is_retried_once_then_reported() {
    if std::process::Command::new("python3").arg("--version").output().is_err() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("agy.py"),
        r#"import json, sys
def send(m): sys.stdout.write(json.dumps(m) + "\n"); sys.stdout.flush()
for line in sys.stdin:
    m = json.loads(line)
    method, i = m.get("method"), m.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": i, "result": {"protocolVersion": 1, "agentCapabilities": {"loadSession": False}}})
    elif method == "session/new":
        send({"jsonrpc": "2.0", "id": i, "result": {"sessionId": "sess-1"}})
    elif method == "session/prompt":
        open(sys.argv[0] + ".prompts", "a").write("x\n")
        send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "sess-1", "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "\n\u26a0 agent executor error: Malformed function call: raw source"}}}})
        send({"jsonrpc": "2.0", "id": i, "result": {"stopReason": "end_turn"}})
"#,
    )
    .unwrap();
    script(dir.path(), "agy", r#"exec python3 "$0.py" "$@""#);
    let mut events = Vec::new();
    host(dir.path()).run(request(Agent::Antigravity, &dir.path().join("a.underleaf")), &mut |e| events.push(e), &Cancel::new());
    assert_eq!(std::fs::read_to_string(dir.path().join("agy.py.prompts")).unwrap().lines().count(), 2);
    assert!(!format!("{events:?}").contains("raw source"), "{events:?}");
    assert!(format!("{events:?}").contains("stopped before finishing"), "{events:?}");
}

const ACP_PY: &str = r#"import json, sys
def send(m): sys.stdout.write(json.dumps(m) + "\n"); sys.stdout.flush()
opts = lambda model, effort: [
    {"id": "model", "name": "Model", "category": "model", "type": "select", "currentValue": model, "options": [
        {"value": "anthropic/claude-sonnet-5-5", "name": "Claude Sonnet 5.5"}, {"value": "openai/gpt-6.1-sol", "name": "GPT 6.1 Sol"}]},
    {"id": "effort", "name": "Effort", "category": "thought_level", "type": "select", "currentValue": effort, "options": [
        {"value": "low", "name": "Low"}, {"value": "high", "name": "High"}]}]
model, effort = "openai/gpt-6.1-sol", "low"
for line in sys.stdin:
    m = json.loads(line)
    method, i = m.get("method"), m.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": i, "result": {"protocolVersion": 1, "agentCapabilities": {"loadSession": False}}})
    elif method == "session/new":
        send({"jsonrpc": "2.0", "id": i, "result": {"sessionId": "oc-1", "configOptions": opts(model, effort)}})
    elif method == "session/set_config_option":
        p = m["params"]
        open(sys.argv[0] + ".set", "a").write(p["configId"] + "=" + p["value"] + "\n")
        if p["configId"] == "model": model = p["value"]
        else: effort = p["value"]
        send({"jsonrpc": "2.0", "id": i, "result": {"configOptions": opts(model, effort)}})
    elif method == "session/prompt":
        send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "oc-1", "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Hello"}}}})
        send({"jsonrpc": "2.0", "id": i, "result": {"stopReason": "end_turn"}})
        break
"#;

#[test]
fn opencode_lists_its_models_and_runs_with_the_pick() {
    if std::process::Command::new("python3").arg("--version").output().is_err() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("opencode.py"), ACP_PY).unwrap();
    script(dir.path(), "opencode", r#"echo "$OPENCODE_DB" >> "$0.dbs"
exec python3 "$0.py" "$@""#);
    let mut env = child_environment();
    env.insert("OPENCODE_DB".into(), "user.db".into());
    let host = host_with_env(dir.path(), env);
    let info = host.list().into_iter().find(|a| a.id == "opencode").unwrap();
    assert!(info.available);
    assert_eq!(info.signed_in, None);
    let ids: Vec<_> = info.models.iter().map(|m| m.choice.id.as_str()).collect();
    assert_eq!(ids, ["default", "anthropic/claude-sonnet-5-5", "openai/gpt-6.1-sol"]);
    assert_eq!(info.models[1].choice.group.as_deref(), Some("anthropic"));
    assert_eq!(info.models[1].efforts.as_ref().unwrap().iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["default", "low", "high"]);
    assert_eq!(host.complete(Some(Agent::OpenCode), "Say hi", &Cancel::new()).unwrap(), "Hello");

    let mut events = Vec::new();
    let mut run = request(Agent::OpenCode, &dir.path().join("a.underleaf"));
    run.model = Some("anthropic/claude-sonnet-5-5".into());
    run.effort = Some("high".into());
    host.run(run, &mut |e| events.push(e), &Cancel::new());
    assert_eq!(events.last(), Some(&AgentEvent::done_ok()), "{events:?}");
    let set = std::fs::read_to_string(dir.path().join("opencode.py.set")).unwrap();
    assert_eq!(set, "model=anthropic/claude-sonnet-5-5\neffort=high\n");
    assert_eq!(std::fs::read_to_string(dir.path().join("opencode.dbs")).unwrap(), ":memory:\n:memory:\nuser.db\n");
}

#[test]
fn antigravity_disposes_discovery_and_inline_data_but_keeps_chat() {
    if std::process::Command::new("python3").arg("--version").output().is_err() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join(".gemini");
    let history = root.join("antigravity-cli");
    std::fs::create_dir_all(&history).unwrap();
    std::fs::write(history.join("existing"), "saved").unwrap();
    std::fs::write(dir.path().join("agy.py"), ACP_PY).unwrap();
    script(dir.path(), "agy", r#"set -eu
test "$1" = acp
if test "$#" = 1; then
    data=antigravity-cli
else
    test "$2" = --app-data-dir
    data=$3
fi
echo "$data" >> "$0.dirs"
mkdir "$HOME/.gemini/$data/conversations"
if test -f "$0.fail"; then exit 1; fi
exec python3 "$0.py" "$@""#);
    let host = host(dir.path());
    let info = host.list().into_iter().find(|a| a.id == "antigravity").unwrap();
    assert_eq!(info.signed_in, Some(true));
    assert_eq!(info.models.len(), 3);
    assert_eq!(host.complete(Some(Agent::Antigravity), "Say hi", &Cancel::new()).unwrap(), "Hello");
    let mut events = Vec::new();
    host.run(request(Agent::Antigravity, &dir.path().join("a.underleaf")), &mut |e| events.push(e), &Cancel::new());
    assert_eq!(events.last(), Some(&AgentEvent::done_ok()));
    std::fs::write(dir.path().join("agy.fail"), "").unwrap();
    assert!(host.complete(Some(Agent::Antigravity), "Fail", &Cancel::new()).is_err());
    let log = std::fs::read_to_string(dir.path().join("agy.dirs")).unwrap();
    let dirs: Vec<_> = log.lines().collect();
    assert_eq!(dirs.len(), 4);
    assert_eq!(dirs[2], "antigravity-cli");
    for name in [dirs[0], dirs[1], dirs[3]] {
        assert!(name.starts_with("underleaf-") && !root.join(name).exists());
    }
    assert!(history.join("conversations").is_dir());
    assert_eq!(std::fs::read_to_string(history.join("existing")).unwrap(), "saved");
}

#[test]
fn a_failed_tool_says_why_even_when_the_reason_is_nested() {
    let call = serde_json::json!({"rawOutput": "Encountered error in step execution: {\"ok\":false,\"error\":{\"code\":\"INVALID_INPUT\",\"message\":\"expected array\"}}"});
    assert_eq!(underleaf_agents::acp::failure_text(&call).as_deref(), Some("expected array"));
    let call = serde_json::json!({"content": [{"type": "content", "content": {"type": "text", "text": "no such file"}}]});
    assert_eq!(underleaf_agents::acp::failure_text(&call).as_deref(), Some("no such file"));
}

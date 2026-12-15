//! Regressions found by an agent abusing the command line and MCP server before launch.
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

use serde_json::{json, Value};
use underleaf_mcp::runtime::Runtime;

fn call(rt: &Runtime, tool: &str, input: Value) -> Value {
    let output = rt.call(tool, &input);
    output.structured.unwrap_or_else(|| serde_json::from_str(&output.text).unwrap_or(json!({ "text": output.text })))
}

fn create(rt: &Runtime, root: &std::path::Path, name: &str, markdown: Option<&str>) -> Value {
    let mut input = json!({ "action": "create", "scope": { "kind": "local", "rootPath": root }, "title": name, "fileName": name });
    if let Some(markdown) = markdown {
        input["markdown"] = markdown.into();
    }
    call(rt, "underleaf_document", input)
}

fn error_code(value: &Value) -> Option<&str> {
    value["error"]["code"].as_str()
}

#[test]
fn a_refused_create_leaves_the_folder_usable() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    assert!(error_code(&create(&rt, dir.path(), "dup", None)).is_none());
    let again = create(&rt, dir.path(), "dup", None);
    assert_eq!(error_code(&again), Some("CONFLICT"), "{again}");
    let list = call(&rt, "underleaf_read", json!({ "action": "document_list", "scope": { "kind": "local", "rootPath": dir.path() } }));
    assert_eq!(list["documents"].as_array().map(Vec::len), Some(1), "{list}");
}

#[test]
fn a_create_whose_content_is_refused_leaves_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let too_many: String = (0..12_500).map(|i| format!("p{i}\n\n")).collect();
    let refused = create(&rt, dir.path(), "big", Some(&too_many));
    assert!(error_code(&refused).is_some(), "{refused}");
    assert!(refused["error"]["message"].as_str().unwrap().ends_with("Nothing was created."), "{refused}");
    assert!(!dir.path().join("big.underleaf").exists());
    let names: Vec<String> = std::fs::read_dir(dir.path()).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    assert!(names.iter().all(|n| !n.starts_with(".big.underleaf")), "{names:?}");
    let retry = create(&rt, dir.path(), "big", Some("Fine."));
    assert!(error_code(&retry).is_none(), "{retry}");
}

#[test]
fn latex_delimiters_inside_markdown_math_are_dropped() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let created = create(&rt, dir.path(), "math", Some("$$ \\[ \\int_0^1 x\\,dx \\] $$\n\nInline $\\(a+b\\)$ here."));
    assert!(error_code(&created).is_none(), "{created}");
    let read = call(&rt, "underleaf_read", json!({ "action": "document_read", "target": { "kind": "local", "path": dir.path().join("math.underleaf") }, "format": "json" }));
    let text = read["content"].to_string();
    assert!(text.contains(r#""texExpression":"\\int_0^1 x\\,dx""#), "{text}");
    assert!(text.contains(r#""texExpression":"a+b""#), "{text}");
}

#[test]
fn undo_and_restore_take_a_reason() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let created = create(&rt, dir.path(), "h", Some("One."));
    let target = json!({ "kind": "local", "path": dir.path().join("h.underleaf") });
    let undo = call(&rt, "underleaf_history", json!({ "action": "undo", "target": target, "expectedRevision": { "fileDigest": created["expectedRevision"]["fileDigest"] }, "reason": "agent changed its mind" }));
    assert_ne!(error_code(&undo), Some("INVALID_INPUT"), "{undo}");
}

#[cfg(unix)]
#[test]
fn a_write_the_system_refuses_is_reported_as_such_and_leaves_no_journal() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let created = create(&rt, dir.path(), "ro", Some("One."));
    let file = dir.path().join("ro.underleaf");
    // The journal folder exists; make the document's folder read-only so the publish fails.
    let operations = dir.path().join(".ro.underleaf.operations");
    std::fs::create_dir_all(&operations).unwrap();
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o555)).unwrap();
    let probe = dir.path().join("probe");
    let writable = std::fs::write(&probe, b"x").is_ok();
    let result = call(
        &rt,
        "underleaf_apply",
        json!({ "action": "operations", "target": { "kind": "local", "path": file }, "expectedRevision": { "fileDigest": created["expectedRevision"]["fileDigest"] }, "operations": [{ "name": "insertMarkdown", "args": { "markdown": "Two." } }] }),
    );
    std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
    if writable {
        return; // Running as root: permissions are not enforced.
    }
    assert_eq!(error_code(&result), Some("FORBIDDEN"), "{result}");
    assert_eq!(result["error"]["retryable"], false);
    assert_eq!(std::fs::read_dir(&operations).unwrap().count(), 0);
}

fn binary() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_BIN_EXE_underleaf"))
}

#[test]
fn the_mcp_server_answers_every_line() {
    let dir = tempfile::tempdir().unwrap();
    let mut child = Command::new(binary()).args(["mcp", "serve", "--root"]).arg(dir.path()).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let mut stdin = child.stdin.take().unwrap();
    let deep = format!("{}{}", "[".repeat(300), "]".repeat(300));
    let lines = [
        r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}"#.to_string(),
        r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#.to_string(),
        r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"underleaf_read","arguments":{"action":"capabilities","note":"lone \ud800 surrogate"}}}"#.to_string(),
        r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{bad"#.to_string(),
        format!(r#"{{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{{"name":"underleaf_apply","arguments":{deep}}}}}"#),
        r#"{"jsonrpc":"2.0","id":5,"method":"ping"}"#.to_string(),
    ];
    for line in &lines {
        writeln!(stdin, "{line}").unwrap();
    }
    stdin.flush().unwrap();
    let mut reader = BufReader::new(child.stdout.take().unwrap());
    let mut seen = std::collections::BTreeSet::new();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
    while seen.len() < 5 && std::time::Instant::now() < deadline {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap() == 0 {
            break;
        }
        let value: Value = serde_json::from_str(&line).unwrap();
        if let Some(id) = value["id"].as_i64() {
            if id == 3 || id == 4 {
                assert_eq!(value["error"]["code"], -32700, "{value}");
            }
            seen.insert(id);
        }
    }
    drop(stdin);
    let _ = child.kill();
    assert_eq!(seen.into_iter().collect::<Vec<_>>(), vec![1, 2, 3, 4, 5]);
}

#[test]
fn reading_into_a_closed_pipe_does_not_panic() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let long: String = (0..3000).map(|i| format!("Paragraph {i}.\n\n")).collect();
    create(&rt, dir.path(), "long", Some(&long));
    let mut child = Command::new(binary()).arg("read").arg(dir.path().join("long.underleaf")).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
    drop(child.stdout.take());
    let output = child.wait_with_output().unwrap();
    assert!(!String::from_utf8_lossy(&output.stderr).contains("panicked"), "{}", String::from_utf8_lossy(&output.stderr));
}

#[test]
fn a_refused_figure_fence_keeps_its_id() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let created = create(&rt, dir.path(), "fig", Some("See @fig-bad.\n\n```chart {#fig-bad}\n{\"data\": [1, 2,]}\n```\n"));
    assert!(created["diagnostics"].to_string().contains("markdown-fence-invalid"), "{created}");
    let read = call(&rt, "underleaf_read", json!({ "action": "document_read", "target": { "kind": "local", "path": dir.path().join("fig.underleaf") }, "format": "json" }));
    assert!(read["content"].to_string().contains(r#""id":"fig-bad""#), "{read}");
}

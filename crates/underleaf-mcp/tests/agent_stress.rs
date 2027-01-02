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
fn brief_creation_is_native_retryable_and_rejects_bad_shapes_before_saving() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let mut brief: Value = serde_json::from_str(include_str!("../../../scripts/performance/fixtures/triage.json")).unwrap();
    brief.as_object_mut().unwrap().remove("pages");
    let input = json!({"action":"create","fileName":"pilot","operationId":"new-pilot","brief":brief});
    let first = call(&rt,"underleaf_document",input.clone());
    assert_eq!(first["diagnostics"], json!([]), "{first}");
    let snapshot = rt.capture("pilot.underleaf").unwrap();
    let nodes = &snapshot.document.content;
    assert_eq!(nodes[2]["type"], "p");
    let metrics = nodes[2]["children"].as_array().unwrap();
    let metric_text: Vec<&str> = metrics.iter().map(|leaf| leaf["text"].as_str().unwrap()).collect();
    assert_eq!(
        metric_text,
        [
            "−7 pp",
            " Change in escalation rate",
            " · ",
            "50 hours",
            " Monthly capacity released",
            " · ",
            "$1,800",
            " Monthly value at May volume",
        ]
    );
    for index in [0, 3, 6] {
        assert_eq!(metrics[index]["bold"], true, "{metrics:?}");
    }
    assert_eq!(nodes[3]["children"][0]["children"][1]["type"],"table");
    assert_eq!(nodes[3]["children"][1]["children"][1]["type"],"barchart");
    let retry = call(&rt,"underleaf_document",input);
    assert_eq!(retry["target"],first["target"],"{retry}");
    assert_eq!(rt.capture("pilot.underleaf").unwrap().file_digest,snapshot.file_digest);
    for bad in [
        json!({"title":"Test","chart":{"title":"Count","labels":["A","B"],"values":[1]}}),
        json!({"title":"Test","comparison":{"title":"Count","headers":["A","B"],"rows":[["1"]]}}),
        json!({"title":"Test","typo":"lost"}),
        json!({"title":"Test","summary":"OK","pages":0}),
    ] {
        let out = call(&rt,"underleaf_document",json!({"action":"create","fileName":"bad","brief":bad}));
        assert_eq!(error_code(&out),Some("INVALID_INPUT"),"{out}");
        assert!(!dir.path().join("bad.underleaf").exists());
    }
}

#[test]
fn structured_and_markdown_drafts_share_defaults_regardless_of_category() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    create(&rt, dir.path(), "plain", Some("Hello"));
    let defaults = rt.capture("plain.underleaf").unwrap().document.publishing;
    assert_eq!(defaults, underleaf_engine::new_document_publishing());
    for category in ["proposal", "lesson", "other"] {
        let result = call(&rt, "underleaf_document", json!({
            "action":"create","fileName":category,
            "brief":{"title":"Hello","intent":category,"summary":"Hello"}
        }));
        let mut publishing = rt.capture(&format!("{category}.underleaf")).unwrap().document.publishing;
        assert_eq!(publishing.remove("frontMatter"), Some(json!({"title":"Hello"})), "{result}");
        assert_eq!(publishing, defaults);
    }
}

#[test]
fn desktop_brief_requires_a_blank_current_page_and_supports_undo() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let created = call(&rt, "underleaf_document", json!({"action":"create","fileName":"blank",
        "publishing":{"theme":"humanities","fontSize":14}}));
    let rt = rt.scoped(Some(dir.path().join("blank.underleaf")));
    let mut req = json!({"action":"compose_brief","expectedRevision":created["expectedRevision"],
        "brief":{"title":"Plan","summary":"Keep this content."}});
    let first = call(&rt,"underleaf_apply",req.clone());
    assert_eq!(first["ok"],true,"{first}");
    let settings = rt.capture("blank.underleaf").unwrap().document.publishing;
    assert_eq!(settings["theme"], "humanities");
    assert_eq!(settings["fontSize"], 14);
    let stale = call(&rt,"underleaf_apply",req.clone());
    assert_eq!(error_code(&stale),Some("STALE_REVISION"),"{stale}");
    req["expectedRevision"] = first["expectedRevision"].clone();
    let second = call(&rt,"underleaf_apply",req);
    assert_eq!(error_code(&second),Some("INVALID_INPUT"),"{second}");
    let undo = call(&rt,"underleaf_history",json!({"action":"undo","expectedRevision":first["expectedRevision"],"steps":1}));
    assert_eq!(rt.capture("blank.underleaf").unwrap().document.content[0]["children"],json!([{"text":""}]),"{undo}");
}

#[test]
fn stdin_detects_a_brief_but_can_also_print_json_as_prose() {
    let dir = tempfile::tempdir().unwrap();
    let build = |options: &[&str], text: &str| {
        let mut child = Command::new(env!("CARGO_BIN_EXE_underleaf"))
            .current_dir(dir.path()).args(["build","-","--out","demo.underleaf"]).args(options)
            .stdin(Stdio::piped()).stdout(Stdio::null()).spawn().unwrap();
        child.stdin.take().unwrap().write_all(text.as_bytes()).unwrap();
        child.wait().unwrap().success()
    };
    let read = || serde_json::from_slice::<Value>(&std::fs::read(dir.path().join("demo.underleaf")).unwrap()).unwrap();
    let brief = r#"{"title":"Art","summary":"Six classes."}"#;
    assert!(build(&[], brief));
    assert_eq!(read()["content"][0]["children"][0]["text"], "Six classes.");
    assert!(build(&["--format","markdown"], brief));
    assert!(read()["content"][0]["children"][0]["text"].as_str().unwrap().contains("summary"));
    let before = read();
    assert!(!build(&["--format","json"], "{broken"));
    assert_eq!(read(), before);
}

#[test]
fn build_reports_source_and_file_errors_and_leaves_only_the_document() {
    let dir = tempfile::tempdir().unwrap();
    let build = |md: &str| {
        let mut process = Command::new(env!("CARGO_BIN_EXE_underleaf"))
            .current_dir(dir.path()).args(["build","-","--root",".","--out","paper.underleaf"])
            .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        process.stdin.take().unwrap().write_all(md.as_bytes()).unwrap();
        let out = process.wait_with_output().unwrap();
        (out.status.code(), serde_json::from_slice::<Value>(&out.stdout).unwrap())
    };
    let (status, result) = build("---\ntheme: typo\n---\n\n![Photo](missing.png)");
    assert_eq!(status, Some(2), "{result}");
    for code in ["front-matter-invalid", "image-unavailable"] {
        assert!(result["diagnostics"].as_array().unwrap().iter().any(|d| d["code"] == code), "{result}");
    }
    let (status, result) = build("---\ntheme: report\n---\n\nContent.");
    assert_eq!(status, Some(0), "{result}");
    assert_eq!(dir.path().read_dir().unwrap().count(), 1);
    let rt = Runtime::new(dir.path());
    let next = call(&rt, "underleaf_apply", json!({"action":"insert_markdown","target":result["target"],
        "expectedRevision":result["expectedRevision"],"markdown":"Next."}));
    assert_eq!(next["ok"], true, "{next}");
}

#[test]
fn build_checks_all_destinations_and_options_before_publishing() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("project");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(root.join("paper.md"), "Keep me").unwrap();
    let refused = |args: &[&str]| {
        let out = Command::new(env!("CARGO_BIN_EXE_underleaf")).arg("--root").arg(&root)
            .args(["build", "paper.md"]).args(args).output().unwrap();
        assert_eq!(out.status.code(), Some(1), "{args:?}");
        assert!(!out.stderr.is_empty());
        assert_eq!(std::fs::read_to_string(root.join("paper.md")).unwrap(), "Keep me");
        assert!(!root.join("paper.underleaf").exists());
    };
    for opts in [["--out","paper.md"], ["--pdf","paper.md"], ["--page","3"],
                 ["--out","../outside.underleaf"], ["--pdf","../new/file.pdf"]] {
        refused(&opts);
    }
    refused(&["--out"]);
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(dir.path(), root.join("link")).unwrap();
        refused(&["--out","link/outside.underleaf"]);
    }
    assert!(!dir.path().join("outside.underleaf").exists());
    assert!(!dir.path().join("new").exists());
}

#[test]
fn retrying_create_after_an_edit_never_rewrites_or_removes_the_file() {
    for starter in [None, Some("report")] {
        let dir = tempfile::tempdir().unwrap();
        let rt = Runtime::new(dir.path());
        let mut request = json!({"action":"create","fileName":"saved","operationId":"a".repeat(128),
            "starter":starter,"markdown":"First draft.","publishing":{"theme":"report"}});
        let created = call(&rt, "underleaf_document", request.clone());
        assert_eq!(created["ok"], true, "{created}");
        let target = &created["target"];
        let edit = call(&rt, "underleaf_apply", json!({"action":"insert_markdown","markdown":"Added later.",
            "target":target,"expectedRevision":created["expectedRevision"]}));
        assert_eq!(edit["ok"], true, "{edit}");
        let file = dir.path().join("saved.underleaf");
        let saved = std::fs::read(&file).unwrap();
        let restarted = Runtime::new(dir.path());
        assert_eq!(call(&restarted,"underleaf_document",request.clone()), created);
        request["markdown"] = json!("Other content.");
        assert_eq!(error_code(&call(&restarted,"underleaf_document",request)), Some("OPERATION_ID_REUSED"));
        assert_eq!(std::fs::read(file).unwrap(), saved);
    }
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
fn refused_create_preserves_unrelated_files_with_the_same_prefix() {
    let dir = tempfile::tempdir().unwrap();
    let backup = dir.path().join(".draft.underleaf.backup");
    std::fs::write(&backup, "Keep me").unwrap();
    let rt = Runtime::new(dir.path());
    let refused = call(&rt, "underleaf_document", json!({"action":"create","fileName":"draft","publishing":{"theme":"typo"}}));
    assert!(error_code(&refused).is_some(), "{refused}");
    assert!(!dir.path().join("draft.underleaf").exists());
    assert_eq!(std::fs::read_to_string(backup).unwrap(), "Keep me");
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
    let journals = || std::fs::read_dir(&operations).unwrap().flatten().filter(|e| !e.file_name().to_string_lossy().ends_with(".lock")).count();
    let before = journals();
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
    assert_eq!(journals(), before, "the refused write left a pending journal");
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
        r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"underleaf_read","arguments":{"action":"reference","note":"lone \ud800 surrogate"}}}"#.to_string(),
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

#[test]
fn check_names_what_prints_badly() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let markdown = "$$\n$$\n\n```mermaid\nnotadiagram\n```\n\n```mermaid\n```\n\n![Web](https://example.com/a.png)\n\n![Gone](missing.png)\n\n![Out](../secret.png)\n";
    create(&rt, dir.path(), "bad", Some(markdown));
    let check = call(&rt, "underleaf_read", json!({ "action": "document_check", "target": { "kind": "local", "path": dir.path().join("bad.underleaf") } }));
    let codes: Vec<&str> = check["diagnostics"].as_array().unwrap().iter().filter_map(|d| d["code"].as_str()).collect();
    assert_eq!(codes.iter().filter(|c| **c == "mermaid-invalid").count(), 2, "{check}");
    assert_eq!(codes.iter().filter(|c| **c == "image-unavailable").count(), 3, "{check}");
    assert!(codes.contains(&"equation-empty"), "{check}");
}

#[test]
fn an_unclosed_fence_or_div_is_named() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let created = create(&rt, dir.path(), "open", Some("Intro.\n\n```python\nx = 1\n\n## Swallowed\n\nText."));
    assert!(created["diagnostics"].to_string().contains("markdown-fence-unclosed"), "{created}");
    let created = create(&rt, dir.path(), "div", Some("::: {.callout}\nA note.\n\nMore text."));
    assert!(created["diagnostics"].to_string().contains("markdown-div-unclosed"), "{created}");
}

#[test]
fn latex_brackets_inside_a_display_block_after_an_id_close() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    create(&rt, dir.path(), "eq", Some("$$\n\\int_0^1 x\\,dx\n$$ {#eq-y}\n\nAnd\n\n$$\n\\[\nx = 1\n\\]\n$$\n"));
    let read = call(&rt, "underleaf_read", json!({ "action": "document_read", "target": { "kind": "local", "path": dir.path().join("eq.underleaf") }, "format": "json" }));
    let text = read["content"].to_string();
    assert!(text.contains(r#""texExpression":"x = 1""#), "{text}");
}

#[test]
fn a_damaged_file_is_named_in_lists_and_restored_from_history() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    create(&rt, dir.path(), "good", Some("Fine."));
    create(&rt, dir.path(), "hurt", Some("Version one."));
    let file = dir.path().join("hurt.underleaf");
    let bytes = std::fs::read(&file).unwrap();
    std::fs::write(&file, &bytes[..100]).unwrap();
    let list = call(&rt, "underleaf_read", json!({ "action": "document_list", "scope": { "kind": "local", "rootPath": dir.path() } }));
    assert_eq!(list["documents"].as_array().map(Vec::len), Some(1), "{list}");
    assert_eq!(list["unreadable"].as_array().map(Vec::len), Some(1), "{list}");
    let target = json!({ "kind": "local", "path": file });
    let restored = call(&rt, "underleaf_history", json!({ "action": "restore", "target": target, "snapshotId": "v2" }));
    assert_eq!(restored["recovered"], true, "{restored}");
    let read = call(&rt, "underleaf_read", json!({ "action": "document_read", "target": target, "format": "compact" }));
    assert!(read.to_string().contains("Version one."), "{read}");
    assert!(std::fs::read_dir(dir.path()).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with("hurt.underleaf.damaged-")));
}

#[test]
fn a_missing_file_is_not_found_and_leaves_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let target = json!({ "kind": "local", "path": dir.path().join("ghost.underleaf") });
    let deleted = call(&rt, "underleaf_document", json!({ "action": "delete", "target": target, "expectedRevision": { "fileDigest": "abcd" }, "confirmPermanent": true }));
    assert_eq!(error_code(&deleted), Some("TARGET_NOT_FOUND"), "{deleted}");
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[test]
fn an_agent_given_one_document_cannot_change_or_delete_the_others() {
    let dir = tempfile::tempdir().unwrap();
    let open = Runtime::new(dir.path());
    let a = create(&open, dir.path(), "a", Some("Mine."));
    let b = create(&open, dir.path(), "b", Some("Theirs."));
    let rt = Runtime::new(dir.path()).scoped(Some(dir.path().join("a.underleaf")));
    let target_b = json!({ "kind": "local", "path": dir.path().join("b.underleaf") });
    let create = create(&rt, dir.path(), "new", Some("A new file."));
    assert_eq!(error_code(&create), Some("FORBIDDEN"), "{create}");
    let duplicate = call(&rt, "underleaf_document", json!({ "action": "duplicate", "target": a["target"], "expectedRevision": a["expectedRevision"] }));
    assert_eq!(error_code(&duplicate), Some("FORBIDDEN"), "{duplicate}");
    let share = call(&rt, "underleaf_document", json!({ "action": "share", "target": target_b }));
    assert_eq!(error_code(&share), Some("FORBIDDEN"), "{share}");
    let share_own = call(&rt, "underleaf_document", json!({ "action": "share", "target": a["target"] }));
    assert_eq!(error_code(&share_own), Some("FORBIDDEN"), "{share_own}");
    let unshare_own = call(&rt, "underleaf_document", json!({ "action": "share", "enabled": false, "target": a["target"] }));
    assert_eq!(error_code(&unshare_own), Some("FORBIDDEN"), "{unshare_own}");
    let delete = call(&rt, "underleaf_document", json!({ "action": "delete", "target": target_b, "expectedRevision": b["expectedRevision"], "confirmPermanent": true }));
    assert_eq!(error_code(&delete), Some("FORBIDDEN"), "{delete}");
    let edit = call(&rt, "underleaf_apply", json!({ "action": "operations", "target": target_b, "expectedRevision": b["expectedRevision"], "operations": [{ "name": "replaceText", "args": { "find": "Theirs", "replace": "Gone" } }] }));
    assert_eq!(error_code(&edit), Some("FORBIDDEN"), "{edit}");
    assert!(dir.path().join("b.underleaf").exists());
    // Reading the other document, and writing the open one, still work.
    let read = call(&rt, "underleaf_read", json!({ "action": "document_read", "target": target_b, "format": "compact" }));
    assert!(error_code(&read).is_none(), "{read}");
    let a = call(&rt, "underleaf_read", json!({ "action": "document_read", "target": { "kind": "local", "path": dir.path().join("a.underleaf") } }));
    let mine = call(&rt, "underleaf_apply", json!({ "action": "operations", "target": { "kind": "local", "path": dir.path().join("a.underleaf") }, "expectedRevision": a["expectedRevision"], "operations": [{ "name": "replaceText", "args": { "find": "Mine", "replace": "Ours" } }] }));
    assert!(error_code(&mine).is_none(), "{mine}");
}

fn text_of(rt: &Runtime, file: &std::path::Path) -> (String, Value) {
    let read = call(rt, "underleaf_read", json!({ "action": "document_read", "target": { "kind": "local", "path": file }, "format": "compact" }));
    (read.to_string(), read)
}

#[test]
fn undo_right_after_a_restore_takes_the_restore_back() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let created = create(&rt, dir.path(), "u", Some("S0"));
    let file = dir.path().join("u.underleaf");
    let target = json!({ "kind": "local", "path": file });
    let mut digest = created["expectedRevision"]["fileDigest"].clone();
    for n in 1..=4 {
        let applied = call(&rt, "underleaf_apply", json!({ "action": "operations", "target": target, "expectedRevision": { "fileDigest": digest }, "operations": [{ "name": "replaceText", "args": { "find": format!("S{}", n - 1), "replace": format!("S{n}") } }] }));
        assert!(error_code(&applied).is_none(), "{applied}");
        digest = applied["expectedRevision"]["fileDigest"].clone();
    }
    let list = call(&rt, "underleaf_read", json!({ "action": "history_list", "target": target, "limit": 50 }));
    let versions = list["snapshots"].as_array().or(list["versions"].as_array()).unwrap_or_else(|| panic!("{list}")).clone();
    let s2 = versions.iter().find(|v| call(&rt, "underleaf_read", json!({ "action": "history_read", "target": target, "snapshotId": v["snapshotId"] })).to_string().contains("S2")).unwrap_or_else(|| panic!("{list}"));
    let restored = call(&rt, "underleaf_history", json!({ "action": "restore", "target": target, "snapshotId": s2["snapshotId"], "expectedRevision": { "fileDigest": digest } }));
    assert!(error_code(&restored).is_none(), "{restored}");
    assert!(text_of(&rt, &file).0.contains("S2"));
    let undone = call(&rt, "underleaf_history", json!({ "action": "undo", "target": target, "expectedRevision": { "fileDigest": restored["fileDigest"] }, "reason": "Review feedback" }));
    assert!(error_code(&undone).is_none(), "{undone}");
    let (text, _) = text_of(&rt, &file);
    assert!(text.contains("S4"), "{text}");
    let list = call(&rt, "underleaf_read", json!({ "action": "history_list", "target": target }));
    assert!(list.to_string().contains("Review feedback"), "{list}");
    // Undoing again keeps walking back, past the restore: the version before S4.
    let again = call(&rt, "underleaf_history", json!({ "action": "undo", "target": target, "expectedRevision": { "fileDigest": undone["fileDigest"] } }));
    assert!(error_code(&again).is_none(), "{again}");
    assert!(text_of(&rt, &file).0.contains("S3"), "{}", text_of(&rt, &file).0);
}

#[test]
fn a_snapshot_takes_the_revision_read_returns() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    create(&rt, dir.path(), "r", Some("One."));
    let file = dir.path().join("r.underleaf");
    let read = call(&rt, "underleaf_read", json!({ "action": "document_read", "target": { "kind": "local", "path": file }, "format": "json" }));
    let revision = read["revision"].as_str().unwrap_or_else(|| panic!("{read}")).to_string();
    let snap = call(&rt, "underleaf_history", json!({ "action": "snapshot", "target": { "kind": "local", "path": file }, "expectedRevision": { "revision": revision }, "reason": "before" }));
    assert!(error_code(&snap).is_none(), "{snap}");
}

#[test]
fn tool_and_read_take_a_relative_path_the_same_way() {
    let dir = tempfile::tempdir().unwrap();
    let docs = dir.path().join("docs");
    let elsewhere = dir.path().join("elsewhere");
    std::fs::create_dir_all(&docs).unwrap();
    std::fs::create_dir_all(&elsewhere).unwrap();
    let run = |args: &[&str], input: &str| {
        let mut child = Command::new(binary()).args(args).current_dir(&elsewhere).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        child.stdin.take().unwrap().write_all(input.as_bytes()).unwrap();
        String::from_utf8(child.wait_with_output().unwrap().stdout).unwrap()
    };
    let created = run(&["tool", "underleaf_document", "-"], r#"{"action":"create","scope":{"kind":"local","rootPath":"../docs"},"fileName":"a.underleaf","title":"Relative","markdown":"Hi"}"#);
    assert!(created.contains("\"ok\": true"), "{created}");
    let by_tool = run(&["tool", "underleaf_read", "-"], r#"{"action":"document_read","target":{"kind":"local","path":"../docs/a.underleaf"}}"#);
    let by_read = run(&["read", "../docs/a.underleaf"], "");
    let by_string = run(&["tool", "underleaf_read", "-"], r#"{"action":"document_read","target":"../docs/a.underleaf"}"#);
    assert_eq!(by_string, by_tool);
    assert!(by_tool.contains("\"title\": \"Relative\""), "{by_tool}");
    assert!(by_read.contains("\"title\": \"Relative\""), "{by_read}");
    let markdown = run(&["read", "../docs/a.underleaf", "--format", "markdown"], "");
    let compact = run(&["read", "../docs/a.underleaf", "--compact"], "");
    assert_eq!(markdown, compact);
    assert!(markdown.contains("\n\nHi {#"), "{markdown}");
}

#[cfg(unix)]
#[test]
fn export_checks_the_printed_revision_even_if_an_editor_saves_during_print() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    create(&rt, dir.path(), "demo", Some("![Photo](missing.png)"));
    create(&rt, dir.path(), "next", Some("Fixed."));
    let printer = dir.path().join("printer");
    std::fs::write(&printer, r#"#!/bin/sh
set -e
request=${1#--underleaf-export=}
cp "$TEST_DOCS/next.underleaf" "$TEST_DOCS/demo.underleaf"
echo '%PDF-1.4' > "${request%/*}/document.pdf"
echo '{"pageCount":1,"byteLength":9}' > "${request%/*}/result.json"
"#).unwrap();
    std::fs::set_permissions(&printer, std::fs::Permissions::from_mode(0o700)).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_underleaf")).current_dir(dir.path())
        .env("UNDERLEAF_APP", printer).env("TEST_DOCS", dir.path())
        .args(["export", "demo.underleaf"]).output().unwrap();
    assert!(output.status.success(), "{output:?}");
    assert!(String::from_utf8_lossy(&output.stderr).contains("1 problem prints"), "{output:?}");
    assert_eq!(rt.check("demo.underleaf").unwrap()["diagnostics"], json!([]));
}

#[cfg(unix)]
#[test]
fn legacy_printer_cannot_pass_off_page_one_as_a_selected_sheet() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    create(&rt, dir.path(), "demo", Some("Text"));
    let printer = dir.path().join("legacy");
    std::fs::write(&printer, r#"#!/bin/sh
request=${1#--underleaf-export=}
echo '{"pageCount":2,"layout":{"positions":[]},"contactSheet":"data:image/png;base64,d3Jvbmc="}' > "${request%/*}/result.json"
"#).unwrap();
    std::fs::set_permissions(&printer, std::fs::Permissions::from_mode(0o700)).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_underleaf")).current_dir(dir.path())
        .env("UNDERLEAF_APP", printer).args(["preview","demo.underleaf","--pages","2,1"]).output().unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stdout).contains("tile selected pages"), "{output:?}");
    assert!(!dir.path().join("demo-preview.png").exists());
    let output = Command::new(env!("CARGO_BIN_EXE_underleaf")).current_dir(dir.path())
        .env("UNDERLEAF_APP", dir.path().join("legacy")).args(["layout","demo.underleaf","--quality"]).output().unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stdout).contains("quality checks"));
}

#[test]
fn stale_layout_requests_stop_before_printing_or_saving() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let doc = create(&rt, dir.path(), "layout", Some("Text"));
    for (tool, action) in [("underleaf_read","document_layout"), ("underleaf_read","document_preview"), ("underleaf_apply","optimize_layout")] {
        let response = call(&rt,tool,json!({"action":action,"target":doc["target"],"expectedRevision":{"fileDigest":"0".repeat(64)}}));
        assert_eq!(error_code(&response),Some("STALE_REVISION"),"{response}");
    }
}

#[cfg(unix)]
#[test]
fn optimization_measures_before_saving_and_refuses_new_problems() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    create(&rt, dir.path(), "demo", Some("---\nstyle: {accent: \"#123456\"}\n---\n\nKeep this."));
    let printer = dir.path().join("printer");
    std::fs::write(&printer, r#"#!/bin/sh
request=${1#--underleaf-export=}
if grep -q '"spacing":"tight"' "$request"; then
  if [ -n "$BAD" ]; then
    echo '{"pageCount":1,"layout":{"positions":[],"quality":{"errors":1,"warnings":0,"issues":[{"code":"text-clipped","severity":"error"}],"reviewPages":[1]}}}'
  else
    echo '{"pageCount":1,"layout":{"positions":[],"quality":{"errors":0,"warnings":0,"issues":[],"reviewPages":[]}}}'
  fi
else
  echo '{"pageCount":2,"layout":{"positions":[],"quality":{"errors":0,"warnings":1,"issues":[{"code":"sparse-last-page","severity":"warning"}],"reviewPages":[2]}}}'
fi > "${request%/*}/result.json"
"#).unwrap();
    std::fs::set_permissions(&printer, std::fs::Permissions::from_mode(0o700)).unwrap();
    let file = dir.path().join("demo.underleaf");
    let original = std::fs::read(&file).unwrap();
    let optimize = |apply: bool, bad: bool| {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_underleaf"));
        cmd.current_dir(dir.path()).env("UNDERLEAF_APP",&printer).env("BAD",if bad { "yes" } else { "" })
            .args(["optimize","demo.underleaf","--target-pages","1"]);
        if apply { cmd.arg("--apply"); }
        let out = cmd.output().unwrap();
        assert!(out.status.success(),"{out:?}");
        serde_json::from_slice::<Value>(&out.stdout).unwrap()
    };
    let plan = optimize(false,false);
    assert_eq!(plan["dryRun"],true);
    assert_eq!(plan["before"]["pageCount"],2);
    assert_eq!(plan["after"]["pageCount"],1,"{plan}");
    assert_eq!(std::fs::read(&file).unwrap(),original);
    let rejected = optimize(true,true);
    assert_eq!(rejected["applied"],false);
    assert_eq!(rejected["targetMet"],false);
    assert_eq!(std::fs::read(&file).unwrap(),original);
    let saved = optimize(true,false);
    assert_eq!(saved["applied"],true,"{saved}");
    assert_eq!(saved["proposedOperations"],plan["proposedOperations"]);
    let after = rt.capture("demo.underleaf").unwrap().document;
    assert_eq!(after.publishing["style"]["accent"],"#123456");
    assert_eq!(after.publishing["style"]["spacing"],"tight");
    assert_eq!(after.content[0]["children"][0]["text"],"Keep this.");
}

use serde_json::{Value, json};
use underleaf_mcp::Runtime;

fn call(rt: &Runtime, tool: &str, input: Value) -> Value {
    let out = rt.call(tool, &input);
    assert!(!out.is_error, "{}", out.text);
    out.structured.unwrap_or_else(|| json!(out.text))
}

#[test]
fn section_pages_stay_inside_the_heading_and_include_subsections() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let doc = call(
        &rt,
        "underleaf_document",
        json!({"action":"create","scope":{"kind":"local","rootPath":dir.path().canonicalize().unwrap()},
        "title":"Sections","markdown":"# One\n\nHello\n\n## Two\n\nMore\n\n# Three"}),
    );
    let target = &doc["target"];
    let outline = call(
        &rt,
        "underleaf_read",
        json!({"action":"document_outline","target":target}),
    );
    let section = call(
        &rt,
        "underleaf_read",
        json!({"action":"document_section","target":target,
        "headingId":outline["headings"][0]["headingId"],"offset":1}),
    );
    let text = section.as_str().unwrap();
    assert!(
        text.contains("More") && !text.contains("Three") && text.contains("\"total\":4"),
        "{text}"
    );
    let scoped = rt.scoped(Some(dir.path().join("Sections.underleaf")));
    let result = scoped.call(
        "underleaf_document",
        &json!({"action":"draft","scope":{"kind":"local","rootPath":dir.path().canonicalize().unwrap()}}),
    );
    assert!(result.text.contains("FORBIDDEN"));
}

#[test]
fn suggestions_wait_for_acceptance_and_dont_follow_changed_text() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let doc = call(
        &rt,
        "underleaf_document",
        json!({"action":"create","scope":{"kind":"local","rootPath":rt.root},
        "title":"Notes","markdown":"We launch tomorrow."}),
    );
    let target = &doc["target"];
    let path = rt.resolve(target["path"].as_str().unwrap()).unwrap();
    let snap = || rt.capture(target["path"].as_str().unwrap()).unwrap();
    let block = snap().document.content[0]["id"].clone();
    let suggest = || {
        call(
            &rt,
            "underleaf_apply",
            json!({"action":"suggest_change","target":target,"blockId":block,
        "text":"Confirm timing","quote":"tomorrow","replacement":"Monday"}),
        )
    };
    let a = suggest();
    let b = suggest();
    assert!(snap().document.content[0].to_string().contains("tomorrow"));
    let accept = |id: &Value| {
        underleaf_engine::review::command(
            &path,
            &json!({"action":"accept_suggestion","threadId":id}),
            false,
        )
    };
    accept(&a["threadId"]).unwrap();
    assert!(snap().document.content[0].to_string().contains("Monday"));
    assert!(accept(&b["threadId"]).is_err());
    let list = call(
        &rt,
        "underleaf_read",
        json!({"action":"comment_list","target":target}),
    );
    assert_eq!(list["threads"][1]["detached"], true);
}

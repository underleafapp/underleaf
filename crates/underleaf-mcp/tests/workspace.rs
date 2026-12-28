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
        json!({"action":"document_read","mode":"outline","target":target}),
    );
    let section = call(
        &rt,
        "underleaf_read",
        json!({"action":"document_read","mode":"section","target":target,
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
        &json!({"action":"create","open":true,"scope":{"kind":"local","rootPath":dir.path().canonicalize().unwrap()}}),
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

#[test]
fn undo_groups_keeps_later_author_edits() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let doc = call(
        &rt,
        "underleaf_document",
        json!({"action":"create","scope":{"kind":"local","rootPath":rt.root},"title":"Draft","markdown":"First\n\nSecond"}),
    );
    let target = &doc["target"];
    let path = rt.resolve(target["path"].as_str().unwrap()).unwrap();
    let change = |a: &str, b: &str, id: &str| {
        let current = rt.capture(target["path"].as_str().unwrap()).unwrap();
        let output = call(
            &rt,
            "underleaf_apply",
            json!({"action":"operations","reviewId":id,"target":target,"expectedRevision":{"fileDigest":current.file_digest},
            "operations":[{"name":"replaceText","args":{"find":a,"replace":b}}]}),
        );
        assert_eq!(output["reviewId"], id, "{output}");
    };
    change("First", "Opening", "one");
    change("Second", "Conclusion", "one");
    change("Conclusion", "Author text", "two");
    let originals = underleaf_engine::review::command(
        &path,
        &json!({"action":"review_originals","reviewId":"one"}),
        false,
    )
    .unwrap();
    let doc_now = rt.capture(target["path"].as_str().unwrap()).unwrap();
    let second = doc_now.document.content[1]["id"].as_str().unwrap();
    assert!(originals["blocks"][second]["before"].to_string().contains("Second"), "{originals}");
    assert_eq!(originals["blocks"][second]["prev"], doc_now.document.content[0]["id"]);
    let result = underleaf_engine::review::command(
        &path,
        &json!({"action":"review_undo","reviewId":"one"}),
        false,
    )
    .unwrap();
    assert_eq!(result["kept"], 1);
    let read = call(
        &rt,
        "underleaf_read",
        json!({"action":"document_read","target":target,"format":"markdown"}),
    );
    assert!(
        read.to_string().contains("First") && read.to_string().contains("Author text"),
        "{read}"
    );
    change("First", "Approved", "three");
    change("Author text", "Pending", "three");
    let current = rt.capture(target["path"].as_str().unwrap()).unwrap();
    underleaf_engine::review::command(&path,&json!({"action":"review_accept","reviewId":"three","blockId":current.document.content[0]["id"]}),false).unwrap();
    underleaf_engine::review::command(
        &path,
        &json!({"action":"review_undo","reviewId":"three"}),
        false,
    )
    .unwrap();
    let current = rt.capture(target["path"].as_str().unwrap()).unwrap();
    assert!(current.document.content[0].to_string().contains("Approved"));
    assert!(
        current.document.content[1]
            .to_string()
            .contains("Author text")
    );
}

#[test]
fn starters_use_real_settings_without_sample_copy() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path());
    let list = call(
        &rt,
        "underleaf_read",
        json!({"action":"template_list","source":"bundled","query":"quarterly report"}),
    );
    assert_eq!(list["starters"][0]["id"], "report");
    let doc = call(
        &rt,
        "underleaf_document",
        json!({"action":"create","scope":{"kind":"local","rootPath":rt.root},"starter":"report","title":"Review","markdown":"Our findings."}),
    );
    let snapshot = rt.capture(doc["target"]["path"].as_str().unwrap()).unwrap();
    assert_eq!(snapshot.document.publishing["theme"], "report");
    assert_eq!(snapshot.document.content.len(), 1);
}

/// Gemini through Antigravity sends long nested writes as `[null]` or `[-1]`: the error says what was lost and
/// names the flat writes, which take the same Markdown.
#[test]
fn a_write_whose_operations_were_lost_points_to_the_flat_markdown_actions() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path().canonicalize().unwrap());
    let doc = call(&rt, "underleaf_document", json!({"action":"create","markdown":"# One {#one}\n\nFirst. {#first}"}));
    for lost in [json!([null]), json!([-1]), json!([null, null]), json!([])] {
        let refused = rt.call("underleaf_apply", &json!({"action":"operations","target":doc["target"],"expectedRevision":doc["expectedRevision"],"operations":lost}));
        assert!(refused.is_error && refused.text.contains("insert_markdown") && refused.text.contains("nothing was changed"), "{}", refused.text);
    }
    let inserted = call(&rt, "underleaf_apply", json!({"action":"insert_markdown","target":doc["target"],"expectedRevision":doc["expectedRevision"],
        "markdown":"## Two {#two}\n\nSecond. {#second}","afterId":"one","reason":"Add a section"}));
    assert_eq!(inserted["ok"], true, "{inserted}");
    let replaced = call(&rt, "underleaf_apply", json!({"action":"replace_markdown","target":doc["target"],"expectedRevision":inserted["expectedRevision"],
        "nodeIds":["second"],"markdown":"Rewritten. {#second}"}));
    assert_eq!(replaced["ok"], true, "{replaced}");
    let read = call(&rt, "underleaf_read", json!({"action":"document_read","target":doc["target"],"format":"markdown"}));
    let text = read["markdown"].as_str().or_else(|| read.as_str()).unwrap_or_default();
    assert!(text.contains("Rewritten.") && !text.contains("Second."), "{text}");
    assert!(text.find("Rewritten.") < text.find("First."), "{text}");
}

#[test]
fn yaml_style_knobs_and_create_publishing_work_in_one_shot() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path().canonicalize().unwrap());
    let md = "---\ntitle: Cat Guide\ntheme: editorial\nmargin: compact\nfont-size: 10\ncolumns: 2\njustify: true\nstyle:\n  surface: ivory\n  accent: \"#c2410c\"\n  body-font: lora\n---\n\n## Intro {#intro}\n\nHello cats.\n";
    let created = call(&rt, "underleaf_document", json!({
        "action": "create",
        "title": "Cats",
        "fileName": "cats.underleaf",
        "markdown": md,
        "open": false
    }));
    let snap = rt.capture(created["target"]["path"].as_str().unwrap()).unwrap();
    assert_eq!(snap.document.publishing["theme"], "editorial");
    assert_eq!(snap.document.publishing["margin"], "compact");
    assert_eq!(snap.document.publishing["fontSize"], 10.0);
    assert_eq!(snap.document.publishing["columns"], 2);
    assert_eq!(snap.document.publishing["justify"], true);
    assert_eq!(snap.document.publishing["style"]["bodyFont"], "lora");
    assert_eq!(snap.document.publishing["style"]["accent"], "#c2410c");
    assert_eq!(snap.document.publishing["frontMatter"]["title"], "Cat Guide");

    let created2 = call(&rt, "underleaf_document", json!({
        "action": "create",
        "title": "Styled",
        "fileName": "styled.underleaf",
        "publishing": { "theme": "spec", "margin": "wide" },
        "markdown": "## Scope\n\nOne call.",
        "open": false
    }));
    let snap2 = rt.capture(created2["target"]["path"].as_str().unwrap()).unwrap();
    assert_eq!(snap2.document.publishing["theme"], "spec");
    assert_eq!(snap2.document.publishing["margin"], "wide");
}

#[test]
fn quick_reference_drawing_preview_and_compact_insert_report() {
    let dir = tempfile::tempdir().unwrap();
    let rt = Runtime::new(dir.path().canonicalize().unwrap());
    let quick = call(&rt, "underleaf_read", json!({"action": "reference", "topic": "quick"}));
    assert!(quick["themes"].as_array().is_some_and(|a| !a.is_empty()));
    assert!(quick["styleTokens"]["bodyFont"].is_array());
    assert!(quick["frontMatterYaml"].is_array());

    let drawing_md = "```drawing {#fig-arch}\n{\"shapes\":[{\"kind\":\"rect\",\"id\":\"client\",\"at\":[10,20],\"size\":[20,12],\"label\":\"Client\"},{\"kind\":\"rect\",\"id\":\"server\",\"at\":[60,20],\"size\":[20,12],\"label\":\"Server\"},{\"kind\":\"arrow\",\"from\":\"client.right\",\"to\":\"server.left\",\"label\":\"HTTPS\"}]}\n```\n";
    let doc = call(&rt, "underleaf_document", json!({"action":"create","markdown":drawing_md,"open":false}));
    let preview = call(&rt, "underleaf_read", json!({"action":"drawing_preview","target":doc["target"],"nodeId":"fig-arch"}));
    assert!(preview["svg"].as_str().unwrap().starts_with("<svg"), "{preview}");
    assert!(preview["svg"].as_str().unwrap().contains("HTTPS"), "{preview}");
    assert_eq!(preview["diagnostics"], json!([]));

    let long_para = "word ".repeat(80);
    let inserted = call(&rt, "underleaf_apply", json!({
        "action": "insert_markdown",
        "target": doc["target"],
        "expectedRevision": doc["expectedRevision"],
        "markdown": format!("{} {{#long-p}}", long_para.trim())
    }));
    let block = inserted["edited"]["blocks"].as_array().unwrap().iter().find(|b| b["id"] == "long-p").unwrap();
    assert_eq!(block["inserted"], true, "{block}");
    assert!(block.get("after").is_none(), "{block}");
    assert!(block["chars"].as_u64().unwrap() > 240, "{block}");
}


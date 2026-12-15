use serde_json::{json, Value};
use underleaf_document::state::create_blank_document;
use underleaf_editor::Editor;

fn block(id: &str, text: &str) -> Value {
    json!({ "id": id, "type": "p", "children": [{ "text": text }] })
}

fn write(dir: &std::path::Path, blocks: Vec<Value>) {
    let mut document = create_blank_document("T", "doc-1", "2026-01-01T00:00:00.000Z");
    document.content = blocks;
    std::fs::write(dir.join("d.underleaf"), document.to_file_bytes()).unwrap();
}

fn state(blocks: Vec<Value>, title: &str) -> Value {
    json!({ "content": blocks, "title": title, "publishing": {}, "variables": [] })
}

#[test]
fn saves_the_editors_state_and_records_one_version() {
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), vec![block("a", "one")]);
    let editor = Editor::new(dir.path());
    let opened = editor.open("d.underleaf").unwrap();
    let saved = editor.save("d.underleaf", &state(vec![block("a", "one two")], "T"), &opened.file_digest).unwrap();
    assert!(saved.written && saved.merged.is_none());
    let again = editor.save("d.underleaf", &state(vec![block("a", "one two three")], "T"), &saved.file_digest).unwrap();
    assert!(again.written);
    let reopened = editor.open("d.underleaf").unwrap();
    assert_eq!(reopened.document["content"][0]["children"][0]["text"], "one two three");
    let versions = underleaf_store::history::list_versions(&dir.path().join("d.underleaf")).unwrap();
    assert_eq!(versions.len(), 2, "the original and one folded editor session");
}

#[test]
fn an_unchanged_state_writes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), vec![block("a", "one")]);
    let editor = Editor::new(dir.path());
    let opened = editor.open("d.underleaf").unwrap();
    let saved = editor.save("d.underleaf", &state(vec![block("a", "one")], "T"), &opened.file_digest).unwrap();
    assert!(!saved.written);
    assert_eq!(saved.file_digest, opened.file_digest);
}

#[test]
fn an_outside_change_to_another_block_is_merged_with_the_editors() {
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), vec![block("a", "one"), block("b", "two")]);
    let editor = Editor::new(dir.path());
    let opened = editor.open("d.underleaf").unwrap();
    // The editor first saves, so history holds the base version.
    let first = editor.save("d.underleaf", &state(vec![block("a", "one!"), block("b", "two")], "T"), &opened.file_digest).unwrap();
    // An agent edits block b and adds c.
    write(dir.path(), vec![block("a", "one!"), block("b", "two (agent)"), block("c", "three")]);
    // The editor, still on `first`, edits a again.
    let saved = editor.save("d.underleaf", &state(vec![block("a", "one!!"), block("b", "two")], "T"), &first.file_digest).unwrap();
    let merged = saved.merged.expect("merged document");
    let texts: Vec<&str> = merged["content"].as_array().unwrap().iter().map(|b| b["children"][0]["text"].as_str().unwrap()).collect();
    assert_eq!(texts, vec!["one!!", "two (agent)", "three"]);
    assert!(saved.kept_editor_blocks.is_empty());
}

#[test]
fn changed_since_reports_only_real_changes() {
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), vec![block("a", "one")]);
    let editor = Editor::new(dir.path());
    let opened = editor.open("d.underleaf").unwrap();
    assert!(editor.changed_since("d.underleaf", &opened.file_digest).unwrap().is_none());
    write(dir.path(), vec![block("a", "changed")]);
    assert!(editor.changed_since("d.underleaf", &opened.file_digest).unwrap().is_some());
}

#[test]
fn both_sides_changing_one_block_keeps_the_editors() {
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), vec![block("a", "one")]);
    let editor = Editor::new(dir.path());
    let opened = editor.open("d.underleaf").unwrap();
    let first = editor.save("d.underleaf", &state(vec![block("a", "mine 1")], "T"), &opened.file_digest).unwrap();
    write(dir.path(), vec![block("a", "theirs")]);
    let saved = editor.save("d.underleaf", &state(vec![block("a", "mine 2")], "T"), &first.file_digest).unwrap();
    assert_eq!(saved.kept_editor_blocks, vec!["a".to_string()]);
    assert_eq!(saved.merged.unwrap()["content"][0]["children"][0]["text"], "mine 2");
}

#[test]
fn versions_list_read_and_checkpoint() {
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), vec![block("a", "one")]);
    let editor = Editor::new(dir.path());
    let opened = editor.open("d.underleaf").unwrap();
    let state = |text: &str| json!({ "content": [block("a", text)], "title": "T", "publishing": opened.document["publishing"], "variables": opened.document["variables"] });
    let saved = editor.save("d.underleaf", &state("two"), &opened.file_digest).unwrap();
    assert!(saved.written);
    editor.checkpoint("d.underleaf", "Before restore").unwrap();
    let list = editor.versions("d.underleaf", None, 50).unwrap();
    let versions = list["versions"].as_array().unwrap();
    assert!(versions.len() >= 2, "{list}");
    assert_eq!(versions[0]["summary"], "Before restore");
    assert_eq!(versions[0]["actor"]["type"], "user");
    assert_eq!(list["currentVersion"], versions[0]["version"]);
    let oldest = versions.last().unwrap()["version"].as_u64().unwrap();
    let read = editor.version("d.underleaf", oldest).unwrap();
    assert_eq!(read["document"]["content"][0]["children"][0]["text"], "one");
    let page = editor.versions("d.underleaf", Some(versions[0]["version"].as_u64().unwrap()), 1).unwrap();
    assert_eq!(page["versions"].as_array().unwrap().len(), 1);
}

#[test]
fn a_page_whose_base_version_was_folded_away_still_merges() {
    // Two pages on one document (two browser tabs on `underleaf open`): both start from the same
    // file; the first page's saves fold into one version, so the second page's base is no longer
    // in history. Its save must still merge, not overwrite the first page's edit.
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), vec![block("a", "one"), block("b", "two")]);
    let editor = Editor::new(dir.path());
    let first = editor.save("d.underleaf", &state(vec![block("a", "one!"), block("b", "two")], "T"), &editor.open("d.underleaf").unwrap().file_digest).unwrap();
    let stale = editor.open("d.underleaf").unwrap().file_digest;
    assert_eq!(stale, first.file_digest);
    let tab_one = editor.save("d.underleaf", &state(vec![block("a", "one!"), block("b", "two (tab one)")], "T"), &first.file_digest).unwrap();
    let _ = editor.save("d.underleaf", &state(vec![block("a", "one!"), block("b", "two (tab one) more")], "T"), &tab_one.file_digest).unwrap();
    let saved = editor.save("d.underleaf", &state(vec![block("a", "one! (tab two)"), block("b", "two")], "T"), &stale).unwrap();
    let merged = saved.merged.expect("merged document");
    let texts: Vec<&str> = merged["content"].as_array().unwrap().iter().map(|b| b["children"][0]["text"].as_str().unwrap()).collect();
    assert_eq!(texts, vec!["one! (tab two)", "two (tab one) more"]);
}

#[test]
fn a_file_deleted_while_open_is_written_back_on_save() {
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), vec![block("a", "one")]);
    let editor = Editor::new(dir.path());
    let opened = editor.open("d.underleaf").unwrap();
    std::fs::remove_file(dir.path().join("d.underleaf")).unwrap();
    let saved = editor.save("d.underleaf", &state(vec![block("a", "one, typed after the delete")], "T"), &opened.file_digest).unwrap();
    assert!(saved.written);
    let reopened = editor.open("d.underleaf").unwrap();
    assert_eq!(reopened.document["content"][0]["children"][0]["text"], "one, typed after the delete");
}

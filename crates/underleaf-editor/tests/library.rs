use underleaf_editor::library::Library;

#[test]
fn creates_lists_and_removes_documents() {
    let dir = tempfile::tempdir().unwrap();
    let library = Library::new(dir.path());
    let blank = library.create("My Notes", None).unwrap();
    assert_eq!(blank, "My Notes.underleaf");
    let report = library.create("", Some("report")).unwrap();
    assert!(report.ends_with(".underleaf"));
    let listed = library.list(&[], false);
    assert_eq!(listed["files"].as_array().unwrap().len(), 2);
    library.trash(&blank).unwrap();
    assert_eq!(library.list(&[], false)["files"].as_array().unwrap().len(), 1);
    assert_eq!(library.list(&[], true)["files"].as_array().unwrap().len(), 1);
    library.delete(&blank).unwrap();
    assert!(!dir.path().join(&blank).exists());
}

#[test]
fn a_template_document_carries_its_settings_and_the_persons_title() {
    let dir = tempfile::tempdir().unwrap();
    let library = Library::new(dir.path());
    let path = library.create("Q3 Review", Some("report")).unwrap();
    let document: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.path().join(path)).unwrap()).unwrap();
    assert_eq!(document["title"], "Q3 Review");
    assert_eq!(document["publishing"]["theme"], "report");
    assert_eq!(document["publishing"]["frontMatter"]["title"], "Q3 Review");
    assert!(document["content"].as_array().unwrap().len() > 3);
}

#[test]
fn offers_every_starter_template_with_a_preview() {
    let dir = tempfile::tempdir().unwrap();
    let templates = Library::new(dir.path()).templates();
    let list = templates["templates"].as_array().unwrap();
    assert_eq!(list.len(), 6);
    assert!(list.iter().all(|t| !t["blocks"].as_array().unwrap().is_empty()));
}

#[test]
fn rename_duplicate_and_pack_round_trip() {
    let dir = tempfile::tempdir().unwrap();
    let library = Library::new(dir.path());
    let path = library.create("Draft", None).unwrap();
    let renamed = library.rename(&path, "Final", true).unwrap();
    assert_eq!(renamed["path"], "Final.underleaf");
    let copy = library.duplicate("Final.underleaf").unwrap();
    assert_eq!(copy, "Final copy.underleaf");
    let (bytes, name) = library.export(&copy).unwrap();
    assert!(name.ends_with(".uleaf"));
    let imported = library.import(&bytes).unwrap();
    assert!(imported.ends_with(".underleaf"));
}

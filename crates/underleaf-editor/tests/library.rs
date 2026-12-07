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
    assert_eq!(list.iter().filter(|t| t["source"] == "bundled").count(), 6);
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

fn read(dir: &std::path::Path, path: &str) -> serde_json::Value {
    serde_json::from_slice(&std::fs::read(dir.join(path)).unwrap()).unwrap()
}

#[test]
fn lists_marketplace_templates_after_the_starters() {
    let dir = tempfile::tempdir().unwrap();
    let templates = Library::new(dir.path()).templates();
    let list = templates["templates"].as_array().unwrap();
    let vit = list.iter().find(|t| t["id"] == "vit-assignment").expect("the VIT assignment is in the bundled catalog");
    assert_eq!(vit["source"], "marketplace");
    assert_eq!(vit["category"], "Assignments");
    assert_eq!(vit["blocks"][0]["kind"], "heading");
    assert!(list.iter().take(6).all(|t| t["source"] == "bundled" && t["category"] == "Starters"));
}

#[test]
fn a_catalog_cannot_shadow_a_starter_or_smuggle_bad_ids() {
    let catalog = serde_json::json!({ "version": 1, "templates": [
        { "id": "report", "name": "Fake report", "markdown": "# Hi" },
        { "id": "../escape", "name": "Bad", "markdown": "# Hi" },
        { "id": "no-body", "name": "No body" },
        { "id": "fine-one", "name": "Fine", "description": "ok", "category": "Other", "markdown": "# Hi" },
        { "id": "fine-one", "name": "Duplicate", "markdown": "# Again" },
    ]});
    let ids: Vec<String> = underleaf_editor::library::marketplace_templates(&catalog).iter().map(|t| t["id"].as_str().unwrap().to_string()).collect();
    assert_eq!(ids, ["fine-one"]);
    let dir = tempfile::tempdir().unwrap();
    let library = Library::new(dir.path());
    assert!(library.create_with("X", Some("../escape"), &catalog).is_err());
    let path = library.create_with("", Some("fine-one"), &catalog).unwrap();
    assert_eq!(read(dir.path(), &path)["content"][0]["type"], "h1");
}

/// The VIT assignment: a cover with the logo, the contents alone on the next page, then the section
/// with its code block, so it prints as three pages.
#[test]
fn the_vit_assignment_prints_a_cover_a_contents_page_and_its_section() {
    let dir = tempfile::tempdir().unwrap();
    let library = Library::new(dir.path());
    let path = library.create("Data Structures Lab 1", Some("vit-assignment")).unwrap();
    let document = read(dir.path(), &path);
    let cover = &document["publishing"]["coverPage"];
    assert_eq!(cover["enabled"], true);
    assert!(cover["logo"].as_str().unwrap().starts_with("data:image/png;base64,"));
    let kinds: Vec<&str> = document["content"].as_array().unwrap().iter().map(|n| n["type"].as_str().unwrap()).collect();
    assert_eq!(&kinds[..3], ["toc", "pagebreak", "h1"]);
    assert_eq!(kinds.iter().filter(|k| **k == "h1").count(), 1);
    assert_eq!(kinds.iter().filter(|k| **k == "code_block").count(), 1);

    let fonts = underleaf_typst::Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap();
    let rendered = underleaf_typst::layout(&document, &underleaf_typst::Resources::default(), &fonts).unwrap();
    assert_eq!(rendered.document.pages().len(), 3, "{:?}", rendered.diagnostics);
    if let Ok(out) = std::env::var("UNDERLEAF_TEMPLATE_PDF") {
        std::fs::write(out, underleaf_typst::pdf(&rendered).unwrap()).unwrap();
    }
}

#[test]
fn the_resume_template_makes_a_valid_resume_block_in_latin_modern() {
    let dir = tempfile::tempdir().unwrap();
    let library = Library::new(dir.path());
    let path = library.create("", Some("resume")).unwrap();
    let document: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.path().join(path)).unwrap()).unwrap();
    assert_eq!(document["publishing"]["theme"], "classic");
    assert_eq!(document["content"][0]["type"], "entry");
    assert_eq!(document["content"][0]["kind"], "resume");
}

/// Every marketplace template has to become a valid document that prints.
#[test]
fn every_marketplace_template_creates_and_prints() {
    let dir = tempfile::tempdir().unwrap();
    let library = Library::new(dir.path());
    let fonts = underleaf_typst::Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap();
    let templates = library.templates();
    let market: Vec<_> = templates["templates"].as_array().unwrap().iter().filter(|t| t["source"] == "marketplace").collect();
    assert!(market.len() >= 4);
    for template in market {
        let id = template["id"].as_str().unwrap();
        let path = library.create("", Some(id)).unwrap();
        let document = read(dir.path(), &path);
        let rendered = underleaf_typst::layout(&document, &underleaf_typst::Resources::default(), &fonts).unwrap_or_else(|e| panic!("{id}: {e}"));
        assert!(rendered.document.pages().len() >= 1, "{id}");
    }
}

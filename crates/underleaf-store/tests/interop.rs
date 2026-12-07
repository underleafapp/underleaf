//! History written by the TypeScript store (`gen-history-fixture.ts`) reads here, and Rust appends to it.

use std::fs;
use std::path::Path;

use underleaf_store::history::{Author, AuthorKind, RecordInput, list_versions, read_version, record_version};
use underleaf_store::io::file_digest;

fn copy_dir(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap().flatten() {
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_dir(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

#[test]
fn reads_and_extends_history_written_by_typescript() {
    let dir = tempfile::tempdir().unwrap();
    copy_dir(&Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/ts"), dir.path());
    let file = dir.path().join("doc.underleaf");

    let versions = list_versions(&file).unwrap();
    assert_eq!(versions.iter().map(|v| v.version).collect::<Vec<_>>(), vec![3, 2, 1]);
    assert_eq!(versions[2].author.name.as_deref(), Some("Claude"));
    assert_eq!(versions[2].operation_id.as_deref(), Some("op-1"));
    assert_eq!(versions[0].label.as_deref(), Some("first draft"));
    assert_eq!(versions[1].created_at, "2026-01-02T03:06:05.678Z");

    let (entry, bytes) = read_version(&file, 1).unwrap();
    assert_eq!(entry.file_digest, file_digest(&bytes));
    assert!(String::from_utf8(bytes).unwrap().contains("\"n\": 1"));

    // The file on disk is the head: recording the same bytes adds nothing, new bytes append version 4.
    let head = fs::read(&file).unwrap();
    let same = RecordInput { bytes: &head, author: Author { kind: AuthorKind::Person, name: None }, summary: "x".into(), operation_id: None, label: None, previous: None, coalesce: false, now: None };
    assert_eq!(record_version(&file, &same).unwrap().version, 3);
    let newer = RecordInput { bytes: b"{\"version\":2,\"n\":4}\n", summary: "Rust wrote this".into(), ..same };
    assert_eq!(record_version(&file, &newer).unwrap().version, 4);
    assert_eq!(list_versions(&file).unwrap().len(), 4);
}

#[test]
fn unpacks_a_uleaf_packed_by_typescript() {
    let bytes = fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/paper.uleaf")).unwrap();
    let imported = underleaf_store::uleaf::unpack_uleaf(&bytes).unwrap();
    assert!(!imported.document.title.is_empty());
    assert!(!imported.document.content.is_empty());
    assert_eq!(imported.assets.get("figure.png").map(Vec::as_slice), Some(&[137u8, 80, 78, 71, 1, 2, 3][..]));
}

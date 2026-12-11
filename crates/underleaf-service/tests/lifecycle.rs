//! Lifecycle behaviour, from `local-lifecycle.integration.test.ts`.
use serde_json::{json, Value};
use underleaf_service::contracts::{Actor, Source};
use underleaf_service::lifecycle::Lifecycle;
use underleaf_service::repository::LocalRepository;

fn document() -> Value {
    json!({ "version": 2, "schemaRevision": 2, "id": "native", "title": "Résumé 文档",
        "content": [{ "id": "p", "type": "p", "children": [{ "text": "Original" }] }],
        "publishing": { "fontFamily": "inter" }, "variables": [{ "key": "author", "value": "Ayush" }],
        "createdAt": "2026-10-11T00:00:00.000Z", "updatedAt": "2026-10-11T00:00:00.000Z" })
}

fn setup() -> (tempfile::TempDir, LocalRepository, String) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_string_lossy().into_owned();
    let repository = LocalRepository::new(dir.path());
    (dir, repository, root)
}

fn code(result: Result<Value, underleaf_service::contracts::AgentError>) -> String {
    result.err().map(|e| e.code.to_string()).unwrap_or_else(|| "OK".into())
}

#[test]
fn create_replays_and_refuses_reuse() {
    let (_dir, repository, root) = setup();
    let lifecycle = Lifecycle::new(&repository);
    let actor = Actor::new(Source::Cli);
    let request = json!({ "scope": { "kind": "local", "rootPath": root }, "document": document(), "operationId": "create" });
    let created = lifecycle.create(&request, &actor).unwrap();
    let path = created["target"]["path"].as_str().unwrap().to_string();
    let mut edited = document();
    edited["title"] = json!("Edited later");
    std::fs::write(&path, serde_json::to_string(&edited).unwrap()).unwrap();
    assert_eq!(lifecycle.create(&request, &actor).unwrap(), created);
    let on_disk: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(on_disk["title"], "Edited later");
    let mut other = request.clone();
    other["document"]["variables"] = json!([]);
    assert_eq!(code(lifecycle.create(&other, &actor)), "OPERATION_ID_REUSED");
}

#[test]
fn blank_titles_are_stable_across_retries() {
    let (_dir, repository, root) = setup();
    let lifecycle = Lifecycle::new(&repository);
    let actor = Actor::new(Source::Mcp);
    let request = json!({ "scope": { "kind": "local", "rootPath": root }, "title": "Notes", "operationId": "blank", "fileName": "notes" });
    let first = lifecycle.create(&request, &actor).unwrap();
    assert!(first["target"]["path"].as_str().unwrap().ends_with("notes.underleaf"));
    assert_eq!(lifecycle.create(&request, &actor).unwrap(), first);
    let mut renamed = request.clone();
    renamed["title"] = json!("Other");
    assert_eq!(code(lifecycle.create(&renamed, &actor)), "OPERATION_ID_REUSED");
}

fn fixture() -> (tempfile::TempDir, LocalRepository, String, Value, String) {
    let (dir, repository, root) = setup();
    let created = Lifecycle::new(&repository).create(&json!({ "scope": { "kind": "local", "rootPath": root }, "document": document(), "operationId": "create" }), &Actor::new(Source::Cli)).unwrap();
    let path = created["target"]["path"].as_str().unwrap().to_string();
    let digest = repository.read(&path).unwrap().unwrap().file_digest;
    (dir, repository, root, created["target"].clone(), digest)
}

#[test]
fn duplicate_gets_unique_ids_and_replays_after_source_edits() {
    let (_dir, repository, _root, target, digest) = fixture();
    let lifecycle = Lifecycle::new(&repository);
    let actor = Actor::new(Source::Cli);
    let request = json!({ "target": target, "expectedRevision": { "fileDigest": digest }, "operationId": "duplicate" });
    let result = lifecycle.duplicate(&request, &actor).unwrap();
    let copy: Value = serde_json::from_str(&std::fs::read_to_string(result["target"]["path"].as_str().unwrap()).unwrap()).unwrap();
    assert_ne!(copy["content"][0]["id"], "p");
    assert_eq!(copy["variables"], json!([{ "key": "author", "value": "Ayush" }]));
    assert_eq!(copy["title"], "Résumé 文档 (copy)");
    let renamed = lifecycle.rename(&json!({ "target": target, "expectedRevision": { "fileDigest": digest }, "operationId": "rename", "title": "Source changed" }), &actor).unwrap();
    assert_eq!(renamed["ok"], true);
    assert_eq!(lifecycle.duplicate(&request, &actor).unwrap(), result);
}

#[test]
fn flags_persist_stale_changes_fail_and_restore_works() {
    let (_dir, repository, _root, target, digest) = fixture();
    let lifecycle = Lifecycle::new(&repository);
    let actor = Actor::new(Source::Cli);
    let list = |include: bool| lifecycle.list(&json!({ "scope": { "kind": "local", "rootPath": "." }, "limit": 10, "includeTrashed": include }), &actor).unwrap();
    lifecycle.trash(&json!({ "target": target, "expectedRevision": { "fileDigest": digest }, "operationId": "trash" }), &actor).unwrap();
    assert_eq!(list(false)["documents"], json!([]));
    assert_eq!(list(true)["documents"][0]["trashed"], true);
    assert_eq!(code(lifecycle.restore(&json!({ "target": target, "expectedRevision": { "fileDigest": digest }, "operationId": "restore-stale" }), &actor)), "STALE_REVISION");
    let current = repository.read(target["path"].as_str().unwrap()).unwrap().unwrap().file_digest;
    lifecycle.restore(&json!({ "target": target, "expectedRevision": { "fileDigest": current }, "operationId": "restore" }), &actor).unwrap();
    assert_eq!(list(false)["documents"][0]["trashed"], false);
}

#[test]
fn star_filters_and_cursor_paging() {
    let (_dir, repository, root) = setup();
    let lifecycle = Lifecycle::new(&repository);
    let actor = Actor::new(Source::Website);
    for (n, title) in ["Alpha", "Beta", "Gamma"].iter().enumerate() {
        lifecycle.create(&json!({ "scope": { "kind": "local", "rootPath": root }, "title": title, "operationId": format!("c{n}"), "fileName": title.to_lowercase() }), &actor).unwrap();
    }
    let scope = json!({ "kind": "local", "rootPath": root });
    let first = lifecycle.list(&json!({ "scope": scope, "limit": 2 }), &actor).unwrap();
    assert_eq!(first["documents"].as_array().unwrap().len(), 2);
    assert_eq!(first["truncated"], true);
    let second = lifecycle.list(&json!({ "scope": scope, "limit": 2, "cursor": first["nextCursor"] }), &actor).unwrap();
    assert_eq!(second["documents"][0]["title"], "Gamma");
    assert_eq!(second["truncated"], false);
    assert_eq!(code(lifecycle.list(&json!({ "scope": scope, "query": "x", "cursor": first["nextCursor"] }), &actor)), "INVALID_INPUT");
    let found = lifecycle.list(&json!({ "scope": scope, "query": "bet" }), &actor).unwrap();
    assert_eq!(found["documents"].as_array().unwrap().len(), 1);
    let beta = found["documents"][0].clone();
    let digest = repository.read(beta["target"]["path"].as_str().unwrap()).unwrap().unwrap().file_digest;
    lifecycle.set_starred(&json!({ "target": beta["target"], "expectedRevision": { "fileDigest": digest }, "operationId": "star", "starred": true }), &actor).unwrap();
    assert_eq!(lifecycle.list(&json!({ "scope": scope, "query": "bet" }), &actor).unwrap()["documents"][0]["starred"], true);
}

#[test]
fn delete_removes_the_file_and_replays() {
    let (_dir, repository, _root, target, digest) = fixture();
    let lifecycle = Lifecycle::new(&repository);
    let actor = Actor::new(Source::Cli);
    let request = json!({ "target": target, "expectedRevision": { "fileDigest": digest }, "operationId": "delete" });
    let result = lifecycle.delete(&request, &actor).unwrap();
    assert!(!std::path::Path::new(target["path"].as_str().unwrap()).exists());
    assert_eq!(lifecycle.delete(&request, &actor).unwrap(), result);
    let receipt = lifecycle.find_mutation_receipt(target["path"].as_str().unwrap(), "delete").unwrap().unwrap();
    assert_eq!(receipt["result"], result);
}

#[test]
fn expectations_must_be_a_single_file_digest() {
    let (_dir, repository, _root, target, _digest) = fixture();
    let lifecycle = Lifecycle::new(&repository);
    let actor = Actor::new(Source::Cli);
    let both = json!({ "target": target, "expectedRevision": { "fileDigest": "a", "revision": "b" }, "operationId": "x" });
    assert_eq!(code(lifecycle.trash(&both, &actor)), "INVALID_INPUT");
}

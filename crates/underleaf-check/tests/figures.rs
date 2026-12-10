//! The figure problems an agent can fix: an empty drawing and a flowchart too wide to read.

use serde_json::json;
use underleaf_check::check_document;

#[test]
fn an_empty_drawing_is_an_error() {
    let content = json!([{ "type": "drawing", "id": "fig", "strokes": [], "children": [{ "text": "" }] }]);
    let found = check_document(&content, None);
    assert!(found.iter().any(|d| d.code == "drawing-empty" && d.severity == "error"), "{found:?}");
}

#[test]
fn a_drawing_with_shapes_is_fine() {
    let content = json!([{ "type": "drawing", "id": "fig", "strokes": [], "shapes": [{ "kind": "line", "from": [0, 0], "to": [10, 10] }], "children": [{ "text": "" }] }]);
    assert!(!check_document(&content, None).iter().any(|d| d.code == "drawing-empty"));
}

#[test]
fn a_long_sideways_flowchart_is_flagged() {
    let source = "flowchart LR\n A-->B\n B-->C\n C-->D\n D-->E\n E-->F\n F-->G";
    let content = json!([{ "type": "mermaid", "id": "m", "source": source, "children": [{ "text": "" }] }]);
    assert!(check_document(&content, None).iter().any(|d| d.code == "diagram-too-wide"));
    let top_down = source.replace("LR", "TD");
    let content = json!([{ "type": "mermaid", "id": "m", "source": top_down, "children": [{ "text": "" }] }]);
    assert!(!check_document(&content, None).iter().any(|d| d.code == "diagram-too-wide"));
}

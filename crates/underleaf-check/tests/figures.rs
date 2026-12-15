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

#[test]
fn math_with_a_command_the_renderer_does_not_know_is_an_error() {
    let content = json!([{ "type": "equation", "id": "e", "texExpression": "x = \\undefinedcommand{y} + \\alpha", "children": [{ "text": "" }] }]);
    let found = check_document(&content, None);
    assert!(found.iter().any(|d| d.severity == "error" && d.message.contains("\\undefinedcommand") && !d.message.contains("\\alpha")), "{found:?}");
    let fine = json!([{ "type": "equation", "id": "e", "texExpression": "\\frac{a}{b} \\label{eq:x} \\\\ \\text{ok} \\f{g}{x}", "children": [{ "text": "" }] }]);
    assert!(check_document(&fine, None).iter().all(|d| d.severity != "error"), "{:?}", check_document(&fine, None));
    let defined = json!([{ "type": "equation", "id": "e", "texExpression": "\\newcommand{\\R}{\\mathbb{R}} \\R", "children": [{ "text": "" }] }]);
    assert!(check_document(&defined, None).iter().all(|d| !d.message.contains("does not know")));
}

//! What prints differently from what was written (GitHub issue 142): math KaTeX shows as red source,
//! settings the page ignores, and charts that draw nothing.

use serde_json::{json, Value};
use underleaf_check::check_document;

fn equation(tex: &str) -> Value {
    json!([{ "type": "equation", "id": "eq", "texExpression": tex, "children": [{ "text": "" }] }])
}

fn codes(content: &Value, publishing: Option<&Value>) -> Vec<String> {
    check_document(content, publishing).into_iter().map(|d| format!("{}:{}", d.code, d.severity)).collect()
}

#[test]
fn untrusted_katex_commands_are_flagged() {
    for tex in [r"\href{https://example.com}{x}", r"\url{https://example.com}", r"\htmlClass{a}{x}", r"\includegraphics{a.png}"] {
        let found = check_document(&equation(tex), None);
        assert!(found.iter().any(|d| d.severity == "error" && d.path.is_some()), "{tex}: {found:?}");
    }
}

#[test]
fn valid_latex_shorthand_is_not_an_error() {
    for tex in [r"\frac13", r"\frac{1}{3}", r"\left( x \right)", r"\begin{aligned} a &= b \end{aligned}"] {
        let found = check_document(&equation(tex), None);
        assert!(!found.iter().any(|d| d.severity == "error"), "{tex}: {found:?}");
    }
}

#[test]
fn broken_latex_is_an_error() {
    for tex in [r"\frac{1}{3", r"\begin{aligned} a", r"\left( x", r"\def\a{\a}\a", r"\gdef\a{\a}\a"] {
        let found = check_document(&equation(tex), None);
        assert!(found.iter().any(|d| d.severity == "error"), "{tex}: {found:?}");
    }
}

#[test]
fn settings_the_page_ignores_are_warned_about() {
    let content = json!([{ "type": "p", "id": "p", "children": [{ "text": "x" }] }]);
    let found = codes(&content, Some(&json!({ "fontSize": 0.5, "lineSpacing": 40, "paperSize": "banana" })));
    for code in ["publishing-font-size:warning", "publishing-line-spacing:warning", "publishing-paper-size:warning"] {
        assert!(found.iter().any(|c| c == code), "{code} missing from {found:?}");
    }
    assert!(codes(&content, Some(&json!({ "fontSize": 11, "lineSpacing": 1.4, "paperSize": "us-letter" }))).is_empty());
}

#[test]
fn a_pie_of_no_positive_values_is_flagged() {
    let pie = |data: Value| json!([{ "type": "barchart", "id": "c", "chartType": "pie", "labels": ["a", "b"], "datasets": [{ "label": "x", "data": data }], "children": [{ "text": "" }] }]);
    assert!(codes(&pie(json!([-1, -2])), None).iter().any(|c| c == "chart-empty:warning"));
    assert!(!codes(&pie(json!([1, 2])), None).iter().any(|c| c.starts_with("chart-empty")));
}

#[test]
fn a_drawing_with_millions_of_points_is_warned_about() {
    let points: Vec<Value> = (0..150_000).map(|i| json!([i % 800, i % 600, 0.5])).collect();
    let content = json!([{ "type": "drawing", "id": "d", "strokes": [{ "id": 1, "pen": "pen", "color": "#000", "size": 4, "opacity": 1, "points": points }], "children": [{ "text": "" }] }]);
    assert!(codes(&content, None).contains(&"drawing-too-detailed:warning".to_string()));
}

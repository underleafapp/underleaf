//! The figure problems an agent can fix: an empty drawing and a flowchart too wide to read.

use serde_json::json;
use underleaf_check::check_document;

#[test]
// A warning, not an error: the slash menu inserts an empty drawing, and `check` must not fail on it.
fn an_empty_drawing_is_a_warning() {
    let content = json!([{ "type": "drawing", "id": "fig", "strokes": [], "children": [{ "text": "" }] }]);
    let found = check_document(&content, None);
    assert!(found.iter().any(|d| d.code == "drawing-empty" && d.severity == "warning"), "{found:?}");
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
    assert!(found.iter().any(|d| d.severity == "error" && d.message.contains("uses \\undefinedcommand, which")), "{found:?}");
    let fine = json!([{ "type": "equation", "id": "e", "texExpression": "\\frac{a}{b} \\label{eq:x} \\\\ \\text{ok} \\f{g}{x}", "children": [{ "text": "" }] }]);
    assert!(check_document(&fine, None).iter().all(|d| d.severity != "error"), "{:?}", check_document(&fine, None));
    let defined = json!([{ "type": "equation", "id": "e", "texExpression": "\\newcommand{\\R}{\\mathbb{R}} \\R", "children": [{ "text": "" }] }]);
    assert!(check_document(&defined, None).iter().all(|d| !d.message.contains("does not know")));
}

fn codes(content: serde_json::Value, publishing: Option<serde_json::Value>) -> Vec<String> {
    check_document(&content, publishing.as_ref()).into_iter().map(|d| d.code).collect()
}

#[test]
fn content_that_prints_wrongly_is_named() {
    let p = |text: &str| json!({ "type": "p", "id": "p", "children": [{ "text": text }] });
    assert!(codes(json!([p("::: {.callout variant=\"x\"}")]), None).contains(&"markdown-literal".into()));
    assert!(codes(json!([p("Missing note[^zz].")]), None).contains(&"footnote-literal".into()));
    assert!(codes(json!([p("Findings^[a note].")]), None).contains(&"footnote-literal".into()));
    assert!(codes(json!([p("red \u{1b}[31mtext")]), None).contains(&"text-control-character".into()));
    assert!(codes(json!([p("Plain [text] with x^2.")]), None).is_empty());
    let code = json!({ "type": "code_block", "id": "fig-plot", "lang": "json", "children": [{ "type": "code_line", "children": [{ "text": "{\"functions\": [{\"expression\": \"foo(x)\"}]}" }] }] });
    assert!(codes(json!([code]), None).contains(&"figure-refused".into()));
    let plot = json!({ "type": "plot", "id": "pl", "functions": [], "xMin": 5, "xMax": -5, "children": [{ "text": "" }] });
    let found = codes(json!([plot]), None);
    assert!(found.contains(&"plot-empty".into()) && found.contains(&"plot-range".into()), "{found:?}");
    let chart = json!({ "type": "barchart", "id": "c", "chartType": "line", "labels": ["Q1", "Q2", "Q3"], "datasets": [{ "data": [1, 2] }], "children": [{ "text": "" }] });
    assert!(codes(json!([chart]), None).contains(&"chart-data-length".into()));
    let column = |w: &str| json!({ "type": "column", "id": format!("c{w}"), "width": w, "children": [p("x")] });
    let group = json!({ "type": "column_group", "id": "g", "children": [column("50%"), column("50%"), column("33%")] });
    assert!(codes(json!([group]), None).contains(&"columns-width".into()));
    let publishing = json!({ "header": true, "headerText": "{title} {section} {nope}" });
    assert!(codes(json!([p("x")]), Some(publishing)).contains(&"header-token-unknown".into()));
}

#[test]
fn an_image_whose_bytes_are_not_its_type_is_named() {
    let img = |url: &str| json!({ "type": "img", "id": "i", "url": url, "children": [{ "text": "" }] });
    assert!(codes(json!([img("data:image/png;base64,bm90YXBuZw==")]), None).contains(&"image-unavailable".into()));
    assert!(codes(json!([img("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")]), None).is_empty());
    assert!(codes(json!([img("data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=")]), None).is_empty());
    let publishing = json!({ "coverPage": { "enabled": true, "logo": "data:image/png;base64,bm90YXBuZw==" } });
    assert!(codes(json!([{ "type": "p", "id": "p", "children": [{ "text": "x" }] }]), Some(publishing)).contains(&"image-unavailable".into()));
}

#[test]
fn an_unclosed_environment_is_an_error_not_a_crash() {
    let content = json!([{ "type": "equation", "id": "e", "texExpression": "\\begin{aligned} a &= b", "children": [{ "text": "" }] }]);
    let found = check_document(&content, None);
    assert!(found.iter().any(|d| d.severity == "error" && d.message.contains("never closed")), "{found:?}");
}

#[test]
fn round_two_traps_are_reported() {
    let t = |text: &str| json!({ "text": text });
    let quotes = (0..8).fold(json!({ "type": "p", "id": "q-in", "children": [t("deep")] }), |inner, i| json!({ "type": "blockquote", "id": format!("q{i}"), "children": [inner] }));
    let content = json!([
        { "type": "h2", "id": "sec-a", "children": [t("Intro")] },
        { "type": "p", "id": "p1", "children": [t("See "), { "type": "ref", "target": "sec-a", "form": "number", "children": [t("")] }, { "text": "x", "bold": "yes" }] },
        { "type": "entry", "id": "tl", "kind": "timeline", "milestones": [], "children": [t("")] },
        { "type": "terminal", "id": "term", "source": " ", "children": [t("")] },
        { "type": "p", "id": "deep-list", "listStyleType": "disc", "indent": 12, "children": [t("deep")] },
        quotes,
        { "type": "column_group", "id": "cols", "children": [{ "type": "column", "id": "c1", "children": [{ "type": "column_group", "id": "inner", "children": [{ "type": "column", "id": "c2", "children": [{ "type": "p", "id": "pc", "children": [t("x")] }] }] }] }] },
        { "type": "footnoteDefinition", "id": "fn", "identifier": "unused", "children": [{ "type": "p", "id": "fnp", "children": [t("Never called.")] }] },
        { "type": "bibliography", "id": "bib", "style": "ieee", "entries": [], "children": [t("")] },
        { "type": "h2", "id": "refs", "children": [t("References")] },
    ]);
    let found = codes(content, Some(json!({ "frontMatter": { "abstract": "As @sec-a shows." } })));
    for code in ["reference-number-missing", "mark-invalid", "entry-empty", "terminal-empty", "nesting-deep", "columns-nested", "footnote-unused", "bibliography-misplaced", "front-matter-reference"] {
        assert!(found.iter().any(|c| c == code), "{code} missing from {found:?}");
    }
    assert_eq!(found.iter().filter(|c| *c == "entry-empty").count(), 1, "{found:?}");
}

#[test]
fn removed_blocks_and_entry_kinds_are_refused() {
    let p = |text: &str| json!({ "type": "p", "id": "p", "children": [{ "text": text }] });
    let theorem = json!([{ "type": "theorem", "id": "th", "kind": "lemma", "children": [p("x")] }]);
    let found = check_document(&theorem, None);
    assert!(found.iter().any(|d| d.code == "schema-invalid" && d.message.starts_with("Invalid option: expected one of")), "{found:?}");
    let stats = json!([{ "type": "entry", "id": "st", "kind": "stats", "figures": [], "children": [{ "text": "" }] }]);
    let found = check_document(&stats, None);
    assert!(found.iter().any(|d| d.code == "schema-invalid" && d.message == "Invalid option: expected one of \"timeline\"|\"signature\"|\"cover\""), "{found:?}");
}

#[test]
fn pictures_beside_the_document_that_cannot_print_are_errors() {
    let folder = std::env::temp_dir().join(format!("ul-check-pictures-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("ok.png"), b"\x89PNG\r\n\x1a\n rest").unwrap();
    std::fs::write(folder.join("scan.tif"), b"II*\0 rest of a tiff").unwrap();
    std::fs::write(folder.join("photo.jpg"), b"\0\0\0\x18ftypheic\0\0\0\0").unwrap();
    std::fs::write(folder.join("page.png"), b"<!doctype html><html>").unwrap();
    std::fs::write(folder.join("empty.png"), b"").unwrap();
    let image = |id: &str, url: &str| json!({ "type": "img", "id": id, "url": url, "children": [{ "text": "" }] });
    let content = vec![image("a", "ok.png"), image("b", "scan.tif"), image("c", "photo.jpg"), image("d", "page.png"), image("e", "empty.png")];
    let found = underleaf_check::missing_image_files(&content, &folder);
    let flagged: Vec<String> = found.iter().map(|d| d.path.as_ref().unwrap().join("/")).collect();
    assert_eq!(flagged.len(), 4, "{found:?}");
    assert!(!flagged.iter().any(|p| p.contains('a')), "{found:?}");
    assert!(found.iter().any(|d| d.message.contains("TIFF")));
    assert!(found.iter().any(|d| d.message.contains("HEIC")));
    let data = json!([{ "type": "img", "id": "t", "url": "data:image/tiff;base64,SUkqAA==", "children": [{ "text": "" }] }]);
    assert!(check_document(&data, None).iter().any(|d| d.code == "image-unavailable"));
    std::fs::remove_dir_all(&folder).ok();
}

#[test]
fn a_note_inside_a_note_gets_one_warning() {
    let content = json!([
        { "type": "p", "id": "p", "children": [{ "text": "Text." }, { "type": "footnoteReference", "identifier": "a", "children": [{ "text": "" }] }, { "text": "" }] },
        { "type": "footnoteDefinition", "id": "a", "identifier": "a", "children": [{ "text": "First note.[^b]" }] },
        { "type": "footnoteDefinition", "id": "b", "identifier": "b", "children": [{ "text": "Nested." }] },
    ]);
    let found = check_document(&content, None);
    let footnotes: Vec<&str> = found.iter().filter(|d| d.code.starts_with("footnote")).map(|d| d.code.as_str()).collect();
    assert_eq!(footnotes, vec!["footnote-nested"], "{found:?}");
}

#[test]
fn content_too_wide_to_read_is_flagged() {
    let long_tex = (0..80).map(|i| format!("x_{{{i}}}")).collect::<Vec<_>>().join(" + ");
    let content = json!([
        { "type": "equation", "id": "eq", "texExpression": long_tex, "children": [{ "text": "" }] },
        { "type": "equation", "id": "ok", "texExpression": "a + b \\\\ c + d", "children": [{ "text": "" }] },
        { "type": "terminal", "id": "term", "source": format!("$ echo {}", "x".repeat(3000)), "children": [{ "text": "" }] },
        { "type": "mermaid", "id": "big", "source": format!("flowchart TD\n{}", (0..300).map(|i| format!("  n{i} --> n{}", i + 1)).collect::<Vec<_>>().join("\n")), "children": [{ "text": "" }] },
    ]);
    let found = check_document(&content, None);
    let flagged: Vec<(String, String)> = found.iter().filter(|d| d.code == "content-too-wide" || d.code == "diagram-too-large").map(|d| (d.code.clone(), d.path.as_ref().unwrap().join("/"))).collect();
    assert_eq!(flagged.len(), 3, "{found:?}");
    assert!(!flagged.iter().any(|(_, p)| p.ends_with("ok")));
}

#[test]
fn a_cover_block_with_a_title_block_is_flagged() {
    let content = json!([
        { "type": "entry", "id": "cover", "kind": "cover", "title": "Report", "children": [{ "text": "" }] },
        { "type": "p", "id": "p", "children": [{ "text": "Body." }] },
    ]);
    let both = check_document(&content, Some(&json!({ "frontMatter": { "title": "Report" } })));
    assert!(both.iter().any(|d| d.code == "cover-and-title-block" && d.severity == "warning"), "{both:?}");
    // The older cover setting is filled from the front matter: one opener, not two.
    let legacy = check_document(&json!([{ "type": "p", "id": "p", "children": [{ "text": "Body." }] }]), Some(&json!({ "coverPage": { "enabled": true }, "frontMatter": { "title": "Report" } })));
    assert!(!legacy.iter().any(|d| d.code == "cover-and-title-block"));
    assert!(!check_document(&content, Some(&json!({ "frontMatter": {} }))).iter().any(|d| d.code == "cover-and-title-block"));
}

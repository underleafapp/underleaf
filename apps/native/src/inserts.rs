//! What the Insert tab and the dock's Insert menu add, in the web editor's
//! groups and order (insert-toolbar-button.tsx), each new block as the web
//! editor makes it (transforms.ts, custom-node-definitions.ts, entry.ts).

use serde_json::{Value, json};

use crate::editing;

/// Where a new block goes.
#[derive(Clone, Copy, PartialEq)]
pub enum Place {
    /// After the caret's top-level block.
    AfterCaret,
    /// After the caret's block, on a page of its own (a page break first).
    NewPage,
    /// At the very start of the document (the cover).
    First,
}

pub struct Item {
    pub label: &'static str,
    pub make: fn() -> Vec<Value>,
    pub place: Place,
}

/// The Phosphor icon the web editor shows beside each block in Insert.
pub fn icon_for(label: &str) -> &'static str {
    match label {
        "Paragraph" => "paragraph",
        "Reference" => "link-simple",
        "Cite" => "book-open",
        "Heading 1" => "text-h-one",
        "Heading 2" => "text-h-two",
        "Heading 3" => "text-h-three",
        "Table" => "table",
        "Code" => "file-code",
        "Quote" => "quotes",
        "Divider" => "minus",
        "Callout" => "lightbulb",
        "Bulleted list" => "list",
        "Numbered list" => "list-numbers",
        "Image…" => "image",
        "New page" | "Page break" => "scissors",
        "Contents" => "list-magnifying-glass",
        "Side by side" => "columns",
        "Equation" => "radical",
        "Diagram" => "git-fork",
        "Chart" => "chart-bar",
        "Graph" => "function",
        "Terminal" => "terminal-window",
        "Drawing" => "pen-nib",
        "Bibliography" => "brackets-curly",
        "Key figures" => "trend-up",
        "Timeline" => "path",
        "Memo header" => "envelope-simple",
        "Signatures" => "signature",
        "Problem" => "exam",
        "Cover page" => "book-open",
        "Resume page" => "read-cv-logo",
        "Invoice page" => "receipt",
        // Theorem, lemma and the rest of the academic statements.
        _ => "sigma",
    }
}

const fn item(label: &'static str, make: fn() -> Vec<Value>) -> Item {
    Item { label, make, place: Place::AfterCaret }
}

fn text() -> Value {
    json!([{ "text": "" }])
}
fn p() -> Value {
    json!({ "type": "p", "children": text() })
}
fn node(kind: &str) -> Value {
    json!({ "type": kind, "children": text() })
}
fn list(style: &str) -> Value {
    json!({ "type": "p", "indent": 1, "listStyleType": style, "children": text() })
}
fn theorem(kind: &str) -> Vec<Value> {
    vec![json!({ "type": "theorem", "kind": kind, "children": [p()] })]
}
fn entry(kind: &str) -> Value {
    json!({ "type": "entry", "kind": kind, "children": text() })
}
fn markdown(source: &str) -> Vec<Value> {
    editing::parse_markdown(&json!({ "content": [] }), source)
}

pub const GROUPS: &[(&str, &[Item])] = &[
    (
        "Basic blocks",
        &[
            item("Paragraph", || vec![p()]),
            item("Heading 1", || vec![node("h1")]),
            item("Heading 2", || vec![node("h2")]),
            item("Heading 3", || vec![node("h3")]),
            item("Table", || markdown("|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |")),
            item("Code", || vec![json!({ "type": "code_block", "children": [{ "type": "code_line", "children": text() }] })]),
            item("Quote", || vec![json!({ "type": "blockquote", "children": [p()] })]),
            item("Divider", || vec![node("hr"), p()]),
            item("Callout", || vec![json!({ "type": "callout", "variant": "note", "children": text() })]),
        ],
    ),
    ("Lists", &[item("Bulleted list", || vec![list("disc")]), item("Numbered list", || vec![list("decimal")])]),
    (
        "Advanced blocks",
        &[
            item("Contents", || vec![node("toc")]),
            item("Side by side", || {
                let column = || json!({ "type": "column", "width": "50%", "children": [p()] });
                vec![json!({ "type": "column_group", "children": [column(), column()] })]
            }),
            item("Equation", || markdown("$$\nE = mc^2\n$$")),
            item("Diagram", || {
                vec![json!({ "type": "mermaid", "source": "graph TD\n  A[Start] --> B{Process}\n  B -->|Yes| C[Result]\n  B -->|No| D[Retry]", "theme": "default", "caption": "", "children": text() })]
            }),
            item("Chart", || {
                vec![json!({ "type": "barchart", "title": "Quarterly Results", "labels": ["Q1", "Q2", "Q3", "Q4"], "datasets": [{ "label": "Performance", "data": [15, 28, 42, 60] }], "caption": "", "children": text() })]
            }),
            item("Graph", || vec![json!({ "type": "plot", "functions": [{ "expression": "sin(x)" }], "xMin": -10, "xMax": 10, "caption": "", "children": text() })]),
            item("Terminal", || {
                vec![json!({ "type": "terminal", "source": "$ npm test\n\u{1b}[32m✓\u{1b}[0m 12 tests passed", "title": "", "theme": "dark", "caption": "", "children": text() })]
            }),
            item("Drawing", || vec![json!({ "type": "drawing", "strokes": [], "caption": "", "children": text() })]),
        ],
    ),
    (
        "Academic",
        &[
            item("Bibliography", || vec![json!({ "type": "bibliography", "style": "ieee", "entries": [], "children": text() })]),
            item("Theorem", || theorem("theorem")),
            item("Lemma", || theorem("lemma")),
            item("Proposition", || theorem("proposition")),
            item("Corollary", || theorem("corollary")),
            item("Definition", || theorem("definition")),
            item("Remark", || theorem("remark")),
            item("Example", || theorem("example")),
            item("Proof", || theorem("proof")),
        ],
    ),
    (
        "Components",
        &[
            item("Key figures", || vec![entry("stats")]),
            item("Timeline", || vec![entry("timeline")]),
            item("Memo header", || vec![entry("memo")]),
            item("Signatures", || vec![entry("signature")]),
            item("Problem", || vec![entry("problem")]),
        ],
    ),
    (
        "Pages",
        &[
            Item { label: "Cover page", make: || vec![entry("cover")], place: Place::First },
            Item {
                label: "Resume page",
                make: || {
                    let mut resume = entry("resume");
                    resume["sections"] = json!([
                        { "title": "Education", "entries": [{}] },
                        { "title": "Experience", "entries": [{ "bullets": [""] }] },
                        { "title": "Projects", "entries": [{ "bullets": [""] }] },
                        { "title": "Technical Skills", "lines": [{ "label": "Languages" }, { "label": "Frameworks" }, { "label": "Developer Tools" }] },
                    ]);
                    vec![resume]
                },
                place: Place::NewPage,
            },
            Item {
                label: "Invoice page",
                make: || {
                    let mut invoice = entry("invoice");
                    invoice["title"] = json!("Invoice");
                    invoice["currency"] = json!("$");
                    invoice["items"] = json!([{}]);
                    vec![invoice]
                },
                place: Place::NewPage,
            },
        ],
    ),
];

/// The blocks to add, with fresh ids on every element (top-level and nested).
pub fn blocks(item: &Item) -> Vec<Value> {
    let mut blocks = (item.make)();
    if item.place == Place::NewPage {
        blocks.insert(0, node("pagebreak"));
    }
    for block in &mut blocks {
        give_ids(block);
    }
    blocks
}

fn give_ids(node: &mut Value) {
    let Some(object) = node.as_object_mut() else { return };
    if object.contains_key("type") && !object.contains_key("id") {
        object.insert("id".into(), json!(editing::new_id()));
    }
    if let Some(children) = object.get_mut("children").and_then(Value::as_array_mut) {
        children.iter_mut().for_each(give_ids);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_insert_makes_valid_blocks_with_ids() {
        for (_, items) in GROUPS {
            for item in *items {
                let blocks = blocks(item);
                assert!(!blocks.is_empty(), "{}", item.label);
                for block in &blocks {
                    assert!(block["id"].is_string() && block["type"].is_string(), "{}", item.label);
                }
                let document = json!({ "version": 2, "content": blocks.clone() });
                // Every block lays out with the same engine as the PDF.
                let resources = crate::document::resources(&document, std::path::Path::new("/tmp/insert.underleaf"));
                let laid = underleaf_typst::layout(&document, &resources, &underleaf_typst::Fonts::embedded());
                assert!(laid.is_ok(), "{}: {:?}", item.label, laid.err());
            }
        }
    }
}

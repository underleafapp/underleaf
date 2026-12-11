//! The editor's session starts each layout from the last one's introspection
//! (`warm.rs`). Whatever the edit, the pages must be the ones a fresh layout gives.

use serde_json::{Value, json};
use underleaf_typst::{Fonts, Session, inspect};

fn fonts() -> Fonts {
    Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap()
}

fn pages(session: &Session) -> Vec<Vec<u8>> {
    let rendered = session.last().unwrap();
    (0..rendered.document.pages().len()).map(|i| inspect::png(rendered, i, 36.0).unwrap().0).collect()
}

fn para(id: &str, text: &str) -> Value {
    json!({"id": id, "type": "p", "children": [{"text": text}]})
}

#[test]
fn every_edit_lays_out_as_a_fresh_layout_would() {
    let sample: Value = serde_json::from_str(include_str!("../samples/paper.underleaf")).unwrap();
    let mut doc = sample.clone();
    // Contents and a running header read page numbers, so edits that move pages have to settle again.
    doc["content"].as_array_mut().unwrap().insert(0, json!({"id": "toc", "type": "toc", "children": [{"text": ""}]}));
    doc["publishing"]["header"] = json!(true);
    doc["publishing"]["headerText"] = json!("{section}");
    let filler = "Sparse attention keeps the memory of long sequences in check without hurting accuracy much. ".repeat(6);
    let edits: Vec<Box<dyn Fn(&mut Vec<Value>)>> = vec![
        Box::new(|c| c[2]["children"][0]["text"] = json!("Intro, edited")),
        Box::new(move |c| for i in 0..12 { c.insert(3, para(&format!("fill{i}"), &filler)) }),
        Box::new(|c| c.insert(1, json!({"id": "new-h1", "type": "h1", "children": [{"text": "A new first chapter"}]}))),
        Box::new(|c| c.insert(2, json!({"id": "brk", "type": "pagebreak", "children": [{"text": ""}]}))),
        Box::new(|c| { c.retain(|b| b["id"] != "brk" && b["id"] != "new-h1"); }),
        Box::new(|c| { c.retain(|b| !b["id"].as_str().unwrap_or("").starts_with("fill")); }),
    ];
    let mut warm = Session::new(fonts());
    warm.update(&doc).unwrap();
    for (step, edit) in edits.iter().enumerate() {
        edit(doc["content"].as_array_mut().unwrap());
        warm.update(&doc).unwrap();
        let mut cold = Session::new(fonts());
        cold.update(&doc).unwrap();
        let (w, c) = (pages(&warm), pages(&cold));
        assert_eq!(w.len(), c.len(), "page count after edit {step}");
        for (page, (a, b)) in w.iter().zip(&c).enumerate() {
            assert!(a == b, "page {} differs after edit {step}", page + 1);
        }
    }
}

#[test]
fn nested_text_lines_are_reported() {
    let doc = json!({"title": "t", "variables": [], "publishing": {}, "content": [
        {"id": "tbl", "type": "table", "children": [
            {"id": "r1", "type": "tr", "children": [
                {"id": "c1", "type": "td", "children": [{"id": "c1p", "type": "p", "children": [{"text": "Left cell"}]}]},
                {"id": "c2", "type": "td", "children": [{"id": "c2p", "type": "p", "children": [{"text": "Right cell"}]}]}
            ]}
        ]},
        {"id": "call", "type": "callout", "variant": "tip", "children": [{"text": "Mind the gap."}]}
    ]});
    let mut session = Session::new(fonts());
    session.update(&doc).unwrap();
    let map = session.page_map().unwrap();
    // Each cell's paragraph has its own lines, so the editor can place it where Typst set it.
    for id in ["c1p", "c2p"] {
        let cell = map.blocks.iter().find(|b| b.id == id).unwrap_or_else(|| panic!("{id} in {:?}", map.blocks.iter().map(|b| &b.id).collect::<Vec<_>>()));
        assert_eq!(cell.lines.len(), 1);
    }
    let left = map.blocks.iter().find(|b| b.id == "c1p").unwrap().lines[0].left;
    let right = map.blocks.iter().find(|b| b.id == "c2p").unwrap().lines[0].left;
    assert!(right > left + 50.0, "right cell starts right of the left one: {left} {right}");
    let callout = map.blocks.iter().find(|b| b.id == "call").expect("callout");
    assert_eq!(callout.lines.len(), 1);
}

#[test]
fn caret_stops_hit_testing_and_caret_rects_agree() {
    let text = "Typst sets every character of this paragraph, and the caret goes where it did. ".repeat(4).trim_end().to_string();
    let doc = json!({"title": "t", "variables": [], "publishing": {}, "content": [para("p1", &text), para("p2", "Second.")]});
    let mut session = Session::new(fonts());
    session.update(&doc).unwrap();
    let rendered = session.last().unwrap();
    let lines = inspect::caret_lines(rendered, "p1");
    assert!(lines.len() >= 2, "a long paragraph wraps: {}", lines.len());
    for line in &lines {
        assert!(line.stops.windows(2).all(|w| w[0].0 < w[1].0 && w[0].1 <= w[1].1 + 0.01), "stops go left to right: {:?}", line.stops);
    }
    // Offsets run on from line to line, and the first stop is the paragraph's start.
    assert_eq!(lines[0].stops[0].0, 0);
    let utf16 = text.encode_utf16().count();
    assert_eq!(lines.last().unwrap().stops.last().unwrap().0, utf16);
    // Every stop hit-tests back to itself, and caret_rect puts the caret on it.
    for line in &lines {
        for &(offset, x) in line.stops.iter().step_by(7) {
            let y = (line.top + line.bottom) / 2.0;
            assert_eq!(inspect::hit_test(rendered, line.page, x + 0.01, y), Some(("p1".to_string(), offset)), "hit at {x},{y}");
            let (page, cx, top, _) = inspect::caret_rect(rendered, "p1", offset).unwrap();
            assert_eq!(page, line.page);
            assert!((top - line.top).abs() < 0.01 || line.stops[0].0 == offset);
            assert!((cx - x).abs() < 0.01 || line.stops[0].0 == offset, "caret for {offset} at {cx}, stop at {x}");
        }
    }
    assert_eq!(inspect::hit_test(rendered, 1, 0.0, 0.0).map(|(id, offset)| (id, offset)), Some(("p1".to_string(), 0)));
}

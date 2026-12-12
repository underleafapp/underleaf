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
    assert!(right > left + 40.0, "right cell starts right of the left one: {left} {right}");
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

#[test]
fn code_lines_get_caret_stops_and_print_as_before() {
    let line = |id: &str, text: &str| json!({"id": id, "type": "code_line", "children": [{"text": text}]});
    let code = |marked: bool| {
        let mut lines = vec![line("l1", "fn main() {"), line("l2", ""), line("l3", "    let total = 40 + 2;"), line("l4", "}")];
        if !marked {
            // A line without an id turns the markers off for the whole block.
            lines[1] = json!({"type": "code_line", "children": [{"text": ""}]});
        }
        json!({"title": "t", "variables": [], "publishing": {}, "content": [
            para("p0", "Before the code."),
            {"id": "cb", "type": "code_block", "lang": "rust", "children": lines},
            para("p1", "After the code."),
        ]})
    };
    let mut marked = Session::new(fonts());
    marked.update(&code(true)).unwrap();
    let mut plain = Session::new(fonts());
    plain.update(&code(false)).unwrap();
    assert!(pages(&marked) == pages(&plain), "the line markers change nothing on the page");

    let rendered = marked.last().unwrap();
    let carets = inspect::page_carets(rendered, 1);
    let ids: Vec<&str> = carets.iter().map(|(id, _)| id.as_str()).collect();
    assert_eq!(ids, ["p0", "l1", "l2", "l3", "l4", "p1"], "elements in reading order; the empty line has a place for the caret");
    let l2 = &carets.iter().find(|(id, _)| id == "l2").unwrap().1;
    assert_eq!(l2[0].stops[0].0, 0);
    let l3 = &carets.iter().find(|(id, _)| id == "l3").unwrap().1;
    assert_eq!(l3.len(), 1);
    let offsets: Vec<usize> = l3[0].stops.iter().map(|s| s.0).collect();
    assert_eq!(offsets, (0..="    let total = 40 + 2;".len()).collect::<Vec<_>>(), "a stop at every character, indentation included");
    let l1 = &carets.iter().find(|(id, _)| id == "l1").unwrap().1;
    assert!(l1[0].baseline < l3[0].baseline);
    // The page's own text after the block is not taken for code.
    let p1 = &carets.iter().find(|(id, _)| id == "p1").unwrap().1;
    assert_eq!(p1[0].stops.last().unwrap().0, "After the code.".len());
    assert_eq!(inspect::hit_test(rendered, 1, l3[0].stops[8].1 + 0.5, l3[0].baseline - 2.0), Some(("l3".to_string(), 8)));
}

#[test]
fn wide_tables_give_every_column_room_for_its_longest_word() {
    let cell = |id: String, text: &str| json!({"id": id.clone(), "type": "td", "children": [{"id": format!("{id}p"), "type": "p", "children": [{"text": text}]}]});
    let heads = ["Algorithm", "Paradigm", "Average", "Worst", "Memory", "Bounds", "Stable", "In-Place", "Thrashing", "Operational behaviour under severe memory pressure"];
    let long = "When working sets exceed physical memory, deep recursive partitioning across unsorted disk-backed pages triggers heavy random-access page faults.";
    let row = |r: usize, texts: Vec<&str>| json!({"id": format!("r{r}"), "type": "tr", "children": texts.iter().enumerate().map(|(i, t)| cell(format!("c{r}-{i}"), t)).collect::<Vec<_>>()});
    let doc = json!({"title": "t", "variables": [], "publishing": {}, "content": [
        {"id": "tbl", "type": "table", "children": [
            row(0, heads.to_vec()),
            row(1, vec!["Introsort", "Partition", "n log n", "n log n", "log n", "Poor", "No", "Yes", "92%", long]),
        ]},
    ]});
    let mut session = Session::new(fonts());
    session.update(&doc).unwrap();
    let rendered = session.last().unwrap();
    let carets = inspect::page_carets(rendered, 1);
    let lines = |id: &str| carets.iter().find(|(i, _)| i == id).map(|(_, l)| l.clone()).unwrap_or_else(|| panic!("{id}"));
    // No header word runs into the next column: each cell's text ends before the next cell's starts.
    for i in 0..heads.len() - 1 {
        let this = lines(&format!("c0-{i}p"));
        let next = lines(&format!("c0-{}p", i + 1));
        let right = this.iter().map(|l| l.stops.last().unwrap().1).fold(f64::MIN, f64::max);
        let left = next.iter().map(|l| l.stops[0].1).fold(f64::MAX, f64::min);
        assert!(right < left, "column {i} ends at {right}, column {} starts at {left}", i + 1);
    }
    // The long column takes the room the short ones leave, rather than a word per line.
    let long_lines = lines("c1-9p");
    let per_line = long.len() / long_lines.len();
    assert!(per_line >= 12, "long cell sets {per_line} characters a line over {} lines", long_lines.len());
}

#[test]
fn title_block_fields_get_caret_stops() {
    let doc = json!({"title": "t", "variables": [], "publishing": {"frontMatter": {
        "title": "Sparse Attention", "subtitle": "A study", "date": "October 2026",
        "authors": [{"name": "Ada Lovelace"}, {"name": "Alan Turing"}],
        "affiliations": ["Analytical Engines"], "abstract": "First part.\n\nSecond part.", "keywords": ["a", "b"]
    }}, "content": [para("p0", "Body.")]});
    let mut session = Session::new(fonts());
    session.update(&doc).unwrap();
    let carets = inspect::page_carets(session.last().unwrap(), 1);
    let ids: Vec<&str> = carets.iter().map(|(id, _)| id.as_str()).collect();
    for key in ["title", "subtitle", "authors.0.name", "authors.1.name", "affiliations.0", "date", "abstract", "keywords"] {
        assert!(ids.contains(&format!("title-block:{key}").as_str()), "{key} in {ids:?}");
    }
    let abstract_lines = &carets.iter().find(|(id, _)| id == "title-block:abstract").unwrap().1;
    // The second paragraph's offsets count from the start of the whole abstract.
    assert_eq!(abstract_lines.last().unwrap().stops[0].0, "First part.\n\n".len());
}

/// Types into every paragraph the fast path may take and checks each fast page against the page
/// the full layout then gives, pixel for pixel, and its caret stops. Returns (fast, total) edits.
fn check_fast_path(mut doc: Value) -> (usize, usize) {
    let content = doc["content"].as_array().unwrap().clone();
    let self_contained = |c: &Value| c.get("text").is_some() || matches!(c["type"].as_str(), Some("inline_equation" | "a"));
    let targets: Vec<usize> = content.iter().enumerate().filter(|(_, n)| n["type"] == "p" && n.get("listStyleType").is_none() && n["children"].as_array().is_some_and(|k| k.iter().all(self_contained))).map(|(i, _)| i).collect();
    let mut session = Session::new(fonts());
    session.update(&doc).unwrap();
    let (mut fast, mut total) = (0, 0);
    for &at in &targets {
        let id = doc["content"][at]["id"].as_str().unwrap().to_string();
        for step in 0..6 {
            let Some(k) = doc["content"][at]["children"].as_array().unwrap().iter().position(|c| c["text"].as_str().is_some_and(|t| t.len() > 1)) else { break };
            let leaf = doc["content"][at]["children"][k]["text"].as_str().unwrap().to_string();
            let mid = leaf.char_indices().nth(leaf.chars().count() / 2).map_or(leaf.len(), |(i, _)| i);
            let next = match step {
                0 => format!("{leaf}x"),
                1 => format!("{}y{}", &leaf[..mid], &leaf[mid..]),
                2 => format!("{} ", leaf),
                3 => leaf[..leaf.len() - 1].to_string(),
                4 => format!("Wide{leaf}"),
                _ => format!("{leaf} and a few more words to push the line"),
            };
            doc["content"][at]["children"][k]["text"] = json!(next);
            total += 1;
            let before: Vec<Vec<u8>> = (0..session.last().unwrap().document.pages().len()).map(|p| inspect::png(session.last().unwrap(), p, 72.0).unwrap().0).collect();
            let quick = session.fast_edit(&doc, &id);
            let mut dirty = rustc_hash::FxHashSet::default();
            dirty.insert(id.clone());
            session.update_delta(&doc, Some(&dirty)).unwrap();
            if let Some(quick) = quick {
                fast += 1;
                let full = inspect::png(session.last().unwrap(), quick.page - 1, 72.0).unwrap().0;
                let drawn = inspect::page_png(&quick.drawn, 72.0).unwrap().0;
                if full != drawn {
                    std::fs::write("/tmp/full.png", &full).unwrap();
                    std::fs::write("/tmp/fast.png", &drawn).unwrap();
                }
                assert!(full == drawn, "fast page {} differs from the full layout after edit {step} of {id}", quick.page);
                let mut composed = image::load_from_memory(&before[quick.page - 1]).unwrap().to_rgba8();
                let band = image::load_from_memory(&inspect::page_png(&quick.band.page, 72.0).unwrap().0).unwrap().to_rgba8();
                image::imageops::replace(&mut composed, &band, 0, quick.band.top as i64);
                let fullimg = image::load_from_memory(&full).unwrap().to_rgba8();
                let diffs: Vec<_> = fullimg.enumerate_pixels().filter(|(x, y, p)| composed.get_pixel(*x, *y).0.iter().zip(p.0).any(|(a, b)| a.abs_diff(b) > 2)).map(|(x, y, p)| (x, y, p.0, composed.get_pixel(x, y).0)).take(6).collect();
                if !diffs.is_empty() { eprintln!("band {} +{} diffs {:?}", quick.band.top, quick.band.height, diffs); }
                let differing = diffs.len();
                assert!(differing == 0, "{differing} pixels differ with the band laid over the old page after edit {step} of {id}");
                assert!(underleaf_typst::fast::same_drawing(&quick.drawn, &session.last().unwrap().document.pages()[quick.page - 1]), "fast page {} is not the same drawing after edit {step} of {id}", quick.page);
                let carets = inspect::page_carets(session.last().unwrap(), quick.page);
                let near = |a: &[(String, Vec<inspect::CaretLine>)], b: &[(String, Vec<inspect::CaretLine>)]| {
                    let close = |x: f64, y: f64| (x - y).abs() < 1e-6;
                    a.len() == b.len()
                        && a.iter().zip(b).all(|((ia, la), (ib, lb))| {
                            ia == ib
                                && la.len() == lb.len()
                                && la.iter().zip(lb).all(|(p, q)| {
                                    p.page == q.page && close(p.top, q.top) && close(p.baseline, q.baseline) && close(p.bottom, q.bottom)
                                        && p.stops.len() == q.stops.len()
                                        && p.stops.iter().zip(&q.stops).all(|(s, t)| s.0 == t.0 && close(s.1, t.1))
                                })
                        })
                };
                if !near(&quick.carets, &carets) {
                    let full: std::collections::BTreeMap<_, _> = carets.iter().cloned().collect();
                    let fast: std::collections::BTreeMap<_, _> = quick.carets.iter().cloned().collect();
                    let keys: std::collections::BTreeSet<_> = full.keys().chain(fast.keys()).collect();
                    for key in keys {
                        if full.get(key) != fast.get(key) {
                            panic!("caret stops of {key} differ after edit {step} of {id}:\nfull {:?}\nfast {:?}", full.get(key), fast.get(key));
                        }
                    }
                    panic!("caret order differs after edit {step} of {id}");
                }
            }
        }
    }
    eprintln!("fast path took {fast} of {total} edits");
    (fast, total)
}

#[test]
fn the_keystroke_fast_path_draws_the_page_the_full_layout_gives() {
    let sample: Value = serde_json::from_str(include_str!("../samples/paper.underleaf")).unwrap();
    let (fast, total) = check_fast_path(sample);
    assert!(total >= 24, "sample has plain paragraphs and one with inline math");
    assert!(fast * 2 >= total, "the fast path took {fast} of {total} edits");
}

#[test]
fn the_fast_path_holds_for_marks_links_and_two_columns() {
    let mut doc: Value = serde_json::from_str(include_str!("../samples/paper.underleaf")).unwrap();
    doc["publishing"]["columns"] = json!(2);
    doc["publishing"]["theme"] = json!("humanities");
    let words = "Sparse patterns keep the memory small while the model still reads the whole context window";
    let marked = |i: usize| -> Value {
        json!({"id": format!("marked-{i}"), "type": "p", "children": [
            {"text": format!("{words} {i}. ")},
            {"text": "underlined", "underline": true}, {"text": " and "},
            {"text": "highlighted", "highlight": true}, {"text": " with "},
            {"text": "code", "code": true}, {"text": ", "},
            {"text": "struck", "strikethrough": true}, {"text": ", x"},
            {"text": "2", "superscript": true}, {"text": " and a "},
            {"type": "a", "url": "https://example.org", "children": [{"text": "link"}]},
            {"text": format!(" then {words}.")},
        ]})
    };
    let content = doc["content"].as_array_mut().unwrap();
    for i in 0..8 {
        content.insert(2 + i * 3, marked(i));
    }
    let (fast, total) = check_fast_path(doc);
    assert!(fast * 2 >= total, "the fast path took {fast} of {total} edits");
}

/// Typing a sentence a character at a time, as the editor sends it: every fast page is the page the
/// full layout then draws.
#[test]
fn typing_a_sentence_keeps_every_fast_page_true() {
    let mut doc: Value = serde_json::from_str(include_str!("../samples/paper.underleaf")).unwrap();
    let at = doc["content"].as_array().unwrap().iter().position(|n| n["children"][0]["text"] == "Our contributions:").unwrap();
    let id = doc["content"][at]["id"].as_str().unwrap().to_string();
    let mut session = Session::new(fonts());
    session.update(&doc).unwrap();
    let mut fast = 0;
    for ch in " and more words typed fast, then a few more to wrap the line onto the next one".chars() {
        let text = format!("{}{ch}", doc["content"][at]["children"][0]["text"].as_str().unwrap());
        doc["content"][at]["children"][0]["text"] = json!(text);
        let mut dirty = rustc_hash::FxHashSet::default();
        dirty.insert(id.clone());
        let before = inspect::png(session.last().unwrap(), 0, 72.0).unwrap().0;
        let mut quick = None;
        session.update_delta_fast(&doc, Some(&dirty), |page| quick = Some(page)).unwrap();
        if let Some(quick) = quick {
            fast += 1;
            let full = inspect::png(session.last().unwrap(), quick.page - 1, 72.0).unwrap().0;
            let drawn = inspect::page_png(&quick.drawn, 72.0).unwrap().0;
            if full != drawn {
                std::fs::write("/tmp/full.png", &full).unwrap();
                std::fs::write("/tmp/fast.png", &drawn).unwrap();
            }
            assert!(full == drawn, "fast page differs after typing {text:?}");
            // The band laid over the page as it was is the new page.
            let mut composed = image::load_from_memory(&before).unwrap().to_rgba8();
            let band = image::load_from_memory(&inspect::page_png(&quick.band.page, 72.0).unwrap().0).unwrap().to_rgba8();
            image::imageops::replace(&mut composed, &band, 0, quick.band.top as i64);
            let full = image::load_from_memory(&full).unwrap().to_rgba8();
            // Antialiasing may round a level apart where the band's placement sums differ by a hair.
            let differing = full.pixels().zip(composed.pixels()).filter(|(a, b)| a.0.iter().zip(b.0).any(|(x, y)| x.abs_diff(y) > 2)).count();
            assert!(differing == 0, "{differing} pixels differ between the page and its old drawing with the band over it, typing {text:?}");
        }
    }
    assert!(fast > 40, "the fast path took {fast} keystrokes");
}

/// Typing in list items (bulleted, nested and numbered) draws the same page as the full layout.
/// A list is set whole, so one with a cross-reference in any item takes the full layout.
#[test]
fn typing_in_list_items_keeps_every_fast_page_true() {
    let mut doc: Value = serde_json::from_str(include_str!("../samples/paper.underleaf")).unwrap();
    for node in doc["content"].as_array_mut().unwrap() {
        if node["children"][0]["text"] == "A cost model, given in " {
            node["children"] = json!([{ "text": "A cost model." }]);
        }
    }
    let mut session = Session::new(fonts());
    session.update(&doc).unwrap();
    let mut fast = 0;
    for text in ["A benchmark of three sparsity patterns.", "Local windows", "Attend within the window."] {
        let at = doc["content"].as_array().unwrap().iter().position(|n| n["children"][0]["text"] == text).unwrap();
        let id = doc["content"][at]["id"].as_str().unwrap().to_string();
        for ch in " and a few more words".chars() {
            let text = format!("{}{ch}", doc["content"][at]["children"][0]["text"].as_str().unwrap());
            doc["content"][at]["children"][0]["text"] = json!(text);
            let mut dirty = rustc_hash::FxHashSet::default();
            dirty.insert(id.clone());
            let mut quick = None;
            session.update_delta_fast(&doc, Some(&dirty), |page| quick = Some(page)).unwrap();
            if let Some(quick) = quick {
                fast += 1;
                let full = inspect::png(session.last().unwrap(), quick.page - 1, 72.0).unwrap().0;
                let drawn = inspect::page_png(&quick.drawn, 72.0).unwrap().0;
                if full != drawn {
                    std::fs::write("/tmp/full.png", &full).unwrap();
                    std::fs::write("/tmp/fast.png", &drawn).unwrap();
                }
                assert!(full == drawn, "fast page differs after typing {text:?}");
            }
        }
    }
    assert!(fast >= 60, "the fast path took {fast} of 63 keystrokes");
}

#[test]
fn empty_text_blocks_get_a_caret_line() {
    let doc = json!({"title": "t", "variables": [], "publishing": {}, "content": [
        para("p0", "Before."),
        para("p1", ""),
        {"id": "h1", "type": "h2", "children": [{"text": ""}]},
        {"id": "li", "type": "p", "indent": 1, "listStyleType": "disc", "children": [{"text": ""}]},
        para("p2", "After."),
    ]});
    let mut session = Session::new(fonts());
    session.update(&doc).unwrap();
    let rendered = session.last().unwrap();
    for id in ["p1", "h1", "li"] {
        let lines = inspect::caret_lines(rendered, id);
        assert_eq!(lines.len(), 1, "{id}: one caret line, got {lines:?}");
        assert_eq!(lines[0].stops.first().map(|s| s.0), Some(0), "{id}: a stop at 0: {:?}", lines[0].stops);
        assert!(inspect::caret_rect(rendered, id, 0).is_some(), "{id}: a caret rect");
    }
    let before = inspect::caret_lines(rendered, "p0")[0].bottom;
    let empty = &inspect::caret_lines(rendered, "p1")[0];
    let after = inspect::caret_lines(rendered, "p2")[0].top;
    assert!(empty.top >= before && empty.bottom <= after && empty.bottom - empty.top > 5.0, "the empty line sits between its neighbours: {before} {empty:?} {after}");
}

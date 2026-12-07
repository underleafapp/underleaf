//! Heading numbers and the table of contents in the laid-out pages, against what the editor computes.
//! `structure.json` (tests/gen-structure.ts) holds documents under every numbering pattern with the
//! numbers and contents entries `computeReferenceNumbering` and `tocEntries` give; each is laid out
//! with Typst and the same numbers are read back off the pages. Mismatches are reported together.

use serde_json::Value;
use typst::layout::{Frame, FrameItem, Point};
use underleaf_typst::{Fonts, Resources, layout};

fn fonts() -> Fonts {
    Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap()
}

/// Text of every line on every page, in reading order within a page and column.
fn lines(rendered: &underleaf_typst::Rendered, gap: f64) -> Vec<(usize, String)> {
    fn walk(frame: &Frame, origin: Point, out: &mut Vec<(f64, f64, f64, String)>) {
        for (pos, item) in frame.items() {
            let at = origin + *pos;
            match item {
                FrameItem::Group(group) => walk(&group.frame, at, out),
                FrameItem::Text(text) => out.push((at.y.to_pt(), at.x.to_pt(), text.width().to_pt(), text.text.to_string())),
                _ => {}
            }
        }
    }
    let mut all = vec![];
    for (page_index, page) in rendered.document.pages().iter().enumerate() {
        let mut items = vec![];
        walk(&page.frame, Point::zero(), &mut items);
        // Split the page into columns first (a gap wider than 30pt), then into lines by baseline.
        let mut rows: Vec<Vec<(f64, f64, f64, String)>> = vec![];
        items.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap().then(a.1.partial_cmp(&b.1).unwrap()));
        for item in items {
            match rows.iter_mut().find(|r| (r[0].0 - item.0).abs() < 1.0) {
                Some(row) => row.push(item),
                None => rows.push(vec![item]),
            }
        }
        let mut fragments: Vec<(f64, f64, String)> = vec![];
        for mut row in rows {
            row.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap());
            let mut current: Option<(f64, f64, String)> = None; // y, right edge, text
            for (y, x, w, text) in row {
                match current.as_mut() {
                    Some(c) if x - c.1 < gap => {
                        if x - c.1 > 1.0 && !c.2.ends_with(' ') && !text.starts_with(' ') {
                            c.2.push(' ');
                        }
                        c.2.push_str(&text);
                        c.1 = x + w;
                    }
                    _ => {
                        if let Some(c) = current.take() {
                            fragments.push((c.0, c.1, c.2));
                        }
                        current = Some((y, x + w, text));
                    }
                }
            }
            if let Some(c) = current {
                fragments.push((c.0, c.1, c.2));
            }
        }
        for (_, _, text) in fragments {
            all.push((page_index, text.split_whitespace().collect::<Vec<_>>().join(" ")));
        }
    }
    all
}

/// A contents line without its dot leader and page number.
fn strip_leader(line: &str) -> String {
    let line = line.trim_end_matches(|c: char| c.is_ascii_digit());
    line.trim_end_matches(|c: char| c == '.' || c == '·' || c == ' ' || c == '\u{2060}').to_string()
}

#[test]
fn heading_numbers_and_contents_match_the_editor() {
    let cases: Vec<Value> = serde_json::from_str(include_str!("structure.json")).unwrap();
    let fonts = fonts();
    let mut failures: Vec<String> = vec![];
    for case in &cases {
        let name = case["name"].as_str().unwrap();
        let rendered = layout(&case["document"], &Resources::default(), &fonts).unwrap_or_else(|e| panic!("{name}: {e}"));
        let spaced = lines(&rendered, if case["document"]["publishing"]["columns"] == 2 { 30.0 } else { 70.0 });
        let page_lines: Vec<String> = spaced.iter().map(|(_, l)| l.clone()).collect();
        if std::env::var("DUMP").is_ok_and(|n| name.contains(&n)) { eprintln!("{name}: {page_lines:#?}"); }
        let dotless = name.contains("style minimal") || name.contains("style plain");
        let toc = case["toc"].as_array().unwrap();
        let title_of = |e: &Value| e["title"].as_str().unwrap().to_string();
        let label = |e: &Value| match e["number"].as_str() {
            Some(n) => format!("{n} {}", title_of(e)),
            None => title_of(e),
        };
        // Heading lines: they end with their title. Contents lines end with a page number.
        for e in toc {
            let title = title_of(e);
            let want = label(e);
            let mut found: Vec<&String> = page_lines.iter().filter(|l| !l.contains(". .") && l.ends_with(&title) && l.split(' ').next_back() == Some(&title)).collect();
            if dotless && found.len() == 2 {
                found.remove(0); // the contents entry comes first; it is checked below
            }
            if found.len() != 1 {
                failures.push(format!("{name}: heading {title}: {} heading lines {found:?}", found.len()));
            } else if *found[0] != want {
                failures.push(format!("{name}: heading prints {:?}, editor says {want:?}", found[0]));
            }
        }
        let has_toc = case["document"]["content"].as_array().unwrap().iter().any(|n| n["type"] == "toc");
        if has_toc {
            let printed: Vec<String> = if dotless {
                let labels: Vec<String> = toc.iter().map(label).collect();
                let first: Vec<String> = labels.iter().filter_map(|w| page_lines.iter().find(|l| *l == w).cloned()).collect();
                first
            } else {
                page_lines.iter().filter(|l| l.contains(". .")).map(|l| strip_leader(l)).collect()
            };
            let want: Vec<String> = toc.iter().map(label).collect();
            if printed != want {
                failures.push(format!("{name}: contents print {printed:?}, editor lists {want:?}"));
            }
        }
        // The contents shows the page number the footer shows on the page the heading is on.
        if has_toc && !dotless && case["pages"] == true && case["document"]["publishing"]["pageNumbers"] != false {
            let footer_of = |page: usize| spaced.iter().filter(|(p, _)| *p == page).map(|(_, l)| l).next_back().filter(|l| l.chars().all(|c| c.is_ascii_digit())).cloned();
            for e in toc {
                let title = title_of(e);
                let heading_page = spaced.iter().find(|(_, l)| !l.contains(". .") && l.ends_with(&title) && l.split(' ').next_back() == Some(&title)).map(|(p, _)| *p);
                let entry = spaced.iter().find(|(_, l)| l.contains(". .") && strip_leader(l).ends_with(&title)).map(|(_, l)| l.chars().rev().take_while(|c| c.is_ascii_digit()).collect::<Vec<_>>().into_iter().rev().collect::<String>());
                match (heading_page.and_then(footer_of), entry) {
                    (Some(foot), Some(shown)) if foot != shown => failures.push(format!("{name}: {title} is on a page numbered {foot}, contents says {shown}")),
                    (Some(_), None) => failures.push(format!("{name}: {title} has no page number in the contents")),
                    _ => {}
                }
            }
        }
        // Headings inside a table or callout are not sections: unnumbered and not listed.
        for inner in ["Inside callout", "Inside table"] {
            for line in page_lines.iter().filter(|l| l.ends_with(inner)) {
                if line != inner {
                    failures.push(format!("{name}: {inner} prints as {line:?}"));
                }
            }
        }
    }
    assert!(failures.is_empty(), "{} mismatches:\n{}", failures.len(), failures.join("\n"));
}

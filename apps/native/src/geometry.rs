//! Where every character of the laid-out pages sits, as plain data
//! (`inspect::pages_carets`, kept page by page). The caret, the selection and
//! clicks are worked out from this on the window's thread, without the layout
//! itself, which lives on the layout thread (`layout.rs`).

use rustc_hash::FxHashMap;
use underleaf_typst::inspect::CaretLine;

pub type PageCarets = Vec<(String, Vec<CaretLine>)>;

#[derive(Default)]
pub struct Geometry {
    /// Index = page - 1.
    pages: Vec<PageCarets>,
    /// Every line of each text element, page by page, top to bottom.
    by_block: FxHashMap<String, Vec<CaretLine>>,
}

impl Geometry {
    /// Takes new carets for some pages (1-based) of a layout with `count` pages.
    pub fn update(&mut self, count: usize, pages: impl IntoIterator<Item = (usize, PageCarets)>) {
        self.pages.resize_with(count, Vec::new);
        let mut touched: Vec<String> = Vec::new();
        for (page, carets) in pages {
            let Some(slot) = self.pages.get_mut(page.wrapping_sub(1)) else { continue };
            touched.extend(slot.iter().map(|(id, _)| id.clone()));
            touched.extend(carets.iter().map(|(id, _)| id.clone()));
            *slot = carets;
        }
        if touched.len() > 64 || self.by_block.is_empty() {
            self.rebuild();
            return;
        }
        touched.sort_unstable();
        touched.dedup();
        for id in touched {
            let lines: Vec<CaretLine> = self.pages.iter().flat_map(|page| page.iter().filter(|(b, _)| *b == id).flat_map(|(_, lines)| lines.iter().cloned())).collect();
            if lines.is_empty() {
                self.by_block.remove(&id);
            } else {
                self.by_block.insert(id, lines);
            }
        }
    }

    fn rebuild(&mut self) {
        self.by_block.clear();
        for page in &self.pages {
            for (id, lines) in page {
                self.by_block.entry(id.clone()).or_default().extend(lines.iter().cloned());
            }
        }
    }

    pub fn caret_lines(&self, block: &str) -> &[CaretLine] {
        self.by_block.get(block).map_or(&[], Vec::as_slice)
    }

    /// `(page, x, top, bottom)` for a character offset, as `inspect::caret_rect`: at a line break
    /// the start of the next line wins; an offset Typst did not set takes the nearest stop before it.
    pub fn caret_rect(&self, block: &str, offset: usize) -> Option<(usize, f64, f64, f64)> {
        let lines = self.caret_lines(block);
        let rect = |line: &CaretLine, x: f64| (line.page, x, line.top, line.bottom);
        if let Some(line) = lines.iter().find(|line| line.stops.first().is_some_and(|s| s.0 == offset)) {
            return Some(rect(line, line.stops[0].1));
        }
        if let Some((line, x)) = lines.iter().find_map(|line| line.stops.iter().find(|s| s.0 == offset).map(|s| (line, s.1))) {
            return Some(rect(line, x));
        }
        lines.iter().flat_map(|line| line.stops.iter().filter(|s| s.0 <= offset).map(move |s| (s.0, rect(line, s.1)))).max_by_key(|(stop, _)| *stop).map(|(_, r)| r)
    }

    /// Whether a line of text on the page (1-based) spans the height `y`.
    pub fn line_at(&self, page: usize, y: f64) -> bool {
        self.pages.get(page.wrapping_sub(1)).is_some_and(|blocks| blocks.iter().any(|(_, lines)| lines.iter().any(|l| y >= l.top && y <= l.bottom && !l.stops.is_empty())))
    }

    /// The text element and offset under a point on a 1-based page: the nearest line, then its nearest stop.
    pub fn hit_test(&self, page: usize, x: f64, y: f64) -> Option<(String, usize)> {
        let mut best: Option<(f64, &str, usize)> = None;
        for (id, lines) in self.pages.get(page.wrapping_sub(1))? {
            for line in lines {
                let dy = if y < line.top { line.top - y } else if y > line.bottom { y - line.bottom } else { 0.0 };
                let Some(&(offset, _)) = line.stops.iter().min_by(|a, b| (a.1 - x).abs().total_cmp(&(b.1 - x).abs())) else { continue };
                let first = line.stops.first().map_or(x, |s| s.1);
                let last = line.stops.last().map_or(x, |s| s.1);
                let dx = if x < first { first - x } else if x > last { x - last } else { 0.0 };
                let distance = dy * 1000.0 + dx;
                if best.is_none_or(|(d, ..)| distance < d) {
                    best = Some((distance, id, offset));
                }
            }
        }
        best.map(|(_, id, offset)| (id.to_string(), offset))
    }
}

//! Frame reader: lays a document out with Typst (as a library) and reads, from
//! the laid-out frames, where every line of every block starts, how wide it is,
//! and the page and baseline it sits at. This is what the editor's worker would
//! return after each edit. No position markers, no PDF round trip.
//!
//! Used natively by `main.rs` (benchmarks) and in the browser through `wasm.rs`.

use serde::{Deserialize, Serialize};
use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::layout::{Abs, Frame, FrameItem, Point, Transform};
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::{Library, LibraryExt, World};
use typst_layout::PagedDocument;
use typst_utils::LazyHash;

#[cfg(target_arch = "wasm32")]
mod wasm;

struct Doc {
    library: LazyHash<Library>,
    book: LazyHash<FontBook>,
    fonts: Vec<Font>,
    main: Source,
}

impl World for Doc {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }
    fn book(&self) -> &LazyHash<FontBook> {
        &self.book
    }
    fn main(&self) -> FileId {
        self.main.id()
    }
    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main.id() {
            Ok(self.main.clone())
        } else {
            Err(FileError::AccessDenied)
        }
    }
    fn file(&self, _id: FileId) -> FileResult<Bytes> {
        Err(FileError::AccessDenied)
    }
    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.get(index).cloned()
    }
    fn today(&self, _offset: Option<Duration>) -> Option<Datetime> {
        Datetime::from_ymd(2026, 1, 1)
    }
}

#[derive(Deserialize, Clone)]
pub struct InBlock {
    pub id: String,
    pub text: String,
}

#[derive(Serialize)]
pub struct OutLine {
    /// Char offset into the block's text.
    pub start: usize,
    pub width: f64,
    pub hyphen: bool,
    pub page: usize,
    /// Baseline, pt from the top of the page.
    pub y: f64,
    pub x: f64,
}

#[derive(Serialize)]
pub struct OutBlock {
    pub id: String,
    pub page: usize,
    pub y: f64,
    pub lines: Vec<OutLine>,
}

/// A line of text on a page, before it is matched to a block.
pub struct Line {
    pub page: usize,
    pub y: f64,
    pub x: f64,
    pub width: f64,
    /// The line's text without whitespace.
    pub text: String,
}

pub struct Engine {
    world: Doc,
    doc: Option<PagedDocument>,
}

impl Engine {
    pub fn new(fonts: Vec<Font>, source: String) -> Self {
        let id = RootedPath::new(VirtualRoot::Project, VirtualPath::new("/main.typ").unwrap()).intern();
        Engine {
            world: Doc {
                library: LazyHash::new(Library::default()),
                book: LazyHash::new(FontBook::from_fonts(&fonts)),
                fonts,
                main: Source::new(id, source),
            },
            doc: None,
        }
    }

    pub fn fonts_from(data: Vec<u8>) -> Vec<Font> {
        Font::iter(Bytes::new(data)).collect()
    }

    /// Replaces the whole source. Typst diffs it against the old one and
    /// reparses only the changed part.
    pub fn set_source(&mut self, text: &str) {
        self.world.main.replace(text);
    }

    /// Applies one edit to the source (what an editor keystroke sends).
    pub fn edit(&mut self, range: std::ops::Range<usize>, with: &str) {
        self.world.main.edit(range, with);
    }

    /// Lays the document out again. Unchanged parts come from Typst's cache.
    pub fn layout(&mut self) -> Result<usize, String> {
        let res = typst::compile::<PagedDocument>(&self.world);
        match res.output {
            Ok(doc) => {
                let pages = doc.pages().len();
                self.doc = Some(doc);
                Ok(pages)
            }
            Err(errs) => Err(errs.iter().map(|e| e.message.to_string()).collect::<Vec<_>>().join("; ")),
        }
    }

    pub fn lines(&self) -> Vec<Line> {
        self.doc.as_ref().map(lines).unwrap_or_default()
    }

    pub fn pdf(&self) -> Result<Vec<u8>, String> {
        let doc = self.doc.as_ref().ok_or("no layout yet")?;
        typst_pdf::pdf(doc, &typst_pdf::PdfOptions::default())
            .map_err(|errs| errs.iter().map(|e| e.message.to_string()).collect::<Vec<_>>().join("; "))
    }
}

/// A shaped run of text placed on a page.
struct Run {
    page: usize,
    x: f64,
    y: f64,
    width: f64,
    text: String,
}

fn walk(frame: &Frame, ts: Transform, page: usize, out: &mut Vec<Run>) {
    for (pos, item) in frame.items() {
        let at = Transform::translate(pos.x, pos.y).pre_concat(ts);
        match item {
            FrameItem::Group(g) => walk(&g.frame, g.transform.pre_concat(at), page, out),
            FrameItem::Text(t) => {
                if t.text.trim().is_empty() || t.text.as_str() == "•" {
                    continue;
                }
                // Width up to the end of the last non-space glyph.
                let mut width = Abs::zero();
                let mut inked = Abs::zero();
                for g in &t.glyphs {
                    width += g.x_advance.at(t.size);
                    if !t.text[g.range()].trim().is_empty() {
                        inked = width;
                    }
                }
                let p = Point::zero().transform(at);
                out.push(Run {
                    page,
                    x: p.x.to_pt(),
                    y: p.y.to_pt(),
                    width: inked.to_pt(),
                    text: t.text.chars().filter(|c| !c.is_whitespace()).collect(),
                });
            }
            _ => {}
        }
    }
}

fn lines(doc: &PagedDocument) -> Vec<Line> {
    let mut runs = Vec::new();
    for (i, page) in doc.pages().iter().enumerate() {
        walk(&page.frame, Transform::identity(), i + 1, &mut runs);
    }
    runs.sort_by(|a, b| {
        (a.page, (a.y * 10.0).round() as i64)
            .cmp(&(b.page, (b.y * 10.0).round() as i64))
            .then(a.x.partial_cmp(&b.x).unwrap())
    });
    let mut out: Vec<Line> = Vec::new();
    for r in runs {
        match out.last_mut() {
            Some(l) if l.page == r.page && (l.y - r.y).abs() < 0.5 => {
                l.width = (r.x + r.width) - l.x;
                l.text.push_str(&r.text);
            }
            _ => out.push(Line { page: r.page, y: r.y, x: r.x, width: r.width, text: r.text }),
        }
    }
    out
}

/// Assigns lines to blocks by consuming each block's non-space characters.
pub fn assign(blocks: &[InBlock], lines: &[Line]) -> Result<Vec<OutBlock>, String> {
    let mut out = Vec::with_capacity(blocks.len());
    let mut li = 0;
    for b in blocks {
        let chars: Vec<char> = b.text.chars().collect();
        let mut i = 0;
        let skip = |i: &mut usize| {
            while *i < chars.len() && chars[*i].is_whitespace() {
                *i += 1
            }
        };
        let mut ob = OutBlock { id: b.id.clone(), page: 0, y: 0.0, lines: vec![] };
        skip(&mut i);
        while i < chars.len() {
            let line = lines.get(li).ok_or(format!("ran out of lines in {}", b.id))?;
            li += 1;
            let start = i;
            let mut hyphen = false;
            let lc: Vec<char> = line.text.chars().collect();
            for (c, ch) in lc.iter().enumerate() {
                skip(&mut i);
                if i < chars.len() && chars[i] == *ch {
                    i += 1;
                } else if c == lc.len() - 1 && (*ch == '-' || *ch == '‐' || *ch == '\u{ad}') {
                    hyphen = true;
                } else {
                    return Err(format!("mismatch in {} at {}: '{}' vs '{:?}'", b.id, i, ch, chars.get(i)));
                }
            }
            skip(&mut i);
            if ob.lines.is_empty() {
                ob.page = line.page;
                ob.y = line.y;
            }
            ob.lines.push(OutLine { start, width: line.width, hyphen, page: line.page, y: line.y, x: line.x });
        }
        out.push(ob);
    }
    if li != lines.len() {
        return Err(format!("{} unassigned lines", lines.len() - li));
    }
    Ok(out)
}

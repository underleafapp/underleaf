//! Frame reader: lays a document out with Typst (as a library) and reads, from
//! the laid-out frames, where every line of every block starts, how wide it is,
//! and the page and y it sits at. This is what the editor's worker would return
//! after each edit. No PDF, no position markers.
//!
//! Input (JSON file given as the only argument):
//!   { source, fontDir, blocks: [{id, text}],
//!     typing?: { block, sourceByte, at, typed } }
//! `typing` simulates typing `typed` one character at a time at byte
//! `sourceByte` of the source (char `at` of that block's text), editing the
//! source incrementally and relaying out after every keystroke.

use std::time::Instant;

use serde::{Deserialize, Serialize};
use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::layout::{Abs, Frame, FrameItem, Point, Transform};
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::{Library, LibraryExt, World};
use typst_layout::PagedDocument;
use typst_utils::LazyHash;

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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Input {
    source: String,
    font_dir: String,
    blocks: Vec<InBlock>,
    typing: Option<Typing>,
}

#[derive(Deserialize, Clone)]
struct InBlock {
    id: String,
    text: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Typing {
    block: usize,
    source_byte: usize,
    at: usize, // char offset into the block text
    typed: String,
}

#[derive(Serialize)]
struct OutLine {
    start: usize, // char offset into the block's text
    width: f64,
    hyphen: bool,
    page: usize,
    y: f64, // baseline, pt from the top of the page
    x: f64,
}

#[derive(Serialize)]
struct OutBlock {
    id: String,
    page: usize,
    y: f64,
    lines: Vec<OutLine>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Output {
    pages: usize,
    cold_compile_ms: f64,
    read_ms: f64,
    blocks: Vec<OutBlock>,
    typing_compile_ms: Vec<f64>,
    typing_read_ms: Vec<f64>,
}

/// A shaped run of text placed on a page.
struct Run {
    page: usize,
    x: f64,
    y: f64,
    width: f64,          // trailing whitespace excluded
    text: String,        // without whitespace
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

struct Line {
    page: usize,
    y: f64,
    x: f64,
    width: f64,
    text: String,
}

fn lines(doc: &PagedDocument) -> Vec<Line> {
    let mut runs = Vec::new();
    for (i, page) in doc.pages().iter().enumerate() {
        walk(&page.frame, Transform::identity(), i + 1, &mut runs);
    }
    runs.sort_by(|a, b| {
        (a.page, (a.y * 10.0).round() as i64, a.x.to_bits())
            .partial_cmp(&(b.page, (b.y * 10.0).round() as i64, b.x.to_bits()))
            .unwrap()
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
fn assign(blocks: &[InBlock], lines: &[Line]) -> Result<Vec<OutBlock>, String> {
    let mut out = Vec::with_capacity(blocks.len());
    let mut li = 0;
    for b in blocks {
        let chars: Vec<char> = b.text.chars().collect();
        let mut i = 0;
        let skip = |i: &mut usize| {
            while *i < chars.len() && chars[*i] == ' ' {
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

fn compile(world: &Doc) -> PagedDocument {
    let res = typst::compile::<PagedDocument>(world);
    match res.output {
        Ok(doc) => doc,
        Err(errs) => {
            for e in errs {
                eprintln!("error: {}", e.message);
            }
            std::process::exit(1);
        }
    }
}

fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.0
}

fn main() {
    let path = std::env::args().nth(1).expect("input json");
    let input: Input = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();

    let mut fonts = Vec::new();
    for e in std::fs::read_dir(&input.font_dir).unwrap() {
        let p = e.unwrap().path();
        if p.extension().is_some_and(|x| x == "ttf" || x == "otf") {
            fonts.extend(Font::iter(Bytes::new(std::fs::read(p).unwrap())));
        }
    }
    let id = RootedPath::new(VirtualRoot::Project, VirtualPath::new("/main.typ").unwrap()).intern();
    let mut world = Doc {
        library: LazyHash::new(Library::default()),
        book: LazyHash::new(FontBook::from_fonts(&fonts)),
        fonts,
        main: Source::new(id, input.source.clone()),
    };

    let t = Instant::now();
    let doc = compile(&world);
    let cold_compile_ms = ms(t);
    let t = Instant::now();
    let blocks = assign(&input.blocks, &lines(&doc)).unwrap_or_else(|e| panic!("{e}"));
    let read_ms = ms(t);

    let mut typing_compile_ms = vec![];
    let mut typing_read_ms = vec![];
    if let Some(ty) = &input.typing {
        let mut bl = input.blocks.clone();
        let mut byte = ty.source_byte;
        let mut at = ty.at;
        for ch in ty.typed.chars() {
            // One keystroke: an incremental edit of the source, as the editor would send.
            let s = ch.to_string();
            world.main.edit(byte..byte, &s);
            byte += s.len();
            let text = &mut bl[ty.block].text;
            let bi = text.char_indices().nth(at).map(|(b, _)| b).unwrap_or(text.len());
            text.insert_str(bi, &s);
            at += 1;
            let t = Instant::now();
            let doc = compile(&world);
            typing_compile_ms.push(ms(t));
            let t = Instant::now();
            assign(&bl, &lines(&doc)).unwrap_or_else(|e| panic!("{e}"));
            typing_read_ms.push(ms(t));
        }
    }

    let out = Output { pages: doc.pages().len(), cold_compile_ms, read_ms, blocks, typing_compile_ms, typing_read_ms };
    println!("{}", serde_json::to_string(&out).unwrap());
}

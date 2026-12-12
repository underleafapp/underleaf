//! Underleaf's layout engine: a document converted to Typst, laid out, and
//! printed to PDF, all in-process. See docs/tauri-typst-plan.md (milestone 2).

mod callout_icons;
mod latex;
pub mod compress;
pub mod convert;
mod entry;
pub mod inspect;
pub mod theme;
pub mod world;
pub mod warm;

use std::sync::Arc;

use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;
use serde_json::Value;
use typst::WorldExt;
use typst::diag::SourceDiagnostic;
use typst::syntax::FileId;
use typst_layout::PagedDocument;

pub use convert::{Diagnostic, Resources};
pub use world::{DocumentWorld, Fonts};

pub struct Rendered {
    pub document: PagedDocument,
    pub source: String,
    pub diagnostics: Vec<Diagnostic>,
    /// Where each top-level text block's literals sit in `source` (flat mode).
    pub text: Vec<convert::TextSpan>,
    /// Per-chunk source metadata when laid out via `Session` (incremental mode).
    pub(crate) chunks: Vec<Arc<convert::ChunkSourceData>>,
    /// Maps a glyph's span to its file and byte range.
    world: DocumentWorld,
}

impl Rendered {
    /// Byte range in the source of a span from this layout.
    pub fn span_range(&self, span: typst::syntax::Span) -> Option<std::ops::Range<usize>> {
        self.world.range(span)
    }

    /// Virtual file and byte range of a span from this layout.
    pub fn span_file_and_range(&self, span: typst::syntax::Span) -> Option<(FileId, std::ops::Range<usize>)> {
        let id = span.id()?;
        Some((id, self.world.range(span)?))
    }

    pub fn source_generation(&self, id: FileId) -> u64 {
        self.world.source_generation(id)
    }
}

#[derive(Serialize)]
pub struct Summary {
    pub pages: usize,
    pub diagnostics: Vec<Diagnostic>,
}

fn messages(errors: &[SourceDiagnostic]) -> String {
    errors.iter().map(|e| e.message.to_string()).collect::<Vec<_>>().join("; ")
}

/// How many times a failed compile may drop the formulas it blamed and retry.
/// Typst often reports one error at a time, so a document with many bad formulas
/// needs one round for each; every round removes at least one.
const MATH_RETRIES: usize = 200;

/// Converts and lays out a document. A formula Typst cannot typeset prints as
/// its LaTeX source (with a diagnostic) instead of failing the document.
pub fn layout(document: &Value, resources: &Resources, fonts: &Fonts) -> Result<Rendered, String> {
    let converted = convert::convert(document, resources);
    let mut source = converted.source;
    let mut math = converted.math;
    let mut diagnostics = converted.diagnostics;
    let mut text = converted.text;
    let mut world = DocumentWorld::new(fonts.clone(), source.clone(), converted.files);
    for attempt in 0..=MATH_RETRIES {
        let result = typst::compile::<PagedDocument>(&world);
        for w in result.warnings.iter() {
            let message = w.message.to_string();
            // Typst warns once per missing glyph family; keep those, skip noise.
            if message.contains("unknown font family") || message.contains("not found") {
                diagnostics.push(Diagnostic { code: "font-missing".into(), severity: "warning".into(), message, node_id: None });
            }
        }
        match result.output {
            Ok(document) => {
                diagnostics.dedup();
                return Ok(Rendered { document, source, diagnostics, text, chunks: vec![], world });
            }
            Err(errors) => {
                // Which formulas did the errors land in?
                let mut bad: Vec<usize> = vec![];
                for e in errors.iter() {
                    if let Some(range) = world.range(e.span) {
                        if let Some(i) = math.iter().position(|m| m.range.start <= range.start && range.end <= m.range.end) {
                            if !bad.contains(&i) {
                                bad.push(i);
                            }
                        }
                    }
                }
                if bad.is_empty() || attempt == MATH_RETRIES {
                    return Err(messages(&errors));
                }
                // Replace from the end so earlier ranges stay valid.
                bad.sort_unstable_by(|a, b| math[*b].range.start.cmp(&math[*a].range.start));
                for i in bad {
                    let m = math.remove(i);
                    // A block formula stays a block equation, so its number and the `@` references to it survive.
                    let fallback = if m.block { format!("$ #raw({}) $", convert::lit(&m.tex)) } else { format!("#raw({})", convert::lit(&m.tex)) };
                    let delta = fallback.len() as isize - (m.range.end - m.range.start) as isize;
                    source.replace_range(m.range.clone(), &fallback);
                    for other in math.iter_mut().filter(|o| o.range.start >= m.range.end) {
                        other.range = (other.range.start as isize + delta) as usize..(other.range.end as isize + delta) as usize;
                    }
                    for span in text.iter_mut().filter(|t| t.range.start >= m.range.end) {
                        span.range = (span.range.start as isize + delta) as usize..(span.range.end as isize + delta) as usize;
                    }
                    diagnostics.push(Diagnostic {
                        code: "math-unsupported".into(),
                        severity: "warning".into(),
                        message: format!("This formula could not be typeset and prints as LaTeX: {}", m.tex),
                        node_id: m.node_id,
                    });
                }
                world.set_source(&source);
            }
        }
    }
    unreachable!()
}

/// Incremental chunked layout in an existing session world.
fn layout_chunked(
    world: Option<DocumentWorld>,
    previous: Option<PagedDocument>,
    cache: &mut convert::ConvertCache,
    document: &Value,
    resources: &Resources,
    fonts: &Fonts,
    dirty_ids: Option<&FxHashSet<String>>,
) -> Result<Rendered, String> {
    let chunked = convert::convert_chunked(document, resources, cache, dirty_ids);
    let mut chunks = chunked.chunks;
    let mut diagnostics = chunked.diagnostics;
    let mut world = match world {
        Some(mut world) => {
            world.set_source(&chunked.main_source);
            for chunk in &chunks {
                if !chunk.source.is_empty() {
                    world.set_chunk(chunk.file_id, &chunk.source);
                }
            }
            world.retain_chunks(&chunked.active_chunk_ids);
            world.set_files(chunked.files);
            world
        }
        None => {
            let mut world = DocumentWorld::new(fonts.clone(), chunked.main_source, chunked.files);
            for chunk in &chunks {
                if !chunk.source.is_empty() {
                    world.set_chunk(chunk.file_id, &chunk.source);
                }
            }
            world
        }
    };

    let mut chunk_index: Option<FxHashMap<FileId, usize>> = None;
    let mut math_by_chunk: FxHashMap<usize, Vec<convert::MathSpan>> = FxHashMap::default();

    for attempt in 0..=MATH_RETRIES {
        let result = warm::compile(&world, previous.as_ref());
        for w in result.warnings.iter() {
            let message = w.message.to_string();
            if message.contains("unknown font family") || message.contains("not found") {
                diagnostics.push(Diagnostic { code: "font-missing".into(), severity: "warning".into(), message, node_id: None });
            }
        }
        match result.output {
            Ok(document) => {
                diagnostics.dedup();
                return Ok(Rendered { document, source: String::new(), diagnostics, text: vec![], chunks, world });
            }
            Err(errors) => {
                let by_file = chunk_index.get_or_insert_with(|| {
                    chunks.iter().enumerate().map(|(idx, ch)| (ch.file_id, idx)).collect()
                });
                let mut bad_by_chunk: FxHashMap<usize, Vec<usize>> = FxHashMap::default();
                for e in errors.iter() {
                    let Some(fid) = e.span.id() else { continue };
                    let Some(&cidx) = by_file.get(&fid) else { continue };
                    let Some(range) = world.range(e.span) else { continue };
                    let math_list = math_by_chunk.entry(cidx).or_insert_with(|| chunks[cidx].math.clone());
                    if let Some(mi) = math_list.iter().position(|m| m.range.start <= range.start && range.end <= m.range.end) {
                        let list = bad_by_chunk.entry(cidx).or_default();
                        if !list.contains(&mi) {
                            list.push(mi);
                        }
                    }
                }
                if bad_by_chunk.is_empty() || attempt == MATH_RETRIES {
                    return Err(messages(&errors));
                }
                for (cidx, mut bad) in bad_by_chunk {
                    let math_list = math_by_chunk.get_mut(&cidx).unwrap();
                    bad.sort_unstable_by(|a, b| math_list[*b].range.start.cmp(&math_list[*a].range.start));
                    let chunk = Arc::make_mut(&mut chunks[cidx]);
                    for mi in bad {
                        let m = math_list.remove(mi);
                        let fallback = if m.block { format!("$ #raw({}) $", convert::lit(&m.tex)) } else { format!("#raw({})", convert::lit(&m.tex)) };
                        let delta = fallback.len() as isize - (m.range.end - m.range.start) as isize;
                        chunk.source.replace_range(m.range.clone(), &fallback);
                        for other in math_list.iter_mut().filter(|o| o.range.start >= m.range.end) {
                            other.range = (other.range.start as isize + delta) as usize..(other.range.end as isize + delta) as usize;
                        }
                        for span in chunk.text.iter_mut().filter(|t| t.range.start >= m.range.end) {
                            span.range = (span.range.start as isize + delta) as usize..(span.range.end as isize + delta) as usize;
                        }
                        diagnostics.push(Diagnostic {
                            code: "math-unsupported".into(),
                            severity: "warning".into(),
                            message: format!("This formula could not be typeset and prints as LaTeX: {}", m.tex),
                            node_id: m.node_id,
                        });
                    }
                    world.set_chunk(chunk.file_id, &chunk.source);
                }
            }
        }
    }
    unreachable!()
}

/// A document laid out again and again as it is edited (the editor's worker).
/// Keeps Typst's world between layouts, so a keystroke costs only the changed part.
pub struct Session {
    fonts: Fonts,
    pub resources: Resources,
    cache: convert::ConvertCache,
    inspect_cache: inspect::InspectCache,
    last: Option<Rendered>,
}

impl Session {
    pub fn new(fonts: Fonts) -> Self {
        Session {
            fonts,
            resources: Resources::default(),
            cache: convert::ConvertCache::default(),
            inspect_cache: inspect::InspectCache::default(),
            last: None,
        }
    }

    pub fn update(&mut self, document: &Value) -> Result<&Rendered, String> {
        self.update_delta(document, None)
    }

    pub fn update_delta(&mut self, document: &Value, dirty_ids: Option<&FxHashSet<String>>) -> Result<&Rendered, String> {
        let (world, previous) = match self.last.take() {
            Some(rendered) => (Some(rendered.world), Some(rendered.document)),
            None => (None, None),
        };
        let rendered = layout_chunked(world, previous, &mut self.cache, document, &self.resources, &self.fonts, dirty_ids)?;
        // Keep Typst's memo cache from growing without bound across edits.
        comemo::evict(10);
        Ok(self.last.insert(rendered))
    }

    /// Computes a full `PageMap` using the session's frame & block inspection cache.
    pub fn page_map(&mut self) -> Option<inspect::PageMap> {
        let rendered = self.last.as_ref()?;
        Some(inspect::page_map_cached(rendered, &mut self.inspect_cache))
    }

    /// Computes an incremental `PageMapDelta` relative to the previous call in this session.
    pub fn page_map_delta(&mut self) -> Option<inspect::PageMapDelta> {
        let rendered = self.last.as_ref()?;
        Some(inspect::page_map_delta(rendered, &mut self.inspect_cache))
    }

    pub fn invalidate_inspect(&mut self) {
        self.inspect_cache.reset_diff();
    }

    pub fn last(&self) -> Option<&Rendered> {
        self.last.as_ref()
    }
}

/// The document as a PDF.
pub fn pdf(rendered: &Rendered) -> Result<Vec<u8>, String> {
    typst_pdf::pdf(&rendered.document, &typst_pdf::PdfOptions::default()).map_err(|e| messages(&e))
}

/// Typst source only, for debugging the converter.
pub fn source(document: &Value, resources: &Resources) -> String {
    convert::convert(document, resources).source
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn print(content: Value) -> Result<Rendered, String> {
        let fonts = Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap();
        layout(&json!({"title": "T", "content": content, "publishing": {}, "variables": []}), &Resources::default(), &fonts)
    }

    fn reference_to_equation(tex: &str) -> Value {
        json!([
            {"id": "p1", "type": "p", "children": [{"text": "see "}, {"id": "r1", "type": "ref", "target": "eq1", "children": [{"text": ""}]}]},
            {"id": "eq1", "type": "equation", "texExpression": tex, "children": [{"text": ""}]},
        ])
    }

    /// `\partial` used to come out as `diff`, which Typst 0.15 does not know: the formula fell back to
    /// a bare `align`, and the reference to its label failed the whole print ("cannot reference align").
    #[test]
    fn a_referenced_partial_derivative_prints() {
        let rendered = print(reference_to_equation(r"\frac{\partial L}{\partial w} = \frac{\partial L}{\partial y}")).unwrap();
        assert!(rendered.diagnostics.iter().all(|d| d.code != "math-unsupported"), "{:?}", rendered.diagnostics);
    }

    /// A formula Typst rejects prints as LaTeX but stays a numbered equation that `@` can point to.
    #[test]
    fn a_referenced_unprintable_formula_still_prints() {
        let rendered = print(reference_to_equation(r"\unknownmacro{x} \textcolor{red}{y")).unwrap();
        assert_eq!(rendered.document.pages().len(), 1);
    }

    /// Everyday LaTeX that the editor shows must typeset, not print as its source.
    #[test]
    fn common_latex_typesets() {
        let formulas = [
            r"\left\langle \frac{da}{dt} \right\rangle = 1", r"i_0 = 28.5^\circ", r"\cos\!\left(\frac{\pi}{2}\right)", r"220\text{--}450",
            r"\lVert x \rVert + \lvert y \rvert", r"\boxed{E=mc^2}", r"\tfrac12 + \dfrac{a}{b}", r"\bigl( x \bigr) \Big[ y \Big]",
            r"\overset{a}{b} + \underset{c}{d} + \stackrel{!}{=}", r"A \xrightarrow{f} B \xleftarrow{g} C", r"a \bmod b \pmod{n}",
            r"\textbf{a} \textit{b} \mbox{c}", r"\sum_{\substack{i<j \\ k}} x", r"\left( a \middle| b \right)", r"\color{red}{x} + \phantom{y}",
            r"x \label{eq:x} \tag{3}", r"\mathbf x + \hat \theta + \vec v", r"A \cap B \bigcap C", r"a \oplus b \otimes c \odot d \ominus e",
            r"\langle u, v \rangle", r"\hbar \aleph", r"\argmax_x f \coloneqq 90\degree", r"\displaystyle\sum_{i} x_i",
            r"\underbrace{a+b}_{n} + \overbrace{c}^{m} + \binom{n}{k}",
            r"\boxed{Q_{\text{sort}}(N, M, B) = \Theta\!\left(\frac{N}{B} \log_{M/B} \frac{N}{B}\right)}",
            r"\left\langle \mathbf{x}, \mathbf{w} \right\rangle \in \mathbb{R}^{N}",
            r"\lvert S_i \rvert \le M, \qquad \lVert \mathbf{p} \rVert_1 = \sum_{j=1}^{k} p_j",
            r"\frac{M}{N} \xrightarrow{\text{pressure}} \rho",
        ];
        let content: Vec<Value> = formulas.iter().enumerate().map(|(i, tex)| json!({"id": format!("e{i}"), "type": "equation", "texExpression": tex, "children": [{"text": ""}]})).collect();
        let rendered = print(Value::Array(content)).unwrap();
        // The message names the LaTeX; the Typst it became says what to fix.
        let failed: Vec<(&str, Option<String>)> = rendered
            .diagnostics
            .iter()
            .filter(|d| d.code == "math-unsupported")
            .map(|d| {
                let tex = d.node_id.as_deref().and_then(|id| formulas.get(id[1..].parse::<usize>().ok()?));
                (d.message.as_str(), tex.and_then(|t| convert::tex_to_typst(t)))
            })
            .collect();
        assert!(failed.is_empty(), "{failed:#?}");
    }

    /// More bad formulas than the old retry limit still print the document.
    #[test]
    fn many_unprintable_formulas_still_print() {
        let content: Vec<Value> = (0..12).map(|i| json!({"id": format!("e{i}"), "type": "equation", "texExpression": format!(r"\unknownmacro{i} x"), "children": [{"text": ""}]})).collect();
        assert!(print(Value::Array(content)).is_ok());
    }

    /// A theorem-like block can be referred to by the number it shows.
    #[test]
    fn a_reference_to_a_theorem_prints_its_number() {
        let rendered = print(json!([
            {"id": "l", "type": "theorem", "kind": "lemma", "children": [{"text": "First."}]},
            {"id": "t", "type": "theorem", "kind": "theorem", "children": [{"text": "Second."}]},
            {"id": "pr", "type": "theorem", "kind": "proof", "children": [{"text": "Done."}]},
            {"id": "p", "type": "p", "children": [{"id": "r", "type": "ref", "target": "t", "children": [{"text": ""}]}]},
        ]))
        .unwrap();
        assert!(rendered.diagnostics.is_empty(), "{:?}", rendered.diagnostics);
        assert!(rendered.source.contains("link(<"), "{}", rendered.source);
    }

    /// The cover takes the title block's authors and date when its own fields are empty.
    #[test]
    fn an_empty_cover_field_comes_from_the_title_block() {
        let document = json!({"title": "T", "content": [], "variables": [], "publishing": {
            "coverPage": {"enabled": true},
            "frontMatter": {"authors": [{"name": "Ada"}, {"name": "Grace"}], "date": "1 May"},
        }});
        let source = source(&document, &Resources::default());
        assert!(source.contains("Ada and Grace") && source.contains("1 May"), "{source}");
    }

    /// A table too wide for one of two columns spans both.
    #[test]
    fn a_wide_table_spans_two_columns() {
        let cells: Vec<Value> = (0..7).map(|i| json!({"id": format!("c{i}"), "type": "td", "children": [{"text": "cell"}]})).collect();
        let document = json!({"title": "T", "variables": [], "publishing": {"columns": 2}, "content": [
            {"id": "t", "type": "table", "children": [{"id": "r", "type": "tr", "children": cells}]},
        ]});
        let fonts = Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap();
        let rendered = layout(&document, &Resources::default(), &fonts).unwrap();
        assert!(rendered.source.contains("scope: \"parent\""), "{}", rendered.source);
    }

    /// A cover block is a page of its own wherever it stands: text before it, the cover, then text after it.
    #[test]
    fn a_cover_block_prints_on_its_own_page_where_it_is_placed() {
        let document = json!([
            {"id": "a", "type": "p", "children": [{"text": "Before."}]},
            {"id": "c", "type": "entry", "kind": "cover", "title": "A Title", "author": "Jane", "children": [{"text": ""}]},
            {"id": "b", "type": "p", "children": [{"text": "After."}]},
        ]);
        let rendered = print(document).unwrap();
        assert_eq!(rendered.document.pages().len(), 3);
    }

    fn assert_page_maps_equivalent(left: &inspect::PageMap, right: &inspect::PageMap) {
        assert_eq!(left.page_count, right.page_count);
        assert!((left.page_width - right.page_width).abs() < 1e-9);
        assert!((left.page_height - right.page_height).abs() < 1e-9);
        assert_eq!(left.blocks.len(), right.blocks.len());
        for (l, r) in left.blocks.iter().zip(right.blocks.iter()) {
            assert_eq!(l.id, r.id);
            assert_eq!(l.page, r.page, "page mismatch for {}", l.id);
            assert_eq!(l.end_page, r.end_page, "end_page mismatch for {}", l.id);
            assert!((l.top - r.top).abs() < 1e-6, "top mismatch for {}: {} vs {}", l.id, l.top, r.top);
            assert!((l.bottom - r.bottom).abs() < 1e-6, "bottom mismatch for {}: {} vs {}", l.id, l.bottom, r.bottom);
            assert_eq!(l.lines.len(), r.lines.len(), "lines len mismatch for {}", l.id);
            for (ll, rl) in l.lines.iter().zip(r.lines.iter()) {
                assert_eq!(ll.start, rl.start);
                assert_eq!(ll.page, rl.page);
                assert_eq!(ll.hyphen, rl.hyphen);
                assert!((ll.top - rl.top).abs() < 1e-6);
                assert!((ll.baseline - rl.baseline).abs() < 1e-6);
                assert!((ll.bottom - rl.bottom).abs() < 1e-6);
            }
        }
    }

    #[test]
    fn chunked_session_matches_flat_layout_and_page_map() {
        let fonts = Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap();
        let sample_path = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/samples/paper.underleaf"));
        let mut doc: Value = serde_json::from_str(&std::fs::read_to_string(sample_path).unwrap()).unwrap();

        let mut session = Session::new(fonts.clone());
        session.update(&doc).unwrap();
        let flat = layout(&doc, &Resources::default(), &fonts).unwrap();
        assert_page_maps_equivalent(&session.page_map().unwrap(), &inspect::page_map(&flat));

        // Plain-text edit in an existing block via update_delta matches flat layout.
        let mut edited_id = String::new();
        for node in doc["content"].as_array_mut().unwrap().iter_mut() {
            if node["type"] == "p" {
                edited_id = node["id"].as_str().unwrap().to_string();
                if let Some(children) = node["children"].as_array_mut() {
                    if let Some(text) = children[0].get_mut("text").and_then(|t| t.as_str()).map(|s| format!("{s} Added suffix for chunk parity.")) {
                        children[0]["text"] = json!(text);
                    }
                }
                break;
            }
        }
        let mut dirty = FxHashSet::default();
        dirty.insert(edited_id);
        session.update_delta(&doc, Some(&dirty)).unwrap();
        let flat = layout(&doc, &Resources::default(), &fonts).unwrap();
        assert_page_maps_equivalent(&session.page_map().unwrap(), &inspect::page_map(&flat));

        // Structural insert + delete + indented paragraph matches flat layout.
        doc["content"].as_array_mut().unwrap().insert(
            2,
            json!({
                "id": "inserted-indented",
                "type": "p",
                "indent": 1,
                "children": [{"text": "Inserted indented paragraph with math $x^2 + y^2$."}]
            }),
        );
        doc["content"].as_array_mut().unwrap().pop();
        session.update(&doc).unwrap();
        let flat = layout(&doc, &Resources::default(), &fonts).unwrap();
        assert_page_maps_equivalent(&session.page_map().unwrap(), &inspect::page_map(&flat));
    }

    #[test]
    fn chunked_session_handles_refs_toc_and_footnotes_across_edits() {
        let fonts = Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap();
        let mut doc = json!({
            "title": "Refs",
            "variables": [],
            "publishing": {"headingNumbering": "1.1"},
            "content": [
                {"id": "toc", "type": "toc", "children": [{"text": ""}]},
                {"id": "h1", "type": "h1", "children": [{"text": "Intro"}]},
                {"id": "p1", "type": "p", "children": [
                    {"text": "See "},
                    {"id": "r1", "type": "ref", "target": "h2", "form": "page", "children": [{"text": ""}]},
                    {"text": " and note"},
                    {"id": "fn1", "type": "footnote", "children": [{"text": "Footnote body."}]}
                ]},
                {"id": "pb", "type": "pagebreak", "children": [{"text": ""}]},
                {"id": "h2", "type": "h1", "children": [{"text": "Methods"}]},
                {"id": "p2", "type": "p", "children": [{"text": "Body text."}]},
            ]
        });

        let mut session = Session::new(fonts.clone());
        session.update(&doc).unwrap();
        let flat = layout(&doc, &Resources::default(), &fonts).unwrap();
        assert_page_maps_equivalent(&session.page_map().unwrap(), &inspect::page_map(&flat));

        // Rename h2 (which h1/p1's TOC and cross-ref depend on) and move it with a dirty hint.
        doc["content"][4]["children"][0]["text"] = json!("Experimental Methods");
        let mut dirty = FxHashSet::default();
        dirty.insert("h2".to_string());
        session.update_delta(&doc, Some(&dirty)).unwrap();
        let flat = layout(&doc, &Resources::default(), &fonts).unwrap();
        assert_page_maps_equivalent(&session.page_map().unwrap(), &inspect::page_map(&flat));
    }

    /// The running section is the first h1 starting on the page, as the editor and print stylesheet
    /// have it, and never the table of contents' own title.
    #[test]
    fn the_header_names_the_section_that_starts_on_its_page() {
        let fonts = Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap();
        let doc = json!({"title": "T", "publishing": {"header": true, "headerText": "In {section}"}, "variables": [], "content": [
            {"id": "toc", "type": "toc", "children": [{"text": ""}]},
            {"id": "pb", "type": "pagebreak", "children": [{"text": ""}]},
            {"id": "h", "type": "h1", "children": [{"text": "Methods"}]},
        ]});
        let rendered = layout(&doc, &Resources::default(), &fonts).unwrap();
        let mut words = String::new();
        collect_text(&rendered.document.pages()[1].frame, &mut words);
        assert!(words.contains("In Methods") || words.replace(' ', "").contains("InMethods"), "{words}");
        assert!(!words.contains("Contents"), "{words}");
    }

    fn collect_text(frame: &typst::layout::Frame, out: &mut String) {
        for (_, item) in frame.items() {
            match item {
                typst::layout::FrameItem::Text(text) => out.push_str(&text.text),
                typst::layout::FrameItem::Group(group) => collect_text(&group.frame, out),
                _ => {}
            }
        }
    }

    #[test]
    fn chinese_text_prints_in_the_simplified_chinese_font() {
        let rendered = print(json!([{"id": "p", "type": "p", "children": [{"text": "内存压力下的排序算法归并"}]}])).unwrap();
        let mut families = std::collections::BTreeSet::new();
        collect_families(&rendered.document.pages()[0].frame, &mut families);
        assert!(families.contains("Noto Sans SC"), "{families:?}");
        assert!(!families.contains("Noto Sans JP"), "{families:?}");
    }

    fn collect_families(frame: &typst::layout::Frame, out: &mut std::collections::BTreeSet<String>) {
        for (_, item) in frame.items() {
            match item {
                typst::layout::FrameItem::Text(text) => {
                    out.insert(text.font.info().family.to_string());
                }
                typst::layout::FrameItem::Group(group) => collect_families(&group.frame, out),
                _ => {}
            }
        }
    }
}

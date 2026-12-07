//! Underleaf's layout engine: a document converted to Typst, laid out, and
//! printed to PDF, all in-process. See docs/tauri-typst-plan.md (milestone 2).

pub mod compress;
pub mod convert;
mod entry;
pub mod inspect;
pub mod theme;
pub mod world;

use serde::Serialize;
use serde_json::Value;
use typst::WorldExt;
use typst::diag::SourceDiagnostic;
use typst_layout::PagedDocument;

pub use convert::{Diagnostic, Resources};
pub use world::{DocumentWorld, Fonts};

pub struct Rendered {
    pub document: PagedDocument,
    pub source: String,
    pub diagnostics: Vec<Diagnostic>,
    /// Where each top-level text block's literals sit in `source`.
    pub text: Vec<convert::TextSpan>,
    /// Maps a glyph's span to its byte range in `source`.
    world: DocumentWorld,
}

impl Rendered {
    /// Byte range in the source of a span from this layout.
    pub fn span_range(&self, span: typst::syntax::Span) -> Option<std::ops::Range<usize>> {
        self.world.range(span)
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
const MATH_RETRIES: usize = 4;

/// Converts and lays out a document. A formula Typst cannot typeset prints as
/// its LaTeX source (with a diagnostic) instead of failing the document.
pub fn layout(document: &Value, resources: &Resources, fonts: &Fonts) -> Result<Rendered, String> {
    layout_in(None, None, document, resources, fonts)
}

/// Lays out in `world` when given (a session's, so Typst reparses and relays
/// out only what changed), else in a new one.
fn layout_in(world: Option<DocumentWorld>, cache: Option<&mut convert::ConvertCache>, document: &Value, resources: &Resources, fonts: &Fonts) -> Result<Rendered, String> {
    let converted = match cache {
        Some(cache) => convert::convert_cached(document, resources, cache),
        None => convert::convert(document, resources),
    };
    let mut source = converted.source;
    let mut math = converted.math;
    let mut diagnostics = converted.diagnostics;
    let mut text = converted.text;
    let mut world = match world {
        Some(mut world) => {
            world.set_source(&source);
            world.set_files(converted.files);
            world
        }
        None => DocumentWorld::new(fonts.clone(), source.clone(), converted.files),
    };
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
                return Ok(Rendered { document, source, diagnostics, text, world });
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

/// A document laid out again and again as it is edited (the editor's worker).
/// Keeps Typst's world between layouts, so a keystroke costs only the changed part.
pub struct Session {
    fonts: Fonts,
    pub resources: Resources,
    cache: convert::ConvertCache,
    last: Option<Rendered>,
}

impl Session {
    pub fn new(fonts: Fonts) -> Self {
        Session { fonts, resources: Resources::default(), cache: convert::ConvertCache::default(), last: None }
    }

    pub fn update(&mut self, document: &Value) -> Result<&Rendered, String> {
        let world = self.last.take().map(|rendered| rendered.world);
        let rendered = layout_in(world, Some(&mut self.cache), document, &self.resources, &self.fonts)?;
        // Keep Typst's memo cache from growing without bound across edits.
        comemo::evict(10);
        Ok(self.last.insert(rendered))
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
}

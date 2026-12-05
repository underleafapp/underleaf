//! Underleaf's layout engine: a document converted to Typst, laid out, and
//! printed to PDF, all in-process. See docs/tauri-typst-plan.md (milestone 2).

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
    let converted = convert::convert(document, resources);
    let mut source = converted.source;
    let mut math = converted.math;
    let mut diagnostics = converted.diagnostics;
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
                return Ok(Rendered { document, source, diagnostics });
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
                    let fallback = if m.block { format!("#align(center, raw({}))", convert::lit(&m.tex)) } else { format!("#raw({})", convert::lit(&m.tex)) };
                    let delta = fallback.len() as isize - (m.range.end - m.range.start) as isize;
                    source.replace_range(m.range.clone(), &fallback);
                    for other in math.iter_mut().filter(|o| o.range.start >= m.range.end) {
                        other.range = (other.range.start as isize + delta) as usize..(other.range.end as isize + delta) as usize;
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

/// The document as a PDF.
pub fn pdf(rendered: &Rendered) -> Result<Vec<u8>, String> {
    typst_pdf::pdf(&rendered.document, &typst_pdf::PdfOptions::default()).map_err(|e| messages(&e))
}

/// Typst source only, for debugging the converter.
pub fn source(document: &Value, resources: &Resources) -> String {
    convert::convert(document, resources).source
}

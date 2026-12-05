//! The Typst engine for Node: `render(request, options)` lays a document out
//! and returns its PDF or page images, the page count and diagnostics. Used by
//! `packages/runtime-node/src/render/typst-engine.ts`.
//!
//! The request is JSON: `{document: {title, content, publishing, variables},
//! figures: {<node id>: <SVG text or data URL>}}`, with images already in the
//! content as data URLs.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use napi::bindgen_prelude::{AsyncTask, Buffer};
use napi::{Env, Task};
use napi_derive::napi;
use serde::Deserialize;
use serde_json::Value;
use underleaf_typst::{Fonts, Resources, inspect, layout, pdf};

#[derive(Deserialize)]
struct Request {
    document: Value,
    #[serde(default)]
    figures: HashMap<String, String>,
}

#[napi(object)]
pub struct RenderOptions {
    /// Folder holding the font catalog (`public/fonts`); read once per process.
    pub font_dir: String,
    /// "pdf" or "png".
    pub format: String,
    /// 1-based pages to rasterize; every page when omitted.
    pub pages: Option<Vec<u32>>,
    /// Pixels per inch for page images.
    pub ppi: Option<f64>,
}

#[napi(object)]
pub struct PageImage {
    pub page_number: u32,
    pub png: Buffer,
    pub width: u32,
    pub height: u32,
}

#[napi(object)]
pub struct RenderOutput {
    pub pdf: Option<Buffer>,
    pub pages: Vec<PageImage>,
    pub page_count: u32,
    /// `[{code, severity, message, nodeId?}]` as JSON.
    pub diagnostics: String,
}

fn fonts(dir: &str) -> Result<Fonts, String> {
    static CACHE: OnceLock<Mutex<HashMap<String, Fonts>>> = OnceLock::new();
    let mut cache = CACHE.get_or_init(Default::default).lock().map_err(|_| "font cache poisoned")?;
    if let Some(fonts) = cache.get(dir) {
        return Ok(fonts.clone());
    }
    let loaded = Fonts::from_dir(std::path::Path::new(dir)).map_err(|e| format!("fonts in {dir}: {e}"))?;
    cache.insert(dir.to_string(), loaded.clone());
    Ok(loaded)
}

pub struct Rendered {
    pdf: Option<Vec<u8>>,
    pages: Vec<(u32, Vec<u8>, u32, u32)>,
    page_count: u32,
    diagnostics: String,
}

fn run(request: &str, options: &RenderOptions) -> Result<Rendered, String> {
    let request: Request = serde_json::from_str(request).map_err(|e| format!("bad render request: {e}"))?;
    let fonts = fonts(&options.font_dir)?;
    let mut resources = Resources::default();
    for (id, figure) in &request.figures {
        resources.add_figure(id.clone(), figure);
    }
    let rendered = layout(&request.document, &resources, &fonts)?;
    let page_count = rendered.document.pages().len() as u32;
    let mut diagnostics = rendered.diagnostics.clone();
    let publishing = request.document.get("publishing").cloned().unwrap_or(Value::Null);
    diagnostics.extend(inspect::overflow(&rendered, &publishing));
    let (pdf_bytes, pages) = match options.format.as_str() {
        "pdf" => (Some(pdf(&rendered)?), vec![]),
        "png" => {
            let ppi = options.ppi.unwrap_or(144.0);
            let wanted: Vec<u32> = options.pages.clone().unwrap_or_else(|| (1..=page_count).collect());
            let mut pages = vec![];
            for number in wanted {
                if number == 0 || number > page_count {
                    return Err(format!("page {number} does not exist; the document has {page_count}"));
                }
                let (png, w, h) = inspect::png(&rendered, number as usize - 1, ppi)?;
                pages.push((number, png, w, h));
            }
            (None, pages)
        }
        other => return Err(format!("unknown format {other}")),
    };
    Ok(Rendered { pdf: pdf_bytes, pages, page_count, diagnostics: serde_json::to_string(&diagnostics).unwrap_or_else(|_| "[]".into()) })
}

pub struct RenderTask {
    request: String,
    options: RenderOptions,
}

impl Task for RenderTask {
    type Output = Rendered;
    type JsValue = RenderOutput;

    fn compute(&mut self) -> napi::Result<Self::Output> {
        run(&self.request, &self.options).map_err(napi::Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> napi::Result<Self::JsValue> {
        Ok(RenderOutput {
            pdf: output.pdf.map(Buffer::from),
            pages: output.pages.into_iter().map(|(page_number, png, width, height)| PageImage { page_number, png: png.into(), width, height }).collect(),
            page_count: output.page_count,
            diagnostics: output.diagnostics,
        })
    }
}

/// Lays the document out off the main thread.
#[napi]
pub fn render(request: String, options: RenderOptions) -> AsyncTask<RenderTask> {
    AsyncTask::new(RenderTask { request, options })
}

/// The Typst version, for render provenance.
#[napi]
pub fn engine_version() -> String {
    "typst/0.15.1".to_string()
}

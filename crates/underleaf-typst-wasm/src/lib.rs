//! The Typst engine in the editor: a Web Worker holds one `Engine` and calls
//! `layout` after each edit (`src/features/typst/typst-worker.ts`).
//!
//! ```js
//! const engine = new Engine()
//! for (const font of fonts) engine.addFont(font)      // Uint8Array, before the first layout
//! engine.setImage("asset:…", bytes)                   // once per image
//! engine.setFigure(nodeId, svgText)                   // when a chart or diagram changes
//! const map = JSON.parse(engine.layout(documentJson)) // {pageCount, pageWidth, pageHeight, blocks, diagnostics}
//! engine.pdf()                                        // Uint8Array of the last layout
//! engine.pagePng(1, 96)                               // a page image
//! ```

use underleaf_typst::{Fonts, Session, inspect, pdf};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Engine {
    fonts: Vec<Vec<u8>>,
    session: Option<Session>,
}

fn err(message: impl std::fmt::Display) -> JsError {
    JsError::new(&message.to_string())
}

#[wasm_bindgen]
impl Engine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Engine {
        static HOOK: std::sync::Once = std::sync::Once::new();
        HOOK.call_once(|| std::panic::set_hook(Box::new(|info| console_error(info.to_string()))));
        Engine { fonts: vec![], session: None }
    }

    /// Adds a font file (a collection may hold several). Fonts added after the first layout are ignored.
    #[wasm_bindgen(js_name = addFont)]
    pub fn add_font(&mut self, data: Vec<u8>) {
        self.fonts.push(data);
    }

    fn session(&mut self) -> &mut Session {
        let fonts = &mut self.fonts;
        self.session.get_or_insert_with(|| Session::new(Fonts::new(std::mem::take(fonts).into_iter().flat_map(Fonts::parse).collect())))
    }

    /// An image the document refers to by `url` (the editor sends each one once).
    #[wasm_bindgen(js_name = setImage)]
    pub fn set_image(&mut self, url: String, bytes: Vec<u8>) {
        self.session().resources.add_image(url, bytes);
    }

    /// A rendered figure (SVG text or an image data URL) for a node.
    #[wasm_bindgen(js_name = setFigure)]
    pub fn set_figure(&mut self, id: String, figure: &str) {
        self.session().resources.add_figure(id, figure);
    }

    #[wasm_bindgen(js_name = removeFigure)]
    pub fn remove_figure(&mut self, id: &str) {
        self.session().resources.figures.remove(id);
    }

    /// Lays the document out and returns where every block and line went, as JSON.
    pub fn layout(&mut self, document: &str) -> Result<String, JsError> {
        let document: serde_json::Value = serde_json::from_str(document).map_err(err)?;
        let rendered = self.session().update(&document).map_err(err)?;
        let map = inspect::page_map(rendered);
        let mut value = serde_json::to_value(&map).map_err(err)?;
        value["diagnostics"] = serde_json::to_value(&rendered.diagnostics).map_err(err)?;
        Ok(value.to_string())
    }

    /// The last layout as a PDF.
    pub fn pdf(&self) -> Result<Vec<u8>, JsError> {
        let rendered = self.session.as_ref().and_then(Session::last).ok_or_else(|| err("nothing laid out yet"))?;
        pdf(rendered).map_err(err)
    }

    /// A page of the last layout (1-based) as a PNG.
    #[wasm_bindgen(js_name = pagePng)]
    pub fn page_png(&self, page: usize, ppi: f64) -> Result<Vec<u8>, JsError> {
        let rendered = self.session.as_ref().and_then(Session::last).ok_or_else(|| err("nothing laid out yet"))?;
        inspect::png(rendered, page.saturating_sub(1), ppi).map(|(png, _, _)| png).map_err(err)
    }
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console, js_name = error)]
    fn console_error(message: String);
}

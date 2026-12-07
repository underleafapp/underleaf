//! The frame reader as a WASM module for the editor's Web Worker.
//!
//! ```js
//! const e = new FrameEngine();
//! for (const font of fonts) e.addFont(font);   // Uint8Array
//! const pages = e.layout(source);               // relayout, returns page count
//! const json = e.read(blocksJson);              // [{id, page, y, lines: [...]}]
//! const pdf = e.pdf();                          // Uint8Array
//! ```

use wasm_bindgen::prelude::*;

use crate::{Engine, InBlock, assign};

#[wasm_bindgen]
pub struct FrameEngine {
    fonts: Vec<typst::text::Font>,
    engine: Option<Engine>,
}

#[wasm_bindgen]
impl FrameEngine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> FrameEngine {
        console_error_panic_hook();
        FrameEngine { fonts: vec![], engine: None }
    }

    /// Adds a font file. All fonts must be added before the first layout.
    #[wasm_bindgen(js_name = addFont)]
    pub fn add_font(&mut self, data: &[u8]) {
        self.fonts.extend(Engine::fonts_from(data.to_vec()));
    }

    /// Sets the source and lays the document out; returns the page count.
    pub fn layout(&mut self, source: &str) -> Result<usize, JsError> {
        match &mut self.engine {
            Some(e) => e.set_source(source),
            None => self.engine = Some(Engine::new(std::mem::take(&mut self.fonts), source.to_string())),
        }
        self.engine.as_mut().unwrap().layout().map_err(|e| JsError::new(&e))
    }

    /// Reads every block's lines from the last layout. `blocks` is JSON
    /// `[{id, text}]` in document order; returns JSON `[{id, page, y, lines}]`.
    pub fn read(&self, blocks: &str) -> Result<String, JsError> {
        let engine = self.engine.as_ref().ok_or_else(|| JsError::new("no layout yet"))?;
        let blocks: Vec<InBlock> = serde_json::from_str(blocks).map_err(|e| JsError::new(&e.to_string()))?;
        let out = assign(&blocks, &engine.lines()).map_err(|e| JsError::new(&e))?;
        Ok(serde_json::to_string(&out).unwrap())
    }

    /// Exports the last layout as a PDF.
    pub fn pdf(&self) -> Result<Vec<u8>, JsError> {
        let engine = self.engine.as_ref().ok_or_else(|| JsError::new("no layout yet"))?;
        engine.pdf().map_err(|e| JsError::new(&e))
    }
}

impl Default for FrameEngine {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console)]
    fn error(msg: String);
}

/// Sends Rust panics to the browser console instead of a bare "unreachable".
fn console_error_panic_hook() {
    static SET: std::sync::Once = std::sync::Once::new();
    SET.call_once(|| std::panic::set_hook(Box::new(|info| error(info.to_string()))));
}

//! The editor's Typst engine, in-process: the page calls these commands and
//! the Rust engine lays the document out (no WebAssembly). One `Session`
//! keeps Typst's state between layouts, so a keystroke only lays out what
//! changed. The page coalesces requests, so at most one runs at a time.

use std::collections::HashMap;
use std::sync::Mutex;

use serde::Deserialize;
use tauri::ipc::{InvokeBody, Request, Response};
use underleaf_typst::{Session, inspect, pdf};

/// The tab's layout session, created on first use.
#[derive(Default)]
pub struct Engine(Mutex<Option<Session>>);

impl Engine {
    fn with<T>(&self, run: impl FnOnce(&mut Session) -> Result<T, String>) -> Result<T, String> {
        let mut guard = self.0.lock().map_err(|_| "The layout engine stopped.".to_string())?;
        run(guard.get_or_insert_with(|| Session::new(crate::print::fonts().clone())))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Figures {
    #[serde(default)]
    pub figures: HashMap<String, String>,
    #[serde(default)]
    pub removed_figures: Vec<String>,
}

/// An image the document refers to by key (sent once). Raw body, header `key`.
#[tauri::command]
pub fn typst_set_image(engine: tauri::State<Engine>, request: Request<'_>) -> Result<(), String> {
    let key = request.headers().get("key").and_then(|v| v.to_str().ok()).map(|k| urlencoding_decode(k)).ok_or("missing image key")?;
    let InvokeBody::Raw(bytes) = request.body() else { return Err("expected image bytes".into()) };
    let bytes = bytes.clone();
    engine.with(|session| {
        session.resources.add_image(key, bytes);
        Ok(())
    })
}

fn urlencoding_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() + 0 && let Ok(byte) = u8::from_str_radix(&value[i + 1..i + 3], 16) {
            out.push(byte);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[tauri::command]
pub fn typst_set_figures(engine: tauri::State<Engine>, assets: Figures) -> Result<(), String> {
    engine.with(|session| {
        for (id, figure) in &assets.figures {
            session.resources.add_figure(id.clone(), figure);
        }
        for id in &assets.removed_figures {
            session.resources.figures.remove(id);
        }
        Ok(())
    })
}

/// Lays the document out; returns where every block and line went, as JSON.
#[tauri::command]
pub async fn typst_layout(engine: tauri::State<'_, Engine>, document: String) -> Result<String, String> {
    let document: serde_json::Value = serde_json::from_str(&document).map_err(|e| e.to_string())?;
    engine.with(|session| {
        let rendered = session.update(&document)?;
        let map = inspect::page_map(rendered);
        let mut value = serde_json::to_value(&map).map_err(|e| e.to_string())?;
        value["diagnostics"] = serde_json::to_value(&rendered.diagnostics).map_err(|e| e.to_string())?;
        Ok(value.to_string())
    })
}

/// The document as a PDF; the page count is in the `x-page-count` of a layout, so the page asks for the map first.
#[tauri::command]
pub async fn typst_pdf(engine: tauri::State<'_, Engine>, document: String) -> Result<Response, String> {
    let document: serde_json::Value = serde_json::from_str(&document).map_err(|e| e.to_string())?;
    engine.with(|session| {
        let rendered = session.update(&document)?;
        Ok(Response::new(pdf(rendered)?))
    })
}

#[tauri::command]
pub async fn typst_png(engine: tauri::State<'_, Engine>, document: String, page: usize, ppi: f64) -> Result<Response, String> {
    let document: serde_json::Value = serde_json::from_str(&document).map_err(|e| e.to_string())?;
    engine.with(|session| {
        let rendered = session.update(&document)?;
        let (png, _, _) = inspect::png(rendered, page.saturating_sub(1), ppi)?;
        Ok(Response::new(png))
    })
}

/// Pages in the last layout.
#[tauri::command]
pub fn typst_page_count(engine: tauri::State<Engine>) -> Result<usize, String> {
    engine.with(|session| Ok(session.last().map_or(0, |rendered| rendered.document.pages().len())))
}

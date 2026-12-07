//! Native benchmark for the frame reader.
//!
//! Input (JSON file given as the only argument):
//!   { source, fontDir, blocks: [{id, text}],
//!     typing?: { block, sourceByte, at, typed } }
//! `typing` simulates typing `typed` one character at a time at byte
//! `sourceByte` of the source (char `at` of that block's text), editing the
//! source incrementally and relaying out after every keystroke.

use std::time::Instant;

use frames::{Engine, InBlock, OutBlock, assign};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Input {
    source: String,
    font_dir: String,
    blocks: Vec<InBlock>,
    typing: Option<Typing>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Typing {
    block: usize,
    source_byte: usize,
    at: usize,
    typed: String,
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
            fonts.extend(Engine::fonts_from(std::fs::read(p).unwrap()));
        }
    }
    let mut engine = Engine::new(fonts, input.source.clone());
    let fail = |e: String| -> ! {
        eprintln!("error: {e}");
        std::process::exit(1)
    };

    let t = Instant::now();
    let pages = engine.layout().unwrap_or_else(|e| fail(e));
    let cold_compile_ms = ms(t);
    let t = Instant::now();
    let blocks = assign(&input.blocks, &engine.lines()).unwrap_or_else(|e| fail(e));
    let read_ms = ms(t);

    let mut typing_compile_ms = vec![];
    let mut typing_read_ms = vec![];
    if let Some(ty) = &input.typing {
        let mut bl = input.blocks.clone();
        let mut byte = ty.source_byte;
        let mut at = ty.at;
        for ch in ty.typed.chars() {
            let s = ch.to_string();
            engine.edit(byte..byte, &s);
            byte += s.len();
            let text = &mut bl[ty.block].text;
            let bi = text.char_indices().nth(at).map(|(b, _)| b).unwrap_or(text.len());
            text.insert_str(bi, &s);
            at += 1;
            let t = Instant::now();
            engine.layout().unwrap_or_else(|e| fail(e));
            typing_compile_ms.push(ms(t));
            let t = Instant::now();
            assign(&bl, &engine.lines()).unwrap_or_else(|e| fail(e));
            typing_read_ms.push(ms(t));
        }
    }

    let out = Output { pages, cold_compile_ms, read_ms, blocks, typing_compile_ms, typing_read_ms };
    println!("{}", serde_json::to_string(&out).unwrap());
}

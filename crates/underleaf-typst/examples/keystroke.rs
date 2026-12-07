//! Keystroke latency of the engine alone: lay a sample document out, then
//! type into a paragraph in the middle one character at a time.
//! `cargo run --release -p underleaf-typst --features embedded-fonts --example keystroke -- crates/underleaf-typst/samples/paper.underleaf`
use std::time::Instant;
use underleaf_typst::{Fonts, Session, inspect};

fn first_text_mut(v: &mut serde_json::Value, depth_target: usize, seen: &mut usize) -> Option<*mut String> {
    if let Some(s) = v.get_mut("text").and_then(|t| if let serde_json::Value::String(_) = t { Some(t) } else { None }) {
        if let serde_json::Value::String(s) = s {
            if s.len() > 40 { *seen += 1; if *seen == depth_target { return Some(s as *mut String); } }
        }
    }
    if let Some(children) = v.get_mut("children").and_then(|c| c.as_array_mut()) {
        for c in children { if let Some(p) = first_text_mut(c, depth_target, seen) { return Some(p); } }
    }
    None
}

fn main() {
    let path = std::env::args().nth(1).expect("document path");
    let mut doc: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let mut session = Session::new(Fonts::embedded());
    let t = Instant::now();
    let r = session.update(&doc).unwrap();
    let pages = inspect::page_map(r).page_count;
    if std::env::var("DUMP_MAP").is_ok() { std::fs::write(std::env::var("DUMP_MAP").unwrap(), serde_json::to_string(&inspect::page_map(r)).unwrap()).unwrap(); }
    println!("first layout: {:.1} ms, {pages} pages", t.elapsed().as_secs_f64() * 1e3);
    let mut times = vec![];
    for i in 0..60 {
        let mut seen = 0;
        let content = doc.get_mut("content").unwrap();
        let mut hit = None;
        for node in content.as_array_mut().unwrap().iter_mut().skip(6) { if let Some(p) = first_text_mut(node, 1, &mut seen) { hit = Some(p); break; } }
        let s = unsafe { &mut *hit.expect("a long paragraph") };
        s.insert(s.len() / 2, if i % 2 == 0 { 'x' } else { 'y' });
        let t = Instant::now();
        let src = underleaf_typst::source(&doc, &session.resources);
        let t_src = t.elapsed().as_secs_f64() * 1e3;
        let t1 = Instant::now();
        let r = session.update(&doc).unwrap();
        let t_upd = t1.elapsed().as_secs_f64() * 1e3;
        let t2 = Instant::now();
        let map = inspect::page_map(r);
        let t_map = t2.elapsed().as_secs_f64() * 1e3;
        let t3 = Instant::now();
        let _ = serde_json::to_string(&map).unwrap();
        let t_json = t3.elapsed().as_secs_f64() * 1e3;
        if i % 20 == 19 { println!("breakdown: convert {t_src:.1} ms (src {} KB), update {t_upd:.1} ms, page_map {t_map:.1} ms, json {t_json:.1} ms", src.len() / 1024); }
        times.push(t.elapsed().as_secs_f64() * 1e3);
    }
    times.sort_by(|a, b| a.partial_cmp(b).unwrap());
    println!("keystroke layout+map, 60 edits: median {:.1} ms, p95 {:.1} ms, max {:.1} ms", times[30], times[56], times[59]);
}

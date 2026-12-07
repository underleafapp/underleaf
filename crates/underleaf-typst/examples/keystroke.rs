//! Keystroke latency of the engine alone: lay a sample document out, then
//! type into a paragraph in the middle one character at a time.
//! `cargo run --release -p underleaf-typst --features embedded-fonts --example keystroke -- crates/underleaf-typst/samples/paper.underleaf`
use rustc_hash::FxHashSet;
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

fn find_target_text(doc: &mut serde_json::Value) -> (String, *mut String) {
    let mut seen = 0;
    let content = doc.get_mut("content").unwrap();
    for node in content.as_array_mut().unwrap().iter_mut().skip(6) {
        let id = node.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        if let Some(p) = first_text_mut(node, 1, &mut seen) {
            return (id, p);
        }
    }
    panic!("a long paragraph");
}

fn main() {
    let path = std::env::args().nth(1).expect("document path");
    let mut doc: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let total_blocks = doc.get("content").and_then(|c| c.as_array()).map(|a| a.len()).unwrap_or(0);
    let mut session = Session::new(Fonts::embedded());
    let t = Instant::now();
    session.update(&doc).unwrap();
    let initial = session.page_map_delta().unwrap();
    let pages = initial.page_count;
    if std::env::var("DUMP_MAP").is_ok() {
        std::fs::write(
            std::env::var("DUMP_MAP").unwrap(),
            serde_json::to_string(&session.page_map().unwrap()).unwrap(),
        )
        .unwrap();
    }
    println!("first layout: {:.1} ms, {pages} pages, {total_blocks} blocks", t.elapsed().as_secs_f64() * 1e3);

    // Hot path: incremental update_delta(dirty_id) + frame-cached page_map_delta + compact delta JSON.
    let mut times = vec![];
    for i in 0..60 {
        let (id, hit) = find_target_text(&mut doc);
        let s = unsafe { &mut *hit };
        s.insert(s.len() / 2, if i % 2 == 0 { 'x' } else { 'y' });
        let mut dirty = FxHashSet::default();
        dirty.insert(id);

        let t = Instant::now();
        session.update_delta(&doc, Some(&dirty)).unwrap();
        let t_upd = t.elapsed().as_secs_f64() * 1e3;
        let t2 = Instant::now();
        let delta = session.page_map_delta().unwrap();
        let t_map = t2.elapsed().as_secs_f64() * 1e3;
        let t3 = Instant::now();
        let json = serde_json::to_string(&delta).unwrap();
        let t_json = t3.elapsed().as_secs_f64() * 1e3;
        if i % 20 == 19 {
            println!(
                "delta breakdown: update_delta {t_upd:.2} ms, page_map_delta {t_map:.2} ms ({}/{} blocks), json {t_json:.2} ms ({} B)",
                delta.updated.len(),
                total_blocks,
                json.len()
            );
        }
        times.push(t.elapsed().as_secs_f64() * 1e3);
    }
    times.sort_by(|a, b| a.partial_cmp(b).unwrap());
    println!(
        "keystroke delta+map, 60 edits: median {:.2} ms, p95 {:.2} ms, max {:.2} ms",
        times[30], times[56], times[59]
    );

    // Legacy full uncached path check (single pass comparison).
    let (id, hit) = find_target_text(&mut doc);
    unsafe { &mut *hit }.insert(0, 'z');
    let mut dirty = FxHashSet::default();
    dirty.insert(id);
    let t_src = Instant::now();
    let src = underleaf_typst::source(&doc, &session.resources);
    let src_ms = t_src.elapsed().as_secs_f64() * 1e3;
    let t_u = Instant::now();
    let r = session.update(&doc).unwrap();
    let upd_ms = t_u.elapsed().as_secs_f64() * 1e3;
    let t_m = Instant::now();
    let full = inspect::page_map(r);
    let full_map_ms = t_m.elapsed().as_secs_f64() * 1e3;
    let t_j = Instant::now();
    let full_json = serde_json::to_string(&full).unwrap();
    let full_json_ms = t_j.elapsed().as_secs_f64() * 1e3;
    println!(
        "uncached single pass: source {src_ms:.2} ms ({} KB), update(None) {upd_ms:.2} ms, full page_map {full_map_ms:.2} ms, full json {full_json_ms:.2} ms ({} B)",
        src.len() / 1024,
        full_json.len()
    );
}

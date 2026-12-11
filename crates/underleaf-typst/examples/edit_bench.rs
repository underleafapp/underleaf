//! cargo run --release -p underleaf-typst --example edit_bench -- <doc.underleaf> [copies]
use std::time::Instant;
use rustc_hash::FxHashSet;
use serde_json::Value;
use underleaf_typst::{Fonts, Session};

fn reid(v: &mut Value, suffix: &str) {
    if let Some(o) = v.as_object_mut() {
        if let Some(Value::String(id)) = o.get_mut("id") { *id = format!("{id}{suffix}"); }
        if let Some(Value::Array(c)) = o.get_mut("children") { for x in c { reid(x, suffix) } }
    }
}
fn first_text(v: &mut Value) -> Option<&mut String> {
    if v.get("text").is_some() { return v.get_mut("text").and_then(|t| match t { Value::String(s) => Some(s), _ => None }) }
    for x in v.get_mut("children")?.as_array_mut()?.iter_mut() { if let Some(s) = first_text(x) { return Some(s) } }
    None
}
fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mut doc: Value = serde_json::from_str(&std::fs::read_to_string(&args[1]).unwrap()).unwrap();
    let copies: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let base = doc["content"].as_array().unwrap().clone();
    let mut content = vec![];
    for i in 0..copies { for b in &base { let mut b = b.clone(); if i > 0 { reid(&mut b, &format!("-c{i}")) } content.push(b) } }
    doc["content"] = Value::Array(content);
    let fonts = Fonts::from_dir(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"))).unwrap();
    let mut s = Session::new(fonts);
    let t = Instant::now(); s.update(&doc).unwrap(); let pages = s.last().unwrap().document.pages().len();
    println!("blocks {} pages {} cold {:?}", doc["content"].as_array().unwrap().len(), pages, t.elapsed());
    let t = Instant::now(); let _ = s.page_map(); println!("page_map cold {:?}", t.elapsed());
    let t = Instant::now(); s.update_delta(&doc, Some(&FxHashSet::default())).unwrap(); println!("no-change relayout {:?}", t.elapsed());
    // edit a paragraph near the middle, one char at a time
    let n = doc["content"].as_array().unwrap().len();
    let frac: f64 = std::env::var("AT").ok().and_then(|s| s.parse().ok()).unwrap_or(0.5); let idx = ((n as f64 * frac) as usize..n).find(|&i| doc["content"][i]["type"] == "p" && doc["content"][i].get("listStyleType").is_none() && doc["content"][i]["children"].as_array().unwrap().iter().all(|c| c.get("text").is_some() || c["type"] == "inline_equation")).unwrap();
    let id = doc["content"][idx]["id"].as_str().unwrap().to_string();
    let mut fasts = vec![]; let mut fast_hits = 0;
    let mut times = vec![]; let mut maps = vec![]; let mut pngs = vec![]; let mut carets = vec![];
    for k in 0..30 {
        first_text(&mut doc["content"][idx]).unwrap().push(if k % 6 == 5 { ' ' } else { 'x' });
        let mut dirty = FxHashSet::default(); dirty.insert(id.clone());
        let t = Instant::now(); if s.fast_edit(&doc, &id).is_some() { fast_hits += 1 } fasts.push(t.elapsed().as_secs_f64() * 1e3);
        let t = Instant::now(); s.update_delta(&doc, Some(&dirty)).unwrap(); times.push(t.elapsed().as_secs_f64() * 1e3);
        let t = Instant::now(); let _ = s.page_map_delta(); maps.push(t.elapsed().as_secs_f64() * 1e3);
        let r = s.last().unwrap();
        let t = Instant::now(); let svg = underleaf_typst::inspect::svg(r, pages / 2).unwrap(); pngs.push(t.elapsed().as_secs_f64() * 1e3); if k == 0 { println!("svg bytes {}", svg.len()); std::fs::write("/tmp/page.svg", &svg).unwrap(); }
        let t = Instant::now(); let c = underleaf_typst::inspect::page_carets(r, pages / 2 + 1); carets.push(t.elapsed().as_secs_f64() * 1e3); if k == 0 { println!("carets json bytes {}", serde_json::to_string(&c).unwrap().len()) }
    }
    first_text(&mut doc["content"][idx]).unwrap().push('y');
    let mut dirty = FxHashSet::default(); dirty.insert(id.clone());
    typst_timing::enable();
    let t = Instant::now(); s.update_delta(&doc, Some(&dirty)).unwrap(); println!("traced keystroke {:?}", t.elapsed());
    typst_timing::disable();
    typst_timing::export_json(std::fs::File::create("/tmp/trace.json").unwrap(), |_| (String::new(), 0)).unwrap();
    let med = |v: &mut Vec<f64>| { v.sort_by(|a, b| a.partial_cmp(b).unwrap()); (v[v.len() / 2], v[v.len() * 9 / 10]) };
    println!("fast page median/p90 ms {:?} (hits {fast_hits}/30)", med(&mut fasts));
    println!("keystroke layout median/p90 ms {:?}", med(&mut times));
    println!("page_map_delta median/p90 ms {:?}", med(&mut maps));
    println!("one page svg median/p90 ms {:?}", med(&mut pngs));
    println!("one page carets median/p90 ms {:?}", med(&mut carets));
}

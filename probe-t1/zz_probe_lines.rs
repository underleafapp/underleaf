use serde_json::Value;
use underleaf_render::terminal::render_terminal_svg;
#[test]
fn probe_line_number_parity() {
    let d: Value = serde_json::from_str(include_str!("zz_probe_lines.json")).unwrap();
    let cases = d["cases"].as_array().unwrap();
    let same = cases.iter().filter(|c| render_terminal_svg(c["node"].as_object().unwrap()).svg == c["svg"].as_str().unwrap()).count();
    println!("PROBE_PARITY {same}/{}", cases.len());
}

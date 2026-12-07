use serde_json::Value;
use underleaf_render::terminal::render_terminal_svg;

#[test]
fn terminals_match_the_typescript_drawing() {
    let d: Value = serde_json::from_str(include_str!("terminals.json")).unwrap();
    let mut bad = vec![];
    for (i, case) in d["cases"].as_array().unwrap().iter().enumerate() {
        let got = render_terminal_svg(case["node"].as_object().unwrap()).svg;
        let want = case["svg"].as_str().unwrap();
        if got != want {
            let pos = got.bytes().zip(want.bytes()).position(|(a, b)| a != b).unwrap_or(got.len().min(want.len()));
            let s = (0..=pos.saturating_sub(60)).rev().find(|&k| got.is_char_boundary(k) && want.is_char_boundary(k)).unwrap_or(0);
            let end_got = (pos + 60).min(got.len());
            let end_want = (pos + 60).min(want.len());
            bad.push(format!("case {i} @{pos} (len {} vs {})\n got: {}\n want: {}", got.len(), want.len(), got.get(s..end_got).unwrap_or("?"), want.get(s..end_want).unwrap_or("?")));
        }
    }
    assert!(bad.is_empty(), "{} differ:\n{}", bad.len(), bad.join("\n"));
}

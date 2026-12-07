use serde_json::Value;
use underleaf_render::drawing::render_drawing_svg;

#[test]
fn drawings_match_drawesome() {
    let d: Value = serde_json::from_str(include_str!("drawings.json")).unwrap();
    let mut bad = vec![];
    for (i, case) in d["cases"].as_array().unwrap().iter().enumerate() {
        let strokes = case["strokes"].as_array().unwrap();
        let got = render_drawing_svg(strokes, case["ink"].as_str()).unwrap();
        let want = case["svg"].as_str().unwrap();
        if got != want {
            let pos = got.bytes().zip(want.bytes()).position(|(a, b)| a != b).unwrap_or(got.len().min(want.len()));
            let s = pos.saturating_sub(60);
            bad.push(format!("case {i} @{pos} (len {} vs {})\n got: {}\n want: {}", got.len(), want.len(), &got[s..(pos + 60).min(got.len())], &want[s..(pos + 60).min(want.len())]));
        }
    }
    assert!(bad.is_empty(), "{} differ:\n{}", bad.len(), bad.join("\n"));
}

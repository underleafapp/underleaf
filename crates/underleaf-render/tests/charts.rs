use serde_json::Value;
use underleaf_render::charts::{chart_has_data, render_chart_svg, ChartTheme};
use underleaf_typst::theme::Theme;

#[test]
fn charts_match_typescript() {
    let d: Value = serde_json::from_str(include_str!("charts.json")).unwrap();
    let mut bad = Vec::new();
    let mut total = 0;
    for (ci, case) in d["cases"].as_array().unwrap().iter().enumerate() {
        let t = Theme::resolve(&case["publishing"]);
        let theme = ChartTheme {
            ink: t.surface.ink.into(),
            muted: t.surface.muted.into(),
            grid: t.surface.rule.into(),
            axis: t.surface.faint.into(),
            surface: t.surface.bg.into(),
            palette: t.chart.clone(),
            radius: t.radius,
        };
        let figures = case["figures"].as_object().unwrap();
        for n in case["content"].as_array().unwrap() {
            let el = n.as_object().unwrap();
            let id = el["id"].as_str().unwrap();
            if !chart_has_data(el) {
                if figures.contains_key(id) { bad.push(format!("{ci}/{id}: unexpected figure")); }
                continue;
            }
            total += 1;
            let got = render_chart_svg(el, &theme, t.body_family).svg;
            match figures.get(id).and_then(|v| v.as_str()) {
                Some(w) if w == got => {}
                Some(w) => {
                    let pos = got.bytes().zip(w.bytes()).position(|(a, b)| a != b).unwrap_or(got.len().min(w.len()));
                    let s = pos.saturating_sub(40);
                    bad.push(format!("{ci}/{id} @{pos}\n got: {}\n want: {}", &got[s..(pos + 60).min(got.len())], &w[s..(pos + 60).min(w.len())]));
                }
                None => bad.push(format!("{ci}/{id}: missing figure")),
            }
        }
    }
    assert!(bad.is_empty(), "{} of {total} differ:\n{}", bad.len(), bad.iter().take(8).cloned().collect::<Vec<_>>().join("\n"));
}

//! Mends what the Rust Mermaid renderer gets wrong in Gantt charts: it ignores `dateFormat`, so
//! numeric starts and end dates are lost, and a long title is drawn across the bars.

/// Numbers (`dateFormat X`) are drawn as days counted from this year, which no real plan uses.
const NUMBER_YEAR: i32 = 3000;

fn days_from_civil(year: i32, month: i32, day: i32) -> i64 {
    let y = i64::from(year) - i64::from(month <= 2);
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let m = i64::from(month);
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + i64::from(day) - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let month = mp + if mp < 10 { 3 } else { -9 };
    (yoe + era * 400 + i64::from(month <= 2), month, doy - (153 * mp + 2) / 5 + 1)
}

fn date(text: &str) -> Option<i64> {
    let mut parts = text.split('-').map(|p| p.parse::<i32>().ok());
    let (year, month, day) = (parts.next()??, parts.next()??, parts.next()??);
    (parts.next().is_none() && (1..=12).contains(&month) && (1..=31).contains(&day)).then(|| days_from_civil(year, month, day))
}

pub struct Gantt {
    /// The source in the terms the renderer reads, without its title.
    pub source: String,
    pub title: Option<String>,
    numbers: bool,
}

pub fn prepare(source: &str) -> Option<Gantt> {
    if !source.starts_with("gantt") {
        return None;
    }
    let format = source.lines().find_map(|l| l.trim().strip_prefix("dateFormat ")).map(str::trim).unwrap_or("YYYY-MM-DD");
    let numbers = matches!(format, "X" | "x");
    let origin = days_from_civil(NUMBER_YEAR, 1, 1);
    let mut title = None;
    let mut lines = vec![];
    for line in source.lines() {
        if let Some(text) = line.trim().strip_prefix("title ") {
            title = Some(text.trim().to_string());
            continue;
        }
        let Some((label, meta)) = line.split_once(':') else {
            lines.push(line.to_string());
            continue;
        };
        let mut tokens: Vec<String> = meta.split(',').map(|t| t.trim().to_string()).collect();
        let point = |t: &str| if numbers { t.parse::<i64>().ok() } else if format == "YYYY-MM-DD" { date(t) } else { None };
        // The last two fields are `start, end`; the renderer takes a start and a length.
        let n = tokens.len();
        let end = (n >= 2).then(|| point(&tokens[n - 1])).flatten();
        if let Some(end) = end {
            if let Some(start) = point(&tokens[n - 2]) {
                tokens[n - 1] = format!("{}d", (end - start).max(0));
            }
        }
        if numbers {
            for token in &mut tokens {
                if let Ok(value) = token.parse::<i64>() {
                    let (y, m, d) = civil_from_days(origin + value);
                    *token = format!("{y:04}-{m:02}-{d:02}");
                }
            }
        }
        lines.push(format!("{label}:{}", tokens.join(", ")));
    }
    Some(Gantt { source: lines.join("\n"), title, numbers })
}

fn attribute(tag: &str, name: &str) -> Option<f64> {
    tag.split_once(&format!(" {name}=\""))?.1.split('"').next()?.parse().ok()
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// Puts numbers back on the axis and the title above the chart.
pub fn finish(gantt: &Gantt, mut svg: String, font: &str, ink: &str) -> String {
    if gantt.numbers {
        let origin = days_from_civil(NUMBER_YEAR, 1, 1);
        let mut out = String::with_capacity(svg.len());
        let mut rest = svg.as_str();
        while let Some(at) = rest.find('>') {
            out.push_str(&rest[..=at]);
            rest = &rest[at + 1..];
            if let Some(day) = rest.get(..10).and_then(date) {
                if day >= origin && rest[10..].starts_with('<') {
                    out.push_str(&(day - origin).to_string());
                    rest = &rest[10..];
                }
            }
        }
        out.push_str(rest);
        svg = out;
    }
    let Some(title) = &gantt.title else { return svg };
    let Some(root) = svg.find("<svg").and_then(|at| svg[at..].find('>').map(|end| &svg[at..at + end])) else { return svg };
    let (Some(width), Some(height)) = (attribute(root, "width"), attribute(root, "height")) else { return svg };
    const ROOM: f64 = 32.0;
    let chart = svg.replacen("<svg", &format!("<svg y=\"{ROOM}\""), 1);
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{width}\" height=\"{h}\" viewBox=\"0 0 {width} {h}\"><text x=\"{x}\" y=\"21\" text-anchor=\"middle\" font-family=\"{font}\" font-size=\"15\" font-weight=\"600\" fill=\"{ink}\">{title}</text>{chart}</svg>",
        h = height + ROOM,
        x = width / 2.0,
        font = escape(font).replace('"', "'"),
        title = escape(title),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numeric_and_dated_ends_become_lengths() {
        let g = prepare("gantt\n  title T\n  dateFormat X\n  A :a1, 0, 14\n  B :after a1, 5d").unwrap();
        assert_eq!(g.title.as_deref(), Some("T"));
        assert!(g.source.contains("A :a1, 3000-01-01, 14d"), "{}", g.source);
        assert!(g.source.contains("B :after a1, 5d"), "{}", g.source);
        let g = prepare("gantt\n  A :2026-01-01, 2026-01-10").unwrap();
        assert!(g.source.contains("A :2026-01-01, 9d"), "{}", g.source);
    }

    #[test]
    fn the_axis_counts_in_the_chart_s_own_numbers() {
        let g = prepare("gantt\n  dateFormat X\n  A :0, 50").unwrap();
        let svg = finish(&g, "<svg width=\"10\" height=\"10\"><text>3000-02-20</text></svg>".into(), "serif", "#000");
        assert!(svg.contains("<text>50</text>"), "{svg}");
    }
}

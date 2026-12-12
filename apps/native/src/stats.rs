//! The Info counts, as the web panel's `documentStats` (document-stats.ts):
//! words and characters of prose (not code or the bibliography), reading time
//! at 230 words a minute, and how many headings, tables, figures and equations.

use serde_json::Value;

#[derive(Default, Debug, PartialEq)]
pub struct Stats {
    pub words: usize,
    /// UTF-16 units, as the web count.
    pub characters: usize,
    pub reading_minutes: usize,
    pub headings: usize,
    pub tables: usize,
    pub figures: usize,
    pub equations: usize,
}

const FIGURES: &[&str] = &["img", "barchart", "plot", "mermaid", "drawing", "terminal"];
const NOT_PROSE: &[&str] = &["code_block", "bibliography"];

fn text_of(node: &Value, out: &mut String) {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        out.push_str(text);
    } else if let Some(children) = node.get("children").and_then(Value::as_array) {
        children.iter().for_each(|c| text_of(c, out));
    }
}

/// A block holding text holds a text leaf directly; one holding blocks never does.
fn is_text_block(node: &Value) -> bool {
    node.get("children").and_then(Value::as_array).is_some_and(|c| c.iter().any(|c| c.get("text").is_some_and(Value::is_string)))
}

fn visit(node: &Value, stats: &mut Stats) {
    let kind = node.get("type").and_then(Value::as_str).unwrap_or_default();
    match kind {
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => stats.headings += 1,
        "table" => stats.tables += 1,
        "equation" => stats.equations += 1,
        k if FIGURES.contains(&k) => stats.figures += 1,
        _ => {}
    }
    if NOT_PROSE.contains(&kind) {
        return;
    }
    if is_text_block(node) {
        let mut text = String::new();
        text_of(node, &mut text);
        stats.characters += text.encode_utf16().count();
        stats.words += text.split_whitespace().filter(|t| t.chars().any(char::is_alphanumeric)).count();
        return;
    }
    if let Some(children) = node.get("children").and_then(Value::as_array) {
        children.iter().for_each(|c| visit(c, stats));
    }
}

pub fn stats(content: &Value) -> Stats {
    let mut stats = Stats::default();
    content.as_array().into_iter().flatten().for_each(|n| visit(n, &mut stats));
    stats.reading_minutes = if stats.words == 0 { 0 } else { ((stats.words as f64 / 230.0).round() as usize).max(1) };
    stats
}

/// 12,345.
pub fn grouped(n: usize) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn counts_prose_like_the_web_panel() {
        let content = json!([
            { "type": "h1", "children": [{ "text": "Title here" }] },
            { "type": "p", "children": [{ "text": "One two — three." }] },
            { "type": "code_block", "children": [{ "type": "code_line", "children": [{ "text": "let x = 1" }] }] },
            { "type": "table", "children": [{ "type": "tr", "children": [{ "type": "td", "children": [{ "type": "p", "children": [{ "text": "cell" }] }] }] }] },
            { "type": "img", "children": [{ "text": "" }] },
        ]);
        let s = stats(&content);
        assert_eq!((s.words, s.headings, s.tables, s.figures, s.reading_minutes), (6, 1, 1, 1, 1));
        assert_eq!(grouped(1234567), "1,234,567");
    }
}

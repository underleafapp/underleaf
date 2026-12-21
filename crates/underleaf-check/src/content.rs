//! Problems in a saved document that print wrongly although the document is valid: Markdown left as
//! literal text, figures the codec refused, plots and charts that draw nothing or the wrong thing,
//! nesting the page does not support, and stray control characters.

use serde_json::{Map, Value};

use crate::Diagnostic;

fn path(id: Option<&str>) -> Option<Vec<String>> {
    id.map(|id| vec![id.to_string()])
}

fn text_of(node: &Value) -> String {
    if let Some(text) = node.get("text").and_then(Value::as_str) {
        return text.to_string();
    }
    node.get("children").and_then(Value::as_array).map(|kids| kids.iter().map(text_of).collect()).unwrap_or_default()
}

fn issue(code: &str, severity: &'static str, message: String, id: Option<&str>) -> Diagnostic {
    Diagnostic { code: code.into(), severity, message, path: path(id) }
}

/// Text blocks whose text is shown as typed: code, terminal output and equations keep their characters.
fn verbatim(kind: &str) -> bool {
    matches!(kind, "code_block" | "code_line" | "code_syntax" | "terminal" | "equation" | "inline_equation" | "mermaid")
}

/// A literal footnote mark (`[^id]`) left in text, which prints as typed.
fn literal_footnote(text: &str) -> Option<&str> {
    let start = text.find("[^")?;
    let rest = &text[start + 2..];
    let end = rest.find(']')?;
    let label = &rest[..end];
    (!label.is_empty() && label.len() <= 40 && !label.contains(char::is_whitespace)).then(|| &text[start..start + end + 3])
}

fn percent(value: &Value) -> Option<f64> {
    match value {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().strip_suffix('%').and_then(|n| n.trim().parse().ok()),
        _ => None,
    }
}

/// What looks like a chart, plot or drawing in a JSON code block: a figure fence the codec refused.
fn refused_figure(node: &Value) -> Option<&'static str> {
    if node.get("lang").and_then(Value::as_str) != Some("json") {
        return None;
    }
    let source: Vec<String> = node.get("children").and_then(Value::as_array)?.iter().map(text_of).collect();
    let parsed: Value = serde_json::from_str(&source.join("\n")).ok().unwrap_or(Value::Null);
    let object = match &parsed {
        Value::Object(o) => Some(o),
        Value::Array(items) => items.first().and_then(Value::as_object),
        _ => None,
    };
    let has = |key: &str| object.is_some_and(|o| o.contains_key(key));
    let kind = if has("functions") {
        "plot"
    } else if has("shapes") || has("strokes") {
        "drawing"
    } else if has("datasets") || has("chartType") {
        "chart"
    } else if has("kind") && !has("type") {
        "entry"
    } else if has("type") && has("children") {
        "underleaf"
    } else {
        // A fence that was not even JSON: only its id tells, since the codec keeps a refused figure's id.
        let id = node.get("id").and_then(Value::as_str).unwrap_or("");
        return (parsed.is_null() && (id.starts_with("fig-") || id.starts_with("fig:"))).then_some("figure");
    };
    Some(kind)
}

/// The first bytes of a base64 data URL's payload (enough for a file signature).
fn data_url_head(url: &str) -> Option<(String, Vec<u8>)> {
    let rest = url.strip_prefix("data:")?;
    let (meta, payload) = rest.split_once(',')?;
    let mime = meta.split(';').next().unwrap_or("").to_lowercase();
    if !meta.contains(";base64") {
        return Some((mime, payload.bytes().take(64).collect()));
    }
    let value = |c: u8| match c {
        b'A'..=b'Z' => Some(c - b'A'),
        b'a'..=b'z' => Some(c - b'a' + 26),
        b'0'..=b'9' => Some(c - b'0' + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    };
    let digits: Vec<u8> = payload.bytes().filter(|c| !c.is_ascii_whitespace()).take(88).map_while(value).collect();
    let mut bytes = Vec::new();
    for chunk in digits.chunks(4) {
        let n = chunk.iter().enumerate().fold(0u32, |n, (i, d)| n | (u32::from(*d) << (18 - 6 * i)));
        bytes.extend(n.to_be_bytes()[1..].iter().take(chunk.len().saturating_sub(1)));
    }
    Some((mime, bytes))
}

/// Why an image data URL would draw nothing: its bytes are not the picture its type names.
pub fn image_bytes_problem(url: &str) -> Option<String> {
    let (mime, head) = data_url_head(url.trim())?;
    let fits = match mime.as_str() {
        "image/png" => head.starts_with(b"\x89PNG"),
        "image/jpeg" | "image/jpg" => head.starts_with(&[0xFF, 0xD8]),
        "image/gif" => head.starts_with(b"GIF8"),
        "image/webp" => head.len() >= 12 && &head[..4] == b"RIFF" && &head[8..12] == b"WEBP",
        "image/svg+xml" => {
            let text = String::from_utf8_lossy(&head).to_lowercase();
            let text = text.trim_start_matches('\u{feff}').trim_start();
            text.starts_with('<') || text.starts_with("%3c")
        }
        "image/tiff" | "image/heic" | "image/heif" => {
            return Some(format!("{} pictures can't be shown in a PDF, so it prints as \"Image unavailable\". Convert it to PNG or JPEG and add it again.", if mime == "image/tiff" { "TIFF" } else { "HEIC" }));
        }
        _ => return None,
    };
    (!fits).then(|| format!("The data is not a {} picture, so nothing prints in its place. Add the image again from its file.", mime.trim_start_matches("image/").to_uppercase()))
}

/// Deeper than this, list indents and quote bars leave too little of the text width.
const MAX_INDENT: u64 = 8;
const MAX_QUOTE_DEPTH: usize = 6;

/// How many quotes deep the deepest text in `node` sits (iterative: nesting is untrusted).
fn quote_depth(node: &Value) -> usize {
    let mut deepest = 0;
    let mut stack = vec![(node, 1)];
    while let Some((at, depth)) = stack.pop() {
        deepest = deepest.max(depth);
        for child in at.get("children").and_then(Value::as_array).into_iter().flatten() {
            if child.get("type").and_then(Value::as_str) == Some("blockquote") {
                stack.push((child, depth + 1));
            }
        }
    }
    deepest
}

/// What an entry block lacks to print anything but an empty box, by its kind.
fn empty_entry(node: &Value) -> Option<String> {
    let kind = node.get("kind").and_then(Value::as_str)?;
    let rows = |field: &str| node.get(field).and_then(Value::as_array).map_or(0, Vec::len);
    let text = |field: &str| node.get(field).and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty());
    match kind {
        "timeline" if rows("milestones") == 0 => Some("This timeline has no milestones, so it prints nothing. Give it milestones ([{\"date\": \"2026\", \"event\": \"…\"}]) or remove it.".into()),
        "stats" if rows("figures") == 0 => Some("This key figures block has no figures, so it prints nothing. Give it figures ([{\"value\": \"42%\", \"label\": \"…\"}]) or remove it.".into()),
        "stats" => {
            let unlabeled = node.get("figures").and_then(Value::as_array).into_iter().flatten().filter(|f| f.get("label").and_then(Value::as_str).is_none_or(|s| s.trim().is_empty())).count();
            (unlabeled > 0).then(|| format!("{unlabeled} of this block's key figures {} no label, so the number prints alone. Give each figure a label.", if unlabeled == 1 { "has" } else { "have" }))
        }
        "memo" if !["to", "from", "cc", "date", "subject", "title"].iter().any(|f| text(f)) => Some("This memo header is empty, so it prints nothing. Fill in to, from, date and subject, or remove it.".into()),
        "problem" if !text("question") => Some("This problem has no question, so it prints an empty box. Give it a question or remove it.".into()),
        _ => None,
    }
}

pub fn content_issues(nodes: &[(&Value, Option<&str>)], publishing: Option<&Map<String, Value>>) -> Vec<Diagnostic> {
    let mut out = Vec::new();
    // Heading levels by ID, and how many levels the numbering pattern numbers ("1.1" numbers two).
    let heading_levels: std::collections::HashMap<&str, usize> = nodes
        .iter()
        .filter_map(|(n, _)| {
            let level = n.get("type").and_then(Value::as_str)?.strip_prefix('h')?.parse::<usize>().ok()?;
            Some((n.get("id").and_then(Value::as_str)?, level))
        })
        .collect();
    let called: std::collections::HashSet<&str> = nodes
        .iter()
        .filter(|(n, _)| matches!(n.get("type").and_then(Value::as_str), Some("footnoteReference" | "footnote")))
        .filter_map(|(n, _)| n.get("identifier").and_then(Value::as_str))
        .collect();
    // A footnote mark written inside another footnote (`[^a]: … [^b]`): notes can't nest, so the mark prints as typed
    // and the inner note is left out. One warning says so, on the outer note, instead of two that disagree.
    let defined: std::collections::HashSet<&str> = nodes
        .iter()
        .filter(|(n, _)| n.get("type").and_then(Value::as_str) == Some("footnoteDefinition"))
        .filter_map(|(n, _)| n.get("identifier").and_then(Value::as_str))
        .collect();
    let nested: std::collections::HashSet<String> = nodes
        .iter()
        .filter(|(n, _)| n.get("type").and_then(Value::as_str) == Some("footnoteDefinition"))
        .flat_map(|(n, _)| {
            let mut text = String::new();
            let mut stack = vec![*n];
            while let Some(node) = stack.pop() {
                if let Some(t) = node.get("text").and_then(Value::as_str) {
                    text.push_str(t);
                }
                stack.extend(node.get("children").and_then(Value::as_array).into_iter().flatten().rev());
            }
            let mut marks = Vec::new();
            let mut rest = text.as_str();
            while let Some(mark) = literal_footnote(rest) {
                marks.push(mark[2..mark.len() - 1].to_string());
                rest = &rest[rest.find(mark).unwrap() + mark.len()..];
            }
            marks
        })
        .filter(|label| defined.contains(label.as_str()))
        .collect();
    let numbered_levels = publishing.and_then(|p| p.get("headingNumbering")).and_then(Value::as_str).map_or(0, |p| p.split('.').count());
    for (node, top_id) in nodes {
        let Some(kind) = node.get("type").and_then(Value::as_str) else {
            // A text leaf: its marks are switches or text; the checks below look at whole blocks.
            let wrong: Vec<String> = node
                .as_object()
                .into_iter()
                .flatten()
                .filter(|(key, value)| match key.as_str() {
                    "bold" | "italic" | "underline" | "strikethrough" | "code" | "subscript" | "superscript" => !value.is_boolean(),
                    "color" | "backgroundColor" | "fontFamily" | "fontSize" => !value.is_string(),
                    _ => false,
                })
                .map(|(key, value)| format!("{key}: {}", serde_json::to_string(value).unwrap_or_default().chars().take(30).collect::<String>()))
                .collect();
            if !wrong.is_empty() {
                out.push(issue("mark-invalid", "error", format!("Text marks hold the wrong kind of value ({}): bold, italic, underline, strikethrough, code, subscript and superscript are true or false; color, backgroundColor, fontFamily and fontSize are text. The editor drops them.", wrong.join(", ")), *top_id));
            }
            continue;
        };
        let id = *top_id;
        match kind {
            "code_block" => {
                if let Some(figure) = refused_figure(node) {
                    out.push(issue(
                        "figure-refused",
                        "error",
                        format!("This code block holds {} the Markdown codec refused, so the PDF prints its raw JSON instead. Fix it and write it again as a ```{figure} fence (the guide resources underleaf://guide/visuals and authoring have the fields).", if figure == "underleaf" { "an underleaf block".to_string() } else { format!("a{} {figure}", if figure == "entry" { "n" } else { "" }) }),
                        id,
                    ));
                }
            }
            "drawing" => {
                // The page draws at most this many points (MAX_DRAWING_POINTS, packages/document-export/src/drawing.ts).
                let points: usize = node.get("strokes").and_then(Value::as_array).into_iter().flatten().filter_map(|s| s.get("points").and_then(Value::as_array)).map(Vec::len).sum();
                if points > 100_000 {
                    out.push(issue("drawing-too-detailed", "warning", format!("This drawing has {points} points; it is drawn and printed from 100,000 of them, evenly spread, and makes the file large. Draw it with fewer points or shapes, or use an image."), id));
                }
            }
            "img" => {
                if let Some(problem) = node.get("url").and_then(Value::as_str).and_then(image_bytes_problem) {
                    out.push(issue("image-unavailable", "error", format!("This image: {problem}"), id));
                }
            }
            "plot" => {
                let functions = node.get("functions").and_then(Value::as_array);
                if functions.is_none_or(|f| f.is_empty()) {
                    out.push(issue("plot-empty", "error", "This plot has no functions, so it prints empty axes. Give it at least one function (for example {\"expression\": \"sin(x)\"}) or remove it.".into(), id));
                }
                // The plot swaps a reversed range and widens an empty one by 1 on each side (function-plot-svg.ts).
                for (low, high) in [("xMin", "xMax"), ("yMin", "yMax")] {
                    if let (Some(a), Some(b)) = (node.get(low).and_then(Value::as_f64), node.get(high).and_then(Value::as_f64)) {
                        if a == b {
                            out.push(issue("plot-range", "warning", format!("This plot's {low} and {high} are both {a}, so it is drawn from {} to {}. Give it a range.", a - 1.0, a + 1.0), id));
                        } else if a > b {
                            out.push(issue("plot-range", "info", format!("This plot's {low} ({a}) is above its {high} ({b}); they are swapped when it is drawn."), id));
                        }
                    }
                }
            }
            "barchart" => {
                // A pie or donut draws only positive values; with none it is an empty circle (chart-svg.ts).
                if matches!(node.get("chartType").and_then(Value::as_str), Some("pie" | "donut" | "doughnut")) {
                    let first = node.get("datasets").and_then(Value::as_array).and_then(|d| d.first()).and_then(|d| d.get("data")).and_then(Value::as_array);
                    let total: f64 = first.into_iter().flatten().filter_map(Value::as_f64).filter(|v| *v > 0.0).sum();
                    if total <= 0.0 {
                        out.push(issue("chart-empty", "warning", "This pie chart has no value above zero, so it prints an empty circle. A pie shows parts of a positive whole; use a bar chart for negative values.".into(), id));
                    }
                }
                let labels = node.get("labels").and_then(Value::as_array).map_or(0, Vec::len);
                for (index, set) in node.get("datasets").and_then(Value::as_array).into_iter().flatten().enumerate() {
                    let Some(data) = set.get("data").and_then(Value::as_array) else { continue };
                    if labels > 0 && data.len() != labels && set.get("points").is_none() {
                        let name = set.get("label").and_then(Value::as_str).map_or_else(|| format!("{}", index + 1), |l| format!("\"{l}\""));
                        out.push(issue(
                            "chart-data-length",
                            "warning",
                            format!("This chart has {labels} labels but data set {name} has {} values, so {} Give every data set one value per label.", data.len(), if data.len() < labels { "the last labels have no value." } else { "the extra values are not drawn." }),
                            id,
                        ));
                    }
                }
            }
            "theorem" => {
                let nested = node.get("children").and_then(Value::as_array).is_some_and(|kids| kids.iter().any(|k| k.get("type").and_then(Value::as_str) == Some("theorem")));
                if nested {
                    out.push(issue("theorem-nested", "warning", "A theorem holds another theorem, which prints as one box inside another with both numbered. Put the inner one after it.".into(), id));
                }
            }
            "ref" if node.get("form").and_then(Value::as_str) == Some("number") => {
                let target = node.get("target").and_then(Value::as_str).unwrap_or_default();
                if let Some(level) = heading_levels.get(target).filter(|level| **level > numbered_levels) {
                    let why = if numbered_levels == 0 { "headings are not numbered".to_string() } else { format!("the heading numbering covers {numbered_levels} level{} and this is level {level}", if numbered_levels == 1 { "" } else { "s" }) };
                    out.push(issue("reference-number-missing", "warning", format!("-@{target} asks for the section's number, but {why}, so it prints the heading's title. Turn on headingNumbering (updatePublishing) or write @{target}."), id));
                }
            }
            "footnoteDefinition" => {
                let identifier = node.get("identifier").and_then(Value::as_str).unwrap_or_default();
                if !called.contains(identifier) && !nested.contains(identifier) {
                    out.push(issue("footnote-unused", "warning", format!("The footnote [^{identifier}] is never called from the text, so it is left out of the PDF. Put [^{identifier}] where the note belongs, or remove it."), id));
                }
            }
            "entry" => {
                if let Some(message) = empty_entry(node) {
                    out.push(issue("entry-empty", "warning", message, id));
                }
            }
            "terminal" => {
                if node.get("source").and_then(Value::as_str).is_none_or(|s| s.trim().is_empty()) {
                    out.push(issue("terminal-empty", "warning", "This terminal block has no text, so it prints an empty window. Give it the command and its output (source) or remove it.".into(), id));
                }
            }
            "blockquote" if node.get("id").and_then(Value::as_str) == id => {
                let depth = quote_depth(node);
                if depth > MAX_QUOTE_DEPTH {
                    out.push(issue("nesting-deep", "warning", format!("These quotes are nested {depth} deep; past {MAX_QUOTE_DEPTH} each level squeezes the text until it prints a few letters per line. Flatten them."), id));
                }
            }
            "column_group" => {
                let nested = node.get("children").and_then(Value::as_array).into_iter().flatten().any(|column| {
                    column.get("children").and_then(Value::as_array).is_some_and(|kids| kids.iter().any(|k| k.get("type").and_then(Value::as_str) == Some("column_group")))
                });
                if nested {
                    out.push(issue("columns-nested", "warning", "A column holds another row of columns, which prints squeezed into it. Put the inner columns in a row of their own.".into(), id));
                }
                let widths: Vec<Option<f64>> = node.get("children").and_then(Value::as_array).into_iter().flatten().map(|c| c.get("width").and_then(percent)).collect();
                if widths.iter().any(Option::is_some) {
                    let total: f64 = widths.iter().map(|w| w.unwrap_or(100.0 / widths.len() as f64)).sum();
                    if (total - 100.0).abs() > 1.0 {
                        out.push(issue(
                            "columns-width",
                            "warning",
                            format!("These columns' widths add up to {}%, not 100%, so the row {} the text width. Use 50% and 50%, 66.67% and 33.33%, or three of 33.33%.", total.round(), if total > 100.0 { "overflows" } else { "does not fill" }),
                            id,
                        ));
                    }
                }
            }
            _ => {}
        }
        if let Some(indent) = node.get("indent").and_then(Value::as_u64)
            && indent > MAX_INDENT
            && node.get("id").and_then(Value::as_str) == id
        {
            out.push(issue("nesting-deep", "warning", format!("This line is indented {indent} levels; past {MAX_INDENT} each level squeezes the text until it prints a few letters per line. Indent it less."), id));
        }
        if verbatim(kind) {
            continue;
        }
        // Text checks look at the leaves directly under this element.
        let leaves: String = node.get("children").and_then(Value::as_array).into_iter().flatten().filter_map(|c| c.get("text").and_then(Value::as_str)).collect();
        if leaves.is_empty() {
            continue;
        }
        if leaves.lines().any(|l| l.trim_start().starts_with(":::")) {
            out.push(issue("markdown-literal", "error", "This text holds `:::` markup, which prints as typed: a callout, theorem or column block that was not read. Rewrite it as a valid fenced div (underleaf_read action guide authoring) or remove the colons.".into(), id));
        }
        if let Some(mark) = literal_footnote(&leaves).filter(|mark| nested.contains(&mark[2..mark.len() - 1])) {
            out.push(issue("footnote-nested", "warning", format!("The footnote mark {mark} is inside another footnote; footnotes can't have notes of their own, so {mark} prints as typed and its note is left out of the PDF. Put that note's text in this footnote instead."), id));
        } else if let Some(mark) = literal_footnote(&leaves) {
            out.push(issue("footnote-literal", "warning", format!("The footnote mark {mark} has no footnote, so it prints as typed. Add its definition ([^label]: text) or remove the mark."), id));
        } else if leaves.contains("^[") && leaves[leaves.find("^[").unwrap()..].contains(']') {
            out.push(issue("footnote-literal", "warning", "An inline note `^[…]` prints as typed. Write it as a footnote: a mark [^1] in the text and its definition `[^1]: text` on its own line.".into(), id));
        }
        let mut bad: Vec<char> = leaves.chars().filter(|c| (c.is_control() && !matches!(c, '\n' | '\t')) || matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')).collect();
        bad.sort_unstable();
        bad.dedup();
        bad.truncate(6);
        if !bad.is_empty() {
            let names: Vec<String> = bad.iter().map(|c| format!("U+{:04X}", *c as u32)).collect();
            let bidi = bad.iter().any(|c| matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'));
            out.push(issue(
                "text-control-character",
                "warning",
                format!(
                    "This text holds invisible control characters ({}), which print as boxes, junk{}. Remove them; colored command output belongs in a terminal block.",
                    names.join(", "),
                    if bidi { " or text in reverse order (a bidirectional override)" } else { "" }
                ),
                id,
            ));
        }
    }
    if let Some(logo) = publishing.and_then(|p| p.get("coverPage")).and_then(|c| c.get("logo")).and_then(Value::as_str)
        && let Some(problem) = image_bytes_problem(logo)
    {
        out.push(issue("image-unavailable", "error", format!("The cover page's logo: {problem}"), None));
    }
    // A "References" heading with the list printed somewhere else: the ```bibtex fence sat elsewhere.
    let top: Vec<&Value> = nodes.iter().filter(|(n, top)| top.is_some() && n.get("id").and_then(Value::as_str) == *top).map(|(n, _)| *n).collect();
    let heading_at = top.iter().position(|n| {
        n.get("type").and_then(Value::as_str).is_some_and(|t| t.len() == 2 && t.starts_with('h'))
            && matches!(text_of(n).trim().to_lowercase().as_str(), "references" | "bibliography" | "works cited" | "literature")
    });
    let list_at = top.iter().position(|n| n.get("type").and_then(Value::as_str) == Some("bibliography"));
    if let (Some(heading), Some(list)) = (heading_at, list_at)
        && list != heading + 1
    {
        let name = text_of(top[heading]).trim().to_string();
        out.push(issue(
            "bibliography-misplaced",
            "warning",
            format!("The reference list prints where the bibliography block is, not under the \"{name}\" heading. Move it there (moveNodes the bibliography after the heading), or write the ```bibtex fence under that heading."),
            top[list].get("id").and_then(Value::as_str),
        ));
    }
    if let Some(front) = publishing.and_then(|p| p.get("frontMatter")).and_then(Value::as_object) {
        let ids: std::collections::HashSet<&str> = nodes.iter().filter_map(|(n, _)| n.get("id").and_then(Value::as_str)).collect();
        for field in ["abstract", "title", "subtitle"] {
            let Some(text) = front.get(field).and_then(Value::as_str) else { continue };
            let written: Vec<String> = text
                .match_indices('@')
                .filter(|(at, _)| *at == 0 || !text[..*at].ends_with(|c: char| c.is_alphanumeric()))
                .filter_map(|(at, _)| {
                    let key: String = text[at + 1..].chars().take_while(|c| c.is_alphanumeric() || "_:.-".contains(*c)).collect();
                    let key = key.trim_end_matches(['.', ':', '-']).to_string();
                    (ids.contains(key.as_str()) || text[..at].ends_with('[')).then(|| format!("@{key}"))
                })
                .collect();
            if !written.is_empty() {
                out.push(issue(
                    "front-matter-reference",
                    "warning",
                    format!("The {field} holds {}, which prints as typed: references and citations work in the body only. Name the figure or section in words there.", written.join(", ")),
                    None,
                ));
            }
        }
    }
    // A document opens with a cover block or a title block, not both: the title block prints first, above the cover.
    let front_has_content = publishing.and_then(|p| p.get("frontMatter")).and_then(Value::as_object).is_some_and(|front| {
        ["title", "subtitle", "abstract", "date"].iter().any(|key| front.get(*key).and_then(Value::as_str).is_some_and(|t| !t.trim().is_empty()))
            || ["authors", "keywords"].iter().any(|key| front.get(*key).and_then(Value::as_array).is_some_and(|a| !a.is_empty()))
    });
    if front_has_content
        && let Some(cover) = top.iter().find(|n| n.get("type").and_then(Value::as_str) == Some("entry") && n.get("kind").and_then(Value::as_str) == Some("cover"))
    {
        out.push(issue(
            "cover-and-title-block",
            "warning",
            "The document has both a cover block and a title block (front matter), so the title prints twice and the title block lands above the cover. Keep one: put the title, subtitle, author and date in the cover's fields and remove the front matter (updatePublishing {frontMatter: null}), writing the abstract as a paragraph after the cover; or delete the cover block.".into(),
            cover.get("id").and_then(Value::as_str),
        ));
    }
    if publishing.and_then(|p| p.get("columns")).and_then(Value::as_u64) == Some(2) {
        out.push(issue("columns-unsupported", "warning", "Two columns are not supported yet: the document prints in one column. Leave columns unset (or 1).".into(), None));
    }
    if let Some(header) = publishing.and_then(|p| p.get("headerText")).and_then(Value::as_str) {
        let unknown: Vec<&str> = header.match_indices('{').filter_map(|(at, _)| header[at..].find('}').map(|end| &header[at..at + end + 1])).filter(|t| !matches!(*t, "{title}" | "{section}")).collect();
        if !unknown.is_empty() {
            out.push(issue(
                "header-token-unknown",
                "warning",
                format!("The running header's {} prints as typed: only {{title}} and {{section}} are filled in.", unknown.join(", ")),
                None,
            ));
        }
    }
    out
}

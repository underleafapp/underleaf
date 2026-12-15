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
    } else {
        // A fence that was not even JSON: only its id tells, since the codec keeps a refused figure's id.
        let id = node.get("id").and_then(Value::as_str).unwrap_or("");
        return (parsed.is_null() && (id.starts_with("fig-") || id.starts_with("fig:"))).then_some("figure");
    };
    Some(kind)
}

pub fn content_issues(nodes: &[(&Value, Option<&str>)], publishing: Option<&Map<String, Value>>) -> Vec<Diagnostic> {
    let mut out = Vec::new();
    for (node, top_id) in nodes {
        let Some(kind) = node.get("type").and_then(Value::as_str) else {
            // A text leaf: the checks below look at whole blocks.
            continue;
        };
        let id = *top_id;
        match kind {
            "code_block" => {
                if let Some(figure) = refused_figure(node) {
                    out.push(issue(
                        "figure-refused",
                        "error",
                        format!("This code block holds a {figure} the Markdown codec refused, so the PDF prints its raw JSON instead of the figure. Fix it and write it again as a ```{figure} fence (underleaf_read action guide visuals has the fields)."),
                        id,
                    ));
                }
            }
            "plot" => {
                let functions = node.get("functions").and_then(Value::as_array);
                if functions.is_none_or(|f| f.is_empty()) {
                    out.push(issue("plot-empty", "error", "This plot has no functions, so it prints empty axes. Give it at least one function (for example {\"expression\": \"sin(x)\"}) or remove it.".into(), id));
                }
                for (low, high) in [("xMin", "xMax"), ("yMin", "yMax")] {
                    if let (Some(a), Some(b)) = (node.get(low).and_then(Value::as_f64), node.get(high).and_then(Value::as_f64))
                        && a >= b
                    {
                        out.push(issue("plot-range", "error", format!("This plot's {low} ({a}) is not below its {high} ({b}), so it draws nothing. Swap them."), id));
                    }
                }
            }
            "barchart" => {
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
            "column_group" => {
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
        if let Some(mark) = literal_footnote(&leaves) {
            out.push(issue("footnote-literal", "warning", format!("The footnote mark {mark} has no footnote, so it prints as typed. Add its definition ([^label]: text) or remove the mark."), id));
        } else if leaves.contains("^[") && leaves[leaves.find("^[").unwrap()..].contains(']') {
            out.push(issue("footnote-literal", "warning", "An inline note `^[…]` prints as typed. Write it as a footnote: a mark [^1] in the text and its definition `[^1]: text` on its own line.".into(), id));
        }
        if let Some(bad) = leaves.chars().find(|c| c.is_control() && !matches!(c, '\n' | '\t')) {
            out.push(issue(
                "text-control-character",
                "warning",
                format!("This text holds the control character U+{:04X}{}, which prints as nothing or junk. Remove it; colored command output belongs in a terminal block.", bad as u32, if bad == '\u{1b}' { " (an ANSI color escape)" } else { "" }),
                id,
            ));
        }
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

//! Source-level checks and one pandoc form, run before parsing
//!. Each names the cause of a problem on the line where it is.

use std::sync::LazyLock;

use regex::Regex;

use crate::div::{DIV_CLOSER, DIV_OPENER, parse_div_attributes};
use crate::shared::{Diagnostic, image_attributes};

static FENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(`{3,}|~{3,})(.*)$").unwrap());
static ESCAPED_FENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^ {0,3}(?:\\`){3,}").unwrap());
static FIGURE_DIV: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"^(:{3,})[ \t]*\{[ \t]*\.figure((?:[ \t]+(?:#[^\s{}]+|[a-z]+="(?:[^"\\]|\\.)*"))*)[ \t]*\}[ \t]*$"#).unwrap());
static INFO_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\{#[^\s{}]+\}").unwrap());
static ID_ATTR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"#([^\s{}]+)").unwrap());
static LEADING_ESCAPED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*(?:\\`)+").unwrap());
static CLASS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\.([A-Za-z][\w-]*)").unwrap());

fn div_classes() -> Vec<&'static str> {
    vec!["callout", "columns", "column", "figure"]
}

/// Follows the code fences line by line, `fence` holding the open one (its character, length and line).
/// True when the line at `index` opens a fence or is inside one, its closer included.
fn in_fence(fence: &mut Option<(char, usize, usize)>, index: usize, line: &str) -> bool {
    let found = FENCE.captures(line);
    if let Some((ch, length, _)) = *fence {
        if let Some(m) = &found {
            let run = &m[1];
            let rest = INFO_ID.replace(&m[2], "");
            if run.starts_with(ch) && run.len() >= length && rest.trim().is_empty() {
                *fence = None;
            }
        }
        return true;
    }
    if let Some(m) = found
        && let Some(ch) = m[1].chars().next()
    {
        *fence = Some((ch, m[1].len(), index));
        return true;
    }
    false
}

/// Indexes of the lines outside code fences.
fn prose_lines(lines: &[&str]) -> Vec<usize> {
    let mut fence = None;
    (0..lines.len()).filter(|&index| !in_fence(&mut fence, index, lines[index])).collect()
}

/// Pandoc's figure div around one figure fence, `::: {.figure #fig-a caption="…"}` … `:::`:
/// its ID and caption belong to the fence inside, which is how Underleaf writes it.
pub fn unwrap_figure_divs(markdown: &str) -> String {
    let lines: Vec<&str> = markdown.split('\n').collect();
    let prose: std::collections::HashSet<usize> = prose_lines(&lines).into_iter().collect();
    let mut out: Vec<String> = vec![];
    let mut index = 0;
    while index < lines.len() {
        let figure = if prose.contains(&index) { FIGURE_DIV.captures(lines[index]) } else { None };
        let Some(figure) = figure else {
            out.push(lines[index].to_string());
            index += 1;
            continue;
        };
        // The body must be exactly one fence, then the closing colons.
        let mut start = index + 1;
        while start < lines.len() && lines[start].trim().is_empty() {
            start += 1;
        }
        let open = lines.get(start).and_then(|l| FENCE.captures(l));
        let mut end = start + 1;
        if let Some(open) = &open
            && let Some(marker) = open[1].chars().next()
        {
            while end < lines.len() {
                if let Some(c) = FENCE.captures(lines[end]) {
                    if c[1].starts_with(marker) && c[1].len() >= open[1].len() {
                        break;
                    }
                }
                end += 1;
            }
        }
        let mut close = end + 1;
        while close < lines.len() && lines[close].trim().is_empty() {
            close += 1;
        }
        let closes = lines.get(close).is_some_and(|l| DIV_CLOSER.is_match(l));
        let Some(open) = open.filter(|_| end < lines.len() && closes) else {
            out.push(lines[index].to_string());
            index += 1;
            continue;
        };
        let attributes = figure[2].trim();
        let info = &open[2];
        let id = ID_ATTR.captures(attributes).map(|c| c[1].to_string());
        let rest = ID_ATTR.replace(attributes, "").trim().to_string();
        let has_id = INFO_ID.is_match(info);
        let merged = format!("{}{}{}", info.trim_end(), id.filter(|_| !has_id).map(|i| format!(" {{#{i}}}")).unwrap_or_default(), if rest.is_empty() { String::new() } else { format!(" {rest}") });
        out.push(format!("{}{merged}", &open[1]));
        out.extend(lines[start + 1..=end].iter().map(|l| l.to_string()));
        index = close + 1;
    }
    out.join("\n")
}

/// Errors for source the parser would print as literal text, named at their line.
pub fn lint_markdown_source(markdown: &str) -> Vec<Diagnostic> {
    let mut diagnostics = vec![];
    let lines: Vec<&str> = markdown.split('\n').collect();
    let classes = div_classes();
    for index in prose_lines(&lines) {
        let line = lines[index];
        if ESCAPED_FENCE.is_match(line) {
            let rest: String = LEADING_ESCAPED.replace(line, "").chars().take(30).collect();
            diagnostics.push(Diagnostic::new("markdown-escaped-fence", "error", format!("Line {} starts with escaped backticks (\\`\\`\\`), which print as literal text. Write a fence with plain backticks: ```{rest}", index + 1)));
            continue;
        }
        if let Some(image) = image_attributes(line).filter(|i| !i.dropped.is_empty()) {
            diagnostics.push(Diagnostic::new("markdown-image-attributes", "warning", format!("Line {}: a picture takes only {{#id}} after it in Markdown, so {} was left out. Set it afterwards with setElementProperties (width \"50%\", align \"center\").", index + 1, image.dropped.join(" "))));
        }
        if let Some(div) = DIV_OPENER.captures(line) {
            if parse_div_attributes(&div[2]).is_none() && !FIGURE_DIV.is_match(line) {
                let name = CLASS.captures(&div[2]).map(|c| c[1].to_string());
                let written = format!("\"::: {{{}}}\"", div[2].trim().chars().take(60).collect::<String>());
                diagnostics.push(match name.as_deref().filter(|n| classes.contains(n)) {
                    Some("callout") => Diagnostic::new("markdown-div-invalid", "error", format!("Line {}: {written} has invalid callout attributes; callouts take #id, variant, icon and title, so it prints as literal text.", index + 1)),
                    Some("columns") => Diagnostic::new("markdown-div-invalid", "error", format!("Line {}: {written} has invalid columns attributes; columns take no attributes, so it prints as literal text.", index + 1)),
                    Some("column") => Diagnostic::new("markdown-div-invalid", "error", format!("Line {}: {written} has invalid column attributes; columns take #id and width=\"50%\", so it prints as literal text.", index + 1)),
                    Some("figure") => Diagnostic::new("markdown-div-invalid", "error", format!("Line {}: {written} is not a valid figure wrapper, so it prints as literal text. Put the figure ID and caption on its chart, plot, Mermaid, terminal or drawing fence.", index + 1)),
                    Some(_) => unreachable!("the class list is exhaustive"),
                    None => Diagnostic::new("markdown-div-unknown", "error", format!("Line {}: {written} is not an Underleaf block{}, so it prints as literal text. Divs are {}; timeline, signature and cover use an ```entry fence; figures use ```chart, ```plot, ```mermaid, ```terminal or ```drawing fences.", index + 1, name.map(|n| format!(" (.{n})")).unwrap_or_default(), classes.join(", "))),
                });
            }
        }
    }
    diagnostics.extend(ragged_tables(&lines));
    diagnostics.extend(unclosed_blocks(&lines));
    diagnostics
}

static TABLE_DELIMITER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$").unwrap());

/// The cells of a table row: split at pipes that are not escaped, without the outer ones.
fn table_cells(line: &str) -> usize {
    let trimmed = line.trim();
    let inner = trimmed.strip_prefix('|').unwrap_or(trimmed);
    let inner = if inner.ends_with('|') && !inner.ends_with("\\|") { &inner[..inner.len() - 1] } else { inner };
    let mut cells = 1;
    let mut escaped = false;
    for ch in inner.chars() {
        if ch == '|' && !escaped {
            cells += 1;
        }
        escaped = ch == '\\' && !escaped;
    }
    cells
}

/// Table rows with more cells than the header: the extra cells are dropped.
fn ragged_tables(lines: &[&str]) -> Vec<Diagnostic> {
    let prose = prose_lines(lines);
    let is_prose: std::collections::HashSet<usize> = prose.iter().copied().collect();
    let mut out = vec![];
    for &index in &prose {
        let Some(next) = lines.get(index + 1) else { continue };
        if !lines[index].contains('|') || !next.contains('-') || !TABLE_DELIMITER.is_match(next) || !is_prose.contains(&(index + 1)) {
            continue;
        }
        let columns = table_cells(lines[index]);
        let mut row = index + 2;
        while row < lines.len() && is_prose.contains(&row) && lines[row].contains('|') && !lines[row].trim().is_empty() {
            let cells = table_cells(lines[row]);
            if cells > columns {
                out.push(Diagnostic::new(
                    "markdown-table-ragged",
                    "warning",
                    format!("Line {}: this table row has {cells} cells but the table has {columns} columns, so the last {} dropped. Add the column to the header and its --- row, or merge the cells.", row + 1, if cells - columns == 1 { "cell is".to_string() } else { format!("{} cells are", cells - columns) }),
                ));
            }
            row += 1;
        }
    }
    out
}

/// A code fence or div still open at the end: everything after its opener became its content.
fn unclosed_blocks(lines: &[&str]) -> Vec<Diagnostic> {
    let mut out = vec![];
    let mut fence = None;
    let mut divs: Vec<usize> = vec![];
    for (index, line) in lines.iter().enumerate() {
        if in_fence(&mut fence, index, line) {
            continue;
        }
        if DIV_OPENER.is_match(line) {
            divs.push(index);
        } else if DIV_CLOSER.is_match(line) {
            divs.pop();
        }
    }
    if let Some((_, _, opener)) = fence {
        let rest = lines.len() - opener - 1;
        out.push(Diagnostic::new(
            "markdown-fence-unclosed",
            "warning",
            format!("The code fence opened on line {} is never closed, so the {rest} line{} after it became code. Close it with a line of the same backticks.", opener + 1, if rest == 1 { "" } else { "s" }),
        ));
    }
    if let Some(opener) = divs.first() {
        out.push(Diagnostic::new(
            "markdown-div-unclosed",
            "warning",
            format!("The ::: block opened on line {} is never closed, so everything after it went inside it. Close it with a line of :::.", opener + 1),
        ));
    }
    out
}

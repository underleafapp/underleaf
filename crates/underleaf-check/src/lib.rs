//! One fast, deterministic, compile-free check of a document, in a fixed order:
//! schema problems, broken refs and citations, equations that fall back to raw
//! text, blocks the academic profile says to avoid, front matter, then design
//! lint (`packages/document-export/src/{document-check,validation}.ts`).
//! Every diagnostic is scoped to its top-level block id, except publishing-level
//! problems (front matter), which have no block.

mod content;

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};
use underleaf_document::design_policy::design_issues;
use underleaf_document::publishing::front_matter_issues;
use underleaf_document::references::reference_issues;
use underleaf_document::validate::content_error;

pub const MAX_CHECK_DIAGNOSTICS: usize = 500;
/// Block types that print only a file name.
const AVOIDED_TYPES: &[&str] = &["file"];
/// Block types that are no longer part of Underleaf.
const RETIRED_TYPES: &[&str] = &["video", "audio", "media_embed", "toggle"];

#[derive(Debug, Clone, PartialEq)]
pub struct Diagnostic {
    pub code: String,
    pub severity: &'static str,
    pub message: String,
    pub path: Option<Vec<String>>,
}

impl Diagnostic {
    pub fn to_json(&self) -> Value {
        let mut map = Map::new();
        map.insert("code".into(), self.code.clone().into());
        map.insert("severity".into(), self.severity.into());
        map.insert("message".into(), self.message.clone().into());
        if let Some(path) = &self.path {
            map.insert("path".into(), path.clone().into());
        }
        Value::Object(map)
    }
}

static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\\tag(\*)?\s*\{").unwrap());

/// The part of a display equation the math converter sees: `\tag{...}` is numbered by the renderer.
pub fn split_equation_tag(source: &str) -> String {
    let Some(found) = TAG.find(source) else { return source.to_string() };
    let bytes = source.as_bytes();
    let mut depth = 1;
    let mut end = found.end();
    while end < bytes.len() && depth > 0 {
        match bytes[end] {
            b'\\' => end += 1,
            b'{' => depth += 1,
            b'}' => depth -= 1,
            _ => {}
        }
        end += 1;
    }
    if depth > 0 {
        return source.to_string();
    }
    let mut end = end.min(source.len());
    while !source.is_char_boundary(end) {
        end += 1;
    }
    format!("{}{}", &source[..found.start()], &source[end..])
}

/// Why KaTeX (the editor's and the PDF's renderer, `throwOnError: false`) would print a LaTeX expression as
/// red source, when that shows from the text: braces, environments or `\left`/`\right` left unpaired, or a
/// command defined in terms of itself. `None` when nothing is wrong that can be seen without typesetting.
pub fn latex_math_error(tex: &str) -> Option<String> {
    let mut depth: i64 = 0;
    let bytes = tex.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => i += 1,
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth < 0 {
                    return Some("a } has no matching {".into());
                }
            }
            _ => {}
        }
        i += 1;
    }
    if depth > 0 {
        return Some("a { is never closed".into());
    }
    if let Some(problem) = unbalanced_environment(tex) {
        return Some(problem);
    }
    let commands = |name: &str| tex.match_indices(&format!("\\{name}")).filter(|(at, _)| !tex[at + name.len() + 1..].starts_with(|c: char| c.is_ascii_alphabetic())).count();
    let (lefts, rights) = (commands("left"), commands("right"));
    if lefts != rights {
        return Some(format!("\\left and \\right must come in pairs ({lefts} \\left, {rights} \\right)"));
    }
    recursive_definition(tex).map(|name| format!("\\{name} is defined in terms of itself, so it never finishes expanding"))
}

/// A command a `\def`, `\gdef`, `\edef`, `\xdef`, `\newcommand` or `\renewcommand` defines using itself.
fn recursive_definition(tex: &str) -> Option<String> {
    static DEFINITION: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let definition = DEFINITION.get_or_init(|| regex::Regex::new(r"\\(?:[gex]?def|(?:re)?newcommand\*?|providecommand)\s*\{?\s*\\([A-Za-z]+)\s*\}?(?:\[\d\])?[^{]*\{").unwrap());
    for found in definition.captures_iter(tex) {
        let name = &found[1];
        let body_start = found.get(0).unwrap().end();
        let mut depth = 1;
        let mut end = body_start;
        let body = tex.as_bytes();
        while end < body.len() && depth > 0 {
            match body[end] {
                b'\\' => end += 1,
                b'{' => depth += 1,
                b'}' => depth -= 1,
                _ => {}
            }
            end += 1;
        }
        let mut stop = end.min(tex.len()).saturating_sub(if depth == 0 { 1 } else { 0 }).max(body_start);
        while !tex.is_char_boundary(stop) {
            stop += 1;
        }
        let inside = &tex[body_start..stop];
        let mut rest = inside;
        while let Some(at) = rest.find('\\') {
            let after = &rest[at + 1..];
            let word: String = after.chars().take_while(char::is_ascii_alphabetic).collect();
            if word == name {
                return Some(name.to_string());
            }
            rest = &after[skip_command(after, &word)..];
        }
    }
    None
}

/// Bytes to step over after a backslash: the command's letters, or one whole character (never half of one).
fn skip_command(after: &str, word: &str) -> usize {
    if word.is_empty() { after.chars().next().map_or(0, char::len_utf8) } else { word.len() }
}

/// Commands KaTeX knows but refuses without `trust` (the page typesets with `trust: false`), printing their source in red.
const UNTRUSTED_COMMANDS: &[&str] = &["href", "url", "includegraphics", "htmlClass", "htmlId", "htmlStyle", "htmlData"];

/// The untrusted commands `tex` uses, each once, in order.
pub fn untrusted_katex_commands(tex: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let mut rest = tex;
    while let Some(at) = rest.find('\\') {
        let after = &rest[at + 1..];
        let word: String = after.chars().take_while(char::is_ascii_alphabetic).collect();
        if UNTRUSTED_COMMANDS.contains(&word.as_str()) && !found.contains(&word) {
            found.push(word.clone());
        }
        rest = &after[skip_command(after, &word)..];
    }
    found
}

/// Every command KaTeX (the editor's and the PDF's renderer) knows, written by `scripts/build-katex-commands.ts`,
/// plus the page's own macros (`KATEX_MACROS` in `packages/document-export/src/print/math-source.ts`).
const KATEX_COMMANDS: &str = include_str!("../assets/katex-commands.txt");
const PAGE_MACROS: &[&str] = &["f"];

/// Commands in `tex` that KaTeX would refuse (it prints the source in red), in order, each once.
/// An expression that defines its own commands is trusted.
pub fn unknown_katex_commands(tex: &str) -> Option<Vec<String>> {
    if ["\\newcommand", "\\renewcommand", "\\def", "\\gdef", "\\edef", "\\xdef", "\\providecommand", "\\DeclareMathOperator", "\\let"].iter().any(|d| tex.contains(d)) {
        return None;
    }
    static KNOWN: std::sync::OnceLock<std::collections::HashSet<&'static str>> = std::sync::OnceLock::new();
    let known = KNOWN.get_or_init(|| KATEX_COMMANDS.lines().map(str::trim).filter(|l| !l.is_empty()).chain(PAGE_MACROS.iter().copied()).collect());
    let bytes = tex.as_bytes();
    let mut unknown: Vec<String> = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] != b'\\' {
            i += 1;
            continue;
        }
        let start = i + 1;
        let mut end = start;
        while end < bytes.len() && bytes[end].is_ascii_alphabetic() {
            end += 1;
        }
        if end == start {
            // `\\`, `\{`, `\,` and other one-character commands.
            i = start + 1;
            continue;
        }
        let name = &tex[start..end];
        if !known.contains(name) && !unknown.iter().any(|u| u == name) {
            unknown.push(name.to_string());
        }
        i = end;
    }
    (!unknown.is_empty()).then_some(unknown)
}

/// The first `\begin{…}` without its `\end{…}`, named.
fn unbalanced_environment(tex: &str) -> Option<String> {
    let mut open: Vec<&str> = Vec::new();
    let mut rest = tex;
    while let Some(at) = rest.find('\\') {
        rest = &rest[at + 1..];
        for (word, closing) in [("begin{", false), ("end{", true)] {
            if let Some(after) = rest.strip_prefix(word)
                && let Some(end) = after.find('}')
            {
                let name = &after[..end];
                if closing {
                    if open.last() == Some(&name) {
                        open.pop();
                    } else {
                        return Some(format!("\\end{{{name}}} has no matching \\begin{{{name}}}"));
                    }
                } else {
                    open.push(name);
                }
            }
        }
    }
    open.first().map(|name| format!("\\begin{{{name}}} is never closed: add \\end{{{name}}}"))
}

/// The message render and check share for LaTeX that falls back to raw text.
pub fn equation_conversion_problem(tex: &str, display: bool) -> Option<String> {
    if tex.trim().is_empty() {
        return None;
    }
    let source = if display { split_equation_tag(tex) } else { tex.to_string() };
    // Name the expression itself: agents find it by its text, not by a generated block ID.
    let shown: String = source.split_whitespace().collect::<Vec<_>>().join(" ");
    let shown = if shown.chars().count() > 60 { format!("{}…", shown.chars().take(60).collect::<String>()) } else { shown };
    let label = format!("{} {}", if display { "Equation" } else { "Inline equation" }, if display { format!("$${shown}$$") } else { format!("${shown}$") });
    let untrusted = untrusted_katex_commands(&source);
    if !untrusted.is_empty() {
        return Some(format!(
            "{label} uses {}, which the math renderer refuses (links, pictures and HTML are not allowed in math), so the PDF shows the raw source in red. Put links and pictures in the text instead.",
            untrusted.iter().map(|name| format!("\\{name}")).collect::<Vec<_>>().join(", ")
        ));
    }
    if let Some(unknown) = unknown_katex_commands(&source) {
        return Some(format!(
            "{label} uses {}, which the math renderer does not know, so the PDF shows the raw source in red. Use standard LaTeX math commands, or define it in the expression with \\newcommand.",
            unknown.iter().map(|name| format!("\\{name}")).collect::<Vec<_>>().join(", ")
        ));
    }
    let error = latex_math_error(&source)?;
    Some(format!("{label}: the LaTeX could not be typeset, so the PDF shows the raw source: {error}. Rewrite the expression with supported commands."))
}

/// The diagram kinds the renderer draws (Pele), by the first word of their source.
const MERMAID_KINDS: &[&str] = &[
    "flowchart", "graph", "sequencediagram", "classdiagram", "statediagram", "erdiagram", "pie", "gantt", "gitgraph", "mindmap", "timeline", "journey", "xychart",
    "quadrantchart", "requirementdiagram", "c4context", "c4container", "c4component", "c4dynamic", "c4deployment", "sankey", "block", "packet", "kanban",
    "architecture", "radar", "treemap", "info", "agentflow", "usecase", "railroad", "treeview", "venn", "cynefin", "wardley", "swimlane", "ishikawa", "eventmodeling",
];

/// Why a Mermaid source can't be drawn, when that is plain without drawing it: empty, or not a diagram kind.
pub fn mermaid_problem(source: &str) -> Option<String> {
    let mut lines = source.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with("%%")).peekable();
    // A `---` front matter block (title, config) comes before the diagram's keyword.
    if lines.peek() == Some(&"---") {
        lines.next();
        for line in lines.by_ref() {
            if line == "---" {
                break;
            }
        }
    }
    let Some(first) = lines.next() else {
        return Some("This Mermaid diagram has no source, so it prints as an empty placeholder. Write the diagram (for example `flowchart TD` and its steps) or remove it.".into());
    };
    let word = first.split(|c: char| c.is_whitespace() || c == ':' || c == ';').next().unwrap_or("").to_lowercase();
    let known = MERMAID_KINDS.iter().any(|kind| word == *kind || (word.starts_with(kind) && word[kind.len()..].starts_with('-')));
    (!known).then(|| {
        format!(
            "This Mermaid diagram starts with \"{}\", which is not a diagram kind, so it prints \"The diagram could not be rendered\". Start it with one of: flowchart TD, sequenceDiagram, classDiagram, stateDiagram-v2, erDiagram, gantt, pie, mindmap, timeline, gitGraph, journey, xychart, quadrantChart.",
            first.chars().take(40).collect::<String>()
        )
    })
}

/// Why an image source can't print, when that shows from the source alone. PDFs print offline,
/// so only images stored with the document (a data URL or a file beside it) appear.
pub fn image_source_problem(url: &str) -> Option<String> {
    let url = url.trim();
    let lower = url.to_lowercase();
    if url.is_empty() {
        return Some("This image has no source, so it prints as \"Image unavailable\". Add the picture with underleaf_asset add, or remove the block.".into());
    }
    if lower.starts_with("data:image/") || lower.starts_with("blob:") {
        return None;
    }
    if lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("//") {
        return Some("This image is on the web; PDFs are printed offline, so it prints as \"Image unavailable\". Download it and add it with underleaf_asset add (or underleaf_sources read for a file you were given).".into());
    }
    if lower.starts_with("javascript:") || lower.starts_with("file:") || lower.starts_with('/') || lower.starts_with('\\') || url.split(['/', '\\']).any(|part| part == "..") || (url.len() > 1 && url.as_bytes()[1] == b':') {
        return Some("This image points outside the document's folder, which printing does not read, so it prints as \"Image unavailable\". Add the picture with underleaf_asset add.".into());
    }
    None
}

/// Past these, wide content scaled to the page width prints too small to read.
const MAX_DIAGRAM_STEPS: usize = 120;
const MAX_EQUATION_LINE: usize = 220;
const MAX_TERMINAL_LINE: usize = 240;

/// Images whose file is missing beside the document (`folder` is the document's folder).
pub fn missing_image_files(content: &[Value], folder: &std::path::Path) -> Vec<Diagnostic> {
    let mut out = Vec::new();
    for (node, top_id) in nodes_of(content) {
        if node.get("type").and_then(Value::as_str) != Some("img") {
            continue;
        }
        let url = node.get("url").and_then(Value::as_str).unwrap_or("").trim();
        if url.is_empty() || image_source_problem(url).is_some() || url.contains(':') {
            continue;
        }
        let relative = url.split(['?', '#']).next().unwrap_or(url);
        let decoded = percent_decode(relative);
        let file = folder.join(&decoded);
        if file.is_file() {
            if let Some(problem) = unprintable_picture_file(&file) {
                out.push(Diagnostic {
                    code: "image-unavailable".into(),
                    severity: "error",
                    message: format!("The image file \"{}\" {problem}", decoded.chars().take(120).collect::<String>()),
                    path: block_path(top_id),
                });
            }
            continue;
        }
        out.push(Diagnostic {
            code: "image-unavailable".into(),
            severity: "error",
            message: format!("The image file \"{}\" is not beside the document, so it prints as \"Image unavailable\". Add the picture with underleaf_asset add.", decoded.chars().take(120).collect::<String>()),
            path: block_path(top_id),
        });
    }
    out
}

/// Pictures larger than this are not printed (the app serves no bigger file to its pages).
const MAX_PICTURE_BYTES: u64 = 64 * 1024 * 1024;

/// Why a picture file beside the document would print as "Image unavailable": a format Chromium can't
/// draw (TIFF, HEIC), bytes that are no picture at all, or a file too large to print.
pub fn unprintable_picture_file(file: &std::path::Path) -> Option<String> {
    use std::io::Read;
    let size = std::fs::metadata(file).ok()?.len();
    if size > MAX_PICTURE_BYTES {
        return Some(format!("is {} MB, larger than the 64 MB a printed picture may be, so it prints as \"Image unavailable\". Add a smaller copy.", size / (1024 * 1024)));
    }
    let mut head = [0u8; 64];
    let read = std::fs::File::open(file).and_then(|mut f| f.read(&mut head)).ok()?;
    match picture_format(&head[..read]) {
        Some(Picture::Printable) => None,
        Some(Picture::Unprintable(name)) => Some(format!("is a {name} picture, which PDFs can't show, so it prints as \"Image unavailable\". Convert it to PNG or JPEG and add it again.")),
        None if read == 0 => Some("is empty, so it prints as \"Image unavailable\". Add the picture again.".into()),
        None => Some("is not a picture Underleaf can print (PNG, JPEG, GIF, WebP, AVIF, BMP or SVG), so it prints as \"Image unavailable\".".into()),
    }
}

enum Picture {
    Printable,
    Unprintable(&'static str),
}

fn picture_format(head: &[u8]) -> Option<Picture> {
    let ftyp = head.len() >= 12 && &head[4..8] == b"ftyp";
    if head.starts_with(b"\x89PNG") || head.starts_with(&[0xFF, 0xD8]) || head.starts_with(b"GIF8") || head.starts_with(b"BM")
        || (head.len() >= 12 && &head[..4] == b"RIFF" && &head[8..12] == b"WEBP")
        || (ftyp && matches!(&head[8..12], b"avif" | b"avis"))
        || head.starts_with(&[0, 0, 1, 0])
    {
        return Some(Picture::Printable);
    }
    if head.starts_with(b"II*\0") || head.starts_with(b"MM\0*") {
        return Some(Picture::Unprintable("TIFF"));
    }
    if ftyp && matches!(&head[8..12], b"heic" | b"heix" | b"heim" | b"heis" | b"mif1" | b"msf1" | b"hevc") {
        return Some(Picture::Unprintable("HEIC"));
    }
    let text = String::from_utf8_lossy(head).to_lowercase();
    let text = text.trim_start_matches('\u{feff}').trim_start();
    (text.starts_with("<svg") || text.starts_with("<?xml") || text.starts_with("<!--") || text.starts_with("<!doctype svg")).then_some(Picture::Printable)
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Some(byte) = std::str::from_utf8(&bytes[i + 1..i + 3]).ok().and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Every node with its top-level block id, in document order.
fn nodes_of(content: &[Value]) -> Vec<(&Value, Option<&str>)> {
    let mut found = Vec::new();
    for top in content {
        if !top.is_object() {
            continue;
        }
        let top_id = top.get("id").and_then(Value::as_str);
        let mut pending = vec![top];
        while let Some(node) = pending.pop() {
            found.push((node, top_id));
            if let Some(children) = node.get("children").and_then(Value::as_array) {
                pending.extend(children.iter().rev().filter(|c| c.is_object()));
            }
        }
    }
    found
}

fn block_path(id: Option<&str>) -> Option<Vec<String>> {
    id.map(|id| vec![id.to_string()])
}

/// Reference, equation, academic-profile, front matter and design problems, in a fixed order.
pub fn validation_issues(content: &[Value], publishing: Option<&Map<String, Value>>) -> Vec<Diagnostic> {
    let mut issues: Vec<Diagnostic> = reference_issues(content)
        .into_iter()
        .map(|i| Diagnostic { code: i.code.to_string(), severity: i.severity, message: i.message, path: block_path(i.block_id.as_deref()) })
        .collect();
    let nodes = nodes_of(content);
    // One issue per block and message: forty inline equations with the same unsupported command are one problem.
    let mut seen: HashSet<String> = HashSet::new();
    let mut add_once = |issues: &mut Vec<Diagnostic>, issue: Diagnostic| {
        let key = format!("{}\u{0}{}\u{0}{}", issue.code, issue.path.as_ref().map_or("", |p| p[0].as_str()), issue.message);
        if seen.insert(key) {
            issues.push(issue);
        }
    };
    for (node, top_id) in &nodes {
        let kind = node.get("type").and_then(Value::as_str);
        if !matches!(kind, Some("equation" | "inline_equation")) {
            continue;
        }
        let Some(tex) = node.get("texExpression").and_then(Value::as_str) else { continue };
        if let Some(message) = equation_conversion_problem(tex, kind == Some("equation")) {
            add_once(&mut issues, Diagnostic { code: "equation-unconvertible".into(), severity: "error", message, path: block_path(*top_id) });
        }
    }
    for (node, top_id) in &nodes {
        if node.get("type").and_then(Value::as_str) == Some("equation") && node.get("texExpression").and_then(Value::as_str).is_none_or(|t| t.trim().is_empty()) {
            add_once(&mut issues, Diagnostic {
                code: "equation-empty".into(),
                severity: "warning",
                message: "This display equation is empty, so it prints as a blank line with a number. Give it a LaTeX expression or remove it.".into(),
                path: block_path(*top_id),
            });
        }
    }
    for (node, top_id) in &nodes {
        if node.get("type").and_then(Value::as_str) != Some("mermaid") {
            continue;
        }
        if let Some(message) = mermaid_problem(node.get("source").and_then(Value::as_str).unwrap_or("")) {
            add_once(&mut issues, Diagnostic { code: "mermaid-invalid".into(), severity: "error", message, path: block_path(*top_id) });
        }
    }
    for (node, top_id) in &nodes {
        if node.get("type").and_then(Value::as_str) != Some("img") {
            continue;
        }
        if let Some(message) = image_source_problem(node.get("url").and_then(Value::as_str).unwrap_or("")) {
            add_once(&mut issues, Diagnostic { code: "image-unavailable".into(), severity: "error", message, path: block_path(*top_id) });
        }
    }
    for (node, top_id) in &nodes {
        if node.get("type").and_then(Value::as_str) != Some("drawing") {
            continue;
        }
        let empty = |field: &str| !node.get(field).and_then(Value::as_array).is_some_and(|a| !a.is_empty());
        if empty("strokes") && empty("shapes") {
            add_once(&mut issues, Diagnostic {
                code: "drawing-empty".into(),
                severity: "warning",
                message: "This drawing has no shapes or strokes, so it prints as an empty frame. Give it shapes (boxes, arrows, curves, labels) or remove it.".into(),
                path: block_path(*top_id),
            });
        }
    }
    for (node, top_id) in &nodes {
        if node.get("type").and_then(Value::as_str) != Some("mermaid") {
            continue;
        }
        let source = node.get("source").and_then(Value::as_str).unwrap_or("");
        let first = source.lines().map(str::trim).find(|l| !l.is_empty() && !l.starts_with("%%")).unwrap_or("").to_lowercase();
        let sideways = first.split_whitespace().next().is_some_and(|w| matches!(w, "flowchart" | "graph")) && first.split_whitespace().nth(1).is_some_and(|d| matches!(d, "lr" | "rl"));
        let steps = source.matches("-->").count() + source.matches("---").count() + source.matches("==>").count();
        if sideways && steps >= 6 {
            add_once(&mut issues, Diagnostic {
                code: "diagram-too-wide".into(),
                severity: "warning",
                message: "This flowchart runs left to right with many steps, so it is scaled down to fit the page width and its text prints very small. Use `flowchart TD` (top to bottom) or split it into two diagrams.".into(),
                path: block_path(*top_id),
            });
        } else if steps > MAX_DIAGRAM_STEPS {
            add_once(&mut issues, Diagnostic {
                code: "diagram-too-large".into(),
                severity: "warning",
                message: format!("This diagram has {steps} connections; a diagram is scaled to fit one page, so past about {MAX_DIAGRAM_STEPS} its text prints too small to read. Split it into several diagrams."),
                path: block_path(*top_id),
            });
        }
    }
    // Wide content is scaled down to the text width: past these sizes it prints too small to read.
    for (node, top_id) in &nodes {
        let kind = node.get("type").and_then(Value::as_str).unwrap_or("");
        let message = match kind {
            "equation" => {
                let tex = node.get("texExpression").and_then(Value::as_str).unwrap_or("");
                let longest = tex.split("\\\\").map(|line| line.chars().filter(|c| !c.is_whitespace()).count()).max().unwrap_or(0);
                (longest > MAX_EQUATION_LINE).then(|| format!("This equation has a line of {longest} characters with no line break, so it is shrunk to the page width and prints too small to read. Break it into lines (an aligned environment with \\\\) or into several equations."))
            }
            "terminal" => {
                let source = node.get("source").and_then(Value::as_str).unwrap_or("");
                let longest = source.lines().map(|line| line.chars().count()).max().unwrap_or(0);
                (longest > MAX_TERMINAL_LINE).then(|| format!("This terminal block has a line of {longest} characters; the block is scaled to the page width, so it prints too small to read. Wrap or shorten the long lines."))
            }
            _ => None,
        };
        if let Some(message) = message {
            add_once(&mut issues, Diagnostic { code: "content-too-wide".into(), severity: "warning", message, path: block_path(*top_id) });
        }
    }
    for (node, top_id) in &nodes {
        let Some(kind) = node.get("type").and_then(Value::as_str) else { continue };
        if RETIRED_TYPES.contains(&kind) {
            add_once(&mut issues, Diagnostic {
                code: "block-retired".into(),
                severity: "warning",
                message: format!("{kind} blocks are no longer part of Underleaf and don't print. Replace this one with text, a link or a figure."),
                path: block_path(*top_id),
            });
            continue;
        }
        if !AVOIDED_TYPES.contains(&kind) {
            continue;
        }
        add_once(&mut issues, Diagnostic {
            code: "block-avoid".into(),
            severity: "info",
            message: format!("{kind} blocks print only the file's name. Use paragraphs, lists, figures and tables."),
            path: block_path(*top_id),
        });
    }
    for issue in content::content_issues(&nodes, publishing) {
        add_once(&mut issues, issue);
    }
    for issue in front_matter_issues(publishing.and_then(|p| p.get("frontMatter"))) {
        issues.push(Diagnostic { code: issue.code.to_string(), severity: issue.severity, message: issue.message, path: None });
    }
    for issue in publishing_value_issues(publishing) {
        issues.push(issue);
    }
    for issue in design_issues(content, publishing) {
        let path = issue.path.as_ref().and_then(|p| p.first()).filter(|p| !p.is_empty()).map(|p| vec![p.clone()]);
        issues.push(Diagnostic { code: issue.code, severity: issue.severity, message: issue.message, path });
    }
    issues.truncate(500);
    issues
}

/// Settings stored (by hand or an old version) that print otherwise than they say: the print stylesheet
/// takes body text from 6 to 72 pt and line spacing up to 4, and knows six paper sizes (print-css.ts, page-geometry.ts).
fn publishing_value_issues(publishing: Option<&Map<String, Value>>) -> Vec<Diagnostic> {
    let Some(publishing) = publishing else { return vec![] };
    let mut out = vec![];
    let mut add = |code: &str, message: String| out.push(Diagnostic { code: code.into(), severity: "warning", message, path: None });
    if let Some(size) = publishing.get("fontSize").and_then(Value::as_f64) {
        if size < 6.0 {
            add("publishing-font-size", format!("fontSize {size} pt prints too small to read. Use updatePublishing with a fontSize from 9 to 14."));
        } else if size > 72.0 {
            add("publishing-font-size", format!("fontSize {size} pt is more than the page takes, so the text prints at 11 pt. Use updatePublishing with a fontSize from 9 to 14."));
        }
    }
    if let Some(spacing) = publishing.get("lineSpacing").and_then(Value::as_f64).filter(|s| *s > 4.0) {
        add("publishing-line-spacing", format!("lineSpacing {spacing} is more than the page takes, so lines print with the default spacing. Use updatePublishing with a lineSpacing from 1 to 2."));
    }
    if let Some(paper) = publishing.get("paperSize").and_then(Value::as_str).filter(|p| !underleaf_document::design_policy::PAPER_SIZES.contains(p)) {
        add("publishing-paper-size", format!("paperSize \"{paper}\" is not a paper size, so the PDF is A4. Use one of {}.", underleaf_document::design_policy::PAPER_SIZES.join(", ")));
    }
    out
}

/// The schema problems of `content`, one per top-level block that fails (the first problem found in it).
fn schema_diagnostics(content: &[Value]) -> Vec<Diagnostic> {
    let mut seen = HashSet::new();
    let mut ids: HashSet<&str> = HashSet::new();
    let mut out = Vec::new();
    for top in content {
        let block_id = top.get("id").and_then(Value::as_str);
        // An id used by an earlier block is a duplicate even though each block is fine alone.
        let mut pending = vec![top];
        let mut repeated = false;
        while let Some(node) = pending.pop() {
            if let Some(id) = node.get("id").and_then(Value::as_str) {
                repeated |= !ids.insert(id);
            }
            if let Some(children) = node.get("children").and_then(Value::as_array) {
                pending.extend(children.iter().rev());
            }
        }
        let message = content_error(std::slice::from_ref(top)).or_else(|| repeated.then(|| "Duplicate node id".to_string()));
        let Some(message) = message else { continue };
        let message: String = message.chars().take(1500).collect();
        if seen.insert(format!("{}\u{0}{message}", block_id.unwrap_or(""))) {
            out.push(Diagnostic { code: "schema-invalid".into(), severity: "error", message, path: block_path(block_id) });
        }
    }
    out
}

/// The check `underleaf check` and the MCP `document_check` action return.
pub fn check_document(content: &Value, publishing: Option<&Value>) -> Vec<Diagnostic> {
    let Some(blocks) = content.as_array() else {
        return vec![Diagnostic { code: "schema-invalid".into(), severity: "error", message: "Invalid input: expected array, received object".into(), path: None }];
    };
    let mut diagnostics = schema_diagnostics(blocks);
    diagnostics.extend(validation_issues(blocks, publishing.and_then(Value::as_object)));
    diagnostics.truncate(MAX_CHECK_DIAGNOSTICS);
    diagnostics
}

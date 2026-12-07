//! A terminal screenshot drawn from text: a window with a title bar, prompt and command lines told
//! apart from output, and the colors a program asked for (ANSI escapes).
//!
//! A line-for-line port of `packages/document-export/src/terminal-svg.ts`; `tests/terminals.rs`
//! checks it byte for byte against the SVGs that file produced (`tests/gen-terminals.ts`). Every
//! coordinate is a whole number so both sides print it the same way.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};

const CHAR_W: usize = 8;
const LINE_H: usize = 20;
const PAD_X: usize = 16;
const PAD_Y: usize = 14;
const BAR_H: usize = 36;
const MIN_COLS: usize = 80;
const MAX_LINES: usize = 400;
const MAX_TITLE: usize = 80;
const FONT_SIZE: &str = "13.3";
const MONO: &str = "'JetBrains Mono', 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace";
const SANS: &str = "Inter, -apple-system, 'Segoe UI', sans-serif";

struct Palette {
    bg: &'static str,
    fg: &'static str,
    command: &'static str,
    bar: &'static str,
    border: &'static str,
    muted: &'static str,
    ansi: [&'static str; 16],
}

const DARK: Palette = Palette {
    bg: "#1c1c1e",
    fg: "#d1d7e0",
    command: "#f0f3f6",
    bar: "#2a2a2d",
    border: "#3b3b3f",
    muted: "#8b8f98",
    ansi: ["#4b4b4b", "#e5534b", "#57ab5a", "#c69026", "#539bf5", "#b083f0", "#39c5cf", "#adbac7", "#768390", "#ff938a", "#6bc46d", "#daaa3f", "#6cb6ff", "#dcbdfb", "#56d4dd", "#cdd9e5"],
};

const LIGHT: Palette = Palette {
    bg: "#fafafa",
    fg: "#24292f",
    command: "#111418",
    bar: "#ececee",
    border: "#d4d4d8",
    muted: "#6e7781",
    ansi: ["#24292f", "#cf222e", "#116329", "#9a6700", "#0969da", "#8250df", "#1b7c83", "#6e7781", "#57606a", "#a40e26", "#1a7f37", "#bf8700", "#218bff", "#a475f9", "#3192aa", "#8c959f"],
};

#[derive(Clone, Default, PartialEq)]
struct Style {
    fg: Option<String>,
    bg: Option<String>,
    bold: bool,
    dim: bool,
    italic: bool,
    underline: bool,
    inverse: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Role {
    Output,
    Prompt,
    Command,
}

#[derive(Clone)]
struct Cell {
    ch: char,
    width: usize,
    style: Style,
    role: Role,
}

static WRITTEN_ESCAPE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?:\\x1[bB]|\\033|\\e|\\u001[bB]|\x{241b})(?:\[)").unwrap());
static PROMPT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^((?:[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+(?::[^\s$#%❯]*)?[ ]?)?)([$%❯#]|>>>)(?:[ ](.*))?$").unwrap());
static SGR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\x1b\[([0-9;:]*)m").unwrap());

pub struct TerminalSvg {
    pub svg: String,
    pub width: usize,
    pub height: usize,
    pub description: String,
}

struct Fields {
    source: String,
    title: String,
    light: bool,
    chrome: String,
}

fn fields(node: &Map<String, Value>) -> Fields {
    let text = |key: &str| node.get(key).and_then(Value::as_str).unwrap_or("").to_string();
    Fields {
        source: text("source"),
        title: text("title"),
        light: node.get("theme").and_then(Value::as_str) == Some("light"),
        chrome: match node.get("chrome").and_then(Value::as_str) {
            Some(c @ ("plain" | "none")) => c.to_string(),
            _ => "mac".to_string(),
        },
    }
}

fn color_256(n: i64, palette: &Palette) -> Option<String> {
    if !(0..=255).contains(&n) {
        return None;
    }
    if n < 16 {
        return Some(palette.ansi[n as usize].to_string());
    }
    if n < 232 {
        let level = |v: i64| if v == 0 { 0 } else { 55 + v * 40 };
        let i = n - 16;
        return Some(format!("#{:02x}{:02x}{:02x}", level(i / 36), level((i / 6) % 6), level(i % 6)));
    }
    let gray = 8 + (n - 232) * 10;
    Some(format!("#{gray:02x}{gray:02x}{gray:02x}"))
}

fn apply_sgr(style: &Style, params: &str, palette: &Palette) -> Style {
    let codes: Vec<i64> = if params.is_empty() {
        vec![0]
    } else {
        params
            .split([';', ':'])
            .map(|p| {
                if p.is_empty() {
                    0
                } else if p.bytes().all(|b| b.is_ascii_digit()) {
                    p.parse::<i64>().unwrap_or(1_000_000_000).min(1_000_000_000)
                } else {
                    -1
                }
            })
            .collect()
    };
    let mut next = style.clone();
    let mut i = 0;
    while i < codes.len() {
        let code = codes[i];
        match code {
            0 => next = Style::default(),
            1 => next.bold = true,
            2 => next.dim = true,
            3 => next.italic = true,
            4 => next.underline = true,
            7 => next.inverse = true,
            22 => {
                next.bold = false;
                next.dim = false;
            }
            23 => next.italic = false,
            24 => next.underline = false,
            27 => next.inverse = false,
            30..=37 => next.fg = Some(palette.ansi[(code - 30) as usize].to_string()),
            90..=97 => next.fg = Some(palette.ansi[(code - 90 + 8) as usize].to_string()),
            40..=47 => next.bg = Some(palette.ansi[(code - 40) as usize].to_string()),
            100..=107 => next.bg = Some(palette.ansi[(code - 100 + 8) as usize].to_string()),
            39 => next.fg = None,
            49 => next.bg = None,
            38 | 48 => {
                let at = |k: usize| codes.get(i + k).copied();
                let mut value = None;
                if at(1) == Some(5) {
                    value = color_256(at(2).unwrap_or(-1), palette);
                    i += 2;
                } else if at(1) == Some(2) {
                    let rgb = [at(2), at(3), at(4)];
                    if rgb.iter().all(|v| v.is_some_and(|v| (0..=255).contains(&v))) {
                        value = Some(format!("#{:02x}{:02x}{:02x}", rgb[0].unwrap(), rgb[1].unwrap(), rgb[2].unwrap()));
                    }
                    i += 4;
                }
                if let Some(v) = value {
                    if code == 38 {
                        next.fg = Some(v);
                    } else {
                        next.bg = Some(v);
                    }
                }
            }
            _ => {}
        }
        i += 1;
    }
    next
}

fn char_width(c: char) -> usize {
    let cp = c as u32;
    let wide = (0x1100..=0x115f).contains(&cp)
        || (0x2e80..=0xa4cf).contains(&cp)
        || (0xac00..=0xd7a3).contains(&cp)
        || (0xf900..=0xfaff).contains(&cp)
        || (0xfe30..=0xfe6f).contains(&cp)
        || (0xff00..=0xff60).contains(&cp)
        || (0xffe0..=0xffe6).contains(&cp)
        || (0x1f300..=0x1faff).contains(&cp)
        || (0x20000..=0x3fffd).contains(&cp);
    if wide { 2 } else { 1 }
}

fn parse_line(line: &str, style: &Style, palette: &Palette) -> (Vec<Cell>, Style) {
    let pieces: Vec<&str> = line.split('\r').collect();
    let chosen_index = pieces.iter().rposition(|p| !p.is_empty());
    let chosen = chosen_index.map(|i| pieces[i]).unwrap_or("");
    let mut current = style.clone();
    for piece in &pieces[..chosen_index.unwrap_or(0)] {
        for m in SGR.captures_iter(piece) {
            current = apply_sgr(&current, &m[1], palette);
        }
    }
    let mut cells = Vec::new();
    let mut col = 0usize;
    let chars: Vec<char> = chosen.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let ch = chars[i];
        if ch == '\x1b' {
            match chars.get(i + 1) {
                Some('[') => {
                    let mut j = i + 2;
                    let mut params = String::new();
                    while j < chars.len() && matches!(chars[j], '0'..='9' | ';' | ':' | '?' | '<' | '=' | '>') {
                        params.push(chars[j]);
                        j += 1;
                    }
                    while j < chars.len() && (' '..='/').contains(&chars[j]) {
                        j += 1;
                    }
                    match chars.get(j) {
                        Some(&f) => {
                            if f == 'm' {
                                current = apply_sgr(&current, &params, palette);
                            }
                            i = j;
                        }
                        None => i = chars.len(),
                    }
                }
                Some(']') => {
                    let mut j = i + 2;
                    while j < chars.len() && chars[j] != '\x07' && !(chars[j] == '\x1b' && chars.get(j + 1) == Some(&'\\')) {
                        j += 1;
                    }
                    i = if chars.get(j) == Some(&'\x1b') { j + 1 } else { j };
                }
                Some(_) => i += 1,
                None => {}
            }
            i += 1;
            continue;
        }
        if ch == '\t' {
            let stop = (col / 8 + 1) * 8;
            while col < stop {
                cells.push(Cell { ch: ' ', width: 1, style: current.clone(), role: Role::Output });
                col += 1;
            }
            i += 1;
            continue;
        }
        let cp = ch as u32;
        if cp < 0x20 || cp == 0x7f {
            i += 1;
            continue;
        }
        let width = char_width(ch);
        cells.push(Cell { ch, width, style: current.clone(), role: Role::Output });
        col += width;
        i += 1;
    }
    (cells, current)
}

fn is_plain(s: &Style) -> bool {
    s.fg.is_none() && s.bg.is_none() && !s.bold && !s.dim && !s.inverse
}

fn mark_prompt(cells: &mut [Cell]) -> bool {
    let text: String = cells.iter().map(|c| c.ch).collect();
    let Some(m) = PROMPT.captures(&text) else { return false };
    let prefix = m.get(1).map_or("", |g| g.as_str());
    let marker = &m[2];
    if marker == "#" && prefix.is_empty() {
        return false;
    }
    let prompt_len = format!("{prefix}{marker}").chars().count();
    let command_start = prompt_len + usize::from(m.get(3).is_some());
    for (index, cell) in cells.iter_mut().enumerate() {
        if !is_plain(&cell.style) {
            continue;
        }
        if index < prompt_len {
            cell.role = Role::Prompt;
        } else if index >= command_start {
            cell.role = Role::Command;
        }
    }
    m.get(3).is_none_or(|g| g.as_str().is_empty())
}

fn esc(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

struct Run {
    col: usize,
    cols: usize,
    text: String,
    style: Style,
    role: Role,
}

fn runs_of(cells: &[Cell]) -> Vec<Run> {
    let mut runs: Vec<Run> = Vec::new();
    let mut col = 0;
    for cell in cells {
        match runs.last_mut() {
            Some(last) if last.role == cell.role && last.style == cell.style => {
                last.text.push(cell.ch);
                last.cols += cell.width;
            }
            _ => runs.push(Run { col, cols: cell.width, text: cell.ch.to_string(), style: cell.style.clone(), role: cell.role }),
        }
        col += cell.width;
    }
    runs
}

fn width_of(cells: &[Cell]) -> usize {
    cells.iter().map(|c| c.width).sum()
}

pub fn render_terminal_svg(node: &Map<String, Value>) -> TerminalSvg {
    let f = fields(node);
    let palette = if f.light { &LIGHT } else { &DARK };
    let normalized = f.source.replace("\r\n", "\n");
    let normalized = WRITTEN_ESCAPE.replace_all(&normalized, "\x1b[").into_owned();
    let normalized = normalized.trim_end_matches('\n');
    let lines: Vec<&str> = normalized.split('\n').take(MAX_LINES).collect();

    let mut style = Style::default();
    let mut rows: Vec<Vec<Cell>> = Vec::new();
    let mut cursor_row: Option<usize> = None;
    for (index, line) in lines.iter().enumerate() {
        let (mut cells, next) = parse_line(line, &style, palette);
        style = next;
        let bare = mark_prompt(&mut cells);
        if bare && index == lines.len() - 1 {
            cursor_row = Some(index);
        }
        rows.push(cells);
    }

    let cols = rows.iter().map(|r| width_of(r)).max().unwrap_or(0).max(MIN_COLS);
    let width = cols * CHAR_W + PAD_X * 2;
    let bar = if f.chrome == "none" { 0 } else { BAR_H };
    let height = bar + PAD_Y * 2 + rows.len() * LINE_H;
    let top = bar + PAD_Y;

    let first_command = rows
        .iter()
        .map(|cells| cells.iter().filter(|c| c.role == Role::Command).map(|c| c.ch).collect::<String>())
        .map(|t| t.trim_matches(' ').to_string())
        .find(|t| !t.is_empty());
    let description = if !f.title.is_empty() {
        format!("Terminal: {}", f.title)
    } else if let Some(c) = first_command {
        format!("Terminal: {c}")
    } else {
        "Terminal output".to_string()
    };

    let mut out: Vec<String> = Vec::new();
    out.push(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} {height}\" width=\"{width}\" height=\"{height}\" role=\"img\" aria-label=\"{}\" font-family=\"{MONO}\" font-size=\"{FONT_SIZE}\">",
        esc(&description)
    ));
    out.push(format!("<rect width=\"{width}\" height=\"{height}\" rx=\"10\" fill=\"{}\"/>", palette.border));
    out.push(format!("<rect x=\"1\" y=\"1\" width=\"{}\" height=\"{}\" rx=\"9\" fill=\"{}\"/>", width - 2, height - 2, palette.bg));
    if bar > 0 {
        out.push(format!("<path d=\"M1 {bar} V10 a9 9 0 0 1 9 -9 H{} a9 9 0 0 1 9 9 V{bar} Z\" fill=\"{}\"/>", width - 10, palette.bar));
        out.push(format!("<rect x=\"1\" y=\"{bar}\" width=\"{}\" height=\"1\" fill=\"{}\"/>", width - 2, palette.border));
        if f.chrome == "mac" {
            out.push("<circle cx=\"20\" cy=\"18\" r=\"6\" fill=\"#ff5f57\"/><circle cx=\"40\" cy=\"18\" r=\"6\" fill=\"#febc2e\"/><circle cx=\"60\" cy=\"18\" r=\"6\" fill=\"#28c840\"/>".to_string());
        }
        if !f.title.is_empty() {
            let chars: Vec<char> = f.title.chars().collect();
            let title = if chars.len() > MAX_TITLE { format!("{}…", chars[..MAX_TITLE - 1].iter().collect::<String>()) } else { f.title.clone() };
            out.push(format!("<text x=\"{}\" y=\"23\" text-anchor=\"middle\" font-family=\"{SANS}\" font-size=\"12\" fill=\"{}\">{}</text>", width / 2, palette.muted, esc(&title)));
        }
    }

    for (row, cells) in rows.iter().enumerate() {
        let y = top + row * LINE_H;
        for run in runs_of(cells) {
            let s = &run.style;
            let mut fg = s.fg.clone().unwrap_or_else(|| match run.role {
                Role::Prompt => palette.ansi[10].to_string(),
                Role::Command => palette.command.to_string(),
                Role::Output => palette.fg.to_string(),
            });
            let mut bg = s.bg.clone();
            if s.inverse {
                let swapped = bg.unwrap_or_else(|| palette.bg.to_string());
                bg = Some(fg);
                fg = swapped;
            }
            let x = PAD_X + run.col * CHAR_W;
            if let Some(bg) = &bg {
                out.push(format!("<rect x=\"{x}\" y=\"{y}\" width=\"{}\" height=\"{LINE_H}\" fill=\"{bg}\"/>", run.cols * CHAR_W));
            }
            let body = run.text.trim_matches(' ');
            let lead = run.text.chars().count() - run.text.trim_start_matches(' ').chars().count();
            if body.is_empty() {
                continue;
            }
            let mut attrs = vec![format!("x=\"{}\"", x + lead * CHAR_W), format!("y=\"{}\"", y + 14), format!("fill=\"{fg}\"")];
            if s.bold || run.role == Role::Prompt {
                attrs.push("font-weight=\"700\"".into());
            }
            if s.italic {
                attrs.push("font-style=\"italic\"".into());
            }
            if s.underline {
                attrs.push("text-decoration=\"underline\"".into());
            }
            if s.dim {
                attrs.push("opacity=\"0.6\"".into());
            }
            attrs.push("xml:space=\"preserve\"".into());
            out.push(format!("<text {}>{}</text>", attrs.join(" "), esc(body)));
        }
        if cursor_row == Some(row) {
            let gap = if cells.last().is_some_and(|c| c.ch == ' ') { 0 } else { CHAR_W };
            out.push(format!("<rect x=\"{}\" y=\"{}\" width=\"{CHAR_W}\" height=\"16\" fill=\"{}\" opacity=\"0.7\"/>", PAD_X + width_of(cells) * CHAR_W + gap, y + 2, palette.fg));
        }
    }
    out.push("</svg>".to_string());
    TerminalSvg { svg: out.join("\n"), width, height, description }
}

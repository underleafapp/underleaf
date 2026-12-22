//! Word's equations (Office Math) as LaTeX: fractions, scripts, roots, brackets, sums and integrals, matrices,
//! accents and named functions. Anything else gives its text, so nothing in an equation is lost.

use roxmltree::Node;

use crate::docx::{attribute, is_math};

const MAX_DEPTH: usize = 64;

pub fn to_tex(math: Node) -> String {
    sequence(math, 0).split_whitespace().collect::<Vec<_>>().join(" ")
}

fn part<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    node.children().find(|c| is_math(*c) && c.tag_name().name() == name)
}

fn sequence(node: Node, depth: usize) -> String {
    if depth > MAX_DEPTH {
        return String::new();
    }
    node.children().filter(|n| n.is_element()).map(|n| element(n, depth + 1)).collect()
}

/// The part called `name`, in braces.
fn group(node: Node, name: &str, depth: usize) -> String {
    format!("{{{}}}", part(node, name).map(|n| sequence(n, depth)).unwrap_or_default().trim())
}

/// A character set in the element's properties (`m:naryPr/m:chr`): the default when it is not given.
fn property(node: Node, properties: &str, name: &str, default: &str) -> String {
    part(node, properties).and_then(|p| part(p, name)).map_or_else(|| default.to_string(), |n| attribute(n, "val").unwrap_or("").to_string())
}

fn hidden(node: Node, properties: &str, name: &str) -> bool {
    part(node, properties).and_then(|p| part(p, name)).is_some_and(|n| !matches!(attribute(n, "val"), Some("0" | "off" | "false")))
}

fn element(node: Node, depth: usize) -> String {
    let group = |name: &str| group(node, name, depth);
    match node.tag_name().name() {
        "r" => run(node),
        "f" => match property(node, "fPr", "type", "bar").as_str() {
            "noBar" => format!("\\genfrac{{}}{{}}{{0pt}}{{}}{}{}", group("num"), group("den")),
            "lin" => format!("{}/{}", group("num"), group("den")),
            _ => format!("\\frac{}{}", group("num"), group("den")),
        },
        "sSup" => format!("{}^{}", group("e"), group("sup")),
        "sSub" => format!("{}_{}", group("e"), group("sub")),
        "sSubSup" => format!("{}_{}^{}", group("e"), group("sub"), group("sup")),
        "sPre" => format!("{{}}_{}^{}{}", group("sub"), group("sup"), group("e")),
        "rad" => {
            let degree = part(node, "deg").map(|n| sequence(n, depth)).unwrap_or_default();
            if degree.trim().is_empty() || hidden(node, "radPr", "degHide") { format!("\\sqrt{}", group("e")) } else { format!("\\sqrt[{}]{}", degree.trim(), group("e")) }
        }
        "d" => {
            let (open, close) = (property(node, "dPr", "begChr", "("), property(node, "dPr", "endChr", ")"));
            let between = property(node, "dPr", "sepChr", "|");
            let inner: Vec<String> = node.children().filter(|n| is_math(*n) && n.tag_name().name() == "e").map(|n| sequence(n, depth)).collect();
            format!("\\left{}{}\\right{}", fence(&open), inner.join(&symbols(&between)), fence(&close))
        }
        "nary" => {
            let operator = match property(node, "naryPr", "chr", "∫").as_str() {
                "∑" => "\\sum",
                "∏" => "\\prod",
                "∐" => "\\coprod",
                "∬" => "\\iint",
                "∭" => "\\iiint",
                "∮" => "\\oint",
                "⋃" => "\\bigcup",
                "⋂" => "\\bigcap",
                "⋁" => "\\bigvee",
                "⋀" => "\\bigwedge",
                _ => "\\int",
            };
            let limit = |name: &str, hide: &str, mark: &str| if hidden(node, "naryPr", hide) || group(name) == "{}" { String::new() } else { format!("{mark}{}", group(name)) };
            format!("{operator}{}{} {}", limit("sub", "subHide", "_"), limit("sup", "supHide", "^"), group("e"))
        }
        "func" => {
            let name = part(node, "fName").map(|n| sequence(n, depth)).unwrap_or_default();
            format!("{} {}", function_name(name.trim()), group("e"))
        }
        "limLow" => format!("{}_{}", function_name(part(node, "e").map(|n| sequence(n, depth)).unwrap_or_default().trim()), group("lim")),
        "limUpp" => format!("\\overset{}{}", group("lim"), group("e")),
        "acc" => {
            let accent = match property(node, "accPr", "chr", "\u{302}").as_str() {
                "\u{303}" | "~" => "\\tilde",
                "\u{304}" | "\u{305}" | "¯" => "\\bar",
                "\u{307}" => "\\dot",
                "\u{308}" => "\\ddot",
                "\u{20d7}" | "→" => "\\vec",
                "\u{30c}" => "\\check",
                _ => "\\hat",
            };
            format!("{accent}{}", group("e"))
        }
        "bar" => format!("{}{}", if property(node, "barPr", "pos", "bot") == "top" { "\\overline" } else { "\\underline" }, group("e")),
        "groupChr" => format!("{}{}", if property(node, "groupChrPr", "pos", "bot") == "top" { "\\overbrace" } else { "\\underbrace" }, group("e")),
        "m" => {
            let rows: Vec<String> = node
                .children()
                .filter(|n| is_math(*n) && n.tag_name().name() == "mr")
                .map(|row| row.children().filter(|n| is_math(*n) && n.tag_name().name() == "e").map(|cell| sequence(cell, depth)).collect::<Vec<_>>().join(" & "))
                .collect();
            format!("\\begin{{matrix}}{}\\end{{matrix}}", rows.join(" \\\\ "))
        }
        "eqArr" => {
            let rows: Vec<String> = node.children().filter(|n| is_math(*n) && n.tag_name().name() == "e").map(|n| sequence(n, depth)).collect();
            format!("\\begin{{aligned}}{}\\end{{aligned}}", rows.join(" \\\\ "))
        }
        name if name.ends_with("Pr") || name == "del" => String::new(),
        _ => sequence(node, depth),
    }
}

fn run(node: Node) -> String {
    let text: String = node.children().filter(|n| n.tag_name().name() == "t").filter_map(|n| n.text()).collect();
    let words = part(node, "rPr").is_some_and(|p| part(p, "nor").is_some());
    if words && text.chars().any(char::is_alphabetic) {
        return format!("\\text{{{}}}", text.chars().map(|c| if matches!(c, '{' | '}' | '\\' | '$' | '%' | '#' | '&' | '_') { format!("\\{c}") } else { c.to_string() }).collect::<String>().replace("\\\\", "\\backslash "));
    }
    symbols(&text)
}

fn fence(character: &str) -> String {
    match character {
        "" => ".".into(),
        "{" => "\\{".into(),
        "}" => "\\}".into(),
        "‖" => "\\|".into(),
        "⟨" | "〈" => "\\langle ".into(),
        "⟩" | "〉" => "\\rangle ".into(),
        "⌊" => "\\lfloor ".into(),
        "⌋" => "\\rfloor ".into(),
        "⌈" => "\\lceil ".into(),
        "⌉" => "\\rceil ".into(),
        other => other.into(),
    }
}

fn function_name(name: &str) -> String {
    const KNOWN: [&str; 22] = ["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log", "ln", "exp", "lim", "max", "min", "sup", "inf", "det", "gcd"];
    let bare = name.trim_start_matches("\\text{").trim_end_matches('}');
    if KNOWN.contains(&bare) {
        format!("\\{bare}")
    } else if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphabetic()) {
        format!("\\operatorname{{{name}}}")
    } else {
        name.to_string()
    }
}

/// Characters KaTeX reads as commands, or knows by name, written that way; the rest (Greek, ≤, ∞…) it reads as they are.
fn symbols(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars() {
        match c {
            '\\' => out.push_str("\\backslash "),
            '{' | '}' | '$' | '%' | '#' | '&' | '_' => {
                out.push('\\');
                out.push(c);
            }
            '^' => out.push_str("\\hat{}"),
            '~' => out.push_str("\\sim "),
            '\u{2061}'..='\u{2064}' | '\u{200b}' => {}
            '−' => out.push('-'),
            '·' | '⋅' => out.push_str("\\cdot "),
            '×' => out.push_str("\\times "),
            // Letters Word stores in its mathematical alphabet are ordinary letters here: math is italic already.
            '\u{1D434}'..='\u{1D44D}' => out.push((b'A' + (c as u32 - 0x1D434) as u8) as char),
            '\u{1D44E}'..='\u{1D467}' => out.push((b'a' + (c as u32 - 0x1D44E) as u8) as char),
            'ℎ' => out.push('h'),
            other => out.push(other),
        }
    }
    out
}

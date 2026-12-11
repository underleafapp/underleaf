//! What tex2typst does not handle, done around it: LaTeX the editor (KaTeX) shows
//! is rewritten into commands tex2typst knows, the few that have no LaTeX spelling
//! it can read are converted on their own and put back afterwards, and symbol
//! names that Typst has since renamed are brought up to date.

/// Commands that only change the size or spacing of what follows.
const DROPPED: &[&str] = &[
    "displaystyle", "textstyle", "scriptstyle", "limits", "nolimits", "nonumber", "notag", "middle", "big", "Big", "bigg", "Bigg",
    "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "Biggl", "Biggr", "bigm", "Bigm",
];

/// Commands that take one argument, which LaTeX also accepts without braces.
const UNARY: &[&str] = &[
    "bar", "bold", "boldsymbol", "ddot", "dot", "hat", "mathbb", "mathbf", "mathcal", "mathfrak", "mathit", "mathrm", "mathscr", "mathsf",
    "mathtt", "overline", "pmb", "tilde", "underline", "vec", "overrightarrow", "widehat", "widetilde",
];

/// Converts one fragment to Typst math (the caller's whole pipeline).
pub(crate) type Convert<'a> = dyn Fn(&str) -> Option<String> + 'a;

/// LaTeX ready for tex2typst, and the Typst to put back for each placeholder.
pub(crate) fn prepare(tex: &str, convert: &Convert) -> Option<(String, Vec<(String, String)>)> {
    let chars: Vec<char> = tex.chars().collect();
    // Rewriting closes an open group, which would pass a broken formula off as a good one.
    if !balanced(&chars) {
        return None;
    }
    let mut out = String::with_capacity(tex.len() + 16);
    let mut held: Vec<(String, String)> = vec![];
    rewrite(&chars, &mut out, &mut held, convert)?;
    Some((out, held))
}

/// Whether every `{` has its `}`; `\{` and `\}` are characters, not groups.
fn balanced(chars: &[char]) -> bool {
    let (mut depth, mut i) = (0i32, 0);
    while i < chars.len() {
        match chars[i] {
            '\\' => i += 1,
            '{' => depth += 1,
            '}' => depth -= 1,
            _ => {}
        }
        if depth < 0 {
            return false;
        }
        i += 1;
    }
    depth == 0
}

fn rewrite(chars: &[char], out: &mut String, held: &mut Vec<(String, String)>, convert: &Convert) -> Option<()> {
    let mut i = 0;
    while i < chars.len() {
        if chars[i] != '\\' {
            out.push(chars[i]);
            i += 1;
            continue;
        }
        let mut j = i + 1;
        while j < chars.len() && chars[j].is_ascii_alphabetic() {
            j += 1;
        }
        if j == i + 1 {
            // A control symbol (`\,`, `\{`, `\\`, `\|`). The negative space `\!` would print as "!".
            if let Some(&c) = chars.get(j) {
                if c != '!' {
                    out.push('\\');
                    out.push(c);
                }
            }
            i = j + 1;
            continue;
        }
        let name: String = chars[i + 1..j].iter().collect();
        let name = name.as_str();
        i = j;
        match name {
            _ if DROPPED.contains(&name) => {}
            // Delimiters scale on their own in Typst.
            "left" | "right" => {
                let rest: String = chars[i..].iter().take(8).collect();
                let rest = rest.trim_start();
                if !["\\langle", "\\rangle"].iter().any(|d| rest.starts_with(d)) {
                    out.push('\\');
                    out.push_str(name);
                }
            }
            "label" | "tag" | "phantom" | "hphantom" | "vphantom" | "color" => {
                if chars.get(i) == Some(&'*') {
                    i += 1;
                }
                argument(chars, &mut i);
            }
            "textcolor" => {
                argument(chars, &mut i);
            }
            "text" | "textrm" | "textnormal" | "textup" | "mbox" => {
                let body = argument(chars, &mut i).replace("---", "\u{2014}").replace("--", "\u{2013}");
                out.push_str(&format!("\\text{{{body}}}"));
            }
            "textbf" | "textit" | "emph" => {
                let body = argument(chars, &mut i).replace("---", "\u{2014}").replace("--", "\u{2013}");
                let style = if name == "textbf" { "mathbf" } else { "mathit" };
                out.push_str(&format!("\\{style}{{\\text{{{body}}}}}"));
            }
            "mathop" => {
                let body = argument(chars, &mut i);
                sub(&body, out, held, convert)?;
            }
            "lvert" | "rvert" | "vert" => out.push('|'),
            "lVert" | "rVert" | "Vert" => out.push_str("\\|"),
            "coloneqq" => out.push_str(":="),
            "argmax" | "argmin" => out.push_str(&format!("\\operatorname{{{name}}}")),
            "bmod" => out.push_str(" \\operatorname{mod} "),
            "pmod" => {
                let body = argument(chars, &mut i);
                out.push_str("\\quad (\\operatorname{mod} \\, ");
                sub(&body, out, held, convert)?;
                out.push(')');
            }
            "degree" => out.push_str("\u{b0}"),
            "ang" => {
                let body = argument(chars, &mut i);
                out.push_str(&format!("{{{body}}}^{{\\circ}}"));
            }
            "SI" => {
                let (value, unit) = (argument(chars, &mut i), argument(chars, &mut i));
                out.push_str(&format!("{value} \\, \\mathrm{{{unit}}}"));
            }
            "si" | "ce" => {
                let body = argument(chars, &mut i);
                out.push_str(&format!("\\mathrm{{{body}}}"));
            }
            "frac" | "dfrac" | "tfrac" | "binom" | "dbinom" | "tbinom" => {
                let (top, bottom) = (argument(chars, &mut i), argument(chars, &mut i));
                out.push_str(&format!("\\{name}{{"));
                sub(&top, out, held, convert)?;
                out.push_str("}{");
                sub(&bottom, out, held, convert)?;
                out.push('}');
            }
            _ if UNARY.contains(&name) => {
                let body = argument(chars, &mut i);
                out.push_str(&format!("\\{name}{{"));
                sub(&body, out, held, convert)?;
                out.push('}');
            }
            "overset" | "stackrel" | "underset" => {
                let (mark, base) = (convert(&argument(chars, &mut i))?, convert(&argument(chars, &mut i))?);
                let side = if name == "underset" { "b" } else { "t" };
                hold(out, held, format!("attach(limits({base}), {side}: {mark})"));
            }
            "xrightarrow" | "xleftarrow" => {
                let under = match optional(chars, &mut i) {
                    Some(u) => format!(", b: {}", convert(&u)?),
                    None => String::new(),
                };
                let over = argument(chars, &mut i);
                let over = if over.trim().is_empty() { String::new() } else { format!(", t: {}", convert(&over)?) };
                let arrow = if name == "xrightarrow" { "arrow.r.long" } else { "arrow.l.long" };
                hold(out, held, format!("attach(limits({arrow}){over}{under})"));
            }
            "boxed" => {
                let body = convert(&argument(chars, &mut i))?;
                hold(out, held, format!("#box(stroke: 0.5pt, inset: (x: 3pt), outset: (y: 3pt), $ {body}$)"));
            }
            "substack" => {
                let body = argument(chars, &mut i);
                let rows = body.split("\\\\").filter(|r| !r.trim().is_empty()).map(|r| convert(r)).collect::<Option<Vec<_>>>()?;
                hold(out, held, format!("mat(delim: #none, {})", rows.join("; ")));
            }
            _ => {
                out.push('\\');
                out.push_str(name);
            }
        }
    }
    Some(())
}

fn sub(body: &str, out: &mut String, held: &mut Vec<(String, String)>, convert: &Convert) -> Option<()> {
    rewrite(&body.chars().collect::<Vec<_>>(), out, held, convert)
}

/// Stands in for a piece converted on its own: tex2typst writes an unknown command as its name.
fn hold(out: &mut String, held: &mut Vec<(String, String)>, typst: String) {
    let n = held.len();
    let name = format!("ulheld{}{}", (b'a' + (n / 26 % 26) as u8) as char, (b'a' + (n % 26) as u8) as char);
    out.push_str(&format!("\\{name} "));
    held.push((name, typst));
}

/// The next argument: a braced group without its braces, a command, or one character.
fn argument(chars: &[char], i: &mut usize) -> String {
    while chars.get(*i).is_some_and(|c| c.is_whitespace()) {
        *i += 1;
    }
    let start = *i;
    match chars.get(*i) {
        None => String::new(),
        Some('{') => {
            let mut depth = 0;
            while *i < chars.len() {
                match chars[*i] {
                    '\\' => *i += 1,
                    '{' => depth += 1,
                    '}' => {
                        depth -= 1;
                        if depth == 0 {
                            *i += 1;
                            return chars[start + 1..*i - 1].iter().collect();
                        }
                    }
                    _ => {}
                }
                *i += 1;
            }
            *i = chars.len();
            chars[start + 1..].iter().collect()
        }
        Some('\\') => {
            *i += 1;
            while chars.get(*i).is_some_and(|c| c.is_ascii_alphabetic()) {
                *i += 1;
            }
            if *i == start + 1 {
                *i = (*i + 1).min(chars.len());
            }
            chars[start..*i].iter().collect()
        }
        Some(&c) => {
            *i += 1;
            c.to_string()
        }
    }
}

/// A `[...]` argument, when there is one.
fn optional(chars: &[char], i: &mut usize) -> Option<String> {
    let mut k = *i;
    while chars.get(k).is_some_and(|c| c.is_whitespace()) {
        k += 1;
    }
    if chars.get(k) != Some(&'[') {
        return None;
    }
    let end = (k + 1..chars.len()).find(|&e| chars[e] == ']')?;
    *i = end + 1;
    Some(chars[k + 1..end].iter().collect())
}

/// The name Typst 0.15 uses for a symbol tex2typst still writes the old way.
pub(crate) fn current_symbol(word: &str) -> String {
    let renamed = match word {
        "diff" => "partial",
        "angle.l" => "chevron.l",
        "angle.r" => "chevron.r",
        "angle.l.curly" => "chevron.l.curly",
        "angle.r.curly" => "chevron.r.curly",
        "angle.l.dot" => "chevron.l.dot",
        "angle.r.dot" => "chevron.r.dot",
        "circle.small" => "compose",
        "circle.nested" => "compose.o",
        "planck.reduce" => "planck",
        "alef" => "aleph",
        "ast.circle" => "ast.op.o",
        "bar.v.circle" => "bar.v.o",
        "integral.sect" => "integral.inter",
        _ => "",
    };
    if !renamed.is_empty() {
        return renamed.to_string();
    }
    if word == "sect" || word.starts_with("sect.") {
        return format!("inter{}", &word[4..]);
    }
    for base in ["plus", "minus", "times", "div", "dot", "eq", "gt", "lt", "perp", "parallel", "backslash", "dash"] {
        if let Some(rest) = word.strip_prefix(base).and_then(|r| r.strip_prefix(".circle")) {
            return format!("{base}.o{rest}");
        }
    }
    for base in ["paren", "brace", "bracket", "shell"] {
        if let Some(rest) = word.strip_prefix(base).and_then(|r| r.strip_suffix(".double")) {
            return format!("{base}{rest}.stroked");
        }
    }
    word.to_string()
}

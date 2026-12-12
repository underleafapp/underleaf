//! Main's typing shortcuts (`autoformat-kit.tsx`, `basic-marks-kit.tsx`, `math-kit.tsx`):
//! text substitutions (`->` to →, `(c)` to ©, `1/2` to ½, smart quotes, `^2` to ²),
//! Markdown marks closed while typing (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`,
//! `==highlight==`, `~sub~`, `^sup^`) and `$x$` inline math. All work on the text before
//! the caret of a text block; none inside an open `$…` span.

use serde_json::{Value, json};

use crate::editing;

/// Main's substitutions, longest first where one ends another.
const SUBSTITUTIONS: &[(&str, &str)] = &[
    ("(tm)", "™"), ("(TM)", "™"), ("(r)", "®"), ("(R)", "®"), ("(c)", "©"), ("(C)", "©"),
    ("&trade;", "™"), ("&reg;", "®"), ("&copy;", "©"), ("&sect;", "§"),
    ("<==", "⇐"), ("->", "→"), ("<-", "←"), ("=>", "⇒"),
    ("!>=", "≱"), ("!<=", "≰"), ("!>", "≯"), ("!<", "≮"), (">=", "≥"), ("<=", "≤"),
    ("!==", "≢"), ("≠=", "≢"), ("!~=", "≉"), ("!=", "≠"), ("==", "≡"), ("~=", "≈"),
    ("1/10", "⅒"), ("1/2", "½"), ("1/3", "⅓"), ("1/4", "¼"), ("1/5", "⅕"), ("1/6", "⅙"), ("1/7", "⅐"), ("1/8", "⅛"), ("1/9", "⅑"),
    ("2/3", "⅔"), ("2/5", "⅖"), ("3/4", "¾"), ("3/5", "⅗"), ("3/8", "⅜"), ("4/5", "⅘"), ("5/6", "⅚"), ("5/8", "⅝"), ("7/8", "⅞"),
    ("%%%", "‱"), ("‰%", "‱"), ("+-", "±"), ("%%", "‰"),
    (">>", "»"), ("<<", "«"),
    ("~0", "₀"), ("~1", "₁"), ("~2", "₂"), ("~3", "₃"), ("~4", "₄"), ("~5", "₅"), ("~6", "₆"), ("~7", "₇"), ("~8", "₈"), ("~9", "₉"), ("~+", "₊"), ("~-", "₋"),
    ("^0", "⁰"), ("^1", "¹"), ("^2", "²"), ("^3", "³"), ("^4", "⁴"), ("^5", "⁵"), ("^6", "⁶"), ("^7", "⁷"), ("^8", "⁸"), ("^9", "⁹"), ("^o", "°"), ("^+", "⁺"), ("^-", "⁻"),
];

/// Mark delimiters, longest first so `**` is never read as two `*`.
const MARKS: &[(&str, &str)] = &[
    ("**", "bold"), ("__", "bold"), ("~~", "strikethrough"), ("==", "highlight"), ("≡", "highlight"),
    ("*", "italic"), ("_", "italic"), ("`", "code"), ("~", "subscript"), ("^", "superscript"),
];

/// What a shortcut did: where the caret goes, and a mark to switch off for the text typed next.
#[derive(Debug, PartialEq)]
pub struct Applied {
    /// The block the caret moves to, when a block rule replaced the caret's block.
    pub block: Option<String>,
    pub caret: usize,
    pub mark_off: Option<&'static str>,
}

/// True when the text ends inside an unclosed `$…$` or `$$…$$`.
fn inside_math(text: &str) -> bool {
    let text = text.replace("\\$", "");
    let mut open: Option<&str> = None;
    let mut rest = text.as_str();
    while let Some(i) = rest.find('$') {
        let token = if rest[i..].starts_with("$$") { "$$" } else { "$" };
        open = match open {
            None => Some(token),
            Some(o) if o == token => None,
            other => other,
        };
        rest = &rest[i + token.len()..];
    }
    open.is_some()
}

fn units(text: &str) -> usize {
    editing::utf16_len(text)
}

/// Runs the shortcuts after `typed` went in at `caret` (UTF-16) of a text block.
pub fn apply(document: &mut Value, block: &str, caret: usize, typed: &str) -> Option<Applied> {
    if typed.chars().count() != 1 || !editing::is_text_block(document, block) {
        return None;
    }
    let text = editing::block_text(document, block)?;
    let before = &text[..editing::byte_offset(&text, caret)];
    let closing_math = typed == "$" && inside_math(&before[..before.len() - 1]);
    if inside_math(before) && !closing_math {
        return None;
    }
    // Block rules on a paragraph holding only the shortcut: `---` a divider, ``` a code block.
    let whole = text.as_str() == before;
    let top = editing::top_level(document, block).filter(|t| t == block);
    if whole && top.is_some() && editing::style_of(document, block).as_deref() == Some("p") {
        let (node, caret_block) = match before {
            "---" | "\u{2014}-" => {
                let next = editing::new_id();
                (vec![json!({ "type": "hr", "id": editing::new_id(), "children": [{ "text": "" }] }), json!({ "type": "p", "id": next, "children": [{ "text": "" }] })], Some(next))
            }
            "```" => {
                let line = editing::new_id();
                (vec![json!({ "type": "code_block", "id": editing::new_id(), "children": [{ "type": "code_line", "id": line, "children": [{ "text": "" }] }] })], Some(line))
            }
            _ => (Vec::new(), None),
        };
        if let Some(caret_block) = caret_block {
            let content = document.get_mut("content").and_then(Value::as_array_mut)?;
            let index = content.iter().position(|b| b.get("id").and_then(Value::as_str) == Some(block))?;
            content.splice(index..=index, node);
            return Some(Applied { block: Some(caret_block), caret: 0, mark_off: None });
        }
    }
    // Inline math: a closing `$` makes the formula.
    if typed == "$" && !before.ends_with("$$") {
        let body = &before[..before.len() - 1];
        if let Some(open) = body.rfind('$') {
            let tex = &body[open + 1..];
            let opener_ok = !body[..open].ends_with('$') && !body[..open].ends_with('\\');
            if opener_ok && !tex.trim().is_empty() && !tex.starts_with(' ') && !tex.ends_with(' ') {
                let start = units(&body[..open]);
                editing::replace(document, block, start..caret, "");
                editing::insert_inline(document, block, start, json!({ "type": "inline_equation", "id": editing::new_id(), "texExpression": tex, "children": [{ "text": "" }] }));
                return Some(Applied { block: None, caret: start, mark_off: None });
            }
        }
    }
    // Smart quotes: opening after a space or at the start, closing otherwise.
    if typed == "\"" || typed == "'" {
        let prev = before[..before.len() - 1].chars().last();
        let opening = prev.is_none_or(|c| c.is_whitespace() || "([{\u{201c}\u{2018}".contains(c));
        let quote = match (typed, opening) {
            ("\"", true) => "\u{201c}",
            ("\"", false) => "\u{201d}",
            (_, true) => "\u{2018}",
            _ => "\u{2019}",
        };
        editing::replace(document, block, caret - 1..caret, quote);
        return Some(Applied { block: None, caret, mark_off: None });
    }
    for (from, to) in SUBSTITUTIONS {
        if before.ends_with(from) {
            let start = caret - units(from);
            editing::replace(document, block, start..caret, to);
            // `==` turns into `≡` first; a second one closes a highlight (main's `≡` variant).
            if *to == "≡"
                && let Some(marked) = apply(document, block, start + 1, "≡")
            {
                return Some(marked);
            }
            return Some(Applied { block: None, caret: start + units(to), mark_off: None });
        }
    }
    for (delimiter, mark) in MARKS {
        if !before.ends_with(delimiter) {
            continue;
        }
        let body = &before[..before.len() - delimiter.len()];
        let Some(open) = body.rfind(delimiter) else { continue };
        let inner = &body[open + delimiter.len()..];
        let lead = &body[..open];
        let first = delimiter.chars().next().unwrap_or(' ');
        // The opening delimiter starts a word, the content hugs both delimiters, and a single
        // delimiter is not the half of a double one.
        if inner.is_empty() || inner.starts_with(char::is_whitespace) || inner.ends_with(char::is_whitespace) || inner.contains(first) {
            continue;
        }
        if lead.chars().last().is_some_and(|c| c == first || c.is_alphanumeric()) {
            continue;
        }
        let (start, inner_len, d) = (units(lead), units(inner), units(delimiter));
        editing::replace(document, block, start + d + inner_len..caret, "");
        editing::replace(document, block, start..start + d, "");
        editing::set_mark(document, block, start..start + inner_len, mark, true);
        return Some(Applied { block: None, caret: start + inner_len, mark_off: Some(mark) });
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(text: &str) -> Value {
        json!({"content": [{"type": "p", "id": "p", "children": [{"text": text}]}]})
    }

    fn typed(text: &str) -> (Value, Option<Applied>) {
        let mut d = doc(text);
        let caret = units(text);
        let last = text.chars().last().unwrap().to_string();
        let applied = apply(&mut d, "p", caret, &last);
        (d, applied)
    }

    #[test]
    fn substitutions_and_quotes() {
        let (d, a) = typed("a ->");
        assert_eq!(editing::block_text(&d, "p").as_deref(), Some("a →"));
        assert_eq!(a.unwrap().caret, 3);
        assert_eq!(editing::block_text(&typed("x^2").0, "p").as_deref(), Some("x²"));
        assert_eq!(editing::block_text(&typed("say \"").0, "p").as_deref(), Some("say \u{201c}"));
        assert_eq!(editing::block_text(&typed("it'").0, "p").as_deref(), Some("it\u{2019}"));
        assert_eq!(editing::block_text(&typed("(c)").0, "p").as_deref(), Some("©"));
        assert!(typed("$a ->").1.is_none(), "nothing inside open math");
    }

    #[test]
    fn marks_close_while_typing() {
        let (d, a) = typed("a **bold**");
        let kids = d["content"][0]["children"].as_array().unwrap();
        assert!(kids.iter().any(|k| k["text"] == "bold" && k["bold"] == true), "{kids:?}");
        assert_eq!(editing::block_text(&d, "p").as_deref(), Some("a bold"));
        assert_eq!(a, Some(Applied { block: None, caret: 6, mark_off: Some("bold") }));
        let (d, _) = typed("an *it*");
        assert!(d["content"][0]["children"].as_array().unwrap().iter().any(|k| k["italic"] == true));
        assert!(typed("a * b *").1.is_none());
        assert!(typed("snake_case_name").1.is_none());
        assert!(typed("a `x`").1.is_some());
    }

    #[test]
    fn dashes_and_fences_make_blocks() {
        let (d, a) = typed("---");
        assert_eq!(d["content"][0]["type"], "hr");
        assert_eq!(a.unwrap().block.as_deref(), d["content"][1]["id"].as_str());
        let (d, _) = typed("```");
        assert_eq!(d["content"][0]["type"], "code_block");
    }

    #[test]
    fn dollars_make_inline_math() {
        let (d, a) = typed("so $x^2$");
        assert_eq!(a.unwrap().caret, 3);
        let kids = d["content"][0]["children"].as_array().unwrap();
        assert!(kids.iter().any(|k| k["type"] == "inline_equation" && k["texExpression"] == "x^2"), "{kids:?}");
        let (d, _) = typed("a ≡hi==");
        assert!(d["content"][0]["children"].as_array().unwrap().iter().any(|k| k["text"] == "hi" && k["highlight"] == true));
    }
}

//! Guesses a code block's language when the author did not pick one, so the page
//! can highlight it (the port of `packages/document-core/src/code-language.ts`,
//! signal for signal). A wrong guess only changes colors; `None` when nothing is clear.

use std::sync::LazyLock;

use regex::Regex;

static SIGNALS: LazyLock<Vec<(&'static str, Vec<Regex>)>> = LazyLock::new(|| {
    let r = |p: &str| Regex::new(p).expect("code language signal");
    vec![
        ("json", vec![r(r"^\s*[\[{](?s:.*)[\]}]\s*$"), r(r#"(?m)^\s*"[^"]+"\s*:"#)]),
        ("html", vec![r(r"(?i)^\s*<!doctype html"), r(r"(?i)</(?:div|span|p|body|html|head|a|ul|li)>")]),
        ("xml", vec![r(r"^\s*<\?xml"), r(r"(?m)</[\w:-]+>\s*$")]),
        ("css", vec![r(r"(?m)^[ \t]*[.#]?[\w-][^{}\n;()=]*\{[ \t]*$"), r(r"(?m)^[ \t]*[\w-]+[ \t]*:[^:;\n()][^;\n()]*;[ \t]*$")]),
        ("bash", vec![r(r"^#!.*\b(?:ba)?sh\b"), r(r"(?m)^\s*(?:\$ )?(?:sudo |npm |bun |npx |pip |cd |echo |export |git |brew |apt(?:-get)? |curl |ls |mkdir )")]),
        (
            "python",
            vec![
                r(r"(?m)^[ \t]*def \w+\([^\n]*\)[^\n:]*:[ \t]*$"),
                r(r"(?m)^\s*(?:from [\w.]+ )?import [\w., ]+$"),
                r(r"(?m)^[ \t]*class \w+(?:\([^\n]*\))?:[ \t]*$"),
                r(r"\bprint\("),
                r(r"(?m)^[ \t]*(?:if|elif|for|while) [^\n]+:[ \t]*$"),
                r(r"\bself\.\w+"),
            ],
        ),
        ("typescript", vec![r(r"(?m)^\s*(?:export )?(?:interface|type) \w+"), r(r":\s*(?:string|number|boolean|unknown|void)\b"), r(r"\bas const\b"), r(r"<\w+(?:\[\])?>\(")]),
        (
            "javascript",
            vec![
                r(r"\b(?:const|let|var) \w+\s*="),
                r(r"=>\s*[{(]?"),
                r(r"\bconsole\.log\("),
                r(r"\bfunction\s*\w*\s*\("),
                r(r#"\brequire\(["']"#),
                r(r#"(?m)^\s*import .+ from ["'].+["'];?$"#),
            ],
        ),
        ("rust", vec![r(r"\bfn \w+\s*[(<]"), r(r"\blet mut\b"), r(r"\bimpl\b.*\{"), r(r"\bprintln!\("), r(r"(?m)->[ \t]*\w+[^\n]*\{[ \t]*$")]),
        ("go", vec![r(r"(?m)^package \w+$"), r(r"\bfunc (?:\(\w+ \*?\w+\) )?\w+\("), r(r":="), r(r"\bfmt\.\w+\(")]),
        ("java", vec![r(r"\bpublic (?:static )?(?:class|void|final)\b"), r(r"\bSystem\.out\.print"), r(r"\bprivate \w+ \w+;")]),
        ("c", vec![r(r#"(?m)^#include\s*[<"]"#), r(r"\bint main\s*\("), r(r"\bprintf\(")]),
        ("cpp", vec![r(r"\bstd::"), r(r"(?m)^#include\s*<(?:iostream|vector|string|memory)>"), r(r"\btemplate\s*<")]),
        ("sql", vec![r(r"(?im)^\s*(?:SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE|WITH)\b"), r(r"(?i)\bFROM \w+"), r(r"(?i)\bWHERE\b")]),
        ("yaml", vec![r(r"(?m)^[\w-]+:\s*(?:\S.*)?$"), r(r"(?m)^\s*- [\w-]+:")]),
        ("latex", vec![r(r"\\(?:begin|end)\{\w+\}"), r(r"\\(?:section|documentclass|usepackage|frac)\b")]),
        ("markdown", vec![r(r"(?m)^#{1,6} \S"), r(r"(?m)^\s*[-*] \[[ x]\] "), r(r"\[[^\]]+\]\([^)]+\)")]),
    ]
});

/// Languages whose signals are weak enough that one match alone is not a guess.
const NEEDS_TWO: [&str; 5] = ["yaml", "markdown", "css", "javascript", "sql"];

pub fn detect(code: &str) -> Option<&'static str> {
    let text = match code.char_indices().nth(4000) {
        Some((cut, _)) => &code[..cut],
        None => code,
    };
    if text.trim().is_empty() {
        return None;
    }
    if SIGNALS[0].1[0].is_match(text) && serde_json::from_str::<serde_json::Value>(text).is_ok() {
        return Some("json");
    }
    let mut scores: Vec<(&str, usize)> = Vec::new();
    let mut best: Option<(&'static str, usize)> = None;
    for (language, patterns) in SIGNALS.iter().skip(1) {
        let score = patterns.iter().filter(|p| p.is_match(text)).count();
        scores.push((language, score));
        if score == 0 || (score < 2 && NEEDS_TWO.contains(language)) {
            continue;
        }
        if best.is_none_or(|(_, s)| score > s) {
            best = Some((language, score));
        }
    }
    let score_of = |l: &str| scores.iter().find(|(x, _)| *x == l).map_or(0, |(_, s)| *s);
    // TypeScript is JavaScript with types: one type signal turns a JavaScript guess into TypeScript.
    match best?.0 {
        "javascript" if score_of("typescript") > 0 => Some("typescript"),
        "c" if score_of("cpp") > 0 => Some("cpp"),
        language => Some(language),
    }
}

/// The language to highlight a block with: its own, or a guess when it is unset or "auto".
pub fn effective(lang: Option<&str>, code: &str) -> Option<String> {
    let own = lang.map(|l| l.trim().to_lowercase()).unwrap_or_default();
    if !own.is_empty() && own != "auto" {
        return Some(own);
    }
    detect(code).map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guesses_common_languages() {
        assert_eq!(detect("{\"a\": 1}"), Some("json"));
        assert_eq!(detect("def f(x):\n    return x\n\nprint(f(1))"), Some("python"));
        assert_eq!(detect("fn main() {\n    let mut x = 1;\n    println!(\"{x}\");\n}"), Some("rust"));
        assert_eq!(detect("const x: string = 'a';\nconst f = () => x;"), Some("typescript"));
        assert_eq!(detect("const a = 1;\nconsole.log(a);"), Some("javascript"));
        assert_eq!(detect("#include <stdio.h>\nint main() { printf(\"hi\"); }"), Some("c"));
        assert_eq!(detect("SELECT a FROM t WHERE b = 1"), Some("sql"));
        assert_eq!(detect("$ git status\n$ npm install"), Some("bash"));
        assert_eq!(detect("just some words"), None);
        assert_eq!(effective(Some("Auto"), "package main\nfunc main() {}"), Some("go".into()));
        assert_eq!(effective(Some("ruby"), "x"), Some("ruby".into()));
    }
}

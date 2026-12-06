//! `PUBLISHING_SCHEMA` and the front-matter schema (`packages/document-core/src/{schema,front-matter}.ts`).

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};

use crate::schema::{Issue, S, check, object, strict_object};
use crate::theme::{overrides_issue, theme_issue};

static EMAIL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"^[^\s@<>(){}\\"]+@[^\s@<>(){}\\"]+\.[^\s@<>(){}\\"]+$"#).unwrap());
static ORCID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$").unwrap());

fn trimmed(min: Option<usize>, max: Option<usize>) -> S {
    S::Trimmed { min, max, pattern: None }
}

fn text(max: usize) -> S {
    S::Str { min: None, max: Some(max), pattern: None }
}

pub fn front_matter_schema() -> S {
    let author = strict_object(vec![
        ("name", trimmed(Some(1), Some(200)), false),
        ("affiliations", S::Arr { item: Box::new(S::IntRange { min: Some(0.0), max: Some(99.0) }), min: None, max: Some(20) }, true),
        ("email", S::Trimmed { min: None, max: Some(200), pattern: Some((&EMAIL, "Use an e-mail address such as jane@example.org")) }, true),
        ("orcid", S::Trimmed { min: None, max: None, pattern: Some((&ORCID, "Use an ORCID iD such as 0000-0002-1825-0097")) }, true),
        ("corresponding", S::Bool, true),
    ]);
    strict_object(vec![
        ("title", trimmed(None, Some(500)), true),
        ("subtitle", trimmed(None, Some(500)), true),
        ("authors", S::Arr { item: Box::new(author), min: None, max: Some(100) }, true),
        ("affiliations", S::Arr { item: Box::new(trimmed(Some(1), Some(500))), min: None, max: Some(50) }, true),
        ("abstract", text(20000), true),
        ("keywords", S::Arr { item: Box::new(trimmed(Some(1), Some(100))), min: None, max: Some(40) }, true),
        ("date", trimmed(None, Some(100)), true),
    ])
}

/// `PUBLISHING_SCHEMA` without the theme, style and styleRef fields (those have their own rules).
pub fn publishing_schema() -> S {
    object(vec![
        ("pageNumbers", S::Bool, true),
        ("pageNumberStart", S::Int, true),
        ("pageNumberOffset", S::Int, true),
        ("header", S::Bool, true),
        ("footer", S::Bool, true),
        ("headerText", text(120), true),
        ("headerSection", S::Bool, true),
        ("footerText", text(120), true),
        ("watermark", text(24), true),
        ("coverFullBleed", S::Bool, true),
        ("coverBackground", crate::schema::string(), true),
        ("margin", S::Enum(&["compact", "normal", "wide"]), true),
        ("paperSize", crate::schema::string(), true),
        ("fontSize", S::Num { min: None, exclusive_min: Some(0.0), max: None }, true),
        ("lineSpacing", S::Num { min: None, exclusive_min: Some(0.0), max: None }, true),
        ("justify", S::Bool, true),
        ("headingNumbering", S::Union(vec![S::Enum(&["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]), S::Literal("none")]), true),
        ("equationNumbering", S::Bool, true),
        ("coverPage", S::Record, true),
        ("columns", S::Union(vec![S::LitNum(1.0), S::LitNum(2.0)]), true),
        ("maxPages", S::IntRange { min: Some(1.0), max: Some(999.0) }, true),
        ("chapterBreaks", S::Bool, true),
        ("frontMatter", front_matter_schema(), true),
        ("styleRef", strict_object(vec![("id", trimmed(Some(1), Some(200)), false), ("name", trimmed(Some(1), Some(200)), false), ("revision", text(200), true)]), true),
    ])
}

/// The first reason `publishing` is not valid `PUBLISHING_SCHEMA` data, or `None`.
pub fn publishing_issue(publishing: &Map<String, Value>) -> Option<Issue> {
    let value = Value::Object(publishing.clone());
    if let Some(issue) = check(&publishing_schema(), &value) {
        return Some(issue);
    }
    for (key, issue) in [("theme", publishing.get("theme").and_then(theme_issue)), ("style", publishing.get("style").and_then(overrides_issue))] {
        if let Some(mut issue) = issue {
            issue.path.insert(0, key.into());
            return Some(issue);
        }
    }
    None
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FrontMatterIssue {
    pub code: &'static str,
    pub severity: &'static str,
    pub message: String,
}

fn js_slice(text: &str, max: usize) -> String {
    // JS slices by UTF-16 units; for the ASCII-dominated messages here that is the same as characters.
    let mut out = String::new();
    let mut units = 0;
    for c in text.chars() {
        units += c.len_utf16();
        if units > max {
            break;
        }
        out.push(c);
    }
    out
}

/// Static problems in `publishing.frontMatter`, reported by checks and renders.
pub fn front_matter_issues(value: Option<&Value>) -> Vec<FrontMatterIssue> {
    let Some(value) = value.filter(|v| !v.is_null()) else { return vec![] };
    if let Some(issue) = check(&front_matter_schema(), value) {
        let location = if issue.path.is_empty() { "frontMatter".to_string() } else { issue.path.join(".") };
        return vec![FrontMatterIssue {
            code: "front-matter-invalid",
            severity: "error",
            message: js_slice(&format!("publishing.frontMatter is invalid ({location}: {}); it is not rendered.", issue.message), 400),
        }];
    }
    let mut issues = Vec::new();
    let count = value.get("affiliations").and_then(Value::as_array).map_or(0, Vec::len);
    let mut bad: Vec<(i64, Vec<String>)> = Vec::new();
    for author in value.get("authors").and_then(Value::as_array).into_iter().flatten() {
        let name = author.get("name").and_then(Value::as_str).unwrap_or("").trim().to_string();
        for index in author.get("affiliations").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_i64) {
            if index >= count as i64 {
                match bad.iter_mut().find(|(i, _)| *i == index) {
                    Some((_, names)) => names.push(name.clone()),
                    None => bad.push((index, vec![name.clone()])),
                }
            }
        }
    }
    for (index, names) in bad {
        issues.push(FrontMatterIssue {
            code: "front-matter-affiliation-range",
            severity: "error",
            message: format!("Author {} points at affiliation {index}, but frontMatter.affiliations has {count} entr{} (indexes are zero-based).", names.join(", "), if count == 1 { "y" } else { "ies" }),
        });
    }
    let has_keywords = value.get("keywords").and_then(Value::as_array).is_some_and(|k| !k.is_empty());
    let abstract_blank = value.get("abstract").and_then(Value::as_str).is_none_or(|a| a.trim().is_empty());
    if has_keywords && abstract_blank {
        issues.push(FrontMatterIssue { code: "front-matter-abstract-empty", severity: "info", message: "Front matter lists keywords but has no abstract.".into() });
    }
    issues
}

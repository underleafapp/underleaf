//! Pandoc-style YAML front matter at the very top of a Markdown write sets the
//! title block. Only a small YAML subset is read
//! (scalars, quoted strings, `|` and `>` blocks, lists, lists of maps), and the
//! result is validated like any other write.

use std::sync::LazyLock;

use regex::Regex;
use underleaf_document::publishing::front_matter_schema;
use underleaf_document::schema::{Issue, check};
use serde_json::{Map, Value, json};

use crate::shared::{Json, js_trim};

#[derive(Clone, Debug, PartialEq)]
enum Yaml {
    Str(String),
    List(Vec<Yaml>),
    Map(Vec<(String, Yaml)>),
}

struct Line {
    indent: usize,
    text: String,
}

static OPEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^---[ \t]*\r?\n").unwrap());
static KEY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^([A-Za-z][\w-]*)\s*:(?:\s+(.*))?$").unwrap());
static CLOSE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^(?:---|\.\.\.)[ \t]*\r?$").unwrap());
static FIRST_KEY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*([A-Za-z][\w-]*)\s*:").unwrap());
// A hash inside a quoted title or color is part of the value.
fn without_comment(raw: &str) -> &str {
    let mut quote = None;
    let mut escaped = false;
    let mut space = false;
    for (i, ch) in raw.char_indices() {
        if escaped {
            escaped = false;
        } else if let Some(q) = quote {
            if q == '"' && ch == '\\' { escaped = true; }
            else if q == ch { quote = None; }
        } else if ch == '#' && space {
            return raw[..i].trim_end();
        } else if matches!(ch, '"' | '\'') && (i == 0 || space || raw[..i].ends_with(['[', ','])) {
            quote = Some(ch);
        }
        space = ch.is_whitespace();
    }
    raw
}

const KNOWN: [&str; 49] = [
    "title", "subtitle", "author", "authors", "affiliation", "affiliations", "abstract", "keywords", "date",
    "number-sections", "numbersections", "heading-numbering", "headingnumbering", "cover", "max-pages", "maxpages",
    "theme", "style", "font-size", "fontsize", "margin", "line-spacing", "linespacing", "justify", "columns",
    "paper-size", "papersize", "header", "header-text", "headertext", "header-section", "headersection",
    "footer", "footer-text", "footertext", "equation-numbering", "equationnumbering",
    "chapter-breaks", "chapterbreaks", "page-numbers", "pagenumbers",
    "page-number-start", "pagenumberstart", "page-number-offset", "pagenumberoffset",
    "watermark", "cover-full-bleed", "coverfullbleed", "cover-background",
];

fn is_known(key: &str) -> bool {
    KNOWN.contains(&key) || matches!(key, "pages" | "coverbackground")
}

fn split_inline(text: &str) -> Vec<String> {
    let mut items = vec![];
    let mut current = String::new();
    let mut quote: Option<char> = None;
    for c in text.chars() {
        if let Some(q) = quote {
            current.push(c);
            if c == q {
                quote = None;
            }
            continue;
        }
        if c == '"' || c == '\'' {
            quote = Some(c);
            current.push(c);
            continue;
        }
        if c == ',' {
            items.push(std::mem::take(&mut current));
            continue;
        }
        current.push(c);
    }
    if !js_trim(&current).is_empty() {
        items.push(current);
    }
    items.into_iter().map(|i| js_trim(&i).to_string()).filter(|i| !i.is_empty()).collect()
}

fn scalar(raw: &str) -> Yaml {
    let text = without_comment(js_trim(raw));
    if text.starts_with('[') && text.ends_with(']') && text.len() >= 2 {
        return Yaml::List(split_inline(&text[1..text.len() - 1]).iter().map(|s| scalar(s)).collect());
    }
    let chars: Vec<char> = text.chars().collect();
    if chars.len() >= 2 && ((chars[0] == '"' && text.ends_with('"')) || (chars[0] == '\'' && text.ends_with('\''))) {
        if chars[0] == '"' {
            return Yaml::Str(serde_json::from_str::<String>(text).unwrap_or_else(|_| text[1..text.len() - 1].to_string()));
        }
        return Yaml::Str(text[1..text.len() - 1].replace("''", "'"));
    }
    Yaml::Str(text.to_string())
}

fn is_dash(text: &str) -> bool {
    text.starts_with("- ") || text == "-"
}

/// Parses the block of lines at `indent` starting at `start`; returns the value and the next line.
fn block(lines: &[Line], start: usize, indent: usize) -> Result<(Yaml, usize), String> {
    let Some(first) = lines.get(start) else { return Ok((Yaml::Str(String::new()), start)) };
    if is_dash(&first.text) {
        let mut items = vec![];
        let mut index = start;
        while index < lines.len() {
            if lines[index].text.is_empty() { index += 1; continue; }
            if lines[index].indent != indent || !is_dash(&lines[index].text) { break; }
            let rest = lines[index].text[1..].trim_start().to_string();
            let item_indent = indent + (lines[index].text.chars().count() - rest.chars().count());
            if KEY.is_match(&rest) {
                // "- name: X" starts a map whose other keys are indented to the same column as "name".
                let mut nested = vec![Line { indent: item_indent, text: rest }];
                let mut next = index + 1;
                while next < lines.len() && lines[next].indent >= item_indent {
                    nested.push(Line { indent: lines[next].indent, text: lines[next].text.clone() });
                    next += 1;
                }
                items.push(block(&nested, 0, item_indent)?.0);
                index = next;
            } else {
                items.push(scalar(&rest));
                index += 1;
            }
        }
        return Ok((Yaml::List(items), index));
    }
    let mut map: Vec<(String, Yaml)> = vec![];
    let mut index = start;
    while index < lines.len() {
        if lines[index].text.is_empty() { index += 1; continue; }
        if lines[index].indent != indent { break; }
        let Some(caps) = KEY.captures(&lines[index].text) else {
            return Err(format!("cannot read \"{}\"", lines[index].text.chars().take(60).collect::<String>()));
        };
        let key = caps[1].to_lowercase();
        let value = caps.get(2).map_or("", |m| without_comment(js_trim(m.as_str()))).to_string();
        index += 1;
        let entry = if matches!(value.as_str(), "|" | ">" | "|-" | ">-") {
            let mut body: Vec<&Line> = vec![];
            while index < lines.len() && (lines[index].indent > indent || lines[index].text.is_empty()) {
                body.push(&lines[index]);
                index += 1;
            }
            let base = body.iter().filter(|l| !l.text.is_empty()).map(|l| l.indent).min().unwrap_or(0);
            let rows: Vec<String> = body.iter().map(|l| if l.text.is_empty() { String::new() } else { format!("{}{}", " ".repeat(l.indent - base), l.text) }).collect();
            let joined = js_trim(&rows.join("\n")).to_string();
            Yaml::Str(if value.starts_with('|') {
                joined
            } else {
                // Folded: single newlines become spaces, blank lines stay.
                let chars: Vec<char> = joined.chars().collect();
                let mut folded = String::new();
                for (i, c) in chars.iter().enumerate() {
                    let single = *c == '\n' && i > 0 && chars[i - 1] != '\n' && chars.get(i + 1).is_some_and(|n| *n != '\n');
                    folded.push(if single { ' ' } else { *c });
                }
                folded
            })
        } else if value.is_empty() {
            while index < lines.len() && lines[index].text.is_empty() { index += 1; }
            if index < lines.len() && lines[index].indent > indent {
                let (nested, next) = block(lines, index, lines[index].indent)?;
                index = next;
                nested
            } else if index < lines.len() && lines[index].indent == indent && lines[index].text.starts_with('-') {
                let (nested, next) = block(lines, index, indent)?;
                index = next;
                nested
            } else {
                Yaml::Str(String::new())
            }
        } else if key == "style" && value.starts_with('{') && value.ends_with('}') {
            let mut entries = Vec::new();
            for item in split_inline(&value[1..value.len() - 1]) {
                let Some((token, raw)) = item.split_once(':') else { return Err(format!("expected style token: value in {item}")) };
                entries.push((token.trim().trim_matches(['"', '\'']).to_lowercase(), scalar(raw)));
            }
            Yaml::Map(entries)
        } else {
            scalar(&value)
        };
        match map.iter_mut().find(|(k, _)| *k == key) {
            Some(slot) => slot.1 = entry,
            None => map.push((key, entry)),
        }
    }
    Ok((Yaml::Map(map), index))
}

fn get<'a>(map: &'a [(String, Yaml)], key: &str) -> Option<&'a Yaml> {
    map.iter().find(|(k, _)| k == key).map(|(_, v)| v)
}

fn text(value: Option<&Yaml>) -> Option<String> {
    match value {
        Some(Yaml::Str(s)) if !js_trim(s).is_empty() => Some(js_trim(s).to_string()),
        _ => None,
    }
}

fn list(value: Option<&Yaml>) -> Vec<Yaml> {
    match value {
        Some(Yaml::List(items)) => items.clone(),
        None => vec![],
        Some(Yaml::Str(s)) if s.is_empty() => vec![],
        Some(Yaml::Str(s)) => split_inline(s).into_iter().map(Yaml::Str).collect(),
        Some(other) => vec![other.clone()],
    }
}

fn entry_name(value: &Yaml) -> String {
    match value {
        Yaml::Str(s) => js_trim(s).to_string(),
        Yaml::Map(m) => text(get(m, "name")).unwrap_or_default(),
        Yaml::List(_) => String::new(),
    }
}

fn to_front_matter(yaml: &[(String, Yaml)]) -> Json {
    let mut affiliations: Vec<String> = list(get(yaml, "affiliations").or_else(|| get(yaml, "affiliation")))
        .iter()
        .map(entry_name)
        .filter(|s| !s.is_empty())
        .collect();
    // An author's `affiliation: 2` is the second of the listed affiliations, as in pandoc.
    let listed = affiliations.len();
    let mut authors: Vec<Value> = vec![];
    for item in list(get(yaml, "authors").or_else(|| get(yaml, "author"))) {
        match &item {
            Yaml::Str(s) => authors.push(json!({ "name": js_trim(s) })),
            Yaml::List(_) => authors.push(json!({ "name": "" })),
            Yaml::Map(m) => {
                let marks: Vec<String> = list(get(m, "affiliations").or_else(|| get(m, "affiliation"))).iter().map(entry_name).filter(|s| !s.is_empty()).collect();
                let mut author = Json::new();
                author.insert("name".into(), text(get(m, "name")).unwrap_or_default().into());
                if !marks.is_empty() {
                    let indexes: Vec<Value> = marks
                        .iter()
                        .map(|name| {
                            if let Ok(number) = name.parse::<usize>()
                                && name.chars().all(|c| c.is_ascii_digit())
                                && (1..=listed).contains(&number)
                            {
                                return (number - 1).into();
                            }
                            let at = affiliations.iter().position(|a| a == name).unwrap_or_else(|| {
                                affiliations.push(name.clone());
                                affiliations.len() - 1
                            });
                            at.into()
                        })
                        .collect();
                    author.insert("affiliations".into(), Value::Array(indexes));
                }
                if let Some(email) = text(get(m, "email")) {
                    author.insert("email".into(), email.into());
                }
                if let Some(orcid) = text(get(m, "orcid")) {
                    author.insert("orcid".into(), orcid.into());
                }
                if matches!(text(get(m, "corresponding")).as_deref(), Some("true" | "yes")) {
                    author.insert("corresponding".into(), true.into());
                }
                authors.push(Value::Object(author));
            }
        }
    }
    let keywords: Vec<Value> = list(get(yaml, "keywords")).iter().filter_map(|k| if let Yaml::Str(s) = k { Some(js_trim(s).to_string()) } else { None }).filter(|s| !s.is_empty()).map(Value::from).collect();
    let mut out = Json::new();
    for key in ["title", "subtitle"] {
        if let Some(v) = text(get(yaml, key)) {
            out.insert(key.into(), v.into());
        }
    }
    if !authors.is_empty() {
        out.insert("authors".into(), Value::Array(authors));
    }
    if !affiliations.is_empty() {
        out.insert("affiliations".into(), Value::Array(affiliations.into_iter().map(Value::from).collect()));
    }
    if let Some(v) = text(get(yaml, "abstract")) {
        out.insert("abstract".into(), v.into());
    }
    if !keywords.is_empty() {
        out.insert("keywords".into(), Value::Array(keywords));
    }
    if let Some(v) = text(get(yaml, "date")) {
        out.insert("date".into(), v.into());
    }
    out
}

fn is_true(value: &str) -> bool {
    matches!(value.to_lowercase().as_str(), "true" | "yes" | "on")
}

/// `cover:` in the front matter: the cover page to merge into `publishing.coverPage`.
fn to_cover(value: &Yaml) -> Result<Json, String> {
    let mut cover = Json::new();
    match value {
        Yaml::Str(s) => {
            let flag = js_trim(s).to_lowercase();
            if is_true(&flag) {
                cover.insert("enabled".into(), true.into());
            } else if matches!(flag.as_str(), "false" | "no" | "off") {
                cover.insert("enabled".into(), false.into());
            } else {
                return Err(format!("cover takes true, false or a map of cover fields, not \"{}\"", s.chars().take(40).collect::<String>()));
            }
            return Ok(cover);
        }
        Yaml::List(_) => return Err("cover takes true, false or a map of cover fields, not a list".into()),
        Yaml::Map(items) => {
            cover.insert("enabled".into(), true.into());
            let mut unknown: Vec<&str> = vec![];
            for (key, item) in items {
                if key == "enabled" {
                    let on = match item {
                        Yaml::Str(s) => !matches!(s.to_lowercase().as_str(), "false" | "no" | "off"),
                        _ => true,
                    };
                    cover.insert("enabled".into(), on.into());
                    continue;
                }
                if key == "lines" {
                    let lines: Vec<Value> = list(Some(item))
                        .iter()
                        .map(|line| match line {
                            Yaml::Str(s) => match s.find(':').filter(|i| *i > 0) {
                                Some(at) => json!({ "label": js_trim(&s[..at]), "value": js_trim(&s[at + 1..]) }),
                                None => json!({ "label": "", "value": js_trim(s) }),
                            },
                            Yaml::List(_) => json!({ "label": "", "value": "" }),
                            Yaml::Map(m) => json!({ "label": text(get(m, "label")).unwrap_or_default(), "value": text(get(m, "value")).unwrap_or_default() }),
                        })
                        .filter(|l| l["label"] != "" || l["value"] != "")
                        .collect();
                    cover.insert("lines".into(), Value::Array(lines));
                    continue;
                }
                let field = match key.as_str() {
                    "title" => "title",
                    "author" => "author",
                    "subject" | "subtitle" => "subject",
                    "date" => "date",
                    "college" | "organization" | "organisation" | "institution" | "institute" | "company" => "college",
                    "registration-number" | "registrationnumber" => "registrationNumber",
                    "variant" => "variant",
                    _ => {
                        unknown.push(key);
                        continue;
                    }
                };
                if let Some(v) = text(Some(item)) {
                    if field == "variant" && !["centered", "minimal", "academic"].contains(&v.as_str()) {
                        return Err(format!("cover variant is centered, minimal or academic, not \"{}\"", v.chars().take(40).collect::<String>()));
                    }
                    cover.insert(field.into(), v.into());
                }
            }
            if !unknown.is_empty() {
                return Err(format!("cover has unknown field{} {} (it takes title, author, subject, date, organization, registration-number, variant: centered|minimal|academic, and lines)", if unknown.len() == 1 { "" } else { "s" }, unknown.join(", ")));
            }
        }
    }
    Ok(cover)
}

fn parse_bool_field(key: &str, value: &Yaml) -> Result<bool, String> {
    match value {
        Yaml::Str(s) => {
            let lower = js_trim(s).to_lowercase();
            if is_true(&lower) {
                Ok(true)
            } else if matches!(lower.as_str(), "false" | "no" | "off") {
                Ok(false)
            } else {
                Err(format!("{key} takes true or false, not \"{}\"", s.chars().take(40).collect::<String>()))
            }
        }
        _ => Err(format!("{key} takes true or false")),
    }
}

fn parse_num_field(key: &str, value: &Yaml) -> Result<f64, String> {
    match value {
        Yaml::Str(s) => js_trim(s).parse::<f64>().ok().filter(|n| n.is_finite()).ok_or_else(|| format!("{key} takes a number, not \"{}\"", s.chars().take(40).collect::<String>())),
        _ => Err(format!("{key} takes a number")),
    }
}

fn parse_int_field(key: &str, value: &Yaml) -> Result<i64, String> {
    match value {
        Yaml::Str(s) => js_trim(s).parse::<i64>().map_err(|_| format!("{key} takes a whole number, not \"{}\"", s.chars().take(40).collect::<String>())),
        _ => Err(format!("{key} takes a whole number")),
    }
}

fn style_token_key(key: &str) -> &str {
    match key {
        "body-font" | "bodyfont" => "bodyFont",
        "heading-font" | "headingfont" => "headingFont",
        "mono-font" | "monofont" => "monoFont",
        "type-scale" | "typescale" => "typeScale",
        "heading-weight" | "headingweight" => "headingWeight",
        "heading-color" | "headingcolor" => "headingColor",
        "heading-style" | "headingstyle" => "headingStyle",
        "table-style" | "tablestyle" => "tableStyle",
        "paragraph-style" | "paragraphstyle" => "paragraphStyle",
        "heading-case" | "headingcase" => "headingCase",
        other => other,
    }
}

fn to_publishing(yaml: &[(String, Yaml)]) -> Result<Json, String> {
    let mut out = Json::new();
    for (key, value) in yaml {
        match key.as_str() {
            "theme" => {
                if let Some(v) = text(Some(value)) {
                    out.insert("theme".into(), v.into());
                }
            }
            "style" => match value {
                Yaml::Map(items) => {
                    let mut style = Json::new();
                    for (sk, sv) in items {
                        let v = text(Some(sv)).ok_or_else(|| format!("style.{sk} needs a single value"))?;
                        style.insert(style_token_key(sk).into(), v.into());
                    }
                    if !style.is_empty() {
                        out.insert("style".into(), Value::Object(style));
                    }
                }
                _ => return Err("style takes a map of style tokens (surface, accent, bodyFont, headingFont, spacing, tableStyle, …)".into()),
            },
            "heading-numbering" | "headingnumbering" => {
                if let Some(v) = text(Some(value)) {
                    let lower = v.to_lowercase();
                    if matches!(lower.as_str(), "false" | "no" | "off" | "none" | "null" | "~") {
                        out.insert("headingNumbering".into(), Value::Null);
                    } else if is_true(&lower) {
                        out.insert("headingNumbering".into(), "1".into());
                    } else {
                        out.insert("headingNumbering".into(), v.into());
                    }
                }
            }
            "font-size" | "fontsize" => {
                out.insert("fontSize".into(), json!(parse_num_field(key, value)?));
            }
            "line-spacing" | "linespacing" => {
                out.insert("lineSpacing".into(), json!(parse_num_field(key, value)?));
            }
            "margin" => {
                if let Some(v) = text(Some(value)) {
                    out.insert("margin".into(), v.into());
                }
            }
            "paper-size" | "papersize" => {
                if let Some(v) = text(Some(value)) {
                    let normalized = underleaf_document::design_policy::paper_size(&v).map(str::to_string).unwrap_or(v);
                    out.insert("paperSize".into(), normalized.into());
                }
            }
            "justify" => {
                out.insert("justify".into(), parse_bool_field(key, value)?.into());
            }
            "columns" => {
                let n = parse_int_field(key, value)?;
                if n != 1 && n != 2 {
                    return Err(format!("columns takes 1 or 2, not {n}"));
                }
                out.insert("columns".into(), json!(n));
            }
            "header" => {
                out.insert("header".into(), parse_bool_field(key, value)?.into());
            }
            "header-text" | "headertext" => {
                if let Some(v) = text(Some(value)) {
                    out.insert("headerText".into(), v.into());
                }
            }
            "header-section" | "headersection" => {
                out.insert("headerSection".into(), parse_bool_field(key, value)?.into());
            }
            "footer" => {
                out.insert("footer".into(), parse_bool_field(key, value)?.into());
            }
            "footer-text" | "footertext" => {
                if let Some(v) = text(Some(value)) {
                    out.insert("footerText".into(), v.into());
                }
            }
            "equation-numbering" | "equationnumbering" => {
                out.insert("equationNumbering".into(), parse_bool_field(key, value)?.into());
            }
            "chapter-breaks" | "chapterbreaks" => {
                out.insert("chapterBreaks".into(), parse_bool_field(key, value)?.into());
            }
            "page-numbers" | "pagenumbers" => {
                out.insert("pageNumbers".into(), parse_bool_field(key, value)?.into());
            }
            "page-number-start" | "pagenumberstart" => {
                out.insert("pageNumberStart".into(), json!(parse_int_field(key, value)?));
            }
            "page-number-offset" | "pagenumberoffset" => {
                out.insert("pageNumberOffset".into(), json!(parse_int_field(key, value)?));
            }
            "watermark" => {
                if let Some(v) = text(Some(value)) {
                    out.insert("watermark".into(), v.into());
                }
            }
            "cover-full-bleed" | "coverfullbleed" => {
                out.insert("coverFullBleed".into(), parse_bool_field(key, value)?.into());
            }
            "cover-background" | "coverbackground" => {
                if let Some(v) = text(Some(value)) {
                    out.insert("coverBackground".into(), v.into());
                }
            }
            _ => {}
        }
    }
    if !out.is_empty() {
        let mut check_map = out.clone();
        check_map.remove("theme");
        check_map.remove("style");
        if check_map.get("headingNumbering") == Some(&Value::Null) {
            check_map.remove("headingNumbering");
        }
        if let Some(issue) = underleaf_document::publishing::publishing_issue(&check_map) {
            return Err(format!("{}: {}", issue.path.join("."), issue.message));
        }
        let issues = underleaf_document::theme::style_issues(out.get("theme"), out.get("style"));
        if !issues.is_empty() {
            return Err(issues.iter().map(|i| i.message.as_str()).collect::<Vec<_>>().join(" "));
        }
    }
    Ok(out)
}

#[derive(Debug, PartialEq)]
pub enum Split {
    None,
    Ok {
        front_matter: Json,
        rest: String,
        ignored: Vec<String>,
        number_sections: Option<bool>,
        cover: Option<Json>,
        max_pages: Option<Option<u32>>,
        publishing: Json,
    },
    Invalid { message: String, rest: String },
}

static VALUE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*(?:-\s+)?(?:[A-Za-z][\w-]*\s*:\s*)?(.*)$").unwrap());

/// A value that opens a quote, list or map it never closes on its line, named by its line.
fn unclosed_value(yaml_text: &str) -> Option<String> {
    for (index, line) in yaml_text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).enumerate() {
        let value = VALUE.captures(line).map(|c| c[1].to_string()).unwrap_or_default();
        let value = without_comment(&value).trim();
        let Some(first) = value.chars().next() else { continue };
        let closer = match first {
            '"' => '"',
            '\'' => '\'',
            '[' => ']',
            '{' => '}',
            _ => continue,
        };
        if value.chars().count() < 2 || !value.ends_with(closer) {
            return Some(format!("line {}: {} opens {first} without closing it", index + 2, value.chars().take(40).collect::<String>()));
        }
    }
    None
}

/// Splits leading `---` YAML front matter off a Markdown write.
pub fn split_front_matter(markdown: &str) -> Split {
    let source = markdown.strip_prefix('\u{feff}').unwrap_or(markdown);
    let Some(open) = OPEN.find(source) else { return Split::None };
    let body = &source[open.end()..];
    let Some(end) = CLOSE.find(body) else {
        // An opening --- whose first line is a known key, never closed: the rest of the document would be read as YAML.
        if FIRST_KEY.captures(body).is_some_and(|key| is_known(&key[1].to_lowercase())) && !body.starts_with(char::is_whitespace) {
            return Split::Invalid { message: "The front matter opened with --- on the first line is never closed: add a line of --- after its last field. It was not applied.".into(), rest: body.to_string() };
        }
        return Split::None;
    };
    let yaml_text = &body[..end.start()];
    // A thematic break followed by prose is not front matter: it needs a known key on a line of its own
    // (not always the first: a broken first line is then reported rather than printed).
    let known_key = yaml_text.split('\n').any(|line| !line.starts_with(char::is_whitespace) && FIRST_KEY.captures(line).is_some_and(|key| is_known(&key[1].to_lowercase())));
    if !known_key {
        return Split::None;
    }
    let after = &body[end.end()..];
    let rest = after.strip_prefix("\r\n").or_else(|| after.strip_prefix('\n')).unwrap_or(after).to_string();
    let mut lines: Vec<Line> = yaml_text
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l))
        .filter(|l| !l.trim_start().starts_with('#'))
        .map(|l| Line { indent: l.chars().count() - l.trim_start().chars().count(), text: js_trim(l).to_string() })
        .collect();
    while lines.last().is_some_and(|l| l.text.is_empty()) {
        lines.pop();
    }
    while lines.first().is_some_and(|l| l.text.is_empty()) {
        lines.remove(0);
    }
    let invalid = |message: String| Split::Invalid { message, rest: rest.clone() };
    if let Some(unclosed) = unclosed_value(yaml_text) {
        return invalid(format!("The front matter could not be read ({unclosed}); it was not applied."));
    }
    let indent = lines.first().map_or(0, |l| l.indent);
    let yaml = match block(&lines, 0, indent) {
        Ok((Yaml::Map(m), end)) if end == lines.len() => m,
        Ok((Yaml::Map(_), index)) => return invalid(format!("Check the indentation near \"{}\"; front matter was not applied.", lines[index].text.chars().take(60).collect::<String>())),
        Ok(_) => return invalid("The front matter must be key: value lines.".into()),
        Err(e) => return invalid(format!("The front matter could not be read ({e}); it was not applied.")),
    };
    let front = to_front_matter(&yaml);
    if let Some(Issue { path, message, .. }) = check(&front_matter_schema(), &Value::Object(front.clone())) {
        let path = path.join(".");
        return invalid(format!("The front matter is invalid ({path}: {message}); it was not applied."));
    }
    let numbering = get(&yaml, "number-sections").or_else(|| get(&yaml, "numbersections"));
    let cover = match get(&yaml, "cover").map(to_cover) {
        Some(Err(message)) => return invalid(format!("The front matter is invalid ({message}); it was not applied.")),
        Some(Ok(c)) => Some(c),
        None => None,
    };
    let pages_value = get(&yaml, "max-pages").or_else(|| get(&yaml, "maxpages")).or_else(|| get(&yaml, "pages"));
    let max_pages = match pages_value {
        None => None,
        Some(Yaml::Str(s)) => {
            let t = js_trim(s);
            if t.len() <= 3 && !t.is_empty() && t.chars().all(|c| c.is_ascii_digit()) && t.parse::<u32>().is_ok_and(|n| n >= 1) {
                Some(Some(t.parse().unwrap()))
            } else if ["", "none", "null", "false", "~"].contains(&t.to_lowercase().as_str()) {
                Some(None)
            } else {
                return invalid(format!("The front matter is invalid (max-pages takes a whole number of pages, such as 1, not \"{}\"); it was not applied.", t.chars().take(20).collect::<String>()));
            }
        }
        Some(_) => return invalid("The front matter is invalid (max-pages takes a whole number of pages, such as 1, not \"[object Object]\"); it was not applied.".into()),
    };
    let publishing = match to_publishing(&yaml) {
        Ok(p) => p,
        Err(message) => return invalid(format!("The front matter is invalid ({message}); it was not applied.")),
    };
    let ignored = yaml.iter().map(|(k, _)| k.clone()).filter(|k| !is_known(k)).collect();
    let number_sections = match numbering.map(|v| parse_bool_field("number-sections", v)) {
        Some(Err(message)) => return invalid(format!("The front matter is invalid ({message}); it was not applied.")),
        Some(Ok(v)) => Some(v),
        None => None,
    };
    Split::Ok { front_matter: front, rest, ignored, number_sections, cover, max_pages, publishing }
}

// --- Writing front matter back as YAML (`frontMatterYaml`) ------------------------------------

static PLAIN_SCALAR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"^[^\s"'\[\]{}#&*!|>%@`?:,-][^\n]*$"#).unwrap());
static YAML_WORDS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^(?:true|false|yes|no|on|off|null|~|[-+]?\d[\d._]*(?:e[-+]?\d+)?)$").unwrap());
static PLAIN_REJECT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?:\s#|:$|\s$)|:\s").unwrap());

fn quoted_json(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_default()
}

/// Plain when that reads back as the same string, JSON-quoted otherwise; `in_list` also quotes commas.
pub fn plain_or_quoted(value: &str, in_list: bool) -> String {
    let plain = PLAIN_SCALAR.is_match(value) && !PLAIN_REJECT.is_match(value) && !YAML_WORDS.is_match(value) && !(in_list && value.contains(','));
    if plain { value.to_string() } else { quoted_json(value) }
}

const COVER_YAML_FIELDS: [(&str, &str); 7] = [("title", "title"), ("subject", "subject"), ("author", "author"), ("date", "date"), ("college", "organization"), ("registrationNumber", "registration-number"), ("variant", "variant")];

/// Cover-page fields the compact read's `cover:` YAML already shows; the rest stay in its JSON header.
pub fn cover_field_in_yaml(key: &str) -> bool {
    key == "enabled" || key == "lines" || COVER_YAML_FIELDS.iter().any(|(k, _)| *k == key)
}

/// Parses untrusted front matter (trimming strings as the schema does); `None` when absent or malformed.
pub fn parse_front_matter(value: Option<&Value>) -> Option<Map<String, Value>> {
    let value = value.filter(|v| !v.is_null())?;
    if underleaf_document::schema::check(&underleaf_document::publishing::front_matter_schema(), value).is_some() {
        return None;
    }
    let trim = |v: &Value| v.as_str().map(|s| Value::String(js_trim(s).to_string())).unwrap_or_else(|| v.clone());
    let mut out = Map::new();
    for (key, entry) in value.as_object()? {
        let normalized = match key.as_str() {
            "title" | "subtitle" | "date" => trim(entry),
            "affiliations" | "keywords" => Value::Array(entry.as_array()?.iter().map(trim).collect()),
            "authors" => Value::Array(
                entry
                    .as_array()?
                    .iter()
                    .map(|author| {
                        let mut a = Map::new();
                        for (k, v) in author.as_object().into_iter().flatten() {
                            a.insert(k.clone(), if matches!(k.as_str(), "name" | "email" | "orcid") { trim(v) } else { v.clone() });
                        }
                        Value::Object(a)
                    })
                    .collect(),
            ),
            _ => entry.clone(),
        };
        out.insert(key.clone(), normalized);
    }
    Some(out)
}

/// The `publishing` settings the front matter spells out.
pub const YAML_SETTINGS: [&str; 4] = ["frontMatter", "headingNumbering", "coverPage", "maxPages"];

/// The YAML front matter a read shows for a document's `publishing`.
pub fn publishing_yaml(publishing: &Map<String, Value>, quoted: bool) -> String {
    let numbering = publishing.get("headingNumbering").and_then(Value::as_str).filter(|s| !s.is_empty() && *s != "none");
    let front = parse_front_matter(publishing.get("frontMatter"));
    let yaml = front_matter_yaml(front.as_ref(), None, publishing.get("coverPage"), publishing.get("maxPages"), quoted);
    let Some(numbering) = numbering else { return yaml };
    let line = if numbering == "1" { "number-sections: true".into() } else { format!("heading-numbering: {}", quoted_json(numbering)) };
    format!("{}\n{line}\n---", yaml.strip_suffix("\n---").unwrap_or("---"))
}

/// The title block as the YAML front matter agents write, so a compact read shows it in the form a write accepts.
pub fn front_matter_yaml(front_matter: Option<&Map<String, Value>>, number_sections: Option<bool>, cover_page: Option<&Value>, max_pages: Option<&Value>, quoted: bool) -> String {
    let mut lines: Vec<String> = vec![];
    let quote = |value: &str| if quoted { quoted_json(value) } else { plain_or_quoted(value, false) };
    let scalar = |value: &str, in_list: bool| if quoted { quoted_json(value) } else { plain_or_quoted(value, in_list) };
    let text = |map: &Map<String, Value>, key: &str| map.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()).map(String::from);
    if let Some(front) = front_matter {
        if let Some(title) = text(front, "title") {
            lines.push(format!("title: {}", quote(&title)));
        }
        if let Some(subtitle) = text(front, "subtitle") {
            lines.push(format!("subtitle: {}", quote(&subtitle)));
        }
        if let Some(authors) = front.get("authors").and_then(Value::as_array).filter(|a| !a.is_empty()) {
            lines.push("author:".into());
            let affiliations = front.get("affiliations").and_then(Value::as_array);
            for author in authors.iter().filter_map(Value::as_object) {
                lines.push(format!("  - name: {}", quote(author.get("name").and_then(Value::as_str).unwrap_or_default())));
                let names: Vec<String> = author
                    .get("affiliations")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(|index| index.as_u64().and_then(|i| affiliations?.get(i as usize)?.as_str().filter(|s| !s.is_empty()).map(String::from)))
                    .collect();
                match names.len() {
                    0 => {}
                    1 => lines.push(format!("    affiliation: {}", scalar(&names[0], true))),
                    _ => lines.push(format!("    affiliations: [{}]", names.iter().map(|n| scalar(n, true)).collect::<Vec<_>>().join(", "))),
                }
                if let Some(email) = text(author, "email") {
                    lines.push(format!("    email: {}", quote(&email)));
                }
                if let Some(orcid) = text(author, "orcid") {
                    lines.push(format!("    orcid: {}", quote(&orcid)));
                }
                if author.get("corresponding").and_then(Value::as_bool) == Some(true) {
                    lines.push("    corresponding: true".into());
                }
            }
        }
        if let Some(date) = text(front, "date") {
            lines.push(format!("date: {}", quote(&date)));
        }
        if let Some(abstract_) = text(front, "abstract") {
            lines.push(format!("abstract: {}", quote(&abstract_)));
        }
        if let Some(keywords) = front.get("keywords").and_then(Value::as_array).filter(|k| !k.is_empty()) {
            lines.push(format!("keywords: [{}]", keywords.iter().filter_map(Value::as_str).map(|k| scalar(k, true)).collect::<Vec<_>>().join(", ")));
        }
    }
    if let (Some(numbered), false) = (number_sections, lines.is_empty()) {
        lines.push(format!("number-sections: {numbered}"));
    }
    if let Some(pages) = max_pages.and_then(Value::as_f64) {
        lines.push(format!("max-pages: {}", crate::shared::js_number(pages)));
    }
    if let Some(cover) = cover_page.and_then(Value::as_object).filter(|c| c.get("enabled") != Some(&Value::Bool(false))) {
        let mut fields: Vec<String> = COVER_YAML_FIELDS
            .iter()
            .filter_map(|(key, name)| cover.get(*key).and_then(Value::as_str).filter(|s| !s.trim().is_empty()).map(|s| format!("  {name}: {}", quote(s))))
            .collect();
        let cover_lines: Vec<(&str, &str)> = cover
            .get("lines")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|line| Some((line.get("label")?.as_str()?, line.get("value")?.as_str()?)))
            .collect();
        if !cover_lines.is_empty() {
            fields.push("  lines:".into());
            fields.extend(cover_lines.iter().map(|(label, value)| format!("    - {}", quoted_json(&if label.is_empty() { value.to_string() } else { format!("{label}: {value}") }))));
        }
        lines.push(if fields.is_empty() { "cover: true".into() } else { "cover:".into() });
        lines.extend(fields);
    }
    if lines.is_empty() { String::new() } else { format!("---\n{}\n---", lines.join("\n")) }
}

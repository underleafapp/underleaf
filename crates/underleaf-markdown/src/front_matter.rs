//! Pandoc-style YAML front matter at the very top of a Markdown write sets the
//! title block (`underleaf-md-front-matter.ts`). Only a small YAML subset is read
//! (scalars, quoted strings, `|` and `>` blocks, lists, lists of maps), and the
//! result is validated like any other write.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::shared::{Json, js_trim, utf16_len};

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
static TRAILING_COMMENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+#.*$").unwrap());
static ORCID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$").unwrap());
static EMAIL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"^[^\s@<>(){}\\"]+@[^\s@<>(){}\\"]+\.[^\s@<>(){}\\"]+$"#).unwrap());

const KNOWN: [&str; 14] = ["title", "subtitle", "author", "authors", "affiliation", "affiliations", "abstract", "keywords", "date", "number-sections", "numbersections", "cover", "max-pages", "maxpages"];

fn is_known(key: &str) -> bool {
    KNOWN.contains(&key) || key == "pages"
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
    let text = js_trim(raw);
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
    Yaml::Str(TRAILING_COMMENT.replace(text, "").into_owned())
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
        while index < lines.len() && lines[index].indent == indent && is_dash(&lines[index].text) {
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
    while index < lines.len() && lines[index].indent == indent {
        let Some(caps) = KEY.captures(&lines[index].text) else {
            return Err(format!("cannot read \"{}\"", lines[index].text.chars().take(60).collect::<String>()));
        };
        let key = caps[1].to_lowercase();
        let value = caps.get(2).map_or("", |m| js_trim(m.as_str())).to_string();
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
            if value.starts_with('|') {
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
            }
            .into()
        } else if value.is_empty() {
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

impl From<String> for Yaml {
    fn from(s: String) -> Self {
        Yaml::Str(s)
    }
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
        .map(|item| match item {
            Yaml::Str(s) => s.clone(),
            Yaml::Map(m) => text(get(m, "name")).unwrap_or_default(),
            Yaml::List(_) => String::new(),
        })
        .filter(|s| !s.is_empty())
        .collect();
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

/// Zod-style first issue of the front-matter schema: `(path, message)`.
fn validate(front: &Json) -> Option<(String, String)> {
    let too_big = |n: usize| format!("Too big: expected string to have <={n} characters");
    let check = |path: &str, value: Option<&Value>, max: usize| -> Option<(String, String)> {
        let s = value?.as_str()?;
        (utf16_len(js_trim(s)) > max).then(|| (path.to_string(), too_big(max)))
    };
    for (key, max) in [("title", 500), ("subtitle", 500), ("date", 100)] {
        if let Some(issue) = check(key, front.get(key), max) {
            return Some(issue);
        }
    }
    if let Some(Value::Array(authors)) = front.get("authors") {
        if authors.len() > 100 {
            return Some(("authors".into(), "Too big: expected array to have <=100 items".into()));
        }
        for (i, author) in authors.iter().enumerate() {
            let a = author.as_object()?;
            let name = a.get("name").and_then(Value::as_str).unwrap_or("");
            if name.is_empty() {
                return Some((format!("authors.{i}.name"), "Too small: expected string to have >=1 characters".into()));
            }
            if utf16_len(name) > 200 {
                return Some((format!("authors.{i}.name"), too_big(200)));
            }
            if let Some(email) = a.get("email").and_then(Value::as_str) {
                if utf16_len(email) > 200 {
                    return Some((format!("authors.{i}.email"), too_big(200)));
                }
                if !EMAIL.is_match(email) {
                    return Some((format!("authors.{i}.email"), "Use an e-mail address such as jane@example.org".into()));
                }
            }
            if let Some(orcid) = a.get("orcid").and_then(Value::as_str) {
                if !ORCID.is_match(orcid) {
                    return Some((format!("authors.{i}.orcid"), "Use an ORCID iD such as 0000-0002-1825-0097".into()));
                }
            }
            if let Some(Value::Array(marks)) = a.get("affiliations") {
                if marks.len() > 20 || marks.iter().any(|m| m.as_u64().is_none_or(|n| n > 99)) {
                    return Some((format!("authors.{i}.affiliations"), "Too big: expected number to be <=99".into()));
                }
            }
        }
    }
    if let Some(Value::Array(affiliations)) = front.get("affiliations") {
        if affiliations.len() > 50 {
            return Some(("affiliations".into(), "Too big: expected array to have <=50 items".into()));
        }
        for (i, a) in affiliations.iter().enumerate() {
            if a.as_str().is_some_and(|s| utf16_len(js_trim(s)) > 500) {
                return Some((format!("affiliations.{i}"), too_big(500)));
            }
        }
    }
    if front.get("abstract").and_then(Value::as_str).is_some_and(|s| utf16_len(s) > 20000) {
        return Some(("abstract".into(), too_big(20000)));
    }
    if let Some(Value::Array(keywords)) = front.get("keywords") {
        if keywords.len() > 40 {
            return Some(("keywords".into(), "Too big: expected array to have <=40 items".into()));
        }
        for (i, k) in keywords.iter().enumerate() {
            if k.as_str().is_some_and(|s| utf16_len(js_trim(s)) > 100) {
                return Some((format!("keywords.{i}"), too_big(100)));
            }
        }
    }
    None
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

#[derive(Debug, PartialEq)]
pub enum Split {
    None,
    Ok { front_matter: Json, rest: String, ignored: Vec<String>, number_sections: Option<bool>, cover: Option<Json>, max_pages: Option<Option<u32>> },
    Invalid { message: String, rest: String },
}

/// Splits leading `---` YAML front matter off a Markdown write.
pub fn split_front_matter(markdown: &str) -> Split {
    let source = markdown.strip_prefix('\u{feff}').unwrap_or(markdown);
    let Some(open) = OPEN.find(source) else { return Split::None };
    let body = &source[open.end()..];
    let Some(end) = CLOSE.find(body) else { return Split::None };
    let yaml_text = &body[..end.start()];
    let Some(first) = FIRST_KEY.captures(yaml_text) else { return Split::None };
    if !is_known(&first[1].to_lowercase()) {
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
    let kept: Vec<Line> = lines.iter().enumerate().filter(|(i, l)| !l.text.is_empty() || *i > 0).map(|(_, l)| Line { indent: l.indent, text: l.text.clone() }).collect();
    let indent = lines.first().map_or(0, |l| l.indent);
    let yaml = match block(&kept, 0, indent) {
        Ok((Yaml::Map(m), _)) => m,
        Ok(_) => return invalid("The front matter must be key: value lines.".into()),
        Err(e) => return invalid(format!("The front matter could not be read ({e}); it was not applied.")),
    };
    let front = to_front_matter(&yaml);
    if let Some((path, message)) = validate(&front) {
        let path = if path.is_empty() { "frontMatter".to_string() } else { path };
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
    let ignored = yaml.iter().map(|(k, _)| k.clone()).filter(|k| !is_known(k)).collect();
    let number_sections = match numbering {
        Some(Yaml::Str(s)) if !s.is_empty() => Some(is_true(s)),
        _ => None,
    };
    Split::Ok { front_matter: front, rest, ignored, number_sections, cover, max_pages }
}

#[allow(dead_code)]
fn unused(_: Map<String, Value>) {}

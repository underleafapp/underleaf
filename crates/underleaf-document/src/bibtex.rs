//! Deterministic BibTeX to Underleaf bibliography entries, and back
//! (`packages/document-core/src/bibtex.ts`). Parsing never
//! fails: every problem comes back as a diagnostic, and nothing is dropped
//! without one.

use crate::js::utf16_len;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::bibtex_text::{clean_latex, is_js_space, month_macro, month_number, normalize_doi, normalize_name, split_names};
use crate::node_schemas::{citation_key_rule, bibliography_entry, citation_key};
use crate::schema::check;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BibtexDiagnostic {
    pub code: &'static str,
    pub key: Option<String>,
    pub severity: &'static str,
    pub message: String,
}

#[derive(Debug, Default)]
pub struct BibtexParseResult {
    pub entries: Vec<Value>,
    pub diagnostics: Vec<BibtexDiagnostic>,
}

fn mapped_type(name: &str) -> Option<&'static str> {
    Some(match name {
        "article" => "article",
        "inproceedings" | "conference" => "inproceedings",
        "book" => "book",
        "incollection" | "inbook" => "chapter",
        "phdthesis" | "mastersthesis" => "thesis",
        "techreport" => "report",
        "misc" | "unpublished" => "misc",
        "online" | "electronic" | "www" => "web",
        _ => return None,
    })
}

/// Longer values are cut: `@string` macros can otherwise double a value per definition until memory runs out.
const MAX_VALUE_LENGTH: usize = 100_000;

/// The first `units` UTF-16 code units of `text`, as JavaScript's `slice(0, units)` keeps them.
pub fn head(text: &str, units: usize) -> String {
    let mut out = String::new();
    let mut used = 0;
    for c in text.chars() {
        used += c.len_utf16();
        if used > units {
            break;
        }
        out.push(c);
    }
    out
}

struct Scanner<'a> {
    source: &'a str,
    position: usize,
}

impl<'a> Scanner<'a> {
    fn done(&self) -> bool {
        self.position >= self.source.len()
    }
    fn peek(&self) -> Option<char> {
        self.source[self.position..].chars().next()
    }
    fn skip_space(&mut self) {
        while let Some(c) = self.peek() {
            if !is_js_space(c) {
                break;
            }
            self.position += c.len_utf8();
        }
    }
    /// A balanced `{...}` group starting at `{`; the inside with inner braces intact.
    fn braced(&mut self) -> Result<&'a str, String> {
        let start = self.position + 1;
        let mut depth = 0;
        for (offset, byte) in self.source.as_bytes()[self.position..].iter().enumerate() {
            match byte {
                b'{' => depth += 1,
                b'}' => {
                    depth -= 1;
                    if depth == 0 {
                        let index = self.position + offset;
                        self.position = index + 1;
                        return Ok(&self.source[start..index]);
                    }
                }
                _ => {}
            }
        }
        Err("Unbalanced braces: a value is never closed".into())
    }
    fn quoted(&mut self) -> Result<&'a str, String> {
        let start = self.position + 1;
        let mut depth = 0usize;
        for (offset, byte) in self.source.as_bytes()[start..].iter().enumerate() {
            match byte {
                b'{' => depth += 1,
                b'}' => depth = depth.saturating_sub(1),
                b'"' if depth == 0 => {
                    let index = start + offset;
                    self.position = index + 1;
                    return Ok(&self.source[start..index]);
                }
                _ => {}
            }
        }
        Err("Unterminated quoted value".into())
    }
    /// Read until one of `stops` at brace depth zero (the stop character is not consumed).
    fn until(&mut self, stops: &str) -> &'a str {
        let start = self.position;
        let mut depth = 0usize;
        while let Some(c) = self.peek() {
            if c == '{' {
                depth += 1;
            } else if c == '}' {
                if depth == 0 && stops.contains('}') {
                    break;
                }
                depth = depth.saturating_sub(1);
            } else if depth == 0 && stops.contains(c) {
                break;
            }
            self.position += c.len_utf8();
        }
        &self.source[start..self.position]
    }
}

struct Context<'a> {
    macros: &'a mut HashMap<String, String>,
    diagnostics: &'a mut Vec<BibtexDiagnostic>,
    key: Option<String>,
}

impl Context<'_> {
    fn warn(&mut self, code: &'static str, message: String) {
        self.diagnostics.push(BibtexDiagnostic { code, key: self.key.clone(), severity: "warning", message });
    }
}

fn read_value(scanner: &mut Scanner, context: &mut Context) -> Result<String, String> {
    let mut value = String::new();
    loop {
        if utf16_len(&value) > MAX_VALUE_LENGTH {
            value = head(&value, MAX_VALUE_LENGTH);
            if !context.diagnostics.iter().any(|d| d.code == "bibtex-syntax" && d.message.starts_with("A value longer")) {
                context.warn("bibtex-syntax", format!("A value longer than {MAX_VALUE_LENGTH} characters was cut short."));
            }
        }
        scanner.skip_space();
        match scanner.peek() {
            Some('{') => value.push_str(scanner.braced()?),
            Some('"') => value.push_str(scanner.quoted()?),
            _ => {
                let mut word = String::new();
                for c in scanner.source[scanner.position..].chars() {
                    if is_js_space(c) || ",#{}()\"=".contains(c) || utf16_len(&word) + c.len_utf16() > 256 {
                        break;
                    }
                    word.push(c);
                }
                if word.is_empty() {
                    return Err("A field has no value".into());
                }
                scanner.position += word.len();
                if word.bytes().all(|b| b.is_ascii_digit()) {
                    value.push_str(&word);
                } else {
                    let lowered = word.to_lowercase();
                    match context.macros.get(&lowered).cloned().or_else(|| month_macro(&lowered)) {
                        Some(text) => value.push_str(&text),
                        None => {
                            context.warn("bibtex-syntax", format!("Undefined @string macro \"{word}\" was used as literal text."));
                            value.push_str(&word);
                        }
                    }
                }
            }
        }
        scanner.skip_space();
        if scanner.peek() == Some('#') {
            scanner.position += 1;
        } else {
            return Ok(value);
        }
    }
}

type Fields = Vec<(String, String)>;

fn field_value<'a>(fields: &'a Fields, name: &str) -> Option<&'a String> {
    fields.iter().find(|(n, _)| n == name).map(|(_, v)| v)
}

/// Parse `name = value, …` up to the closing delimiter; duplicate names keep the first.
fn read_fields(scanner: &mut Scanner, context: &mut Context, close: char) -> Result<Fields, String> {
    let mut fields: Fields = Vec::new();
    loop {
        scanner.skip_space();
        if scanner.done() {
            return Err("Entry is never closed".into());
        }
        let c = scanner.peek().unwrap();
        if c == close {
            scanner.position += 1;
            return Ok(fields);
        }
        if c == ',' {
            scanner.position += 1;
            continue;
        }
        let name = scanner.until("=,})").trim_matches(is_js_space).to_lowercase();
        if scanner.peek() != Some('=') {
            context.warn("bibtex-syntax", format!("Skipped malformed field \"{}\" with no \"=\".", head(&name, 40)));
            // Step over a stray `}` or `)` that does not close this entry, so the loop always moves on.
            if let Some(stray) = scanner.peek().filter(|&c| c != close && c != ',') {
                scanner.position += stray.len_utf8();
            }
            continue;
        }
        scanner.position += 1;
        let value = read_value(scanner, context)?;
        if field_value(&fields, &name).is_some() {
            context.warn("bibtex-syntax", format!("Field \"{name}\" appears twice; the first value is used."));
        } else {
            fields.push((name, value));
        }
    }
}

static URL_IN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?i)https?://[^\s{}<>"]+"#).unwrap());
static ACCESSED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^([0-9]{4})[-/]([0-9]{1,2})[-/]([0-9]{1,2})$").unwrap());
static YEAR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?-u:\b)([0-9]{4})(?-u:\b)").unwrap());
static PAGE_DASH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\s\x{FEFF}]*[\-\x{2010}-\x{2015}]+[\s\x{FEFF}]*").unwrap());

fn url_from(value: Option<&str>) -> Option<String> {
    value.and_then(|v| URL_IN.find(v)).map(|m| m.as_str().to_string())
}

fn accessed_date(value: &str) -> Option<String> {
    let caps = ACCESSED.captures(value.trim_matches(is_js_space))?;
    Some(format!("{}-{:0>2}-{:0>2}", &caps[1], &caps[2], &caps[3]))
}

struct Converter<'a> {
    fields: &'a Fields,
    consumed: HashSet<String>,
    diagnostics: &'a mut Vec<BibtexDiagnostic>,
    key: &'a str,
}

impl Converter<'_> {
    fn diagnostic(&mut self, code: &'static str, severity: &'static str, message: String) {
        self.diagnostics.push(BibtexDiagnostic { code, key: Some(self.key.to_string()), severity, message });
    }

    fn get(&mut self, names: &[&str]) -> Option<String> {
        for name in names {
            let Some(raw) = field_value(self.fields, name) else { continue };
            self.consumed.insert((*name).to_string());
            let cleaned = clean_latex(raw);
            if !cleaned.unknown_commands.is_empty() {
                let shown = cleaned.unknown_commands.iter().take(5).cloned().collect::<Vec<_>>().join(" ");
                self.diagnostic("bibtex-latex-command", "warning", format!("Field \"{name}\" contains LaTeX the importer does not convert ({shown}); it is kept as written."));
            }
            if !cleaned.text.is_empty() {
                return Some(cleaned.text);
            }
        }
        None
    }

    fn name_list(&mut self, name: &str) -> Option<Vec<String>> {
        let raw = field_value(self.fields, name)?;
        self.consumed.insert(name.to_string());
        let mut names = Vec::new();
        for part in split_names(raw) {
            let result = normalize_name(&part);
            if !result.unknown_commands.is_empty() {
                let shown = result.unknown_commands.iter().take(5).cloned().collect::<Vec<_>>().join(" ");
                self.diagnostic("bibtex-latex-command", "warning", format!("A {name} name contains LaTeX the importer does not convert ({shown})."));
            }
            // "and others" is standard BibTeX for "et al."; only the named people are kept.
            if result.others {
                self.diagnostic("bibtex-invalid-field", "info", format!("\"and others\" (et al.) in {name}: the named {name}s are kept; no action needed unless you know the rest."));
            } else if let Some(name) = result.name {
                names.push(name);
            }
        }
        (!names.is_empty()).then_some(names)
    }
}

fn convert_entry(kind: &str, key: &str, fields: &Fields, diagnostics: &mut Vec<BibtexDiagnostic>) -> Option<Value> {
    if check(&citation_key(), &json!(key)).is_some() {
        diagnostics.push(BibtexDiagnostic {
            code: "bibtex-invalid-entry",
            key: Some(key.to_string()),
            severity: "error",
            message: format!("Citation key \"{}\" is invalid: {}. The entry was skipped.", head(key, 80), citation_key_rule()),
        });
        return None;
    }
    let mapped = mapped_type(kind);
    if mapped.is_none() {
        diagnostics.push(BibtexDiagnostic { code: "bibtex-unmapped-field", key: Some(key.to_string()), severity: "warning", message: format!("Entry type @{kind} has no direct equivalent and was imported as misc.") });
    }
    let mut c = Converter { fields, consumed: HashSet::new(), diagnostics, key };
    let mut candidate: Map<String, Value> = Map::new();
    let put = |candidate: &mut Map<String, Value>, name: &str, value: Option<Value>| {
        if let Some(value) = value {
            candidate.insert(name.to_string(), value);
        }
    };
    candidate.insert("key".into(), json!(key));
    candidate.insert("type".into(), json!(mapped.unwrap_or("misc")));
    put(&mut candidate, "title", c.get(&["title"]).map(Value::from));
    put(&mut candidate, "authors", c.name_list("author").map(Value::from));
    put(&mut candidate, "editors", c.name_list("editor").map(Value::from));

    let year = c.get(&["year", "date"]);
    let year_match = year.as_deref().and_then(|y| YEAR.captures(y)).map(|m| m[1].to_string());
    if let (Some(year), None) = (&year, &year_match) {
        c.diagnostic("bibtex-invalid-field", "warning", format!("Year \"{}\" is not a four-digit year and was dropped.", head(year, 40)));
    }
    if let Some(year) = year_match {
        put(&mut candidate, "year", year.parse::<i64>().ok().map(Value::from));
    }
    if let Some(month) = c.get(&["month"]) {
        match month_number(&month) {
            None => c.diagnostic("bibtex-invalid-field", "warning", format!("Month \"{}\" is not a month name or number and was dropped.", head(&month, 40))),
            Some(number) => put(&mut candidate, "month", Some(json!(number))),
        }
    }

    let how_published = field_value(fields, "howpublished").cloned();
    let how_published_url = url_from(how_published.as_deref());
    let mut venue = c.get(&["journal", "journaltitle", "booktitle"]);
    if venue.is_none() && how_published.is_some() && how_published_url.is_none() {
        venue = c.get(&["howpublished"]);
    }
    put(&mut candidate, "venue", venue.map(Value::from));
    if how_published.is_some() {
        c.consumed.insert("howpublished".into());
    }
    put(&mut candidate, "volume", c.get(&["volume"]).map(Value::from));
    put(&mut candidate, "issue", c.get(&["number", "issue"]).map(Value::from));
    let pages = c.get(&["pages"]).map(|p| PAGE_DASH.replace_all(&p, "-").into_owned());
    put(&mut candidate, "pages", pages.map(Value::from));
    put(&mut candidate, "publisher", c.get(&["publisher"]).map(Value::from));
    put(&mut candidate, "institution", c.get(&["institution", "school", "organization"]).map(Value::from));
    put(&mut candidate, "edition", c.get(&["edition"]).map(Value::from));
    put(&mut candidate, "note", c.get(&["note"]).map(Value::from));

    if let Some(doi) = c.get(&["doi"]) {
        candidate.insert("doi".into(), json!(normalize_doi(&doi)));
    }
    let url_raw = c.get(&["url"]);
    let url = url_from(url_raw.as_deref()).or(how_published_url);
    if let Some(raw) = &url_raw {
        if url_from(Some(raw)).is_none() {
            c.diagnostic("bibtex-invalid-field", "warning", format!("URL \"{}\" is not an http(s) URL and was dropped.", head(raw, 80)));
        }
    }
    let eprint = field_value(fields, "eprint").map(|e| e.trim_matches(is_js_space).to_string()).filter(|e| !e.is_empty());
    let archive = field_value(fields, "archiveprefix").or_else(|| field_value(fields, "eprinttype")).map(|a| a.to_lowercase()).unwrap_or_default();
    if let Some(url) = url {
        candidate.insert("url".into(), json!(url));
    } else if let Some(eprint) = eprint.filter(|_| archive.contains("arxiv")) {
        for name in ["eprint", "archiveprefix", "eprinttype"] {
            c.consumed.insert(name.into());
        }
        candidate.insert("url".into(), json!(format!("https://arxiv.org/abs/{eprint}")));
    }
    if let Some(raw) = c.get(&["urldate", "accessed"]) {
        match accessed_date(&raw) {
            Some(accessed) => {
                candidate.insert("accessed".into(), json!(accessed));
            }
            None => c.diagnostic("bibtex-invalid-field", "warning", format!("Access date \"{}\" is not YYYY-MM-DD and was dropped.", head(&raw, 40))),
        }
    }

    let unmapped: Vec<&str> = fields.iter().filter(|(name, value)| !c.consumed.contains(name) && !value.trim_matches(is_js_space).is_empty()).map(|(n, _)| n.as_str()).collect();
    if !unmapped.is_empty() {
        let message = format!("Unmapped field{} not imported: {}.", if unmapped.len() == 1 { "" } else { "s" }, unmapped.join(", "));
        c.diagnostic("bibtex-unmapped-field", "warning", message);
    }

    // Drop only the offending optional fields, so one bad value never loses the entry.
    let schema = bibliography_entry();
    for _ in 0..8 {
        let Some(issue) = check(&schema, &Value::Object(candidate.clone())) else {
            return Some(Value::Object(in_schema_order(&candidate)));
        };
        let first = issue.path.first().map(String::as_str);
        if issue.path.is_empty() || matches!(first, Some("key" | "type" | "title")) {
            let missing = first == Some("title") && !candidate.contains_key("title");
            let what = if missing { "Entry has no title".to_string() } else { format!("Entry is invalid ({}: {})", if issue.path.is_empty() { "entry".to_string() } else { issue.path.join(".") }, issue.message) };
            c.diagnostic("bibtex-invalid-entry", "error", format!("{what}; it was skipped."));
            return None;
        }
        let name = first.unwrap().to_string();
        candidate.shift_remove(&name);
        c.diagnostic("bibtex-invalid-field", "warning", format!("Field \"{name}\" was dropped: {}.", issue.message));
    }
    c.diagnostic("bibtex-invalid-entry", "error", "Entry could not be made valid; it was skipped.".into());
    None
}

/// Zod hands an entry back in the order its schema lists the fields.
fn in_schema_order(candidate: &Map<String, Value>) -> Map<String, Value> {
    const ORDER: [&str; 18] = ["key", "type", "title", "authors", "editors", "year", "month", "venue", "volume", "issue", "pages", "publisher", "institution", "edition", "doi", "url", "accessed", "note"];
    ORDER.iter().filter_map(|name| candidate.get(*name).map(|v| ((*name).to_string(), v.clone()))).collect()
}

pub fn parse_bibtex(source: &str) -> BibtexParseResult {
    let mut entries = Vec::new();
    let mut diagnostics = Vec::new();
    let mut scanner = Scanner { source: source.strip_prefix('\u{feff}').unwrap_or(source), position: 0 };
    let mut macros: HashMap<String, String> = HashMap::new();
    let mut seen: HashSet<String> = HashSet::new();
    while let Some(at) = scanner.source[scanner.position..].find('@') {
        scanner.position += at + 1;
        let kind: String = scanner.source[scanner.position..].chars().take(40).take_while(char::is_ascii_alphabetic).collect();
        if kind.is_empty() {
            continue;
        }
        scanner.position += kind.len();
        scanner.skip_space();
        let open = scanner.peek();
        if open != Some('{') && open != Some('(') {
            continue;
        }
        let close = if open == Some('{') { '}' } else { ')' };
        let lower = kind.to_lowercase();
        let mut context = Context { macros: &mut macros, diagnostics: &mut diagnostics, key: None };
        let outcome: Result<(), String> = (|| {
            if lower == "comment" || lower == "preamble" {
                if open == Some('{') {
                    scanner.braced()?;
                } else {
                    let found = scanner.source[scanner.position..].find(')').map(|i| scanner.position + i + 1).unwrap_or(0);
                    scanner.position = scanner.position.max(found);
                }
                return Ok(());
            }
            scanner.position += 1;
            if lower == "string" {
                for (name, value) in read_fields(&mut scanner, &mut context, close)? {
                    context.macros.insert(name, value);
                }
                return Ok(());
            }
            scanner.skip_space();
            let key = scanner.until(&format!(",{close}")).trim_matches(is_js_space).to_string();
            context.key = Some(key.clone());
            if scanner.peek() == Some(',') {
                scanner.position += 1;
            }
            let fields = read_fields(&mut scanner, &mut context, close)?;
            if seen.contains(&key) {
                context.diagnostics.push(BibtexDiagnostic {
                    code: "bibtex-duplicate-key",
                    key: Some(key.clone()),
                    severity: "warning",
                    message: format!("Duplicate citation key \"{key}\" in the BibTeX source; the later entry was skipped."),
                });
                return Ok(());
            }
            if let Some(entry) = convert_entry(&lower, &key, &fields, context.diagnostics) {
                seen.insert(key);
                entries.push(entry);
            }
            Ok(())
        })();
        if let Err(message) = outcome {
            let key = context.key.clone();
            diagnostics.push(BibtexDiagnostic { code: "bibtex-syntax", key, severity: "error", message: format!("{message}; parsing stopped at this entry.") });
            break;
        }
    }
    BibtexParseResult { entries, diagnostics }
}

#[derive(Debug, Default, PartialEq)]
pub struct MergeResult {
    pub entries: Vec<Value>,
    pub added: Vec<String>,
    pub replaced: Vec<String>,
    /// Keys whose imported entry was ignored because the key already exists.
    pub skipped: Vec<String>,
}

fn key_of(entry: &Value) -> &str {
    entry.get("key").and_then(Value::as_str).unwrap_or("")
}

/// Merge imported entries into an existing list by key; existing entries keep their position.
pub fn merge_bibliography_entries(existing: &[Value], incoming: &[Value], replace: bool) -> MergeResult {
    let present: HashSet<&str> = existing.iter().map(key_of).collect();
    let mut result = MergeResult::default();
    for entry in incoming {
        let key = key_of(entry).to_string();
        if !present.contains(key.as_str()) {
            result.added.push(key);
        } else if replace {
            result.replaced.push(key);
        } else {
            result.skipped.push(key);
        }
    }
    let by_key: HashMap<&str, &Value> = incoming.iter().map(|e| (key_of(e), e)).collect();
    let kept = existing.iter().map(|entry| if replace { by_key.get(key_of(entry)).copied().unwrap_or(entry) } else { entry }.clone());
    result.entries = kept.chain(incoming.iter().filter(|e| result.added.iter().any(|k| k == key_of(e))).cloned()).collect();
    result
}

// ---------------------------------------------------------------------------
// Writing.

fn bibtex_type(kind: &str) -> &'static str {
    match kind {
        "article" => "article",
        "inproceedings" => "inproceedings",
        "book" => "book",
        "chapter" => "incollection",
        "thesis" => "phdthesis",
        "report" => "techreport",
        "web" => "online",
        _ => "misc",
    }
}

fn venue_field(kind: &str) -> &'static str {
    match kind {
        "article" => "journal",
        "inproceedings" | "chapter" => "booktitle",
        _ => "howpublished",
    }
}

fn braced_value(text: &str) -> String {
    let mut escaped = String::new();
    for c in text.replace('\\', "\\textbackslash{}").chars() {
        if "{}&%$#_".contains(c) {
            escaped.push('\\');
        }
        escaped.push(c);
    }
    format!("{{{escaped}}}")
}

fn name_value(name: &str) -> String {
    if name.contains(',') { name.to_string() } else { format!("{{{name}}}") }
}

fn number_text(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

pub fn serialize_bibtex(entries: &[Value]) -> String {
    let blocks: Vec<String> = entries
        .iter()
        .map(|entry| {
            let kind = entry.get("type").and_then(Value::as_str).unwrap_or("misc");
            let mut fields: Vec<(String, String)> = Vec::new();
            let list = |name: &str| entry.get(name).and_then(Value::as_array).map(|names| names.iter().filter_map(Value::as_str).map(name_value).collect::<Vec<_>>().join(" and "));
            let mut add = |field: &str, text: Option<String>, mode: u8| {
                if let Some(text) = text {
                    fields.push((field.to_string(), match mode {
                        2 => format!("{{{text}}}"),
                        1 => text,
                        _ => braced_value(&text),
                    }));
                }
            };
            let text = |name: &str| entry.get(name).filter(|v| !v.is_null()).map(number_text);
            add("author", list("authors"), 2);
            add("editor", list("editors"), 2);
            add("title", text("title"), 0);
            add(venue_field(kind), text("venue"), 0);
            add("year", text("year"), 1);
            add("month", text("month"), 1);
            add("volume", text("volume"), 0);
            add("number", text("issue"), 0);
            add("pages", text("pages"), 0);
            add("publisher", text("publisher"), 0);
            add("institution", text("institution"), 0);
            add("edition", text("edition"), 0);
            add("doi", text("doi"), 0);
            add("url", text("url"), 0);
            add("urldate", text("accessed"), 0);
            add("note", text("note"), 0);
            let body = fields.iter().map(|(field, text)| format!("  {field} = {text}")).collect::<Vec<_>>().join(",\n");
            format!("@{}{{{},\n{body}\n}}", bibtex_type(kind), key_of(entry))
        })
        .collect();
    blocks.join("\n\n")
}

pub fn parse_bibtex_request(request: &Value) -> Value {
    let source = request.get("source").and_then(Value::as_str).unwrap_or("");
    let parsed = parse_bibtex(source);
    let diagnostics: Vec<Value> = parsed
        .diagnostics
        .iter()
        .map(|d| serde_json::json!({ "code": d.code, "key": d.key, "severity": d.severity, "message": d.message }))
        .collect();
    let mut out = serde_json::json!({
        "entries": parsed.entries,
        "diagnostics": diagnostics,
    });
    if let Some(existing) = request.get("existing").and_then(Value::as_array) {
        let replace = request.get("replaceExisting").and_then(Value::as_bool).unwrap_or(false);
        let merged = merge_bibliography_entries(existing, &parsed.entries, replace);
        out["merged"] = serde_json::json!({
            "entries": merged.entries,
            "added": merged.added,
            "replaced": merged.replaced,
            "skipped": merged.skipped,
        });
    }
    out
}

/// Serialized BibTeX that parses back to exactly `entries`, or `None`.
pub fn serialize_bibtex_exact(entries: &[Value]) -> Option<String> {
    if entries.is_empty() {
        return None;
    }
    let text = serialize_bibtex(entries);
    let parsed = parse_bibtex(&text);
    if parsed.diagnostics.iter().any(|d| d.severity == "error") {
        return None;
    }
    (parsed.entries == entries).then_some(text)
}

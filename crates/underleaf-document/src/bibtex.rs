//! Deterministic BibTeX to Underleaf bibliography entries, and back
//! (`packages/document-core/src/bibtex.ts`). Parsing never
//! fails: every problem comes back as a diagnostic, and nothing is dropped
//! without one.

use crate::js::utf16_len;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use biblatex::{Pair, ParseErrorKind, RawBibliography, RawChunk, Token};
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

static RECORD_START: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"%[^\r\n]*|@([A-Za-z]+)\s*([({])").unwrap());
static RECOVERY_START: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^[ \t]*@[A-Za-z]+[ \t]*[({]").unwrap());

/// Frame one record at a time so a syntax error does not discard the rest of
/// the bibliography. Both outer delimiters are accepted; biblatex reads braces.
fn record_end(body: &str, close: u8, comment: bool) -> Result<(usize, Vec<(usize, usize)>), &'static str> {
    let mut braces = 0usize;
    let mut quoted = None;
    let mut quote_pairs = Vec::new();
    let mut bytes = body.bytes().enumerate().peekable();
    while let Some((index, byte)) = bytes.next() {
        match byte {
            b'\\' => { bytes.next(); }
            b'%' if !comment && braces == 0 && quoted.is_none() => {
                while bytes.peek().is_some_and(|(_, byte)| *byte != b'\n') { bytes.next(); }
            }
            b'"' if !comment => {
                if braces == 0 {
                    match quoted.take() {
                        Some((start, true)) => quote_pairs.push((start, index)),
                        Some((_, false)) => {}
                        None => quoted = Some((index, false)),
                    }
                } else if let Some((_, nested_quote)) = &mut quoted {
                    *nested_quote = true;
                }
            }
            b'{' => braces += 1,
            b'}' if braces > 0 => braces -= 1,
            byte if byte == close && braces == 0 && quoted.is_none() => return Ok((index, quote_pairs)),
            _ => {}
        }
    }
    Err(if quoted.is_some() { "Unterminated quoted value" }
        else if braces > 0 { "Unbalanced braces: a value is never closed" }
        else { "Entry is never closed" })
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

fn resolve_value(field: &biblatex::Field<'_>, context: &mut Context) -> String {
    let mut value = String::new();
    let mut remaining = MAX_VALUE_LENGTH;
    for chunk in field {
        let text = match chunk.v {
            RawChunk::Normal(text) => std::borrow::Cow::Borrowed(text),
            RawChunk::Abbreviation(name) => {
                let lowered = name.to_lowercase();
                if let Some(text) = context.macros.get(&lowered) {
                    std::borrow::Cow::Borrowed(text.as_str())
                } else if let Some(text) = month_macro(&lowered) {
                    std::borrow::Cow::Owned(text)
                } else {
                    context.warn("bibtex-syntax", format!("Undefined @string macro \"{name}\" was used as literal text."));
                    std::borrow::Cow::Borrowed(name)
                }
            }
        };
        let units = utf16_len(&text);
        if units > remaining {
            value.push_str(&head(&text, remaining));
            if !context.diagnostics.iter().any(|d| d.code == "bibtex-syntax" && d.message.starts_with("A value longer")) {
                context.warn("bibtex-syntax", format!("A value longer than {MAX_VALUE_LENGTH} characters was cut short."));
            }
            break;
        }
        value.push_str(&text);
        remaining -= units;
    }
    value
}

type Fields = Vec<(String, String)>;

fn field_value<'a>(fields: &'a Fields, name: &str) -> Option<&'a String> {
    fields.iter().find(|(n, _)| n == name).map(|(_, v)| v)
}

fn resolve_fields(pairs: Vec<Pair<'_>>, context: &mut Context) -> Fields {
    let mut fields: Fields = Vec::new();
    for pair in pairs {
        let name = pair.key.v.to_lowercase();
        let value = resolve_value(&pair.value.v, context);
        if field_value(&fields, &name).is_some() {
            context.warn("bibtex-syntax", format!("Field \"{name}\" appears twice; the first value is used."));
        } else {
            fields.push((name, value));
        }
    }
    fields
}

/// Recover a bare field name between commas, a common error in pasted lists.
fn skip_bare_field(input: &mut String, at: usize, context: &mut Context) -> bool {
    if !input[at..].starts_with([',', '}']) {
        return false;
    }
    let Some((before, bare)) = input[..at].rsplit_once(',') else { return false };
    let name = bare.trim_matches(is_js_space);
    if name.is_empty() || name.chars().any(|ch| !(ch.is_alphanumeric() || "_-".contains(ch))) {
        return false;
    }
    context.warn("bibtex-syntax", format!("Skipped malformed field \"{}\" with no \"=\".", head(&name.to_lowercase(), 40)));
    input.replace_range(before.len()..at, "");
    true
}

fn read_record(mut input: String, abbreviations: bool, context: &mut Context) -> Result<Fields, String> {
    for _ in 0..32 {
        match RawBibliography::parse(&input) {
            Ok(mut raw) => {
                let pairs = if abbreviations { raw.abbreviations } else { raw.entries.pop().map_or_else(Vec::new, |entry| entry.v.fields) };
                return Ok(resolve_fields(pairs, context));
            }
            Err(error) => {
                if error.kind != ParseErrorKind::Expected(Token::Equals)
                    || !skip_bare_field(&mut input, error.span.start, context)
                {
                    return Err(error.to_string());
                }
            }
        }
    }
    Err("Too many malformed fields in one entry".into())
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

fn invalid_key(key: &str, diagnostics: &mut Vec<BibtexDiagnostic>) -> bool {
    if check(&citation_key(), &json!(key)).is_some() {
        diagnostics.push(BibtexDiagnostic {
            code: "bibtex-invalid-entry",
            key: Some(key.to_string()),
            severity: "error",
            message: format!("Citation key \"{}\" is invalid: {}. The entry was skipped.", head(key, 80), citation_key_rule()),
        });
        return true;
    }
    false
}

fn convert_entry(kind: &str, key: &str, fields: &Fields, diagnostics: &mut Vec<BibtexDiagnostic>) -> Option<Value> {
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
        let Some(first) = issue.path.first().map(String::as_str).filter(|name| !matches!(*name, "key" | "type" | "title")) else {
            let first = issue.path.first().map(String::as_str);
            let missing = first == Some("title") && !candidate.contains_key("title");
            let what = if missing { "Entry has no title".to_string() } else { format!("Entry is invalid ({}: {})", if issue.path.is_empty() { "entry".to_string() } else { issue.path.join(".") }, issue.message) };
            c.diagnostic("bibtex-invalid-entry", "error", format!("{what}; it was skipped."));
            return None;
        };
        let name = first.to_string();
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
    let mut macros: HashMap<String, String> = HashMap::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut rest = source;
    let mut recovering = false;
    while let Some(start) = RECORD_START.captures(rest) {
        let Some(whole) = start.get(0) else { break };
        rest = &rest[whole.end()..];
        let Some(kind) = start.get(1).map(|m| m.as_str().to_ascii_lowercase()) else { continue };
        let close = if &start[2] == "(" { b')' } else { b'}' };
        let comment = kind == "comment";
        let skip = comment || kind == "preamble";
        let abbreviation = kind == "string";
        // After an unclosed record, use the next entry on its own line as a
        // boundary. Repeated malformed records then take one pass, not one
        // scan to the end of the file for each record.
        let boundary = if recovering { RECOVERY_START.find(rest) } else { None };
        let candidate = boundary.map_or(rest, |next| &rest[..next.start()]);
        let key = (!skip && !abbreviation).then(|| {
            candidate.split([',', close as char]).next().unwrap_or("").trim_matches(is_js_space).to_owned()
        });
        let (body, quote_pairs) = match record_end(candidate, close, comment) {
            Ok((end, quote_pairs)) => {
                let body = &rest[..end];
                rest = &rest[end + 1..];
                (body, quote_pairs)
            }
            Err(message) => {
                let next = boundary.or_else(|| RECOVERY_START.find(rest));
                let suffix = if next.is_some() { "the entry was skipped." } else { "parsing stopped at this entry." };
                diagnostics.push(BibtexDiagnostic { code: "bibtex-syntax", key, severity: "error", message: format!("{message}; {suffix}") });
                let Some(next) = next else { break };
                recovering = true;
                rest = &rest[next.start()..];
                continue;
            }
        };
        if skip { continue; }
        if key.as_deref().is_some_and(|key| invalid_key(key, &mut diagnostics)) {
            continue;
        }
        let separator = if !abbreviation && !body.contains(',') { "," } else { "" };
        let mut input = format!("@{kind}{{{body}{separator}}}");
        // biblatex closes quoted fields at the first unescaped quote. A
        // braced field is equivalent here and preserves quotes in groups.
        let body_start = kind.len() + 2;
        for (open, close) in quote_pairs {
            input.replace_range(body_start + open..=body_start + open, "{");
            input.replace_range(body_start + close..=body_start + close, "}");
        }
        let mut context = Context { macros: &mut macros, diagnostics: &mut diagnostics, key };
        let fields = match read_record(input, abbreviation, &mut context) {
            Ok(fields) => fields,
            Err(message) => {
                context.diagnostics.push(BibtexDiagnostic { code: "bibtex-syntax", key: context.key, severity: "error", message: format!("{message}; the entry was skipped.") });
                continue;
            }
        };
        let Some(key) = context.key else {
            macros.extend(fields);
            continue;
        };
        if seen.contains(&key) {
            diagnostics.push(BibtexDiagnostic {
                code: "bibtex-duplicate-key",
                key: Some(key.clone()),
                severity: "warning",
                message: format!("Duplicate citation key \"{key}\" in the BibTeX source; the later entry was skipped."),
            });
        } else if let Some(entry) = convert_entry(&kind, &key, &fields, &mut diagnostics) {
            seen.insert(key);
            entries.push(entry);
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

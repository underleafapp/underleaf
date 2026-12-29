//! A small declarative validator that reports the first problem the way the
//! TypeScript engine's Zod 4 schemas word it, so block data (charts, plots,
//! entries) is accepted and rejected identically.

use crate::js::{js_trim, utf16_len};
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};

pub enum S {
    Str { min: Option<usize>, max: Option<usize>, pattern: Option<(&'static LazyLock<Regex>, &'static str)> },
    /// A string trimmed first, then length and pattern checked (`z.string().trim()...`).
    Trimmed { min: Option<usize>, max: Option<usize>, pattern: Option<(&'static LazyLock<Regex>, &'static str)> },
    /// `z.string().trim().url().max(..).refine(http(s))`.
    HttpUrl { max: usize },
    /// An integer in `[min, max]`.
    IntRange { min: Option<f64>, max: Option<f64> },
    Num { min: Option<f64>, exclusive_min: Option<f64>, max: Option<f64> },
    Bool,
    Enum(&'static [&'static str]),
    Literal(&'static str),
    /// `z.literal(<number>)`.
    LitNum(f64),
    /// `z.record(z.string(), z.unknown())`: any plain object.
    Record,
    Arr { item: Box<S>, min: Option<usize>, max: Option<usize> },
    Union(Vec<S>),
    Obj { fields: Vec<(&'static str, S, bool)>, strict: bool },
    /// A fixed-length array whose items each have their own schema.
    Tuple(Vec<S>),
    /// An object chosen by the string at `key` (`z.discriminatedUnion`).
    Tagged { key: &'static str, variants: Vec<(&'static str, S)> },
}

#[derive(Debug, PartialEq, Eq)]
pub struct Issue {
    pub path: Vec<String>,
    pub message: String,
    /// A failed check (a length or range) that Zod can carry on past; a type or shape failure is not.
    pub soft: bool,
}

fn check_string(s: &str, min: Option<usize>, max: Option<usize>, pattern: Option<(&'static LazyLock<Regex>, &'static str)>, path: &[String]) -> Option<Issue> {
    let len = utf16_len(s);
    if let Some(max) = max {
        if len > max {
            return soft(path, format!("Too big: expected string to have <={max} characters"));
        }
    }
    if let Some(min) = min {
        if len < min {
            return soft(path, format!("Too small: expected string to have >={min} characters"));
        }
    }
    if let Some((re, message)) = pattern {
        if !re.is_match(s) {
            return fail(path, message);
        }
    }
    None
}

pub fn string() -> S {
    S::Str { min: None, max: None, pattern: None }
}
pub fn string_max(max: usize) -> S {
    S::Str { min: None, max: Some(max), pattern: None }
}
pub fn number() -> S {
    S::Num { min: None, exclusive_min: None, max: None }
}
pub fn array(item: S) -> S {
    S::Arr { item: Box::new(item), min: None, max: None }
}
pub fn array_max(item: S, max: usize) -> S {
    S::Arr { item: Box::new(item), min: None, max: Some(max) }
}
pub fn object(fields: Vec<(&'static str, S, bool)>) -> S {
    S::Obj { fields, strict: false }
}
pub fn strict_object(fields: Vec<(&'static str, S, bool)>) -> S {
    S::Obj { fields, strict: true }
}



pub fn received(v: Option<&Value>) -> &'static str {
    match v {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Number(_)) => "number",
        Some(Value::String(_)) => "string",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    }
}

fn expected(s: &S) -> &'static str {
    match s {
        S::Str { .. } | S::Trimmed { .. } | S::HttpUrl { .. } | S::Enum(_) | S::Literal(_) => "string",
        S::Num { .. } | S::IntRange { .. } | S::LitNum(_) => "number",
        S::Record => "record",
        S::Bool => "boolean",
        S::Arr { .. } => "array",
        S::Tuple(_) => "tuple",
        S::Obj { .. } | S::Tagged { .. } => "object",
        S::Union(_) => "unknown",
    }
}

fn fmt_num(n: f64) -> String {
    if n.fract() == 0.0 && n.abs() < 1e15 { format!("{}", n as i64) } else { format!("{n}") }
}

fn fail(path: &[String], message: impl Into<String>) -> Option<Issue> {
    Some(Issue { path: path.to_vec(), message: message.into(), soft: false })
}

fn soft(path: &[String], message: impl Into<String>) -> Option<Issue> {
    Some(Issue { path: path.to_vec(), message: message.into(), soft: true })
}

/// The first issue Zod would list for `value` against `schema`, if any. `None` as `value` means a missing key.
pub fn first_issue(schema: &S, value: Option<&Value>, path: &mut Vec<String>) -> Option<Issue> {
    let type_error = |path: &[String]| fail(path, format!("Invalid input: expected {}, received {}", expected(schema), received(value)));
    match schema {
        S::Union(options) => {
            let mut carried: Vec<Issue> = Vec::new();
            for option in options {
                match first_issue(option, value, &mut path.clone()) {
                    None => return None,
                    Some(issue) if issue.soft => carried.push(issue),
                    Some(_) => {}
                }
            }
            if carried.len() == 1 {
                return carried.pop();
            }
            // Name the allowed values when the options are plain values (columns 1 or 2, a numbering pattern…).
            let mut allowed: Vec<String> = Vec::new();
            for option in options {
                match option {
                    S::Enum(values) => allowed.extend(values.iter().map(|v| format!("\"{v}\""))),
                    S::Literal(v) => allowed.push(format!("\"{v}\"")),
                    S::LitNum(n) => allowed.push(n.to_string()),
                    _ => {}
                }
            }
            if allowed.is_empty() { fail(path, "Invalid input") } else { fail(path, format!("Invalid input: expected one of {}", allowed.join(", "))) }
        }
        S::Trimmed { min, max, pattern } => {
            let Some(Value::String(s)) = value else { return type_error(path) };
            check_string(js_trim(s), *min, *max, *pattern, path)
        }
        S::HttpUrl { max } => {
            let Some(Value::String(s)) = value else { return type_error(path) };
            let t = js_trim(s);
            if url::Url::parse(t).is_err() {
                return soft(path, "Invalid URL");
            }
            if utf16_len(t) > *max {
                return soft(path, format!("Too big: expected string to have <={max} characters"));
            }
            if !(t.len() >= 7 && t[..7].eq_ignore_ascii_case("http://") || t.len() >= 8 && t[..8].eq_ignore_ascii_case("https://")) {
                return soft(path, "Use an http(s) URL");
            }
            None
        }
        S::IntRange { min, max } => match value.and_then(Value::as_f64) {
            None => type_error(path),
            Some(n) if n.fract() != 0.0 => fail(path, "Invalid input: expected int, received number"),
            Some(n) => {
                if let Some(m) = min {
                    if n < *m {
                        return soft(path, format!("Too small: expected number to be >={}", fmt_num(*m)));
                    }
                }
                if let Some(m) = max {
                    if n > *m {
                        return soft(path, format!("Too big: expected number to be <={}", fmt_num(*m)));
                    }
                }
                None
            }
        },
        S::Str { min, max, pattern } => {
            let Some(Value::String(s)) = value else { return type_error(path) };
            check_string(s, *min, *max, *pattern, path)
        }
        S::Num { min, exclusive_min, max } => {
            let Some(n) = value.and_then(Value::as_f64) else { return type_error(path) };
            if let Some(m) = exclusive_min {
                if n <= *m {
                    return soft(path, format!("Too small: expected number to be >{}", fmt_num(*m)));
                }
            }
            if let Some(m) = min {
                if n < *m {
                    return soft(path, format!("Too small: expected number to be >={}", fmt_num(*m)));
                }
            }
            if let Some(m) = max {
                if n > *m {
                    return soft(path, format!("Too big: expected number to be <={}", fmt_num(*m)));
                }
            }
            None
        }
        S::Bool => matches!(value, Some(Value::Bool(_))).then_some(()).map_or_else(|| type_error(path), |_| None),
        S::LitNum(expected) => match value.and_then(Value::as_f64) {
            Some(n) if n == *expected => None,
            _ => fail(path, format!("Invalid input: expected {}", fmt_num(*expected))),
        },
        S::Record => matches!(value, Some(Value::Object(_))).then_some(()).map_or_else(|| type_error(path), |_| None),
        S::Literal(expected) => match value {
            Some(Value::String(s)) if s == expected => None,
            _ => fail(path, format!("Invalid input: expected \"{expected}\"")),
        },
        S::Enum(options) => match value {
            Some(Value::String(s)) if options.contains(&s.as_str()) => None,
            _ => fail(path, format!("Invalid option: expected one of {}", options.iter().map(|o| format!("\"{o}\"")).collect::<Vec<_>>().join("|"))),
        },
        S::Tuple(items) => {
            let Some(Value::Array(values)) = value else { return type_error(path) };
            if values.len() < items.len() {
                return fail(path, format!("Too small: expected array to have >={} items", items.len()));
            }
            if values.len() > items.len() {
                return fail(path, format!("Too big: expected array to have <={} items", items.len()));
            }
            for (i, (schema, v)) in items.iter().zip(values).enumerate() {
                path.push(i.to_string());
                let issue = first_issue(schema, Some(v), path);
                path.pop();
                if issue.is_some() {
                    return issue;
                }
            }
            None
        }
        S::Tagged { key, variants } => {
            let Some(Value::Object(map)) = value else { return type_error(path) };
            let tag = map.get(*key).and_then(Value::as_str);
            match tag.and_then(|t| variants.iter().find(|(name, _)| *name == t)) {
                Some((_, schema)) => first_issue(schema, value, path),
                None => {
                    path.push((*key).to_string());
                    let issue = fail(path, format!("Invalid discriminator value. Expected {}", variants.iter().map(|(n, _)| format!("'{n}'")).collect::<Vec<_>>().join(" | ")));
                    path.pop();
                    issue
                }
            }
        }
        S::Arr { item, min, max } => {
            let Some(Value::Array(items)) = value else { return type_error(path) };
            if let Some(max) = max {
                if items.len() > *max {
                    return soft(path, format!("Too big: expected array to have <={max} items"));
                }
            }
            if let Some(min) = min {
                if items.len() < *min {
                    return soft(path, format!("Too small: expected array to have >={min} items"));
                }
            }
            for (i, v) in items.iter().enumerate() {
                path.push(i.to_string());
                let issue = first_issue(item, Some(v), path);
                path.pop();
                if issue.is_some() {
                    return issue;
                }
            }
            None
        }
        S::Obj { fields, strict } => {
            let Some(Value::Object(map)) = value else { return type_error(path) };
            for (key, field, optional) in fields {
                let v = map.get(*key);
                if v.is_none() && *optional {
                    continue;
                }
                path.push((*key).to_string());
                let issue = first_issue(field, v, path);
                path.pop();
                if issue.is_some() {
                    return issue;
                }
            }
            if *strict {
                let extra: Vec<String> = map.keys().filter(|k| !fields.iter().any(|(f, _, _)| f == k)).map(|k| format!("\"{k}\"")).collect();
                if !extra.is_empty() {
                    return fail(path, if extra.len() == 1 { format!("Unrecognized key: {}", extra[0]) } else { format!("Unrecognized keys: {}", extra.join(", ")) });
                }
            }
            None
        }
    }
}

pub fn check(schema: &S, value: &Value) -> Option<Issue> {
    first_issue(schema, Some(value), &mut Vec::new())
}

fn json_num(n: f64) -> Value {
    if n.is_finite() && n.fract() == 0.0 && n >= i64::MIN as f64 && n <= i64::MAX as f64 {
        Value::from(if n == 0.0 { 0i64 } else { n as i64 })
    } else {
        serde_json::Number::from_f64(n).map(Value::Number).unwrap_or(Value::Null)
    }
}

impl S {
    /// Emit this validator as a Draft 2020-12 JSON Schema so MCP serves the exact same rules Rust enforces.
    pub fn to_json_schema(&self) -> Value {
        let mut out = Map::new();
        match self {
            S::Str { min, max, pattern } | S::Trimmed { min, max, pattern } => {
                out.insert("type".into(), "string".into());
                if let Some(min) = min { out.insert("minLength".into(), (*min).into()); }
                if let Some(max) = max { out.insert("maxLength".into(), (*max).into()); }
                if let Some((re, desc)) = pattern {
                    out.insert("pattern".into(), re.as_str().into());
                    out.insert("description".into(), (*desc).into());
                }
            }
            S::HttpUrl { max } => {
                out.insert("type".into(), "string".into());
                out.insert("format".into(), "uri".into());
                out.insert("maxLength".into(), (*max).into());
                out.insert("pattern".into(), "^https?://".into());
            }
            S::IntRange { min, max } => {
                out.insert("type".into(), "integer".into());
                if let Some(min) = min { out.insert("minimum".into(), json_num(*min)); }
                if let Some(max) = max { out.insert("maximum".into(), json_num(*max)); }
            }
            S::Num { min, exclusive_min, max } => {
                out.insert("type".into(), "number".into());
                if let Some(min) = min { out.insert("minimum".into(), json_num(*min)); }
                if let Some(ex) = exclusive_min { out.insert("exclusiveMinimum".into(), json_num(*ex)); }
                if let Some(max) = max { out.insert("maximum".into(), json_num(*max)); }
            }
            S::Bool => { out.insert("type".into(), "boolean".into()); }
            S::Enum(values) => {
                out.insert("type".into(), "string".into());
                out.insert("enum".into(), Value::Array(values.iter().map(|v| Value::from(*v)).collect()));
            }
            S::Literal(value) => {
                out.insert("type".into(), "string".into());
                out.insert("const".into(), (*value).into());
            }
            S::LitNum(n) => {
                out.insert("type".into(), "number".into());
                out.insert("const".into(), json_num(*n));
            }
            S::Record => {
                out.insert("type".into(), "object".into());
                out.insert("additionalProperties".into(), Value::Object(Map::new()));
            }
            S::Arr { item, min, max } => {
                out.insert("type".into(), "array".into());
                out.insert("items".into(), item.to_json_schema());
                if let Some(min) = min { out.insert("minItems".into(), (*min).into()); }
                if let Some(max) = max { out.insert("maxItems".into(), (*max).into()); }
            }
            S::Union(options) => {
                out.insert("anyOf".into(), Value::Array(options.iter().map(S::to_json_schema).collect()));
            }
            S::Obj { fields, strict } => {
                let mut properties = Map::new();
                let mut required = Vec::new();
                for (name, schema, optional) in fields {
                    properties.insert((*name).into(), schema.to_json_schema());
                    if !optional { required.push(Value::from(*name)); }
                }
                out.insert("type".into(), "object".into());
                out.insert("properties".into(), Value::Object(properties));
                if !required.is_empty() { out.insert("required".into(), Value::Array(required)); }
                if *strict { out.insert("additionalProperties".into(), Value::Bool(false)); }
            }
            S::Tuple(items) => {
                out.insert("type".into(), "array".into());
                out.insert("prefixItems".into(), Value::Array(items.iter().map(S::to_json_schema).collect()));
                out.insert("minItems".into(), items.len().into());
                out.insert("maxItems".into(), items.len().into());
                out.insert("items".into(), Value::Bool(false));
            }
            S::Tagged { variants, .. } => {
                out.insert("oneOf".into(), Value::Array(variants.iter().map(|(_, s)| s.to_json_schema()).collect()));
            }
        }
        Value::Object(out)
    }
}

// ---- block data schemas (document-core/src/schema.ts, entry.ts) ----

const CHART_TYPES: &[&str] = &["bar", "horizontalBar", "stackedBar", "stackedHorizontalBar", "line", "area", "scatter", "pie", "donut"];
const ENTRY_KINDS: &[&str] = &["problem", "stats", "timeline", "memo", "signature", "resume", "invoice", "cover"];
const SIGNATURE_IMAGE_MAX: usize = 4_000_000;
static SIGNATURE_IMAGE_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^data:image/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$").unwrap());

fn chart_point() -> S {
    S::Union(vec![S::Tuple(vec![number(), number()]), object(vec![("x", number(), false), ("y", number(), false)])])
}

pub fn chart_type() -> S {
    S::Enum(CHART_TYPES)
}
pub fn chart_labels() -> S {
    array(string())
}
pub fn chart_datasets() -> S {
    array(object(vec![
        ("label", string(), true),
        ("data", array(number()), false),
        ("color", string(), true),
        ("points", array(chart_point()), true),
        ("colors", array(string()), true),
    ]))
}

/// `BARCHART_NODE_DATA_SCHEMA`.
pub fn barchart_node() -> S {
    object(vec![("chartType", chart_type(), true), ("title", string(), true), ("labels", chart_labels(), false), ("datasets", chart_datasets(), false), ("caption", string(), true)])
}

pub fn plot_functions() -> S {
    array(object(vec![("expression", string_max(500), false), ("label", string(), true), ("color", string(), true)]))
}

/// `PLOT_NODE_DATA_SCHEMA`.
pub fn plot_node() -> S {
    object(vec![
        ("functions", plot_functions(), false),
        ("xMin", number(), true),
        ("xMax", number(), true),
        ("yMin", number(), true),
        ("yMax", number(), true),
        ("title", string(), true),
        ("caption", string(), true),
    ])
}

/// Every field an entry kind may use (`ENTRY_FIELD_SCHEMAS`), in order.
pub fn entry_field(key: &str) -> Option<S> {
    let short = || string_max(500);
    let long = || string_max(20000);
    let opt_short = |k: &'static str| (k, string_max(500), true);
    Some(match key {
        "kind" => S::Enum(ENTRY_KINDS),
        "variant" => string_max(40),
        "name" | "title" | "cc" | "date" | "subject" | "to" | "number" | "issued" | "due" | "author" | "college" | "registrationNumber" => short(),
        "links" => array_max(strict_object(vec![("label", string_max(200), false), ("url", string_max(2000), true)]), 20),
        "question" | "solution" | "billTo" | "notes" => long(),
        "from" => string_max(2000),
        "figures" => array_max(strict_object(vec![opt_short("value"), opt_short("label")]), 12),
        "milestones" => array_max(strict_object(vec![opt_short("date"), ("event", string_max(2000), true)]), 60),
        "signers" => array_max(
            strict_object(vec![
                opt_short("name"),
                opt_short("role"),
                ("image", S::Str { min: None, max: Some(SIGNATURE_IMAGE_MAX), pattern: Some((&SIGNATURE_IMAGE_RE, "A signature image must be a PNG, JPEG, WebP, GIF or SVG data URL")) }, true),
            ]),
            8,
        ),
        "logo" => S::Str { min: None, max: Some(SIGNATURE_IMAGE_MAX), pattern: Some((&SIGNATURE_IMAGE_RE, "A cover logo must be a PNG, JPEG, WebP, GIF or SVG data URL")) },
        "dateLine" => S::Bool,
        "sections" => array_max(
            strict_object(vec![
                opt_short("title"),
                (
                    "entries",
                    array_max(
                        strict_object(vec![
                            opt_short("title"),
                            opt_short("tags"),
                            opt_short("titleRight"),
                            opt_short("subtitle"),
                            opt_short("subtitleRight"),
                            ("bullets", array_max(string_max(2000), 100), true),
                        ]),
                        40,
                    ),
                    true,
                ),
                ("lines", array_max(strict_object(vec![opt_short("label"), ("value", string_max(2000), true)]), 40), true),
            ]),
            20,
        ),
        "currency" => string_max(8),
        "taxRate" => string_max(12),
        "items" => array_max(strict_object(vec![("description", string_max(2000), true), ("quantity", string_max(40), true), ("price", string_max(40), true)]), 200),
        _ => return None,
    })
}

const ENTRY_KEYS: &[&str] = &[
    "kind", "variant", "name", "links", "title", "question", "solution", "figures", "milestones", "author", "college", "registrationNumber", "logo", "to", "from", "cc", "date", "subject", "signers", "dateLine", "sections", "number", "issued", "due", "billTo", "notes", "currency", "taxRate", "items",
];

/// `ENTRY_NODE_DATA_SCHEMA`.
pub fn entry_node() -> S {
    object(ENTRY_KEYS.iter().map(|k| (*k, entry_field(k).unwrap(), *k != "kind")).collect())
}

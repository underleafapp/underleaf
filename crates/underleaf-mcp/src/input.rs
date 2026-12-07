//! Strict per-action input validation, worded like the schema errors agents already know.
//! Every action declares its fields; unknown keys, wrong types and out-of-range values are
//! refused with every problem listed before any handler runs.

use serde_json::{Map, Value};

#[derive(Clone, Copy)]
pub enum Ty {
    Str { min: usize, max: usize },
    Bool,
    Int { min: i64, max: i64 },
    /// An integer above `max` is clamped to it instead of refused.
    ClampedInt { min: i64, max: i64 },
    Obj,
    Arr { max: usize },
    Enum(&'static [&'static str]),
    /// `{kind: "local", path}`
    Target,
    /// `{kind: "local", rootPath}`
    Scope,
    /// The revision an earlier read or write returned: an object, or its digest as a string.
    Revision,
    Any,
    Uuid,
    /// Exactly `true`.
    True,
    /// A format spec: a built-in id or an object.
    StrOrObj { max: usize },
}

#[derive(Clone)]
pub struct Field {
    pub name: &'static str,
    pub ty: Ty,
    pub required: bool,
    pub default: Option<Value>,
}

pub fn req(name: &'static str, ty: Ty) -> Field {
    Field { name, ty, required: true, default: None }
}

pub fn opt(name: &'static str, ty: Ty) -> Field {
    Field { name, ty, required: false, default: None }
}

pub fn with_default(name: &'static str, ty: Ty, default: Value) -> Field {
    Field { name, ty, required: false, default: Some(default) }
}

pub const TARGET: Ty = Ty::Target;
pub const OPERATION_ID: Ty = Ty::Str { min: 1, max: 128 };

fn received(value: Option<&Value>) -> &'static str {
    match value {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Number(_)) => "number",
        Some(Value::String(_)) => "string",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    }
}

fn expected(ty: &Ty) -> &'static str {
    match ty {
        Ty::Str { .. } | Ty::Uuid => "string",
        Ty::Bool | Ty::True => "boolean",
        Ty::Int { .. } | Ty::ClampedInt { .. } => "number",
        Ty::Obj | Ty::Target | Ty::Scope => "object",
        Ty::Arr { .. } => "array",
        Ty::Enum(_) => "string",
        Ty::Revision | Ty::Any | Ty::StrOrObj { .. } => "unknown",
    }
}

fn utf16(s: &str) -> usize {
    s.encode_utf16().count()
}

/// Validates one value, returning the (possibly normalised) value or the problems found.
fn check(ty: &Ty, value: Option<&Value>, path: &str, issues: &mut Vec<String>) -> Option<Value> {
    let wrong = |issues: &mut Vec<String>| {
        issues.push(format!("{path}: Invalid input: expected {}, received {}", expected(ty), received(value)));
        None
    };
    let Some(v) = value else { return wrong(issues) };
    match ty {
        Ty::Any => Some(v.clone()),
        Ty::Bool => v.is_boolean().then(|| v.clone()).or_else(|| wrong(issues)),
        Ty::True => (v == &Value::Bool(true)).then(|| v.clone()).or_else(|| {
            issues.push(format!("{path}: Invalid input: expected true"));
            None
        }),
        Ty::Obj => v.is_object().then(|| v.clone()).or_else(|| wrong(issues)),
        Ty::Str { min, max } => {
            let Some(s) = v.as_str() else { return wrong(issues) };
            let trimmed = s.trim();
            if utf16(trimmed) < *min {
                issues.push(format!("{path}: Too small: expected string to have >={min} characters"));
                return None;
            }
            if utf16(trimmed) > *max {
                issues.push(format!("{path}: Too big: expected string to have <={max} characters"));
                return None;
            }
            Some(Value::String(trimmed.to_string()))
        }
        Ty::Uuid => match v.as_str() {
            Some(s) if uuid::Uuid::parse_str(s).is_ok() => Some(v.clone()),
            Some(_) => {
                issues.push(format!("{path}: Invalid UUID"));
                None
            }
            None => wrong(issues),
        },
        Ty::Int { min, max } | Ty::ClampedInt { min, max } => {
            let Some(n) = v.as_i64().or_else(|| v.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64)) else {
                if v.is_number() {
                    issues.push(format!("{path}: Invalid input: expected int, received number"));
                    return None;
                }
                return wrong(issues);
            };
            if n < *min {
                issues.push(format!("{path}: Too small: expected number to be >={min}"));
                return None;
            }
            if n > *max {
                if matches!(ty, Ty::ClampedInt { .. }) {
                    return Some(Value::from(*max));
                }
                issues.push(format!("{path}: Too big: expected number to be <={max}"));
                return None;
            }
            Some(Value::from(n))
        }
        Ty::Arr { max } => match v.as_array() {
            Some(items) if items.len() > *max => {
                issues.push(format!("{path}: Too big: expected array to have <={max} items"));
                None
            }
            Some(_) => Some(v.clone()),
            None => wrong(issues),
        },
        Ty::Enum(options) => match v.as_str() {
            Some(s) if options.contains(&s) => Some(v.clone()),
            Some(_) => {
                issues.push(format!("{path}: Invalid option: expected one of {}", options.iter().map(|o| format!("\"{o}\"")).collect::<Vec<_>>().join("|")));
                None
            }
            None => wrong(issues),
        },
        Ty::StrOrObj { max } => match v {
            Value::String(s) if (1..=*max).contains(&utf16(s.trim())) => Some(Value::String(s.trim().to_string())),
            Value::String(_) => {
                issues.push(format!("{path}: Invalid input: expected a spec id or object"));
                None
            }
            Value::Object(_) => Some(v.clone()),
            _ => wrong(issues),
        },
        Ty::Target => {
            let Some(map) = v.as_object() else { return wrong(issues) };
            let mut ok = true;
            for key in map.keys().filter(|k| !matches!(k.as_str(), "kind" | "path")) {
                issues.push(format!("{path}: Unrecognized key: \"{key}\""));
                ok = false;
            }
            if map.get("kind").and_then(Value::as_str) != Some("local") {
                issues.push(format!("{path}.kind: Invalid input: expected \"local\""));
                ok = false;
            }
            let mut text = None;
            match map.get("path").and_then(Value::as_str).map(str::trim) {
                Some(p) if !p.is_empty() && utf16(p) <= 4096 && !p.contains('\0') => text = Some(p.to_string()),
                Some(p) if p.contains('\0') => {
                    issues.push(format!("{path}.path: Path must not contain a null byte"));
                    ok = false;
                }
                Some(p) if p.is_empty() => {
                    issues.push(format!("{path}.path: Too small: expected string to have >=1 characters"));
                    ok = false;
                }
                Some(_) => {
                    issues.push(format!("{path}.path: Too big: expected string to have <=4096 characters"));
                    ok = false;
                }
                None => {
                    issues.push(format!("{path}.path: Invalid input: expected string, received {}", received(map.get("path"))));
                    ok = false;
                }
            }
            ok.then(|| serde_json::json!({ "kind": "local", "path": text.unwrap_or_default() }))
        }
        Ty::Scope => {
            let Some(map) = v.as_object() else { return wrong(issues) };
            let mut ok = true;
            for key in map.keys().filter(|k| !matches!(k.as_str(), "kind" | "rootPath")) {
                issues.push(format!("{path}: Unrecognized key: \"{key}\""));
                ok = false;
            }
            if map.get("kind").and_then(Value::as_str) != Some("local") {
                issues.push(format!("{path}.kind: Invalid input: expected \"local\""));
                ok = false;
            }
            let root = map.get("rootPath").and_then(Value::as_str).map(str::trim).filter(|p| !p.is_empty() && utf16(p) <= 4096);
            if root.is_none() {
                issues.push(format!("{path}.rootPath: Invalid input: expected a folder path"));
                ok = false;
            }
            ok.then(|| serde_json::json!({ "kind": "local", "rootPath": root.unwrap_or_default() }))
        }
        Ty::Revision => match v {
            Value::String(_) | Value::Object(_) => Some(v.clone()),
            _ => wrong(issues),
        },
    }
}

/// Validates `input` (without its `action`) against `fields`; every problem is listed.
pub fn validate(fields: &[Field], input: &Map<String, Value>) -> Result<Map<String, Value>, Vec<String>> {
    let mut issues = Vec::new();
    let mut out = Map::new();
    for key in input.keys() {
        if !fields.iter().any(|f| f.name == key) {
            issues.push(format!("(input): Unrecognized key: \"{key}\""));
        }
    }
    for field in fields {
        match input.get(field.name) {
            None => {
                if let Some(default) = &field.default {
                    out.insert(field.name.into(), default.clone());
                } else if field.required {
                    check(&field.ty, None, field.name, &mut issues);
                }
            }
            // `undefined` and absent are the same to a JSON client that sends null for "not set" only where optional.
            Some(Value::Null) if !field.required => {
                if let Some(default) = &field.default {
                    out.insert(field.name.into(), default.clone());
                }
            }
            Some(value) => {
                if let Some(checked) = check(&field.ty, Some(value), field.name, &mut issues) {
                    out.insert(field.name.into(), checked);
                }
            }
        }
    }
    if issues.is_empty() { Ok(out) } else { Err(issues) }
}

/// `name{field?:a|b,...}`, the signature shown to the agent in the error's hint.
pub fn signature(action: &str, fields: &[Field]) -> String {
    let parts: Vec<String> = fields
        .iter()
        .map(|f| {
            let detail = match f.ty {
                Ty::Enum(options) if options.len() <= 8 => format!(":{}", options.join("|")),
                _ => String::new(),
            };
            format!("{}{}{detail}", f.name, if f.required { "" } else { "?" })
        })
        .collect();
    format!("{action}{{{}}}", parts.join(","))
}

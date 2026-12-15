//! Parsing of the fenced visual blocks (`underleaf-md-visual.ts`, reading half).
//!
//! Mermaid, chart, plot and entry fences are read here, with the same leniency
//! as the TypeScript codec (other libraries' field names are read as the
//! block's own and reported). Drawings are not ported yet; their fences are
//! kept as a code block with an error saying so.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Value, json};

use crate::preprocess::CapturedFence;
use underleaf_document::function_expression::compile_expression;
use underleaf_document::schema::{barchart_node, check, entry_node, plot_node};

use crate::shared::{Diagnostic, Json, WRITABLE_ID, js_trim};

static ID_IN_INFO: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\{#([^\s{}\\]{1,256})\}").unwrap());
static ATTRIBUTE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"([A-Za-z][A-Za-z0-9]*)=("(?:[^"\\]|\\.)*"|[^\s"{}]+)"#).unwrap());

pub struct VisualFence {
    pub node: Json,
    pub id: Option<String>,
    pub diagnostics: Vec<Diagnostic>,
}

fn code_fallback(fence: &CapturedFence, language: &str) -> Json {
    let lines: Vec<Value> = fence.body.split('\n').map(|l| json!({ "type": "code_line", "children": [{ "text": l }] })).collect();
    let mut node = Json::new();
    node.insert("type".into(), "code_block".into());
    node.insert("lang".into(), language.into());
    node.insert("children".into(), Value::Array(lines));
    node
}

fn parse_attributes(info: &str) -> Json {
    let mut attributes = Json::new();
    let cleaned = ID_IN_INFO.replace_all(info, "");
    for m in ATTRIBUTE.captures_iter(&cleaned) {
        let raw = &m[2];
        let value = serde_json::from_str::<Value>(raw).unwrap_or_else(|_| Value::String(raw.to_string()));
        attributes.insert(m[1].to_string(), value);
    }
    attributes
}

fn mermaid_issue(node: &Json) -> Option<String> {
    let is_str = |v: Option<&Value>| v.is_none_or(Value::is_string);
    if !node.get("source").is_some_and(Value::is_string) {
        return Some("Invalid input: expected string, received undefined".into());
    }
    let terminal = node.get("type").and_then(Value::as_str) == Some("terminal");
    if let Some(theme) = node.get("theme") {
        if terminal {
            if !matches!(theme.as_str(), Some("dark" | "light")) {
                return Some("Invalid option: expected one of \"dark\"|\"light\"".into());
            }
        } else if !matches!(theme.as_str(), Some("default" | "neutral" | "forest" | "dark")) {
            return Some("Invalid option: expected one of \"default\"|\"neutral\"|\"forest\"|\"dark\"".into());
        }
    }
    if terminal {
        if !is_str(node.get("title")) {
            return Some("Invalid input: expected string".into());
        }
        if let Some(chrome) = node.get("chrome") {
            if !matches!(chrome.as_str(), Some("mac" | "plain" | "none")) {
                return Some("Invalid option: expected one of \"mac\"|\"plain\"|\"none\"".into());
            }
        }
    }
    if !is_str(node.get("caption")) {
        return Some("Invalid input: expected string".into());
    }
    if let Some(width) = node.get("width") {
        let ok = width.as_f64().is_some_and(|n| n > 0.0) || width.as_str().is_some_and(|s| !js_trim(s).is_empty() && js_trim(s).chars().count() <= 128);
        if !ok {
            return Some("Invalid input".into());
        }
    }
    if let Some(align) = node.get("align") {
        if !matches!(align.as_str(), Some("center" | "left" | "right" | "justify" | "start" | "end")) {
            return Some("Invalid option: expected one of \"center\"|\"left\"|\"right\"|\"justify\"|\"start\"|\"end\"".into());
        }
    }
    None
}

const STRUCTURAL: [&str; 3] = ["id", "type", "children"];
const CHART_TYPES: [&str; 8] = ["bar", "horizontalBar", "stackedBar", "line", "area", "scatter", "pie", "donut"];
const CHART_RENAMES: [(&str, &str); 4] = [("xLabel", "xAxisLabel"), ("yLabel", "yAxisLabel"), ("categories", "labels"), ("series", "datasets")];
const CHART_FIELDS: [&str; 15] = ["chartType", "title", "labels", "datasets", "caption", "xAxisLabel", "yAxisLabel", "showValues", "showLegend", "showGrid", "beginAtZero", "barRadius", "width", "align", "colors"];
const PLOT_FIELDS: [&str; 13] = ["functions", "xMin", "xMax", "yMin", "yMax", "title", "caption", "xAxisLabel", "yAxisLabel", "showGrid", "showLegend", "width", "align"];

fn field_hint(key: &str) -> Option<&'static str> {
    Some(match key {
        "x" | "range" | "domain" | "xRange" | "xrange" => "xMin and xMax",
        "yRange" => "yMin and yMax",
        "type" | "kind" => "chartType",
        "data" | "series" => "datasets",
        "categories" => "labels",
        "xLabel" => "xAxisLabel",
        "yLabel" => "yAxisLabel",
        "legend" => "showLegend",
        "grid" => "showGrid",
        "shape" | "elements" => "shapes",
        _ => return None,
    })
}

fn is_empty_void_children(children: Option<&Value>) -> bool {
    matches!(children, Some(Value::Array(a)) if a.len() == 1 && a[0].as_object().is_some_and(|o| o.len() == 1 && o.get("text") == Some(&Value::String(String::new()))))
}

fn is_structural(map: &Json) -> bool {
    map.keys().any(|k| STRUCTURAL.contains(&k.as_str()))
}

fn series_fields(series: Value) -> Value {
    let Value::Object(mut next) = series else { return series };
    if next.get("name").is_some_and(Value::is_string) && !next.contains_key("label") {
        let name = next.shift_remove("name").unwrap();
        next.insert("label".into(), name);
    }
    for alias in ["values", "y", "points_y"] {
        if next.get(alias).is_some_and(Value::is_array) && !next.contains_key("data") {
            let v = next.shift_remove(alias).unwrap();
            next.insert("data".into(), v);
        }
    }
    // A scatter series is its points; `data` is for the other chart types.
    if next.get("points").is_some_and(Value::is_array) && !next.contains_key("data") {
        next.insert("data".into(), json!([]));
    }
    Value::Object(next)
}

/// Entry fields are all text: a number (`"quantity": 2`, `"taxRate": 19`) is read as its digits, and
/// `tags` written as a list as one comma-separated line (`entryStrings`).
fn entry_strings(value: &mut Value, depth: usize) {
    if depth > 8 {
        return;
    }
    match value {
        Value::Number(n) => {
            let f = n.as_f64().unwrap_or_default();
            *value = Value::String(if f.fract() == 0.0 && f.abs() < 1e15 { format!("{}", f as i64) } else { format!("{f}") });
        }
        Value::Array(items) => items.iter_mut().for_each(|item| entry_strings(item, depth + 1)),
        Value::Object(map) => {
            for (key, item) in map.iter_mut() {
                if key == "tags" && item.as_array().is_some_and(|tags| tags.iter().all(Value::is_string)) {
                    let joined: Vec<&str> = item.as_array().unwrap().iter().filter_map(Value::as_str).collect();
                    *item = Value::String(joined.join(", "));
                } else {
                    entry_strings(item, depth + 1);
                }
            }
        }
        _ => {}
    }
}

fn take_writable_id(fields: &mut Json) -> Option<String> {
    let id = fields.get("id").and_then(Value::as_str).filter(|s| WRITABLE_ID.is_match(s)).map(str::to_string)?;
    fields.shift_remove("id");
    Some(id)
}

/// Chart.js and Vega habits read as the chart's own fields.
fn lenient_chart(body: &Json) -> (Json, Option<String>) {
    let mut fields = body.clone();
    if matches!(fields.get("type").and_then(Value::as_str), Some("barchart" | "chart")) {
        fields.shift_remove("type");
    }
    for key in ["type", "kind"] {
        if fields.get(key).and_then(Value::as_str).is_some_and(|s| CHART_TYPES.contains(&s)) && !fields.contains_key("chartType") {
            let v = fields.shift_remove(key).unwrap();
            fields.insert("chartType".into(), v);
        }
    }
    for (from, to) in CHART_RENAMES {
        if fields.contains_key(from) && !fields.contains_key(to) {
            let v = fields.shift_remove(from).unwrap();
            fields.insert(to.into(), v);
        }
    }
    for (from, to) in [("legend", "showLegend"), ("grid", "showGrid")] {
        if fields.get(from).is_some_and(Value::is_boolean) && !fields.contains_key(to) {
            let v = fields.shift_remove(from).unwrap();
            fields.insert(to.into(), v);
        }
    }
    for axis in ["x", "y"] {
        let (key, label) = (format!("{axis}Axis"), format!("{axis}AxisLabel"));
        let title = fields.get(&key).and_then(Value::as_object).and_then(|o| match o.get("title") {
            Some(t) if !t.is_null() => Some(t.clone()),
            _ => o.get("label").cloned(),
        });
        if let Some(Value::String(t)) = title {
            if !fields.contains_key(&label) {
                fields.insert(label, Value::String(t));
                fields.shift_remove(&key);
            }
        }
    }
    if let Some(Value::Array(sets)) = fields.get_mut("datasets") {
        *sets = std::mem::take(sets).into_iter().map(series_fields).collect();
    }
    if is_empty_void_children(fields.get("children")) {
        fields.shift_remove("children");
    }
    let id = take_writable_id(&mut fields);
    (fields, id)
}

/// Field names in a fence body and its series items.
fn field_names(body: &Json) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    let mut add = |n: String| {
        if !names.contains(&n) {
            names.push(n);
        }
    };
    for k in body.keys().filter(|k| !STRUCTURAL.contains(&k.as_str())) {
        add(k.clone());
    }
    for list in ["datasets", "series", "functions", "curves"] {
        if let Some(Value::Array(items)) = body.get(list) {
            for item in items.iter().filter_map(Value::as_object) {
                for key in item.keys() {
                    add(format!("{}.{key}", if list == "series" || list == "datasets" { "series" } else { "function" }));
                }
            }
        }
    }
    names
}

fn note_aliases(kind: &str, written: &Value, read: &Json, notes: &mut Vec<Diagnostic>) {
    let Some(written) = written.as_object() else { return };
    let (before, after) = (field_names(written), field_names(read));
    let gone: Vec<String> = before.iter().filter(|n| !after.contains(n)).cloned().collect();
    let added: Vec<String> = after.iter().filter(|n| !before.contains(n)).cloned().collect();
    if gone.is_empty() {
        return;
    }
    let plain = |names: &[String]| names.iter().map(|n| n.strip_prefix("series.").or_else(|| n.strip_prefix("function.")).unwrap_or(n).to_string()).collect::<Vec<_>>().join(", ");
    let added_text = plain(&added);
    notes.push(Diagnostic::new(
        "markdown-fence-fields-renamed",
        "info",
        format!(
            "The {kind} fence's {} {} read as {}. Write {kind} fields with these names.",
            plain(&gone),
            if gone.len() == 1 { "was" } else { "were" },
            if added_text.is_empty() { "the matching fields".to_string() } else { added_text }
        ),
    ));
}

fn unknown_field_note(kind: &str, node: &Json) -> Option<Diagnostic> {
    let known: &[&str] = match node.get("type").and_then(Value::as_str) {
        Some("barchart") => &CHART_FIELDS,
        Some("plot") => &PLOT_FIELDS,
        _ => return None,
    };
    let unknown: Vec<&String> = node.keys().filter(|k| *k != "type" && *k != "children" && !known.contains(&k.as_str())).collect();
    if unknown.is_empty() {
        return None;
    }
    let hints: Vec<String> = unknown.iter().map(|k| field_hint(k).map_or_else(|| (*k).clone(), |h| format!("{k} (use {h})"))).collect();
    let plural = unknown.len() != 1;
    let mut cap = kind.chars();
    let cap = cap.next().map(|c| c.to_uppercase().collect::<String>() + cap.as_str()).unwrap_or_default();
    Some(Diagnostic::new(
        "markdown-fence-field-unknown",
        "warning",
        format!(
            "The {kind} fence has field{} {} that {kind}s do not use, so {} nothing. {cap} fields: {}.",
            if plural { "s" } else { "" },
            hints.join(", "),
            if plural { "they do" } else { "it does" },
            known.join(", ")
        ),
    ))
}

fn normalize_plot_aliases(fields: &mut Json) {
    let range = |v: Option<&Value>| -> Option<[Value; 2]> {
        match v? {
            Value::Array(a) if a.len() == 2 && a.iter().all(Value::is_number) => Some([a[0].clone(), a[1].clone()]),
            Value::Object(o) if o.get("min").is_some_and(Value::is_number) && o.get("max").is_some_and(Value::is_number) => Some([o["min"].clone(), o["max"].clone()]),
            _ => None,
        }
    };
    for axis in ["x", "y"] {
        let (lower, upper) = (format!("{axis}Min"), format!("{axis}Max"));
        let mut aliases = vec![axis.to_string(), format!("{axis}Range"), format!("{axis}Domain")];
        aliases.push(if axis == "x" { "domain".into() } else { "range".into() });
        for alias in aliases {
            let Some([lo, hi]) = range(fields.get(&alias)) else { continue };
            if !fields.contains_key(&lower) {
                fields.insert(lower.clone(), lo);
            }
            if !fields.contains_key(&upper) {
                fields.insert(upper.clone(), hi);
            }
            fields.shift_remove(&alias);
        }
    }
    if let Some(Value::Array(functions)) = fields.get_mut("functions") {
        let first: Vec<Value> = std::mem::take(functions)
            .into_iter()
            .map(|f| {
                let Value::Object(mut o) = f else { return f };
                if o.get("expression").is_some_and(Value::is_string) {
                    return Value::Object(o);
                }
                let expression = ["fn", "expr", "f"].iter().find_map(|k| o.get(*k).filter(|v| v.is_string()).cloned());
                match expression {
                    Some(e) => {
                        for k in ["fn", "expr", "f"] {
                            o.shift_remove(k);
                        }
                        o.insert("expression".into(), e);
                        Value::Object(o)
                    }
                    None => Value::Object(o),
                }
            })
            .collect();
        *functions = first
            .into_iter()
            .map(|f| match f {
                Value::Object(mut o) if o.get("name").is_some_and(Value::is_string) && !o.contains_key("label") => {
                    let name = o.shift_remove("name").unwrap();
                    o.insert("label".into(), name);
                    Value::Object(o)
                }
                other => other,
            })
            .collect();
    }
}

static BEFORE_SEMICOLON: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+;").unwrap());

fn invalid_message(kind: &str, issue: &underleaf_document::schema::Issue) -> String {
    let text = format!("The {kind} fence is invalid: {} {}; it was kept as a code block.", issue.path.join("."), issue.message);
    BEFORE_SEMICOLON.replace(&text, ";").into_owned()
}

/// Parses a ```mermaid, ```chart, ```plot or ```entry fence into its node.
pub fn parse_visual_fence(kind: &str, fence: &CapturedFence) -> VisualFence {
    let mut id = ID_IN_INFO.captures(&fence.info).map(|c| c[1].to_string());
    // A refused figure keeps its id on the code block it becomes, so references to it still resolve
    // and the agent can fix the fence in place.
    let kept_id = id.clone();
    let reject = |message: String, language: &str| VisualFence {
        node: code_fallback(fence, language),
        id: kept_id.clone(),
        diagnostics: vec![Diagnostic::new("markdown-fence-invalid", "error", message)],
    };
    let attributes = parse_attributes(&fence.info);
    let defaults: Json = if kind == "mermaid" || kind == "terminal" || kind == "entry" {
        Json::new()
    } else {
        ["caption", "width"].iter().filter_map(|k| attributes.get(*k).filter(|v| v.is_string()).map(|v| ((*k).to_string(), v.clone()))).collect()
    };
    let ignored: Vec<&String> = if kind == "mermaid" || kind == "terminal" { vec![] } else { attributes.keys().filter(|k| !defaults.contains_key(*k)).collect() };
    let harmless = kind == "entry" && ignored.iter().all(|k| *k == "caption" || *k == "width");
    let mut notes: Vec<Diagnostic> = Vec::new();
    if !ignored.is_empty() {
        notes.push(Diagnostic::new(
            "markdown-fence-attribute-ignored",
            if harmless { "info" } else { "warning" },
            format!(
                "The {kind} fence ignored {} in its info string{}; put other fields in the JSON body.",
                ignored.iter().map(|k| format!("{k}=")).collect::<Vec<_>>().join(", "),
                if kind == "entry" { "" } else { " (it takes caption= and width=)" }
            ),
        ));
    }

    if kind == "mermaid" || kind == "terminal" {
        let mut node = Json::new();
        node.insert("type".into(), kind.into());
        node.extend(attributes);
        node.insert("source".into(), Value::String(fence.body.clone()));
        if let Some(issue) = mermaid_issue(&node) {
            return reject(format!("The {kind} fence attributes are invalid: {issue}; it was kept as a code block."), kind);
        }
        node.insert("children".into(), json!([{ "text": "" }]));
        return VisualFence { node, id, diagnostics: notes };
    }
    if !matches!(kind, "chart" | "plot" | "entry" | "drawing") {
        return reject(format!("The {kind} fence is not supported by this engine yet; it was kept as a code block."), "json");
    }

    let body: Value = match serde_json::from_str(&fence.body) {
        Ok(v) => v,
        Err(e) => return reject(format!("The {kind} fence is not valid JSON ({e}); it was kept as a code block."), "json"),
    };
    let with_id = |mut node: Json, id: Option<String>, mut notes: Vec<Diagnostic>| {
        if let Some(note) = unknown_field_note(kind, &node) {
            notes.push(note);
        }
        node.insert("children".into(), json!([{ "text": "" }]));
        VisualFence { node, id, diagnostics: notes }
    };

    match kind {
        "drawing" => {
            // A bare array is shorthand for { "shapes": [...] }.
            let fields = match &body {
                Value::Array(_) => Json::from_iter([("shapes".to_string(), body.clone())]),
                Value::Object(o) => o.clone(),
                _ => return reject("The drawing fence must hold a shapes array or an object with \"shapes\"; it was kept as a code block.".into(), "json"),
            };
            let mut fields = fields;
            if let Some(found) = take_writable_id(&mut fields) {
                id.get_or_insert(found);
            }
            if fields.contains_key("strokes") || is_structural(&fields) {
                return reject("The drawing fence holds shapes, not strokes or node structure; it was kept as a code block.".into(), "json");
            }
            let Some(shapes) = fields.get("shapes").and_then(Value::as_array) else {
                return reject("The drawing fence is invalid: shapes is required; it was kept as a code block.".into(), "json");
            };
            if let Some(issue) = check(&underleaf_document::node_schemas::drawing_shapes(), &Value::Array(shapes.clone())) {
                return reject(invalid_message("drawing", &issue), "json");
            }
            let mut node = Json::new();
            node.insert("type".into(), "drawing".into());
            node.extend(defaults);
            node.extend(fields);
            node.insert("strokes".into(), json!([]));
            let mut value = Value::Object(node);
            underleaf_document::drawing_shapes::with_compiled_shapes(&mut value);
            let Value::Object(node) = value else { unreachable!() };
            with_id(node, id, notes)
        }
        "plot" => {
            let Value::Object(object) = &body else { return reject("The plot fence must hold one JSON object with \"functions\"; it was kept as a code block.".into(), "json") };
            let mut fields = object.clone();
            if fields.get("type").and_then(Value::as_str) == Some("plot") {
                fields.shift_remove("type");
            }
            if is_empty_void_children(fields.get("children")) {
                fields.shift_remove("children");
            }
            if let Some(found) = take_writable_id(&mut fields) {
                id.get_or_insert(found);
            }
            if is_structural(&fields) {
                return reject("The plot fence holds plot fields only (no id, type or children); put the ID in the fence info as {#id}.".into(), "json");
            }
            for alias in ["series", "curves", "functions_"] {
                if !fields.contains_key("functions") && fields.get(alias).is_some_and(Value::is_array) {
                    let v = fields.shift_remove(alias).unwrap();
                    fields.insert("functions".into(), v);
                }
            }
            if let Some(Value::Array(functions)) = fields.get_mut("functions") {
                *functions = std::mem::take(functions).into_iter().map(|f| if f.is_string() { json!({ "expression": f }) } else { f }).collect();
            }
            normalize_plot_aliases(&mut fields);
            note_aliases("plot", &body, &fields, &mut notes);
            let mut node = Json::new();
            node.insert("type".into(), "plot".into());
            node.extend(defaults);
            node.extend(fields);
            if let Some(issue) = check(&plot_node(), &Value::Object(node.clone())) {
                return reject(invalid_message("plot", &issue), "json");
            }
            let bad = node["functions"].as_array().unwrap().iter().filter_map(|f| f["expression"].as_str()).find_map(|e| compile_expression(e).err().map(|err| (e.to_string(), err)));
            if let Some((expression, error)) = bad {
                return reject(format!("The plot function \"{expression}\" does not read: {error} It was kept as a code block."), "json");
            }
            with_id(node, id, notes)
        }
        "entry" => {
            let Value::Object(object) = &body else { return reject("The entry fence must hold one JSON object of fields with a \"kind\"; it was kept as a code block.".into(), "json") };
            let mut fields = object.clone();
            if fields.get("type").and_then(Value::as_str) == Some("entry") {
                fields.shift_remove("type");
            }
            if is_empty_void_children(fields.get("children")) {
                fields.shift_remove("children");
            }
            if let Some(found) = take_writable_id(&mut fields) {
                id.get_or_insert(found);
            }
            if is_structural(&fields) {
                return reject("The entry fence holds entry fields only (no id, type or children); put the ID in the fence info as {#id}.".into(), "json");
            }
            let mut fields = Value::Object(fields);
            entry_strings(&mut fields, 0);
            let Value::Object(fields) = fields else { unreachable!() };
            let mut node = Json::new();
            node.insert("type".into(), "entry".into());
            node.extend(fields);
            match check(&entry_node(), &Value::Object(node.clone())) {
                None => with_id(node, id, notes),
                Some(issue) => reject(invalid_message("entry", &issue), "json"),
            }
        }
        _ => {
            let Value::Object(object) = &body else { return reject("The chart fence must hold one JSON object of chart fields; it was kept as a code block.".into(), "json") };
            let (fields, lenient_id) = lenient_chart(object);
            note_aliases("chart", &body, &fields, &mut notes);
            if id.is_none() {
                id = lenient_id;
            }
            if is_structural(&fields) {
                return reject("The chart fence holds chart fields only (no id, type or children); put the ID in the fence info as {#id}.".into(), "json");
            }
            let mut node = Json::new();
            node.insert("type".into(), "barchart".into());
            node.insert("labels".into(), json!([]));
            node.insert("datasets".into(), json!([]));
            node.extend(defaults);
            node.extend(fields);
            match check(&barchart_node(), &Value::Object(node.clone())) {
                None => with_id(node, id, notes),
                Some(issue) => reject(invalid_message("chart", &issue), "json"),
            }
        }
    }
}

//! Inline AI: rewrite a paragraph, fix a table, draw a diagram. The prompts, output cleanup and the
//! checks on table and chart answers match the TypeScript source (`tests/inline-ai.json`); the model
//! call itself is one agent run with no tools, passed in as `complete`.

use regex::Regex;
use serde_json::{Map, Number, Value};
use std::sync::OnceLock;

pub const TEXT_MAX: usize = 50_000;
const CONTEXTS: [&str; 6] = ["text", "code", "math", "table", "chart", "mermaid"];
const MAX_TABLE_ROWS: usize = 200;
const MAX_TABLE_COLS: usize = 30;
const MAX_CELL_CHARS: usize = 500;
const MAX_CHART_LABELS: usize = 50;
const MAX_CHART_DATASETS: usize = 10;
const MAX_CHART_MAGNITUDE: f64 = 1e9;
const MAX_STRUCTURED_DATA: usize = 64_000;
const MAX_STRUCTURED_ATTEMPTS: usize = 2;

#[derive(Debug, Clone, PartialEq)]
pub struct InlineAiError {
    pub status: u16,
    pub message: String,
}

impl InlineAiError {
    fn new(status: u16, message: impl Into<String>) -> Self {
        Self { status, message: message.into() }
    }
}

#[derive(Debug, Clone, Default)]
pub struct InlineAiRequest {
    pub text: Option<String>,
    pub action: String,
    pub prompt: Option<String>,
    pub context: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct InlineAiOutput {
    pub result: String,
    pub data: Option<Value>,
}

fn system_prompt(action: &str) -> Option<&'static str> {
    Some(match action {
        "rewrite" => "Rewrite the following text to improve clarity, flow, and structure. Keep the same meaning and approximate length. Return ONLY the rewritten text without any explanation, prefixes, or labels.",
        "grammar" => "Fix all grammar, spelling, punctuation, and syntax errors in the following text. Preserve the original meaning, tone, and style. Return ONLY the corrected text without any explanation, prefixes, or labels.",
        "summarize" => "Summarize the following text concisely while preserving all key information and main points. Return ONLY the summary without any explanation, prefixes, or labels.",
        "formal" => "Rewrite the following text in a formal academic style using appropriate vocabulary, precise language, and professional tone. Return ONLY the rewritten text without any explanation, prefixes, or labels.",
        "optimize" => "Optimize the following code for performance and efficiency while preserving its exact behavior and output. Avoid micro-optimizations that reduce readability. Return ONLY the optimized code without any explanation, prefixes, or labels.",
        "simplify" => "Simplify the following code by removing unnecessary complexity, duplication, and verbosity while preserving its exact behavior and output. Return ONLY the simplified code without any explanation, prefixes, or labels.",
        "comment" => "Add helpful comments, docstrings, and JSDoc to the following code to make it easier to understand, while preserving its exact behavior and output. Avoid trivial or redundant comments. Return ONLY the code with comments without any explanation, prefixes, or labels.",
        "decomment" => "Remove all comments and docstrings from the following code while preserving its exact behavior and output. Return ONLY the code without any explanation, prefixes, or labels.",
        "custom" => "",
        _ => return None,
    })
}

fn context_instruction(context: &str) -> &'static str {
    match context {
        "code" => "The content is source code. Respond with ONLY the raw code — no markdown fences, no explanations, no backticks, no labels.",
        "math" => "The content is a math equation. Respond with ONLY a valid LaTeX math expression (KaTeX-compatible, e.g. \\frac, \\sqrt, \\sum) — no $ or $$ delimiters, no markdown code fences, no explanations, prefixes, or labels.",
        "table" => "The content is a table serialized as JSON with shape {\"headers\": [\"string\"], \"rows\": [[\"string\"]]}. Respond with ONLY a valid JSON object matching exactly that shape — no markdown code fences, no backticks, no labels, no explanations. Every row must have exactly as many cells as the headers array. Use plain text in cells, not markdown.",
        "chart" => "The content is a bar chart serialized as JSON with shape {\"title\": \"string\", \"labels\": [\"string\"], \"datasets\": [{\"label\": \"string\", \"data\": [number]}]}. Respond with ONLY a valid JSON object matching exactly that shape — no markdown code fences, no backticks, no labels, no explanations. Every dataset's \"data\" array must have exactly the same number of numeric values as \"labels\". Do not quote numeric values.",
        "mermaid" => "The content is a Mermaid diagram definition. Respond with ONLY valid Mermaid DSL source code — no markdown code fences, no backticks, no labels, no explanations, no prose. When asked to generate a new diagram, output the complete Mermaid DSL for the requested diagram type (e.g. flowchart, sequenceDiagram, classDiagram, stateDiagram, gantt, pie). Keep a new diagram to about 12 nodes with short labels. Preserve the existing diagram type and semantics unless the user asks to change them.",
        _ => "",
    }
}

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("pattern"))
}

fn fence_re() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    re(&R, r"(?s)^```[^\n]*\n(.*?)\n?```$")
}

fn math_label_re() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    re(&R, r"(?i)^(?:latex|tex|typst|result|equation|math|answer|solution)\s*:\s*")
}

pub fn sanitize_math_result(raw: &str) -> String {
    let mut out = raw.trim().to_string();
    if let Some(c) = fence_re().captures(&out) {
        out = c[1].trim().to_string();
    } else if out.starts_with("```") && out.ends_with("```") && out.len() >= 6 {
        out = out[3..out.len() - 3].trim().to_string();
    }
    out = math_label_re().replace(&out, "").trim().to_string();
    let count = |s: &str, sub: &str| s.matches(sub).count();
    let strip = |s: &str, n: usize| s[n..s.len() - n].trim().to_string();
    if out.starts_with("$$") && out.ends_with("$$") && out.len() >= 4 && count(&out, "$") == 4 {
        out = strip(&out, 2);
    } else if out.starts_with('$') && out.ends_with('$') && out.len() >= 2 && count(&out, "$") == 2 {
        out = strip(&out, 1);
    } else if out.starts_with("\\[") && out.ends_with("\\]") && out.len() >= 4 && count(&out, "\\[") == 1 && count(&out, "\\]") == 1 {
        out = strip(&out, 2);
    } else if out.starts_with("\\(") && out.ends_with("\\)") && out.len() >= 4 && count(&out, "\\(") == 1 && count(&out, "\\)") == 1 {
        out = strip(&out, 2);
    }
    math_label_re().replace(&out, "").trim().to_string()
}

pub fn sanitize_mermaid_result(raw: &str) -> String {
    static OPEN: OnceLock<Regex> = OnceLock::new();
    static CLOSE: OnceLock<Regex> = OnceLock::new();
    let open_re = re(&OPEN, r"^(`{3,}|~{3,}|`)[^\n]*\n");
    let close_re = re(&CLOSE, r"(?m)^\s*(`{3,}|~{3,}|`)\s*$");
    let out = raw.trim();
    let Some(open) = open_re.captures(out) else { return out.to_string() };
    let mut body = out[open.get(0).unwrap().end()..].to_string();
    if let Some(close) = close_re.find(&body) {
        body.truncate(close.start());
    } else {
        let marker = open.get(1).unwrap().as_str();
        let ch = marker.chars().next().unwrap();
        let min = if marker.len() > 1 { 2 } else { 1 };
        let trailing = Regex::new(&format!(r"{}{{{},}}\s*$", regex::escape(&ch.to_string()), min)).unwrap();
        body = trailing.replace(&body, "").to_string();
    }
    body.trim().to_string()
}

fn label_prefix_re() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    re(&R, r"(?i)^(?:json|table|chart|data|output|result|answer|solution)\s*:\s*")
}

fn try_parse(value: &str) -> Option<Value> {
    match serde_json::from_str::<Value>(value) {
        Ok(Value::Null) | Err(_) => None,
        Ok(v) => Some(v),
    }
}

/// The first JSON value in a model answer: bare, fenced, after a label, or inside prose.
pub fn extract_json(raw: &str) -> Option<Value> {
    let mut out = raw.trim().to_string();
    if out.is_empty() {
        return None;
    }
    if let Some(c) = fence_re().captures(&out) {
        out = c[1].trim().to_string();
    } else if out.starts_with("```") && out.ends_with("```") && out.len() >= 6 {
        out = out[3..out.len() - 3].trim().to_string();
    }
    let mut guard = 0;
    while label_prefix_re().is_match(&out) && guard < 5 {
        out = label_prefix_re().replace(&out, "").to_string();
        guard += 1;
    }
    if let Some(v) = try_parse(&out) {
        return Some(v);
    }
    // Each opening bracket starts a scan to the end, so only the first few are tried: an answer of
    // nothing but brackets is otherwise quadratic (400,000 of them took minutes to reject).
    let bytes = out.as_bytes();
    let mut tries = 0;
    for start in 0..bytes.len() {
        let open = bytes[start];
        if open != b'{' && open != b'[' {
            continue;
        }
        tries += 1;
        if tries > 32 {
            break;
        }
        let close = if open == b'{' { b'}' } else { b']' };
        let (mut depth, mut in_string, mut escaped) = (0i32, false, false);
        for i in start..bytes.len() {
            let ch = bytes[i];
            if in_string {
                if escaped {
                    escaped = false;
                } else if ch == b'\\' {
                    escaped = true;
                } else if ch == b'"' {
                    in_string = false;
                }
                continue;
            }
            if ch == b'"' {
                in_string = true;
            } else if ch == open {
                depth += 1;
            } else if ch == close {
                depth -= 1;
                if depth == 0 {
                    if let Some(v) = try_parse(&out[start..=i]) {
                        return Some(v);
                    }
                    break;
                }
            }
        }
    }
    None
}

fn units(s: &str) -> usize {
    s.encode_utf16().count()
}

/// The answer, or the first thing wrong with it, worded for the model's retry.
pub type Structured = Result<Value, String>;

fn trimmed_strings(value: &Value) -> Option<Vec<String>> {
    value.as_array()?.iter().map(|v| v.as_str().map(|s| s.trim().to_string())).collect()
}

fn parse_table(map: &Map<String, Value>) -> Structured {
    let headers: Vec<String> = match map.get("headers") {
        None => vec![],
        Some(v) => {
            let Some(items) = v.as_array() else { return Err("'headers' must be an array of strings".into()) };
            let mut out = vec![];
            for item in items {
                let Some(s) = item.as_str() else { return Err("'headers' must be an array of strings".into()) };
                let s = s.trim();
                if units(s) > MAX_CELL_CHARS {
                    return Err(format!("a header exceeds {MAX_CELL_CHARS} characters"));
                }
                out.push(s.to_string());
            }
            if out.len() > MAX_TABLE_COLS {
                return Err(format!("'headers' has {} columns; maximum is {MAX_TABLE_COLS}", out.len()));
            }
            out
        }
    };
    let rows: Vec<Vec<String>> = match map.get("rows") {
        None => vec![],
        Some(v) => {
            let Some(items) = v.as_array() else { return Err("'rows' must be an array of rows".into()) };
            let mut out = vec![];
            for (i, row) in items.iter().enumerate() {
                let n = i + 1;
                let Some(cells) = row.as_array() else { return Err(format!("row {n} must be an array of strings")) };
                let mut r = vec![];
                for cell in cells {
                    let Some(s) = cell.as_str() else { return Err(format!("row {n} must be an array of strings")) };
                    let s = s.trim();
                    if units(s) > MAX_CELL_CHARS {
                        return Err(format!("row {n} has a cell exceeding {MAX_CELL_CHARS} characters"));
                    }
                    r.push(s.to_string());
                }
                if r.len() > MAX_TABLE_COLS {
                    return Err(format!("row {n} has {} columns; maximum is {MAX_TABLE_COLS}", r.len()));
                }
                out.push(r);
            }
            if out.len() > MAX_TABLE_ROWS {
                return Err(format!("table has {} rows; maximum is {MAX_TABLE_ROWS}", out.len()));
            }
            out
        }
    };
    if headers.is_empty() && rows.is_empty() {
        return Err("must include at least one header or one row".into());
    }
    let columns = if !headers.is_empty() { headers.len() } else { rows.first().map_or(0, Vec::len) };
    for (i, row) in rows.iter().enumerate() {
        if row.len() != columns {
            return Err(format!("row {} has {} columns but expected {columns}", i + 1, row.len()));
        }
    }
    let data = serde_json::json!({ "headers": headers, "rows": rows });
    if data.to_string().len() > MAX_STRUCTURED_DATA {
        return Err("result is too large".into());
    }
    Ok(data)
}

fn plain_number(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 1e15 {
        Value::Number(Number::from(n as i64))
    } else {
        Number::from_f64(n).map_or(Value::Null, Value::Number)
    }
}

fn parse_chart(map: &Map<String, Value>) -> Structured {
    let title = match map.get("title") {
        None => String::new(),
        Some(v) => {
            let Some(s) = v.as_str() else { return Err("'title' must be a string".into()) };
            let s = s.trim();
            if units(s) > 500 {
                return Err("'title' exceeds 500 characters".into());
            }
            s.to_string()
        }
    };
    let Some(labels) = map.get("labels").and_then(trimmed_strings) else { return Err("'labels' must be an array of strings".into()) };
    if labels.is_empty() {
        return Err("'labels' must contain at least one label".into());
    }
    if labels.len() > MAX_CHART_LABELS {
        return Err(format!("'labels' has {} entries; maximum is {MAX_CHART_LABELS}", labels.len()));
    }
    let Some(items) = map.get("datasets").and_then(Value::as_array) else { return Err("'datasets' must be an array".into()) };
    let mut datasets: Vec<(String, Vec<f64>)> = vec![];
    for (i, item) in items.iter().enumerate() {
        let n = i + 1;
        let Some(object) = item.as_object() else { return Err(format!("dataset {n} must be an object with 'label' and 'data'")) };
        let Some(label) = object.get("label").and_then(Value::as_str) else { return Err(format!("dataset {n} 'label' must be a string")) };
        let Some(data) = object.get("data").and_then(Value::as_array).and_then(|a| a.iter().map(Value::as_f64).collect::<Option<Vec<f64>>>()) else {
            return Err(format!("dataset {n} 'data' must be an array of numbers"));
        };
        datasets.push((label.trim().to_string(), data));
    }
    if datasets.is_empty() {
        return Err("'datasets' must contain at least one dataset".into());
    }
    if datasets.len() > MAX_CHART_DATASETS {
        return Err(format!("'datasets' has {} entries; maximum is {MAX_CHART_DATASETS}", datasets.len()));
    }
    for (label, data) in &datasets {
        if data.len() != labels.len() {
            return Err(format!("dataset \"{label}\" has {} data points but expected {}", data.len(), labels.len()));
        }
        if data.iter().any(|v| v.abs() > MAX_CHART_MAGNITUDE) {
            return Err(format!("dataset \"{label}\" contains a value exceeding ±{}", MAX_CHART_MAGNITUDE as i64));
        }
    }
    let datasets: Vec<Value> = datasets
        .into_iter()
        .enumerate()
        .map(|(i, (label, data))| {
            let label = if label.is_empty() { format!("Series {}", i + 1) } else { label };
            serde_json::json!({ "label": label, "data": data.into_iter().map(plain_number).collect::<Vec<_>>() })
        })
        .collect();
    let data = serde_json::json!({ "title": title, "labels": labels, "datasets": datasets });
    if data.to_string().len() > MAX_STRUCTURED_DATA {
        return Err("result is too large".into());
    }
    Ok(data)
}

/// Checks a table or chart answer in the editor's shape (`context` is "table" or "chart").
pub fn parse_structured_output(context: &str, raw: &str) -> Structured {
    let Some(value) = extract_json(raw) else { return Err("the AI response was not valid JSON".into()) };
    let Some(map) = value.as_object() else {
        return Err(if context == "table" {
            "expected a JSON object with 'headers' and 'rows' arrays".into()
        } else {
            "expected a JSON object with 'title', 'labels', and 'datasets'".into()
        });
    };
    if context == "table" { parse_table(map) } else { parse_chart(map) }
}

/// What the agent is told; inline AI answers must be the replacement content and nothing else.
pub fn inline_ai_prompt(instructions: &str, content: &str) -> String {
    let content = if content.is_empty() { String::new() } else { format!("Content:\n<content>\n{content}\n</content>") };
    [
        "You are the inline AI of a document editor. Answer with the replacement content only: no preamble, no explanation, no questions, and do not use any tools.",
        instructions,
        &content,
    ]
    .iter()
    .filter(|s| !s.is_empty())
    .copied()
    .collect::<Vec<_>>()
    .join("\n\n")
}

fn strip_fence(raw: &str) -> String {
    match fence_re().captures(raw.trim()) {
        Some(c) => c[1].to_string(),
        None => raw.to_string(),
    }
}

/// Validates a request, asks the agent (`complete` takes a prompt and returns its final answer) and cleans up the answer.
pub fn run_inline_ai(request: &InlineAiRequest, mut complete: impl FnMut(&str) -> Result<String, String>) -> Result<InlineAiOutput, InlineAiError> {
    let action = request.action.as_str();
    let Some(base) = system_prompt(action) else { return Err(InlineAiError::new(400, format!("Unknown action \"{action}\"."))) };
    let text = request.text.as_deref().map(str::trim).unwrap_or("");
    let custom = request.prompt.as_deref().map(str::trim).unwrap_or("");
    if let Some(c) = &request.context {
        if !CONTEXTS.contains(&c.as_str()) {
            return Err(InlineAiError::new(400, "Invalid request"));
        }
    }
    if request.text.as_deref().is_some_and(|t| units(t) > TEXT_MAX) || request.prompt.as_deref().is_some_and(|t| units(t) > TEXT_MAX) {
        return Err(InlineAiError::new(400, "Invalid request"));
    }
    if action != "custom" && text.is_empty() {
        return Err(InlineAiError::new(400, "Text is required"));
    }
    if action == "custom" && custom.is_empty() && text.is_empty() {
        return Err(InlineAiError::new(400, "Describe what you want"));
    }
    let context = request.context.as_deref();
    let structured = matches!(context, Some("table" | "chart"));
    if structured && !text.is_empty() {
        let valid = serde_json::from_str::<Value>(text).ok().and_then(|v| v.as_object().cloned()).is_some_and(|m| {
            if context == Some("table") { parse_table(&m).is_ok() } else { parse_chart(&m).is_ok() }
        });
        if !valid {
            return Err(InlineAiError::new(400, format!("Invalid {} data", context.unwrap())));
        }
    }
    let instructions = [if action == "custom" { custom } else { base }, context_instruction(context.unwrap_or("text"))]
        .iter()
        .filter(|s| !s.is_empty())
        .copied()
        .collect::<Vec<_>>()
        .join("\n\n");
    let ask = |complete: &mut dyn FnMut(&str) -> Result<String, String>, prompt: &str| complete(prompt).map_err(|e| InlineAiError::new(502, e));
    if structured {
        let context = context.unwrap();
        let mut prompt = inline_ai_prompt(&instructions, text);
        let mut last = String::new();
        for _ in 0..MAX_STRUCTURED_ATTEMPTS {
            let answer = ask(&mut complete, &prompt)?;
            match parse_structured_output(context, &answer) {
                Ok(data) => return Ok(InlineAiOutput { result: data.to_string(), data: Some(data) }),
                Err(error) => {
                    prompt.push_str(&format!("\n\nYour previous answer was invalid: {error}. Return ONLY valid JSON matching the required shape."));
                    last = error;
                }
            }
        }
        return Err(InlineAiError::new(422, format!("The AI returned invalid {context} data ({last}).")));
    }
    let mut result = ask(&mut complete, &inline_ai_prompt(&instructions, text))?.trim().to_string();
    match context {
        Some("math") => result = sanitize_math_result(&result),
        Some("mermaid") => result = sanitize_mermaid_result(&result),
        Some("code") => result = strip_fence(&result),
        _ => {}
    }
    Ok(InlineAiOutput { result, data: None })
}

#[cfg(test)]
mod bracket_flood_tests {
    #[test]
    fn rejects_an_answer_of_only_brackets_quickly() {
        let started = std::time::Instant::now();
        assert!(super::extract_json(&"{".repeat(400_000)).is_none());
        assert!(started.elapsed() < std::time::Duration::from_secs(5));
        assert_eq!(super::extract_json("Here it is: {\"a\": 1} done"), Some(serde_json::json!({ "a": 1 })));
    }
}

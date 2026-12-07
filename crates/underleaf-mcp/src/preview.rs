//! Every successful write to a local document prints the PDF beside it before the result returns, so
//! the write's result is the whole check: diagnostics, plus `pdf` and `pages` or `renderError`. When the
//! document sets `maxPages`, a longer print is tightened step by step and printed again.

use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{json, Map, Value};
use underleaf_render::{render, Format};
use underleaf_service::contracts::AgentError;
use underleaf_store::io::{write_atomic, WriteOptions};
use underleaf_store::library::file_name_for_title;

use crate::runtime::Runtime;

static PLACEHOLDER_TITLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^untitled(?: document)?(?: \d+)?$").unwrap());

pub fn is_placeholder_title(title: &str) -> bool {
    PLACEHOLDER_TITLE.is_match(title.trim())
}

/// `report.underleaf` → `report.pdf`, beside the document.
pub fn preview_path_for(document: &Path) -> PathBuf {
    let name = document.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let stem = name.strip_suffix(".underleaf").or_else(|| name.strip_suffix(".UNDERLEAF")).unwrap_or(&name);
    document.with_file_name(format!("{stem}.pdf"))
}

/// A document titled "Q3 Report" prints as `Q3 Report.pdf`; one with no real title keeps its file's name.
pub fn preview_path_for_title(document: &Path, title: &str) -> PathBuf {
    if !title.trim().is_empty() && !is_placeholder_title(title) {
        return document.with_file_name(format!("{}.pdf", file_name_for_title(title)));
    }
    preview_path_for(document)
}

#[derive(Clone, Default)]
pub struct Printed {
    pub path: PathBuf,
    pub error: Option<String>,
    pub pages: Option<u32>,
    /// Warnings from the print (layout overflow, a resume past one page): only a print shows these.
    pub warnings: Vec<Value>,
}

/// Prints the PDF beside the document; a failed print never fails a write.
pub fn print(runtime: &Runtime, path: &str) -> Printed {
    let file = match runtime.resolve(path) {
        Ok(file) => file,
        Err(e) => return Printed { path: PathBuf::from(path), error: Some(e.message), ..Default::default() },
    };
    let snapshot = match runtime.capture(path) {
        Ok(s) => s,
        Err(e) => return Printed { path: file, error: Some(e.message), ..Default::default() },
    };
    let output = preview_path_for_title(&file, &snapshot.document.title);
    let mut printed = Printed { path: output.clone(), ..Default::default() };
    let directory = file.parent().map(Path::to_path_buf).unwrap_or_default();
    match render(&snapshot.document, &directory, &runtime.root, &Format::Pdf) {
        Ok(rendered) => {
            let Some(pdf) = rendered.pdf else {
                printed.error = Some("The renderer produced no PDF.".into());
                return printed;
            };
            if let Err(e) = write_atomic(&output, &pdf, &WriteOptions { overwrite: true, ..Default::default() }) {
                printed.error = Some(format!("The PDF could not be written: {e}"));
                return printed;
            }
            printed.pages = Some(rendered.page_count);
            printed.warnings = rendered.diagnostics.into_iter().filter(|d| d["severity"] != "info").collect();
        }
        Err(e) => printed.error = Some(e.message),
    }
    printed
}

struct Step {
    patch: Value,
    skip: fn(&Map<String, Value>) -> bool,
    label: &'static str,
}

fn steps() -> Vec<Step> {
    vec![
        Step { patch: json!({ "margin": "compact" }), skip: |p| p.get("margin") == Some(&json!("compact")), label: "compact margins" },
        Step { patch: json!({ "lineSpacing": 1 }), skip: |p| p.get("lineSpacing").and_then(Value::as_f64).is_some_and(|n| n <= 1.0), label: "line spacing 1" },
        Step { patch: json!({ "fontSize": 10 }), skip: |p| p.get("fontSize").and_then(Value::as_f64).is_some_and(|n| n <= 10.0), label: "10 pt type" },
        Step { patch: json!({ "fontSize": 9.5 }), skip: |p| p.get("fontSize").and_then(Value::as_f64).is_some_and(|n| n <= 9.5), label: "9.5 pt type" },
        Step { patch: json!({ "fontSize": 9 }), skip: |p| p.get("fontSize").and_then(Value::as_f64).is_some_and(|n| n <= 9.0), label: "9 pt type" },
    ]
}

/// `publishing.maxPages` is a constraint, not a hint: when a write prints on more pages, the layout is
/// tightened one step at a time (compact margins, single line spacing, then smaller type down to 9 pt) and
/// printed again until it fits. Each step is an ordinary write, so the editor, history and PDF agree.
fn fit_to_max_pages(runtime: &Runtime, mut result: Value, mut printed: Printed, path: &str) -> (Value, Printed, Option<Value>) {
    let Some(pages) = printed.pages.filter(|_| printed.error.is_none()) else { return (result, printed, None) };
    let Ok(snapshot) = runtime.capture(path) else { return (result, printed, None) };
    let publishing = snapshot.document.publishing.clone();
    let Some(max_pages) = publishing.get("maxPages").and_then(Value::as_f64).map(|n| n as u32) else { return (result, printed, None) };
    if pages <= max_pages {
        return (result, printed, None);
    }
    let mut applied: Vec<&str> = Vec::new();
    let mut current = publishing;
    for step in steps() {
        if printed.pages.unwrap_or(0) <= max_pages {
            break;
        }
        if (step.skip)(&current) {
            continue;
        }
        let expected = match result.get("fileDigest").and_then(Value::as_str) {
            Some(digest) => json!({ "fileDigest": digest }),
            None => json!({ "revision": result["revision"] }),
        };
        let envelope = json!({
            "apiVersion": 1,
            "target": result["target"],
            "expectedRevision": expected,
            "operationId": format!("{}:fit-{}", result["operationId"].as_str().unwrap_or_default(), applied.len() + 1),
            "operations": [{ "name": "updatePublishing", "args": step.patch }],
            "reason": format!("Fit to {max_pages} page{}", if max_pages == 1 { "" } else { "s" }),
        });
        let next = runtime.service().apply(&envelope, &runtime.actor());
        if next["ok"] != true {
            break;
        }
        let reprinted = print(runtime, path);
        if reprinted.error.is_some() || reprinted.pages.is_none() {
            break;
        }
        if let Some(patch) = step.patch.as_object() {
            for (k, v) in patch {
                current.insert(k.clone(), v.clone());
            }
        }
        applied.push(step.label);
        // Keep the agent's own diagnostics and changes; the fit only adds a publishing change.
        let mut merged = next.as_object().cloned().unwrap_or_default();
        merged.insert("diagnostics".into(), result["diagnostics"].clone());
        merged.insert("changes".into(), result["changes"].clone());
        result = Value::Object(merged);
        printed = reprinted;
    }
    let plural = if max_pages == 1 { "" } else { "s" };
    let diagnostic = if printed.pages.unwrap_or(0) <= max_pages {
        json!({ "code": "fit-pages", "severity": "info", "message": format!("Tightened the layout to fit max-pages {max_pages} ({}); nothing to do.", applied.join(", ")) })
    } else {
        let used = if applied.is_empty() { String::new() } else { format!(" ({})", applied.join(", ")) };
        json!({ "code": "fit-pages-over", "severity": "warning", "message": format!("Prints on {} pages, over max-pages {max_pages}, even at the tightest layout{used}. Shorten the text to fit {max_pages} page{plural}.", printed.pages.unwrap_or(0)) })
    };
    (result, printed, Some(diagnostic))
}

/// Applies an envelope, then prints the PDF beside the document and reports it with the result.
pub fn apply_and_print(runtime: &Runtime, envelope: &Value) -> Value {
    let result = runtime.service().apply(envelope, &runtime.actor());
    if result["ok"] != true || result["applied"] != true {
        return result;
    }
    let Some(path) = result["target"]["path"].as_str().map(String::from) else { return result };
    let rendered = print(runtime, &path);
    let (fitted, state, diagnostic) = if rendered.error.is_none() { fit_to_max_pages(runtime, result.clone(), rendered.clone(), &path) } else { (result.clone(), rendered.clone(), None) };
    let final_result = fitted;
    let pdf = state.path.to_string_lossy().into_owned();
    let mut extra: Vec<Value> = if rendered.error.is_none() { state.warnings.clone() } else { vec![] };
    extra.extend(diagnostic);
    let mut map = final_result.as_object().cloned().unwrap_or_default();
    if !extra.is_empty() {
        let mut diagnostics = map.get("diagnostics").and_then(Value::as_array).cloned().unwrap_or_default();
        diagnostics.extend(extra);
        map.insert("diagnostics".into(), Value::Array(diagnostics));
    }
    match &rendered.error {
        Some(error) => {
            map.insert("renderError".into(), error.clone().into());
        }
        None => {
            map.insert("pdf".into(), pdf.into());
            if let Some(pages) = state.pages {
                map.insert("pages".into(), pages.into());
            }
        }
    }
    Value::Object(map)
}

pub fn render_error(error: underleaf_render::RenderError) -> AgentError {
    AgentError::new(match error.code { "ASSET_MISSING" => "ASSET_MISSING", "INVALID_INPUT" => "INVALID_INPUT", _ => "RENDER_FAILED" }, error.message)
}

use crate::{Runtime, export_pdf};
use serde_json::{Map, Value, json};
use underleaf_service::contracts::AgentError;
use underleaf_document::UnderleafDocument;
use export_pdf::{Printed, RenderOptions};

// Session-local only. Keep paginated reads, optimization trials and PNGs within
// one budget. Never reuse measurements when an external image might change.
#[derive(Default)]
pub(crate) struct Cache(std::sync::Mutex<std::collections::VecDeque<Entry>>);

struct Entry {
    path: std::path::PathBuf,
    digest: String,
    dependencies: Vec<String>,
    options: RenderOptions,
    result: Printed,
    bytes: usize,
}

pub(crate) fn measure(rt: &Runtime, path: &str, document: &UnderleafDocument, options: RenderOptions) -> Result<Printed, AgentError> {
    let file = rt.resolve(path)?;
    let dependencies = crate::asset_ops::image_dependencies(rt, &file, &document.content);
    let digest = underleaf_document::canonical::document_revision(&document.content, &document.title, &document.publishing, &document.variables);
    if let Some(images) = &dependencies && let Ok(cache) = rt.inspections.0.lock() {
        for entry in cache.iter().rev().filter(|e| e.path == file && e.digest == digest && e.dependencies == *images) {
            if entry.options == options || (options.layout_only && !options.contact_sheet
                && (!options.quality || entry.options.quality) && entry.result.layout["positions"].is_array()) {
                return Ok(entry.result.clone());
            }
        }
    }
    let temp = tempfile::tempdir().map_err(|e| AgentError::new("EXPORT_FAILED", e.to_string()))?;
    let mut result = export_pdf::render_with_options(&document.title, json!(document), &file, &temp.path().join("inspection.pdf"), options.clone(), &|_| {})?;
    result.problems = Runtime::combine_problems(rt.document_diagnostics(path, document), &result.problems);
    if options.quality {
        let q = &result.layout["quality"];
        if !q["issues"].is_array() || !q["reviewPages"].is_array() || !q["errors"].is_u64() || !q["warnings"].is_u64() || result.page_count == 0 {
            return Err(AgentError::new("EXPORT_FAILED", "Update the Underleaf desktop printer for layout quality checks."));
        }
    }
    const BUDGET: usize = 24 * 1024 * 1024;
    if let Some(dependencies) = dependencies && result.problems.is_empty() {
        if !dependencies.is_empty() && crate::asset_ops::image_dependencies(rt, &file, &document.content).as_ref() != Some(&dependencies) {
            return Err(AgentError::new("STALE_REVISION", "A local image changed during layout. Check the document again."));
        }
        let bytes = result.layout.to_string().len() + result.preview.as_ref().map_or(0, String::len)
            + result.contact_sheet.as_ref().map_or(0, String::len) + result.previews.iter().map(|(_, s)| s.len()).sum::<usize>();
        if bytes <= BUDGET && let Ok(mut cache) = rt.inspections.0.lock() {
            while cache.len() >= 12 || cache.iter().map(|e| e.bytes).sum::<usize>() + bytes > BUDGET { cache.pop_front(); }
            cache.push_back(Entry { path: file, digest, dependencies, options, result: result.clone(), bytes });
        }
    }
    Ok(result)
}

pub fn preview(rt: &Runtime, mut input: Map<String, Value>) -> Result<Value, AgentError> {
    let sheet = input.get("contactSheet") == Some(&Value::Bool(true));
    if input.contains_key("page") && (input.contains_key("pages") || sheet) {
        return Err(AgentError::new("INVALID_INPUT", "Choose page for one image, or pages for a list. Combine pages with contactSheet to tile them."));
    }
    if let Some(items) = input.get("pages").and_then(Value::as_array) {
        let mut pages = Vec::new();
        for item in items {
            let Some(page) = item.as_u64().filter(|p| (1..=100_000).contains(p)) else {
                return Err(AgentError::new("INVALID_INPUT", "pages takes integer page numbers from 1 to 100000, e.g. [1,3]."));
            };
            if !pages.contains(&page) { pages.push(page); }
        }
        if pages.is_empty() { return Err(AgentError::new("INVALID_INPUT", "Supply at least one page in pages, or omit it.")); }
        input.insert("pages".into(), json!(pages));
    } else if !sheet {
        input.entry("page").or_insert(json!(1));
    }
    render(rt, input)
}

pub fn render(rt: &Runtime, input: Map<String, Value>) -> Result<Value, AgentError> {
    let path = input["target"]["path"].as_str().unwrap_or_default();
    let snapshot = rt.capture(path)?;
    underleaf_service::read::check_read_revision(&snapshot, input.get("expectedRevision"))?;
    let quality = input.get("quality") == Some(&Value::Bool(true));
    let contact_sheet = input.get("contactSheet").and_then(Value::as_bool).unwrap_or(false);
    let pages = input.get("pages").and_then(Value::as_array).map(|arr| arr.iter().filter_map(Value::as_u64).collect::<Vec<_>>());
    let page = input.get("page").and_then(Value::as_u64);
    let is_preview = !quality && (contact_sheet || pages.is_some() || page.is_some());
    let options = export_pdf::RenderOptions {
        quality,
        preview_page: if contact_sheet || pages.is_some() { None } else { page },
        preview_pages: pages.clone(),
        contact_sheet,
        layout_only: !is_preview,
        skip_pdf: true,
        use_warm: true,
    };
    let printed = measure(rt, path, &snapshot.document, options)?;
    let mut report = json!({
        "pageCount": printed.page_count,
        "expectedRevision": { "fileDigest": snapshot.file_digest },
        "problems": printed.problems
    });
    if printed.layout.is_null() && page != Some(1) {
        return Err(AgentError::new(
            "EXPORT_FAILED",
            "Update the Underleaf desktop printer for layout measurements and page selection.",
        ));
    }
    if contact_sheet && !quality {
        let raw = printed
            .contact_sheet
            .as_deref()
            .and_then(|s| s.strip_prefix("data:image/png;base64,"))
            .ok_or_else(|| AgentError::new("EXPORT_FAILED", "Update the Underleaf desktop printer for contact-sheet previews."))?;
        report["png"] = json!(raw);
        report["contactSheet"] = json!(true);
        report["pages"] = json!(pages.unwrap_or_else(|| (1..=printed.page_count.min(24)).collect()));
    } else if let Some(requested) = pages {
        let mut items = Vec::new();
        for page in &requested {
            let raw = printed.previews.iter().find(|(p, _)| p == page)
                .and_then(|(_, data)| data.strip_prefix("data:image/png;base64,"))
                .ok_or_else(|| AgentError::new("EXPORT_FAILED", format!("Missing preview for page {page}. Update the Underleaf desktop printer or request one page with page: {page}.")))?;
            items.push(json!({ "page": page, "png": raw }));
        }
        report["previews"] = Value::Array(items);
        report["pages"] = json!(requested);
    } else if let Some(page) = page {
        let png = printed
            .preview
            .as_deref()
            .and_then(|s| s.strip_prefix("data:image/png;base64,"))
            .ok_or_else(|| AgentError::new("EXPORT_FAILED", "The printer returned no preview."))?;
        report["png"] = json!(png);
        report["page"] = json!(page);
    } else {
        let mut layout = printed.layout;
        let measured = layout.as_object_mut().and_then(|m| m.remove("quality"));
        if quality {
            let q = measured.unwrap_or_default();
            if contact_sheet && q["reviewPages"].as_array().is_some_and(|p| !p.is_empty()) {
                let png = printed.contact_sheet.as_deref().and_then(|s| s.strip_prefix("data:image/png;base64,"))
                    .ok_or_else(|| AgentError::new("EXPORT_FAILED", "No quality review sheet was returned."))?;
                report["png"] = json!(png);
                report["pages"] = q["reviewPages"].clone();
                report["contactSheet"] = json!(true);
            }
            for key in ["issues", "errors", "warnings", "reviewPages", "truncated", "pagesWithIssues"] {
                if let Some(field) = q.get(key) { report[key] = field.clone(); }
            }
        }
        let blocks = layout["positions"].take();
        let blocks = blocks
            .as_array()
            .ok_or_else(|| AgentError::new("EXPORT_FAILED", "Missing printed positions."))?;
        let offset = input["offset"].as_u64().unwrap_or_default() as usize;
        let limit = input["limit"].as_u64().unwrap_or(200) as usize;
        layout["positions"] = json!(blocks.iter().skip(offset).take(limit).collect::<Vec<_>>());
        if offset + limit < blocks.len() {
            report["nextOffset"] = json!(offset + limit);
        }
        report["layout"] = layout;
    }
    Ok(report)
}

fn find_node<'a>(nodes: &'a [Value], id: &str) -> Option<&'a Value> {
    for node in nodes {
        if node.get("id").and_then(Value::as_str) == Some(id) {
            return Some(node);
        }
        if let Some(children) = node.get("children").and_then(Value::as_array) {
            if let Some(found) = find_node(children, id) {
                return Some(found);
            }
        }
    }
    None
}

/// Instant pure-Rust SVG preview and geometry check for a single `drawing` block (zero Chromium).
pub fn drawing_preview(rt: &Runtime, input: Map<String, Value>) -> Result<Value, AgentError> {
    let path = input["target"]["path"].as_str().unwrap_or_default();
    let node_id = input["nodeId"].as_str().ok_or_else(|| AgentError::new("INVALID_INPUT", "Supply nodeId of the drawing block."))?;
    let snapshot = rt.capture(path)?;
    let Some(node) = find_node(&snapshot.document.content, node_id) else {
        return Err(AgentError::new("TARGET_NOT_FOUND", format!("No block with id \"{node_id}\" exists in this document.")));
    };
    if node.get("type").and_then(Value::as_str) != Some("drawing") {
        return Err(AgentError::new("INVALID_INPUT", format!("Block \"{node_id}\" is not a drawing block.")));
    }
    let svg = underleaf_document::drawing_shapes::render_drawing_svg(node);
    let issues: Vec<Value> = node
        .get("shapes")
        .and_then(Value::as_array)
        .map(|s| underleaf_document::drawing_shapes::check_drawing_shapes(s))
        .unwrap_or_default()
        .into_iter()
        .map(|i| json!({ "code": i.code, "severity": i.severity, "message": i.message }))
        .collect();
    Ok(json!({
        "nodeId": node_id,
        "svg": svg,
        "diagnostics": issues,
        "expectedRevision": { "fileDigest": snapshot.file_digest },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn external_assets_invalidate_measurements_without_a_document_edit() {
        let temp = tempfile::tempdir().unwrap();
        let rt = Runtime::new(temp.path());
        let file = temp.path().join("report.underleaf");
        let image = temp.path().join("plot.png");
        let content = [json!({"type":"img","id":"plot","url":"plot.png"})];
        let dependencies = || crate::asset_ops::image_dependencies(&rt, &file, &content);
        assert_eq!(dependencies(), None);
        std::fs::write(&image, b"first").unwrap();
        let first = dependencies().unwrap();
        assert_eq!(first.len(), 1);
        std::fs::write(&image, b"other").unwrap();
        assert_ne!(first, dependencies().unwrap());
        std::fs::remove_file(&image).unwrap();
        assert_eq!(dependencies(), None);
    }
}

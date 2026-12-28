use crate::{Runtime, export_pdf};
use serde_json::{Map, Value, json};
use underleaf_service::contracts::AgentError;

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
    let temp = tempfile::tempdir().map_err(|e| AgentError::new("EXPORT_FAILED", e.to_string()))?;
    let contact_sheet = input.get("contactSheet").and_then(Value::as_bool).unwrap_or(false);
    let pages = input.get("pages").and_then(Value::as_array).map(|arr| arr.iter().filter_map(Value::as_u64).collect::<Vec<_>>());
    let page = input.get("page").and_then(Value::as_u64);
    let is_preview = contact_sheet || pages.is_some() || page.is_some();
    let options = export_pdf::RenderOptions {
        preview_page: if contact_sheet || pages.is_some() { None } else { page },
        preview_pages: pages.clone(),
        contact_sheet,
        layout_only: !is_preview,
        skip_pdf: true,
        use_warm: true,
    };
    let printed = export_pdf::render_with_options(
        &snapshot.document.title,
        json!(snapshot.document),
        &rt.resolve(path)?,
        &temp.path().join("inspection.pdf"),
        options,
        &|_| {},
    )?;
    let mut report = json!({
        "pageCount": printed.page_count,
        "expectedRevision": { "fileDigest": snapshot.file_digest },
        "problems": rt.print_problems(path, &printed.problems)
    });
    if printed.layout.is_null() && page != Some(1) {
        return Err(AgentError::new(
            "EXPORT_FAILED",
            "Update the Underleaf desktop printer for layout measurements and page selection.",
        ));
    }
    if contact_sheet {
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

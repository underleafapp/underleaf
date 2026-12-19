use crate::{Runtime, export_pdf};
use serde_json::{Map, Value, json};
use underleaf_service::contracts::AgentError;

pub fn render(rt: &Runtime, input: Map<String, Value>) -> Result<Value, AgentError> {
    let path = input["target"]["path"].as_str().unwrap_or_default();
    let snapshot = rt.capture(path)?;
    let temp = tempfile::tempdir().map_err(|e| AgentError::new("EXPORT_FAILED", e.to_string()))?;
    let page = input.get("page").and_then(Value::as_u64);
    let printed = export_pdf::render(
        &snapshot.document.title,
        json!(snapshot.document),
        &rt.resolve(path)?,
        &temp.path().join("inspection.pdf"),
        Some(page.unwrap_or(1)),
        &|_| {},
    )?;
    let mut report = json!({"pageCount":printed.page_count, "expectedRevision":{"fileDigest":snapshot.file_digest},
        "problems":rt.print_problems(path,&printed.problems)});
    if printed.layout.is_null() && page != Some(1) {
        return Err(AgentError::new(
            "EXPORT_FAILED",
            "Update the Underleaf desktop printer for layout measurements and page selection.",
        ));
    }
    if let Some(page) = page {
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

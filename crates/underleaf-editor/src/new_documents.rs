//! How new blank documents look: the publishing settings the person chose in Settings > Documents or took
//! from a document with "Use as Default for New Documents". Kept in the config directory.

use std::path::{Path, PathBuf};

use serde_json::{json, Map, Value};
use underleaf_document::state::create_blank_document;
use underleaf_document::UnderleafDocument;
use underleaf_store::io::{write_atomic, WriteOptions};

/// The settings that say how a document looks. Its own words (title block, cover, header and footer text,
/// watermark) and its page limit stay with it.
const LOOK: [&str; 17] = [
    "theme", "style", "styleRef", "fontFamily", "fontSize", "lineSpacing", "justify", "headingNumbering", "equationNumbering", "chapterBreaks", "paperSize", "margin", "columns",
    "pageNumbers", "header", "headerSection", "footer",
];

fn file(directory: &Path) -> PathBuf {
    directory.join("new-documents.json")
}

/// The look in these settings, dropping only fields a document could not have.
pub fn usable(publishing: Map<String, Value>) -> Map<String, Value> {
    let look: Map<String, Value> = publishing.into_iter().filter(|(key, value)| LOOK.contains(&key.as_str()) && !value.is_null()).collect();
    let probe = |candidate: &Map<String, Value>| {
        let mut document = create_blank_document("Untitled", "00000000-0000-4000-8000-000000000000", "2026-01-01T00:00:00.000Z");
        document.publishing = candidate.clone();
        serde_json::to_value(&document).map(UnderleafDocument::parse).is_ok_and(|r| r.is_ok())
    };
    if probe(&look) {
        return look;
    }
    let mut kept = Map::new();
    for (key, value) in look {
        let mut trial = kept.clone();
        trial.insert(key.clone(), value.clone());
        if probe(&trial) {
            kept.insert(key, value);
        }
    }
    kept
}

/// The settings kept, empty when there are none or the file is damaged.
pub fn read(directory: &Path) -> Map<String, Value> {
    let kept = std::fs::read(file(directory)).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok());
    match kept.as_ref().and_then(|value| value.get("publishing")).and_then(Value::as_object) {
        Some(publishing) => usable(publishing.clone()),
        None => Map::new(),
    }
}

/// Keeps these settings for new documents, returning what was kept.
pub fn write(directory: &Path, publishing: Map<String, Value>) -> Result<Map<String, Value>, String> {
    let look = usable(publishing);
    std::fs::create_dir_all(directory).map_err(|e| e.to_string())?;
    let text = format!("{}\n", serde_json::to_string_pretty(&json!({ "version": 1, "publishing": look })).map_err(|e| e.to_string())?);
    write_atomic(&file(directory), text.as_bytes(), &WriteOptions { overwrite: true, ..Default::default() }).map_err(|e| e.to_string())?;
    Ok(look)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_look_and_leaves_the_words() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read(dir.path()).is_empty());
        let publishing = json!({ "paperSize": "us-letter", "fontSize": 12, "watermark": "DRAFT", "frontMatter": { "title": "Mine" }, "headingNumbering": null });
        let kept = write(dir.path(), publishing.as_object().unwrap().clone()).unwrap();
        assert_eq!(Value::Object(kept.clone()), json!({ "paperSize": "us-letter", "fontSize": 12 }));
        assert_eq!(read(dir.path()), kept);
        std::fs::write(dir.path().join("new-documents.json"), "{").unwrap();
        assert!(read(dir.path()).is_empty());
    }

    #[test]
    fn settings_no_document_can_have_are_not_used() {
        assert!(usable(json!({ "fontSize": "big" }).as_object().unwrap().clone()).is_empty());
    }
}

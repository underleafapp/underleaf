//! Documents come in as .uleaf files (Finder, the Dock icon, a file manager,
//! File > Import) and are copied into the app's library by the engine.

use std::path::Path;

pub const DOCUMENT_EXTENSIONS: [&str; 2] = ["uleaf", "underleaf"];

pub fn is_document_file(file: &Path) -> bool {
    file.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| DOCUMENT_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

/// The document files in a command line (Windows and Linux pass opened files as arguments).
pub fn document_arguments(argv: &[String]) -> Vec<String> {
    argv.iter().skip(1).filter(|a| !a.starts_with('-') && is_document_file(Path::new(a))).cloned().collect()
}

pub fn http() -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(std::time::Duration::from_secs(60)))
        .build()
        .into()
}

/// Adds a copy of a .uleaf file to the library; returns the editor URL to open.
pub fn import_document(engine_url: &str, file: &Path) -> Result<String, String> {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let data = std::fs::read(file).map_err(|_| format!("{name} could not be read."))?;
    let base = url::Url::parse(engine_url).map_err(|e| e.to_string())?;
    let endpoint = base.join("api/local/import").map_err(|e| e.to_string())?;
    let mut response = http()
        .post(endpoint.as_str())
        .header("Content-Type", "application/octet-stream")
        // The engine only accepts writes from its own pages; the app speaks for them.
        .header("Origin", engine_url.trim_end_matches('/'))
        .send(&data[..])
        .map_err(|e| e.to_string())?;
    let status = response.status().as_u16();
    let body: serde_json::Value = response.body_mut().read_json().unwrap_or_default();
    match (status, body.get("url").and_then(|u| u.as_str())) {
        (201, Some(url)) => base.join(url).map(|u| u.to_string()).map_err(|e| e.to_string()),
        _ => Err(body.get("error").and_then(|e| e.as_str()).unwrap_or("Underleaf could not read this file.").to_string()),
    }
}

/// The library's newest documents (path, title), for File > Open Recent.
pub fn recent_documents(engine_url: &str, limit: usize) -> Vec<(String, String)> {
    let Ok(base) = url::Url::parse(engine_url) else { return Vec::new() };
    let Ok(endpoint) = base.join("api/local/files") else { return Vec::new() };
    let Ok(mut response) = http().get(endpoint.as_str()).header("Origin", engine_url.trim_end_matches('/')).call() else { return Vec::new() };
    let body: serde_json::Value = response.body_mut().read_json().unwrap_or_default();
    body.get("files")
        .and_then(|f| f.as_array())
        .map(|files| {
            files
                .iter()
                .filter_map(|f| Some((f.get("path")?.as_str()?.to_string(), f.get("title").and_then(|t| t.as_str()).unwrap_or("").to_string())))
                .take(limit)
                .collect()
        })
        .unwrap_or_default()
}

/// Opens a library document; returns the editor URL.
pub fn open_library_document(engine_url: &str, path: &str) -> Result<String, String> {
    let base = url::Url::parse(engine_url).map_err(|e| e.to_string())?;
    let endpoint = base.join("api/local/open").map_err(|e| e.to_string())?;
    let mut response = http()
        .post(endpoint.as_str())
        .header("Origin", engine_url.trim_end_matches('/'))
        .send_json(serde_json::json!({ "path": path }))
        .map_err(|e| e.to_string())?;
    let status = response.status().as_u16();
    let body: serde_json::Value = response.body_mut().read_json().unwrap_or_default();
    match (status, body.get("url").and_then(|u| u.as_str())) {
        (200, Some(url)) => base.join(url).map(|u| u.to_string()).map_err(|e| e.to_string()),
        _ => Err(body.get("error").and_then(|e| e.as_str()).unwrap_or("Underleaf could not open this document.").to_string()),
    }
}

/// Makes a blank document in the library; returns the editor URL to open.
pub fn create_library_document(engine_url: &str, title: &str) -> Result<String, String> {
    let base = url::Url::parse(engine_url).map_err(|e| e.to_string())?;
    let endpoint = base.join("api/local/files").map_err(|e| e.to_string())?;
    let mut response = http()
        .post(endpoint.as_str())
        .header("Origin", engine_url.trim_end_matches('/'))
        .send_json(serde_json::json!({ "title": title }))
        .map_err(|e| e.to_string())?;
    let status = response.status().as_u16();
    let body: serde_json::Value = response.body_mut().read_json().unwrap_or_default();
    match (status, body.get("url").and_then(|u| u.as_str())) {
        (200 | 201, Some(url)) => base.join(url).map(|u| u.to_string()).map_err(|e| e.to_string()),
        _ => Err(body.get("error").and_then(|e| e.as_str()).unwrap_or("Underleaf could not make a document.").to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_document_arguments() {
        let argv = ["underleaf", "--flag", "a.uleaf", "b.txt", "C.UNDERLEAF"].map(String::from);
        assert_eq!(document_arguments(&argv), vec!["a.uleaf".to_string(), "C.UNDERLEAF".to_string()]);
    }
}

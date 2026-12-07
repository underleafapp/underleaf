//! Documents come in as .uleaf files (Finder, the Dock icon, a file manager,
//! File > Import) and are copied into the app's library.

use std::path::Path;

use underleaf_editor::library::Library;

use crate::locations::library_dir;
use crate::pages;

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

fn library() -> Result<Library, String> {
    library_dir().map(Library::new).map_err(|e| e.to_string())
}

/// Adds a copy of a .uleaf file to the library; returns the editor URL to open.
pub fn import_document(file: &Path) -> Result<String, String> {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let data = std::fs::read(file).map_err(|_| format!("{name} could not be read."))?;
    let library = library()?;
    let path = library.import(&data)?;
    Ok(pages::document_url(&library.absolute(&path)?))
}

/// The library's newest documents (path, title), for File > Open Recent.
pub fn recent_documents(limit: usize) -> Vec<(String, String)> {
    let Ok(library) = library() else { return Vec::new() };
    library
        .list(&[], false)
        .get("files")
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
pub fn open_library_document(path: &str) -> Result<String, String> {
    let library = library()?;
    Ok(pages::document_url(&library.absolute(path)?))
}

/// Makes a blank document in the library; returns the editor URL to open.
pub fn create_library_document(title: &str) -> Result<String, String> {
    let library = library()?;
    let path = library.create(title, None)?;
    Ok(pages::document_url(&library.absolute(&path)?))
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

//! The app serves its own pages: the built editor is embedded in the binary and answered from the
//! `underleaf` URL scheme, so there is no local web server and no port. The scheme also answers the
//! images stored beside open documents (`<name>.assets/`), which the page refers to by relative path.

use std::path::PathBuf;

use tauri::http::{self, header, Response, StatusCode};
use tauri::{AppHandle, Manager, Runtime, UriSchemeContext, UriSchemeResponder};

use crate::editor::Sessions;
use crate::locations;

pub const SCHEME: &str = "underleaf";

/// Where the pages live: `underleaf://localhost`, or `http://underleaf.localhost` where a webview
/// serves custom schemes over http (Windows).
pub fn base_url() -> &'static str {
    if cfg!(windows) { "http://underleaf.localhost" } else { "underleaf://localhost" }
}

/// Whether `url` is one of this app's own pages.
pub fn is_own(url: &url::Url) -> bool {
    match url.scheme() {
        SCHEME => true,
        "http" => url.host_str() == Some("underleaf.localhost"),
        _ => false,
    }
}

/// The page of a document that is open by its file path.
pub fn document_url(path: &std::path::Path) -> String {
    let id = format!("file:{}", path.to_string_lossy());
    let encoded: String = id.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    format!("{}/live/{encoded}", base_url())
}

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 3 <= bytes.len() {
            if let Ok(byte) = u8::from_str_radix(&text[i + 1..i + 3], 16) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn mime_of(file: &std::path::Path) -> &'static str {
    match file.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("avif") => "image/avif",
        Some("bmp") => "image/bmp",
        Some("tif" | "tiff") => "image/tiff",
        Some("heic") => "image/heic",
        Some("heif") => "image/heif",
        _ => "application/octet-stream",
    }
}

/// The analytics payload placed in `__UNDERLEAF_LOCAL__.telemetry` when enabled.
pub fn telemetry_marker(version: &str, status: &underleaf_editor::telemetry::Status) -> Option<serde_json::Value> {
    status.enabled.then(|| serde_json::json!({ "installId": status.install_id, "version": version }))
}

/// The full analytics state returned to Settings and broadcast when the choice changes.
pub fn telemetry_choice(version: &str, status: &underleaf_editor::telemetry::Status) -> serde_json::Value {
    let mut choice = serde_json::json!({ "enabled": status.enabled, "locked": status.locked });
    if let Some(telemetry) = telemetry_marker(version, status) {
        choice["telemetry"] = telemetry;
    }
    choice
}

/// The marker the pages read to run without an account, with the analytics choice when it allows them.
fn local_marker(version: &str) -> String {
    let status = underleaf_editor::telemetry::status(&locations::config_dir(), &|name| std::env::var(name).ok());
    let mut marker = serde_json::json!({ "apiVersion": 1 });
    if let Some(telemetry) = telemetry_marker(version, &status) {
        marker["telemetry"] = telemetry;
    }
    // JSON in a script element: "<" must never close it.
    format!("<script>window.__UNDERLEAF_LOCAL__={}</script>", marker.to_string().replace('<', "\\u003c"))
}

fn respond(status: StatusCode, content_type: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, "no-cache")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

/// An image stored beside an open document: `/live/<name>.assets/<file>`, found next to each open file.
fn document_asset(app: &AppHandle<impl Runtime>, relative: &str) -> Option<(PathBuf, Vec<u8>)> {
    let relative = decode(relative);
    if relative.split('/').any(|part| part.is_empty() || part == "." || part == "..") || relative.contains('\\') {
        return None;
    }
    let sessions = app.try_state::<Sessions>()?;
    let mut folders: Vec<PathBuf> = sessions.open_paths().iter().filter_map(|p| p.parent().map(PathBuf::from)).collect();
    folders.sort();
    folders.dedup();
    folders.into_iter().find_map(|folder| {
        let file = folder.join(&relative);
        std::fs::read(&file).ok().map(|bytes| (file, bytes))
    })
}

fn answer<R: Runtime>(app: &AppHandle<R>, request: &http::Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = request.uri().path();
    let segments: Vec<&str> = path.trim_start_matches('/').split('/').collect();
    if segments.first() == Some(&"live") && segments.len() > 2 {
        return match document_asset(app, &segments[1..].join("/")) {
            Some((file, bytes)) => respond(StatusCode::OK, mime_of(&file), bytes),
            None => respond(StatusCode::NOT_FOUND, "text/plain; charset=utf-8", b"Not found".to_vec()),
        };
    }
    let wanted = path.trim_start_matches('/');
    let resolver = app.asset_resolver();
    let asset = if wanted.is_empty() { None } else { resolver.get(decode(wanted)) };
    let has_extension = segments.last().is_some_and(|s| s.contains('.'));
    if let Some(asset) = asset {
        let mut response = respond(StatusCode::OK, &asset.mime_type, asset.bytes);
        // Built files carry a hash of their content in the name, so the webview may keep them.
        if wanted.starts_with("assets/") {
            response.headers_mut().insert(header::CACHE_CONTROL, header::HeaderValue::from_static("public, max-age=31536000, immutable"));
        }
        return response;
    }
    if has_extension {
        return respond(StatusCode::NOT_FOUND, "text/plain; charset=utf-8", b"Not found".to_vec());
    }
    // Every other address is a page of the single-page app.
    match resolver.get("index.html".into()) {
        Some(shell) => {
            let html = String::from_utf8_lossy(&shell.bytes).into_owned();
            let marker = local_marker(&app.package_info().version.to_string());
            let html = if html.contains("<head>") { html.replacen("<head>", &format!("<head>{marker}"), 1) } else { format!("{marker}{html}") };
            respond(StatusCode::OK, "text/html; charset=utf-8", html.into_bytes())
        }
        None => respond(StatusCode::NOT_FOUND, "text/plain; charset=utf-8", b"The editor is not part of this build.".to_vec()),
    }
}

/// The handler for the `underleaf` scheme. Files are read off the webview's thread.
pub fn handle<R: Runtime>(context: UriSchemeContext<'_, R>, request: http::Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = context.app_handle().clone();
    std::thread::spawn(move || responder.respond(answer(&app, &request)));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_document_is_opened_by_its_encoded_path() {
        let url = document_url(std::path::Path::new("/Users/a b/doc.underleaf"));
        assert!(url.contains("/live/file%3A%2FUsers%2Fa%20b%2Fdoc.underleaf"), "{url}");
        assert_eq!(decode("a%20b%2Fc"), "a b/c");
    }

    #[test]
    fn only_the_apps_own_addresses_are_its_pages() {
        assert!(is_own(&"underleaf://localhost/live/x".parse().unwrap()));
        assert!(is_own(&"http://underleaf.localhost/".parse().unwrap()));
        assert!(!is_own(&"https://underleaf.xyz/".parse().unwrap()));
    }

    #[test]
    fn telemetry_choice_omits_marker_when_disabled() {
        let disabled = underleaf_editor::telemetry::Status { enabled: false, locked: true, install_id: "id-1".into() };
        assert_eq!(telemetry_choice("0.4.5", &disabled), serde_json::json!({ "enabled": false, "locked": true }));
        let enabled = underleaf_editor::telemetry::Status { enabled: true, locked: false, install_id: "id-1".into() };
        assert_eq!(
            telemetry_choice("0.4.5", &enabled),
            serde_json::json!({ "enabled": true, "locked": false, "telemetry": { "installId": "id-1", "version": "0.4.5" } })
        );
    }
}

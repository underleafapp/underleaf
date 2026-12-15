//! A document's image assets: list, save to a file, attach, replace and remove
//! (`packages/runtime-node/src/assets/`). Images live in the document as data URLs or as files
//! beside it; every asset is named `<nodeId>:<sha256>`.

use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use regex::Regex;
use serde_json::{json, Map, Value};
use underleaf_document::canonical::digest_bytes;
use underleaf_service::contracts::AgentError;
use underleaf_store::io::{read_bounded, write_atomic, WriteOptions};

use crate::runtime::Runtime;

pub const MAX_ASSET_BYTES: u64 = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 128 * 1024 * 1024;

pub struct Asset {
    pub node_id: String,
    pub asset_id: String,
    pub sha256: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
}

impl Asset {
    fn metadata(&self) -> Value {
        json!({ "nodeId": self.node_id, "assetId": self.asset_id, "sha256": self.sha256, "mimeType": self.mime_type, "byteLength": self.bytes.len() })
    }
}

fn missing(message: impl Into<String>) -> AgentError {
    AgentError::new("ASSET_MISSING", message)
}

/// `(nodeId, url)` for every image, in the order the original reader finds them: depth first from the
/// end of the document.
pub fn image_references(content: &[Value]) -> Vec<(String, String)> {
    let mut refs = Vec::new();
    let mut stack: Vec<&Value> = content.iter().collect();
    while let Some(node) = stack.pop() {
        let Some(map) = node.as_object() else { continue };
        if map.get("type").and_then(Value::as_str) == Some("img") {
            if let Some(id) = map.get("id").and_then(Value::as_str) {
                let url = ["url", "imageUrl", "preview"].iter().find_map(|k| map.get(*k).and_then(Value::as_str));
                if let Some(url) = url.filter(|u| !u.is_empty()) {
                    refs.push((id.to_string(), url.to_string()));
                }
            }
        }
        if let Some(children) = map.get("children").and_then(Value::as_array) {
            stack.extend(children.iter());
        }
    }
    refs
}

fn data_image(url: &str) -> Result<(Vec<u8>, String), AgentError> {
    let pattern = Regex::new(r"^data:(image/(?:png|jpeg|jpg|gif|webp|svg\+xml|avif|heic|heif|bmp|tiff));base64,([a-zA-Z0-9+/]*={0,2})$").unwrap();
    let Some(found) = pattern.captures(url) else { return Err(missing("An embedded image is invalid or exceeds the supported size.")) };
    let encoded = &found[2];
    if encoded.len() as u64 > MAX_ASSET_BYTES.div_ceil(3) * 4 {
        return Err(missing("An embedded image exceeds the 25 MiB limit."));
    }
    let bytes = STANDARD.decode(encoded).map_err(|_| missing("An embedded image is malformed or exceeds the 25 MiB limit."))?;
    if bytes.is_empty() || bytes.len() as u64 > MAX_ASSET_BYTES || STANDARD.encode(&bytes) != encoded {
        return Err(missing("An embedded image is malformed or exceeds the 25 MiB limit."));
    }
    Ok((bytes, found[1].to_string()))
}

fn mime_for_extension(file: &Path) -> Option<&'static str> {
    Some(match file.extension()?.to_string_lossy().to_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "avif" => "image/avif",
        "heic" => "image/heic",
        "heif" => "image/heif",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        _ => return None,
    })
}

/// Freezes every image's bytes so a changing file cannot alter a captured revision.
pub fn capture(runtime: &Runtime, path: &str, content: &[Value]) -> Result<Vec<Asset>, AgentError> {
    let refs = image_references(content);
    if refs.len() > 100 {
        return Err(AgentError::new("INVALID_INPUT", "A render supports at most 100 image assets."));
    }
    let document_file = runtime.resolve(path)?;
    let directory = document_file.parent().map(Path::to_path_buf).unwrap_or_default();
    let (mut total, mut assets) = (0u64, Vec::new());
    let scheme = Regex::new(r"(?i)^[a-z][a-z0-9+.-]*:|^//|^/api/").unwrap();
    for (node_id, url) in refs {
        let (bytes, mime_type) = if url.starts_with("data:") {
            data_image(&url)?
        } else if !scheme.is_match(&url) {
            let file = runtime.repository.resolve(&directory.join(&url).to_string_lossy(), false).map_err(|e| {
                if e.code == "TARGET_NOT_FOUND" {
                    missing(format!("Image {node_id} points to \"{url}\", which is not a file next to the document.{}", if url.starts_with('#') { " To refer to a figure, write @id in a paragraph instead of an image." } else { "" }))
                } else {
                    e
                }
            })?;
            let mime = mime_for_extension(&file).ok_or_else(|| missing("A local image has an unsupported file extension."))?;
            let bytes = read_bounded(&file, MAX_ASSET_BYTES).map_err(|_| missing("A document image exceeds the 25 MiB limit."))?;
            (bytes, mime.to_string())
        } else {
            return Err(missing(format!("Image {node_id} points to \"{url}\", which is not a file next to the document. Downloading http(s) images is not supported yet.")));
        };
        total += bytes.len() as u64;
        if total > MAX_TOTAL_BYTES {
            return Err(AgentError::new("INVALID_INPUT", "Captured images exceed the 128 MiB render limit."));
        }
        let sha256 = digest_bytes(&bytes);
        assets.push(Asset { asset_id: format!("{node_id}:{sha256}"), node_id, sha256, mime_type, bytes });
    }
    Ok(assets)
}

fn invalid(message: &str) -> AgentError {
    AgentError::new("INVALID_INPUT", message)
}

fn validate_image(bytes: &[u8], mime: &str) -> Result<(), AgentError> {
    if bytes.is_empty() || bytes.len() as u64 > MAX_ASSET_BYTES {
        return Err(invalid("Images must contain between one byte and 25 MiB."));
    }
    let svg = if mime == "image/svg+xml" { Some(String::from_utf8(bytes.to_vec()).map_err(|_| invalid("SVG images must contain valid UTF-8 text."))?) } else { None };
    let valid = match mime {
        "image/png" => bytes.starts_with(&[137, 80, 78, 71, 13, 10, 26, 10]),
        "image/jpeg" | "image/jpg" => bytes.starts_with(&[255, 216, 255]),
        "image/gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
        "image/webp" => bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        "image/svg+xml" => Regex::new(r"(?i)^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]").unwrap().is_match(svg.as_deref().unwrap_or_default()),
        _ => false,
    };
    if !valid {
        return Err(invalid("The image bytes do not match the declared MIME type."));
    }
    if let Some(source) = svg {
        let unsafe_message = "SVG images must not execute code or load external files.";
        if Regex::new(r"(?i)<!DOCTYPE|<!ENTITY|<\s*script\b|<\s*foreignObject\b|\son[a-z]+\s*=|@import").unwrap().is_match(&source) {
            return Err(invalid(unsafe_message));
        }
        for found in Regex::new(r#"(?i)\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))"#).unwrap().captures_iter(&source) {
            let value = found.get(1).or(found.get(2)).or(found.get(3)).map(|m| m.as_str()).unwrap_or_default();
            if !value.starts_with('#') {
                return Err(invalid(unsafe_message));
            }
        }
        for found in Regex::new(r#"(?i)url\(\s*(["']?)([^)"']+)(["']?)\s*\)"#).unwrap().captures_iter(&source) {
            if !found[2].trim().starts_with('#') {
                return Err(invalid(unsafe_message));
            }
        }
    }
    Ok(())
}

/// The data URL an image is stored as.
fn data_url(bytes: &[u8], mime: &str) -> Result<String, AgentError> {
    let mime = mime.split(';').next().unwrap_or_default().trim().to_lowercase();
    validate_image(bytes, &mime)?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

pub fn infer_mime(path: &str) -> &'static str {
    mime_for_extension(Path::new(path)).filter(|m| m.starts_with("image/")).unwrap_or("application/octet-stream")
}

pub fn list(runtime: &Runtime, path: &str, cursor: Option<&str>, limit: usize) -> Result<Value, AgentError> {
    let snapshot = runtime.capture(path)?;
    let assets = capture(runtime, path, &snapshot.document.content)?;
    let start = match cursor {
        Some(cursor) => assets.iter().position(|a| a.asset_id == cursor).map(|i| i + 1).filter(|i| *i > 0).ok_or_else(|| invalid("The asset list changed. Restart the list."))?,
        None => 0,
    };
    let page: Vec<&Asset> = assets.iter().skip(start).take(limit).collect();
    let truncated = start + page.len() < assets.len();
    let mut result = Map::new();
    result.insert("assets".into(), Value::Array(page.iter().map(|a| a.metadata()).collect()));
    result.insert("truncated".into(), json!(truncated));
    if truncated && !page.is_empty() {
        result.insert("nextCursor".into(), json!(page[page.len() - 1].asset_id));
    }
    Ok(Value::Object(result))
}

pub fn find(runtime: &Runtime, path: &str, asset_id: &str) -> Result<Asset, AgentError> {
    let snapshot = runtime.capture(path)?;
    capture(runtime, path, &snapshot.document.content)?.into_iter().find(|a| a.asset_id == asset_id).ok_or_else(|| missing("The selected asset is no longer in this document."))
}

pub fn save(runtime: &Runtime, path: &str, asset_id: &str, destination: &str, overwrite: bool) -> Result<Value, AgentError> {
    let asset = find(runtime, path, asset_id)?;
    let output: PathBuf = runtime.repository.resolve(destination, true)?;
    if !overwrite && output.exists() {
        return Err(AgentError::new("ALREADY_EXISTS", "The destination already exists; pass overwrite: true to replace it."));
    }
    write_atomic(&output, &asset.bytes, &WriteOptions { overwrite: true, ..Default::default() }).map_err(|e| AgentError::new("STORAGE_UNAVAILABLE", e.to_string()))?;
    Ok(json!({ "asset": asset.metadata(), "path": output.to_string_lossy(), "sha256": digest_bytes(&asset.bytes), "byteLength": asset.bytes.len() }))
}

fn envelope(path: &str, expected: &Value, operation_id: &str, operation: Value) -> Value {
    json!({ "apiVersion": 1, "operationId": operation_id, "target": { "kind": "local", "path": path }, "expectedRevision": expected, "operations": [operation] })
}

fn read_source(runtime: &Runtime, source: &str) -> Result<Vec<u8>, AgentError> {
    let file = runtime.repository.resolve(source, false)?;
    read_bounded(&file, 100 * 1024 * 1024).map_err(|e| AgentError::new("TARGET_NOT_FOUND", e.to_string()))
}

pub fn add(runtime: &Runtime, path: &str, expected: &Value, operation_id: &str, node_id: &str, source: &str, mime: Option<&str>, file_name: Option<&str>) -> Result<Value, AgentError> {
    if let Some(name) = file_name {
        if name.contains(['/', '\\']) || name == ".." || name == "." {
            return Err(AgentError::new("INVALID_INPUT", "fileName is the image's name (kept as its title), not a path: it must not contain / or \\."));
        }
    }
    let bytes = read_source(runtime, source)?;
    let url = data_url(&bytes, mime.unwrap_or_else(|| infer_mime(source)))?;
    // An id already in the document: an image takes the file in place; any other block is refused by name.
    let snapshot = runtime.capture(path)?;
    if let Some(existing) = find_node(&snapshot.document.content, node_id) {
        let kind = existing["type"].as_str().unwrap_or("block");
        if kind != "img" {
            return Err(AgentError::new("INVALID_INPUT", format!("nodeId \"{node_id}\" is already a {kind} block. Use a new id to insert an image, or an image's id to put this file in it.")));
        }
        let mut properties = json!({ "url": url });
        if let Some(name) = file_name {
            properties["title"] = json!(name);
        }
        return Ok(crate::preview::apply(runtime, &envelope(path, expected, operation_id, json!({ "name": "setElementProperties", "args": { "nodeId": node_id, "properties": properties } }))));
    }
    let mut node = json!({ "id": node_id, "type": "img", "url": url, "children": [{ "text": "" }] });
    if let Some(name) = file_name {
        node["title"] = json!(name);
    }
    Ok(crate::preview::apply(runtime, &envelope(path, expected, operation_id, json!({ "name": "insertNodes", "args": { "nodes": [node] } }))))
}

/// The node with `id`, anywhere in `content`.
fn find_node<'a>(content: &'a [Value], id: &str) -> Option<&'a Value> {
    content.iter().find_map(|node| {
        if node["id"] == id {
            return Some(node);
        }
        node["children"].as_array().and_then(|children| find_node(children, id))
    })
}

pub fn replace(runtime: &Runtime, path: &str, expected: &Value, operation_id: &str, asset_id: &str, source: &str, mime: Option<&str>) -> Result<Value, AgentError> {
    let bytes = read_source(runtime, source)?;
    let url = data_url(&bytes, mime.unwrap_or_else(|| infer_mime(source)))?;
    let asset = find(runtime, path, asset_id)?;
    Ok(crate::preview::apply(runtime, &envelope(path, expected, operation_id, json!({ "name": "setElementProperties", "args": { "nodeId": asset.node_id, "properties": { "url": url } } }))))
}

pub fn remove(runtime: &Runtime, path: &str, expected: &Value, operation_id: &str, asset_id: &str) -> Result<Value, AgentError> {
    let snapshot = runtime.capture(path)?;
    let (node_id, _) = image_references(&snapshot.document.content).into_iter().find(|(id, _)| asset_id.starts_with(&format!("{id}:"))).ok_or_else(|| missing("The selected asset is no longer referenced by this document."))?;
    let asset = find(runtime, path, asset_id)?;
    if asset.sha256 != digest_bytes(&asset.bytes) {
        return Err(missing("The image changed after capture."));
    }
    Ok(crate::preview::apply(runtime, &envelope(path, expected, operation_id, json!({ "name": "removeNodes", "args": { "nodeIds": [node_id] } }))))
}

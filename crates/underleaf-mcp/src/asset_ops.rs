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

/// One image's bytes and type, from a data URL or a file beside the document.
fn image_bytes(runtime: &Runtime, directory: &Path, node_id: &str, url: &str) -> Result<(Vec<u8>, String), AgentError> {
    let scheme = Regex::new(r"(?i)^[a-z][a-z0-9+.-]*:|^//|^/api/").unwrap();
    if url.starts_with("data:") {
        return data_image(url);
    }
    if scheme.is_match(url) {
        return Err(missing(format!("Image {node_id} points to \"{url}\", which is not a file next to the document, so it prints as \"Image unavailable\". Put the picture in it with underleaf_asset add, or remove it.")));
    }
    let file = runtime.repository.resolve(&directory.join(url).to_string_lossy(), false).map_err(|e| {
        if e.code == "TARGET_NOT_FOUND" {
            missing(format!("Image {node_id} points to \"{url}\", which is not a file next to the document.{}", if url.starts_with('#') { " To refer to a figure, write @id in a paragraph instead of an image." } else { "" }))
        } else {
            e
        }
    })?;
    let mime = mime_for_extension(&file).ok_or_else(|| missing("A local image has an unsupported file extension."))?;
    let bytes = read_bounded(&file, MAX_ASSET_BYTES).map_err(|_| missing("A document image exceeds the 25 MiB limit."))?;
    Ok((bytes, mime.to_string()))
}

/// Every image of the document, each with its bytes or why they can't be read.
fn images(runtime: &Runtime, path: &str, content: &[Value]) -> Result<Vec<(String, String, Result<(Vec<u8>, String), AgentError>)>, AgentError> {
    let refs = image_references(content);
    if refs.len() > 100 {
        return Err(AgentError::new("INVALID_INPUT", "A render supports at most 100 image assets."));
    }
    let document_file = runtime.resolve(path)?;
    let directory = document_file.parent().map(Path::to_path_buf).unwrap_or_default();
    Ok(refs.into_iter().map(|(node_id, url)| {
        let read = image_bytes(runtime, &directory, &node_id, &url);
        (node_id, url, read)
    }).collect())
}

fn asset_of(node_id: String, bytes: Vec<u8>, mime_type: String) -> Asset {
    let sha256 = digest_bytes(&bytes);
    Asset { asset_id: format!("{node_id}:{sha256}"), node_id, sha256, mime_type, bytes }
}

/// Freezes every image's bytes so a changing file cannot alter a captured revision.
pub fn capture(runtime: &Runtime, path: &str, content: &[Value]) -> Result<Vec<Asset>, AgentError> {
    let mut total = 0u64;
    let mut assets = Vec::new();
    for (node_id, _, read) in images(runtime, path, content)? {
        let (bytes, mime_type) = read?;
        total += bytes.len() as u64;
        if total > MAX_TOTAL_BYTES {
            return Err(AgentError::new("INVALID_INPUT", "Captured images exceed the 128 MiB render limit."));
        }
        assets.push(asset_of(node_id, bytes, mime_type));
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

pub fn infer_mime(path: &str) -> &'static str {
    mime_for_extension(Path::new(path)).filter(|m| m.starts_with("image/")).unwrap_or("application/octet-stream")
}

pub fn list(runtime: &Runtime, path: &str, cursor: Option<&str>, limit: usize) -> Result<Value, AgentError> {
    let snapshot = runtime.capture(path)?;
    // An image that can't be read is listed with its problem, so one broken image never hides the rest and can be
    // replaced or removed by its assetId (`<nodeId>:unavailable`).
    let entries: Vec<Value> = images(runtime, path, &snapshot.document.content)?
        .into_iter()
        .map(|(node_id, url, read)| match read {
            Ok((bytes, mime)) => asset_of(node_id, bytes, mime).metadata(),
            Err(error) => json!({ "nodeId": node_id, "assetId": format!("{node_id}:unavailable"), "url": url, "problem": error.message }),
        })
        .collect();
    let id = |v: &Value| v["assetId"].as_str().unwrap_or_default().to_string();
    let start = match cursor {
        Some(cursor) => entries.iter().position(|a| id(a) == cursor).map(|i| i + 1).ok_or_else(|| invalid("The asset list changed. Restart the list."))?,
        None => 0,
    };
    let page: Vec<Value> = entries.iter().skip(start).take(limit).cloned().collect();
    let truncated = start + page.len() < entries.len();
    let mut result = Map::new();
    if truncated && !page.is_empty() {
        result.insert("nextCursor".into(), json!(id(&page[page.len() - 1])));
    }
    result.insert("assets".into(), Value::Array(page));
    result.insert("truncated".into(), json!(truncated));
    Ok(Value::Object(result))
}

pub fn find(runtime: &Runtime, path: &str, asset_id: &str) -> Result<Asset, AgentError> {
    let snapshot = runtime.capture(path)?;
    for (node_id, _, read) in images(runtime, path, &snapshot.document.content)? {
        if !asset_id.starts_with(&format!("{node_id}:")) {
            continue;
        }
        let (bytes, mime) = read?;
        let asset = asset_of(node_id, bytes, mime);
        if asset.asset_id == asset_id {
            return Ok(asset);
        }
    }
    Err(missing("The selected asset is no longer in this document (underleaf_read asset_list lists the current ones)."))
}

pub fn save(runtime: &Runtime, path: &str, asset_id: &str, destination: &str, overwrite: bool) -> Result<Value, AgentError> {
    let asset = find(runtime, path, asset_id)?;
    let output: PathBuf = runtime.repository.resolve(destination, true)?;
    if !overwrite && output.exists() {
        return Err(AgentError::new("ALREADY_EXISTS", "The destination already exists; pass overwrite: true to replace it."));
    }
    // A picture saved under another type's extension opens wrongly; say which one fits.
    let named = infer_mime(destination);
    if named != asset.mime_type && named != "application/octet-stream" || (named == "application/octet-stream" && Path::new(destination).extension().is_some()) {
        let fits = asset.mime_type.strip_prefix("image/").map(|t| if t == "jpeg" { "jpg" } else if t == "svg+xml" { "svg" } else { t }).unwrap_or("bin");
        return Err(AgentError::new("INVALID_INPUT", format!("This asset is {}, so destinationPath should end in .{fits}.", asset.mime_type)));
    }
    let made_folder = output.parent().filter(|folder| !folder.exists()).map(|folder| folder.to_string_lossy().into_owned());
    write_atomic(&output, &asset.bytes, &WriteOptions { overwrite: true, ..Default::default() }).map_err(|e| AgentError::new("STORAGE_UNAVAILABLE", e.to_string()))?;
    let mut result = json!({ "asset": asset.metadata(), "path": output.to_string_lossy(), "sha256": digest_bytes(&asset.bytes), "byteLength": asset.bytes.len() });
    if let Some(folder) = made_folder {
        result["createdFolder"] = json!(folder);
    }
    Ok(result)
}

fn envelope(path: &str, expected: &Value, operation_id: &str, operation: Value) -> Value {
    json!({ "apiVersion": 1, "operationId": operation_id, "target": { "kind": "local", "path": path }, "expectedRevision": expected, "operations": [operation] })
}

fn read_source(runtime: &Runtime, source: &str) -> Result<Vec<u8>, AgentError> {
    let file = runtime.repository.resolve(source, false)?;
    read_bounded(&file, 100 * 1024 * 1024).map_err(|e| AgentError::new("TARGET_NOT_FOUND", e.to_string()))
}

/// Saves the source image beside the document (`<name>.assets/`, as the editor does) and returns the url a node
/// refers to it by. The bytes must be the picture the type names.
fn store_image(runtime: &Runtime, path: &str, node_id: &str, source: &str, mime: Option<&str>) -> Result<String, AgentError> {
    let bytes = read_source(runtime, source)?;
    let mime = mime.unwrap_or_else(|| infer_mime(source));
    validate_image(&bytes, mime)?;
    let document = runtime.resolve(path)?;
    let key = format!("{node_id}-{}", &digest_bytes(&bytes)[..8]);
    underleaf_store::uleaf::save_document_image(&document, &key, mime, &bytes).map_err(|message| AgentError::new("INVALID_INPUT", message))
}

pub fn add(runtime: &Runtime, path: &str, expected: &Value, operation_id: &str, node_id: &str, source: &str, mime: Option<&str>, file_name: Option<&str>) -> Result<Value, AgentError> {
    if let Some(name) = file_name {
        if name.contains(['/', '\\']) || name == ".." || name == "." {
            return Err(AgentError::new("INVALID_INPUT", "fileName is the image's name (kept as its title), not a path: it must not contain / or \\."));
        }
    }
    let snapshot = runtime.capture(path)?;
    let Some(existing) = find_node(&snapshot.document.content, node_id) else {
        return Err(AgentError::new(
            "TARGET_NOT_FOUND",
            format!("No block has id \"{node_id}\". add puts a file into an existing image: insert one first (insertMarkdown with ![caption](file.png){{#{node_id}}}), or pass the id of an image in the document."),
        ));
    };
    let kind = existing["type"].as_str().unwrap_or("block");
    if kind != "img" {
        return Err(AgentError::new("INVALID_INPUT", format!("nodeId \"{node_id}\" is a {kind} block, not an image. Pass the id of an image block.")));
    }
    let url = store_image(runtime, path, node_id, source, mime)?;
    let mut properties = json!({ "url": url });
    if let Some(name) = file_name {
        properties["title"] = json!(name);
    }
    Ok(crate::preview::apply(runtime, &envelope(path, expected, operation_id, json!({ "name": "setElementProperties", "args": { "nodeId": node_id, "properties": properties } }))))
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
    // The asset id is `<nodeId>:<sha256>`; the image it names may itself be unreadable (that is often why it is replaced).
    let snapshot = runtime.capture(path)?;
    let (node_id, _) = image_references(&snapshot.document.content).into_iter().find(|(id, _)| asset_id.starts_with(&format!("{id}:"))).ok_or_else(|| missing("The selected asset is no longer referenced by this document (underleaf_read asset_list lists the current ones)."))?;
    let url = store_image(runtime, path, &node_id, source, mime)?;
    Ok(crate::preview::apply(runtime, &envelope(path, expected, operation_id, json!({ "name": "setElementProperties", "args": { "nodeId": node_id, "properties": { "url": url } } }))))
}

pub fn remove(runtime: &Runtime, path: &str, expected: &Value, operation_id: &str, asset_id: &str) -> Result<Value, AgentError> {
    let snapshot = runtime.capture(path)?;
    let (node_id, _) = image_references(&snapshot.document.content).into_iter().find(|(id, _)| asset_id.starts_with(&format!("{id}:"))).ok_or_else(|| missing("The selected asset is no longer referenced by this document."))?;
    // A broken image (a missing file, a remote or unsafe address) must be removable too: its bytes are not needed.
    Ok(crate::preview::apply(runtime, &envelope(path, expected, operation_id, json!({ "name": "removeNodes", "args": { "nodeIds": [node_id] } }))))
}

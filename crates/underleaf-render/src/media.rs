//! A document's images, read once before a render so a changing file cannot alter it.

use std::collections::HashMap;
use std::path::Path;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::Value;
use underleaf_document::UnderleafDocument;
use underleaf_store::paths::resolve_project_path;

use crate::RenderError;

const MAX_ASSET_BYTES: usize = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES: usize = 128 * 1024 * 1024;
const MAX_IMAGES: usize = 100;

pub struct Prepared {
    /// Image nodes' data URLs, by node id.
    pub images: HashMap<String, String>,
    pub figures: HashMap<String, String>,
}

fn mime_for_extension(extension: &str) -> Option<&'static str> {
    Some(match extension.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        _ => return None,
    })
}

fn image_references(content: &[Value]) -> Vec<(String, String, Value)> {
    let mut refs = Vec::new();
    let mut stack: Vec<&Value> = content.iter().collect();
    while let Some(node) = stack.pop() {
        let Some(map) = node.as_object() else { continue };
        if map.get("type").and_then(Value::as_str) == Some("img") {
            if let Some(id) = map.get("id").and_then(Value::as_str) {
                let url = ["url", "imageUrl", "preview"].iter().find_map(|key| map.get(*key).and_then(Value::as_str));
                if let Some(url) = url {
                    refs.push((id.to_string(), url.to_string(), node.clone()));
                }
            }
        }
        if let Some(children) = map.get("children").and_then(Value::as_array) {
            stack.extend(children.iter());
        }
    }
    refs
}

fn decode_data_url(url: &str) -> Result<(Vec<u8>, String), RenderError> {
    let invalid = || RenderError::new("ASSET_MISSING", "An embedded image is invalid or exceeds the supported size.");
    let rest = url.strip_prefix("data:").ok_or_else(invalid)?;
    let (head, data) = rest.split_once(',').ok_or_else(invalid)?;
    let mime = head.strip_suffix(";base64").ok_or_else(invalid)?;
    if !mime.starts_with("image/") || data.len() > MAX_ASSET_BYTES / 3 * 4 + 4 {
        return Err(invalid());
    }
    let bytes = STANDARD.decode(data).map_err(|_| RenderError::new("ASSET_MISSING", "An embedded image is malformed or exceeds the 25 MiB limit."))?;
    if bytes.is_empty() || bytes.len() > MAX_ASSET_BYTES {
        return Err(RenderError::new("ASSET_MISSING", "An embedded image is malformed or exceeds the 25 MiB limit."));
    }
    Ok((bytes, mime.to_string()))
}

/// Crops an image to the node's `crop` rectangle (fractions of the image), keeping the source on any failure.
fn crop(bytes: &[u8], mime: &str, node: &Value) -> Option<(Vec<u8>, String)> {
    if mime == "image/svg+xml" || mime == "image/gif" {
        return None;
    }
    let crop = node.get("crop")?.as_object()?;
    let number = |key: &str| crop.get(key).and_then(Value::as_f64).filter(|n| n.is_finite());
    let (x, y) = (number("x")?.clamp(0.0, 1.0), number("y")?.clamp(0.0, 1.0));
    let (width, height) = (number("width")?.clamp(0.0, 1.0 - x), number("height")?.clamp(0.0, 1.0 - y));
    let image = image::load_from_memory(bytes).ok()?;
    let (iw, ih) = (image.width() as f64, image.height() as f64);
    let (sx, sy, sw, sh) = ((x * iw).round() as u32, (y * ih).round() as u32, (width * iw).round() as u32, (height * ih).round() as u32);
    if sw == 0 || sh == 0 {
        return None;
    }
    let cropped = image.crop_imm(sx, sy, sw, sh);
    let mut out = std::io::Cursor::new(Vec::new());
    if mime == "image/jpeg" || mime == "image/jpg" {
        cropped.to_rgb8().write_to(&mut out, image::ImageFormat::Jpeg).ok()?;
        Some((out.into_inner(), "image/jpeg".into()))
    } else {
        cropped.write_to(&mut out, image::ImageFormat::Png).ok()?;
        Some((out.into_inner(), "image/png".into()))
    }
}

pub fn prepare(document: &UnderleafDocument, directory: &Path, root: &Path) -> Result<Prepared, RenderError> {
    let refs = image_references(&document.content);
    if refs.len() > MAX_IMAGES {
        return Err(RenderError::new("INVALID_INPUT", "A render supports at most 100 image assets."));
    }
    let mut images = HashMap::new();
    let mut total = 0usize;
    for (id, url, node) in refs {
        let (bytes, mime) = if url.starts_with("data:") {
            decode_data_url(&url)?
        } else if !is_remote(&url) {
            let relative = directory.join(&url);
            let file = resolve_project_path(root, &relative.to_string_lossy(), false).map_err(|_| {
                RenderError::new(
                    "ASSET_MISSING",
                    format!("Image {id} points to \"{url}\", which is not a file next to the document.{}", if url.starts_with('#') { " To refer to a figure, write @id in a paragraph instead of an image." } else { "" }),
                )
            })?;
            let mime = file.extension().and_then(|e| e.to_str()).and_then(mime_for_extension).ok_or_else(|| RenderError::new("ASSET_MISSING", "A local image has an unsupported file extension."))?;
            let bytes = std::fs::read(&file).map_err(|_| RenderError::new("ASSET_MISSING", format!("Image {id} could not be read.")))?;
            if bytes.len() > MAX_ASSET_BYTES {
                return Err(RenderError::new("ASSET_MISSING", "A document image exceeds the 25 MiB limit."));
            }
            (bytes, mime.to_string())
        } else {
            return Err(RenderError::new("ASSET_MISSING", format!("Image {id} points to \"{url}\"; download it and reference the file next to the document.")));
        };
        let (bytes, mime) = crop(&bytes, &mime, &node).unwrap_or((bytes, mime));
        total += bytes.len();
        if total > MAX_TOTAL_BYTES {
            return Err(RenderError::new("INVALID_INPUT", "Captured images exceed the 128 MiB render limit."));
        }
        images.insert(id, format!("data:{mime};base64,{}", STANDARD.encode(&bytes)));
    }
    Ok(Prepared { images, figures: HashMap::new() })
}

fn is_remote(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    url.starts_with("//") || url.starts_with("/api/") || lower.split_once(':').is_some_and(|(scheme, _)| !scheme.is_empty() && scheme.chars().next().is_some_and(|c| c.is_ascii_alphabetic()) && scheme.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-')))
}

/// The content with each captured image's data URL set as its `url`.
pub fn with_images(content: &[Value], images: &HashMap<String, String>) -> Value {
    fn walk(value: &Value, images: &HashMap<String, String>) -> Value {
        match value {
            Value::Array(items) => Value::Array(items.iter().map(|v| walk(v, images)).collect()),
            Value::Object(map) => {
                let mut out = map.clone();
                if map.get("type").and_then(Value::as_str) == Some("img") {
                    if let Some(url) = map.get("id").and_then(Value::as_str).and_then(|id| images.get(id)) {
                        out.insert("url".into(), Value::String(url.clone()));
                    }
                }
                if let Some(Value::Array(children)) = map.get("children") {
                    out.insert("children".into(), Value::Array(children.iter().map(|c| walk(c, images)).collect()));
                }
                Value::Object(out)
            }
            other => other.clone(),
        }
    }
    Value::Array(content.iter().map(|n| walk(n, images)).collect())
}

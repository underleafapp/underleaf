//! A document's images, read once before a render so a changing file cannot alter it.

use std::collections::HashMap;
use std::path::Path;
use std::time::UNIX_EPOCH;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use parking_lot::Mutex;
use rayon::prelude::*;
use rustc_hash::FxHashMap;
use serde_json::Value;
use typst::foundations::Bytes;
use underleaf_document::UnderleafDocument;
use underleaf_store::paths::resolve_project_path;

use crate::RenderError;

const MAX_ASSET_BYTES: usize = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES: usize = 128 * 1024 * 1024;
const MAX_IMAGES: usize = 100;
const MAX_CACHE_ENTRIES: usize = 256;

pub struct Prepared {
    /// Image nodes' data URLs, by node id.
    pub images: HashMap<String, String>,
    pub figures: HashMap<String, String>,
}

/// Raw image bytes keyed by node id (avoids Base64 round-trips when feeding `underleaf_typst::Resources`).
pub struct PreparedRaw {
    pub images: FxHashMap<String, Vec<u8>>,
}

/// Thread-safe cache of resolved & cropped desktop image bytes + BLAKE3 hash keyed by path + file stamp + crop rect.
#[derive(Default)]
pub struct MediaCache {
    entries: Mutex<FxHashMap<[u8; 32], (Bytes, [u8; 32])>>,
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

fn crop_rect(node: &Value) -> Option<(f64, f64, f64, f64)> {
    let crop = node.get("crop")?.as_object()?;
    let number = |key: &str| crop.get(key).and_then(Value::as_f64).filter(|n| n.is_finite());
    let (x, y) = (number("x")?.clamp(0.0, 1.0), number("y")?.clamp(0.0, 1.0));
    let (width, height) = (number("width")?.clamp(0.0, 1.0 - x), number("height")?.clamp(0.0, 1.0 - y));
    Some((x, y, width, height))
}

/// Crops an image to the node's `crop` rectangle (fractions of the image), keeping the source on any failure.
fn crop(bytes: &[u8], mime: &str, node: &Value) -> Option<(Vec<u8>, String)> {
    if mime == "image/svg+xml" || mime == "image/gif" {
        return None;
    }
    let (x, y, width, height) = crop_rect(node)?;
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

/// Resolves, reads, and crops all images in parallel without Base64-encoding the results.
pub fn prepare_raw(document: &UnderleafDocument, directory: &Path, root: &Path) -> Result<PreparedRaw, RenderError> {
    let refs = image_references(&document.content);
    if refs.len() > MAX_IMAGES {
        return Err(RenderError::new("INVALID_INPUT", "A render supports at most 100 image assets."));
    }
    let results: Vec<Result<(String, Vec<u8>), RenderError>> = refs
        .into_par_iter()
        .map(|(id, url, node)| {
            let (bytes, mime) = if url.starts_with("data:") {
                decode_data_url(&url)?
            } else if !is_remote(&url) {
                let relative = directory.join(&url);
                let file = resolve_project_path(root, &relative.to_string_lossy(), false).map_err(|_| {
                    RenderError::new(
                        "ASSET_MISSING",
                        format!(
                            "Image {id} points to \"{url}\", which is not a file next to the document.{}",
                            if url.starts_with('#') { " To refer to a figure, write @id in a paragraph instead of an image." } else { "" }
                        ),
                    )
                })?;
                let mime = file
                    .extension()
                    .and_then(|e| e.to_str())
                    .and_then(mime_for_extension)
                    .ok_or_else(|| RenderError::new("ASSET_MISSING", "A local image has an unsupported file extension."))?;
                let bytes = std::fs::read(&file).map_err(|_| RenderError::new("ASSET_MISSING", format!("Image {id} could not be read.")))?;
                if bytes.len() > MAX_ASSET_BYTES {
                    return Err(RenderError::new("ASSET_MISSING", "A document image exceeds the 25 MiB limit."));
                }
                (bytes, mime.to_string())
            } else {
                return Err(RenderError::new("ASSET_MISSING", format!("Image {id} points to \"{url}\"; download it and reference the file next to the document.")));
            };
            let (bytes, _) = crop(&bytes, &mime, &node).unwrap_or((bytes, mime));
            Ok((id, bytes))
        })
        .collect();

    let mut images = FxHashMap::default();
    let mut total = 0usize;
    for item in results {
        // One image that cannot be read (a missing file, a remote URL) must not stop the whole export: it is
        // left out, and the layout prints an "Image unavailable" placeholder with an `image-missing` warning.
        let (id, bytes) = match item {
            Ok(found) => found,
            Err(e) if e.code == "ASSET_MISSING" => continue,
            Err(e) => return Err(e),
        };
        total += bytes.len();
        if total > MAX_TOTAL_BYTES {
            return Err(RenderError::new("INVALID_INPUT", "Captured images exceed the 128 MiB render limit."));
        }
        images.insert(id, bytes);
    }
    Ok(PreparedRaw { images })
}

pub fn prepare(document: &UnderleafDocument, directory: &Path, root: &Path) -> Result<Prepared, RenderError> {
    let raw = prepare_raw(document, directory, root)?;
    let images = raw
        .images
        .into_par_iter()
        .map(|(id, bytes)| {
            let mime = sniff_mime(&bytes);
            (id, format!("data:{mime};base64,{}", STANDARD.encode(&bytes)))
        })
        .collect();
    Ok(Prepared { images, figures: HashMap::new() })
}

/// Resolves relative asset images (`<stem>.assets/...`) directly from disk for the desktop editor and print path,
/// parallelizing file I/O and cropping with `rayon` and reusing unchanged images from `cache`.
/// Returns entries keyed as `ul-img:<node_id>` (plus `data:` URL crops when needed).
pub fn resolve_document_images(content: &[Value], document_dir: &Path, cache: &MediaCache) -> FxHashMap<String, Bytes> {
    resolve_document_images_hashed(content, document_dir, cache)
        .into_iter()
        .map(|(k, (bytes, _))| (k, bytes))
        .collect()
}

/// Same as `resolve_document_images`, plus the precomputed BLAKE3 content hash so Typst resources skip re-hashing.
pub fn resolve_document_images_hashed(content: &[Value], document_dir: &Path, cache: &MediaCache) -> FxHashMap<String, (Bytes, [u8; 32])> {
    let refs = image_references(content);
    if refs.is_empty() {
        return FxHashMap::default();
    }
    let Ok(root_canon) = document_dir.canonicalize() else {
        return FxHashMap::default();
    };

    struct Job {
        id: String,
        key: [u8; 32],
        source: JobSource,
        node: Value,
    }
    enum JobSource {
        File { file: std::path::PathBuf, mime: &'static str },
        DataUrl(String),
    }

    let mut jobs = Vec::new();
    for (id, url, node) in refs {
        if url.starts_with("data:") {
            if crop_rect(&node).is_none() {
                continue;
            }
            let mut h = blake3::Hasher::new();
            h.update(b"data:");
            h.update(url.as_bytes());
            if let Some((x, y, w, ch)) = crop_rect(&node) {
                for f in [x, y, w, ch] {
                    h.update(&f.to_le_bytes());
                }
            }
            jobs.push(Job { id, key: *h.finalize().as_bytes(), source: JobSource::DataUrl(url), node });
            continue;
        }
        if is_remote(&url) || url.starts_with("blob:") || url.starts_with("ul-img:") {
            continue;
        }
        let clean = url.split(['?', '#']).next().unwrap_or("");
        if clean.split('/').any(|p| p.is_empty() || p == "." || p == "..") || clean.contains('\\') || Path::new(clean).is_absolute() {
            continue;
        }
        let candidate = document_dir.join(clean);
        let Ok(canon) = candidate.canonicalize() else { continue };
        if !canon.starts_with(&root_canon) {
            continue;
        }
        let Some(mime) = canon.extension().and_then(|e| e.to_str()).and_then(mime_for_extension) else { continue };
        let Ok(meta) = std::fs::metadata(&canon) else { continue };
        if !meta.is_file() || meta.len() == 0 || meta.len() as usize > MAX_ASSET_BYTES {
            continue;
        }
        let mtime = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0u128, |d| d.as_nanos());
        let mut h = blake3::Hasher::new();
        h.update(canon.to_string_lossy().as_bytes());
        h.update(&meta.len().to_le_bytes());
        h.update(&mtime.to_le_bytes());
        if let Some((x, y, w, ch)) = crop_rect(&node) {
            h.update(&[1]);
            for f in [x, y, w, ch] {
                h.update(&f.to_le_bytes());
            }
        }
        jobs.push(Job { id, key: *h.finalize().as_bytes(), source: JobSource::File { file: canon, mime }, node });
    }

    if jobs.is_empty() {
        return FxHashMap::default();
    }

    let mut out: FxHashMap<String, (Bytes, [u8; 32])> = FxHashMap::with_capacity_and_hasher(jobs.len(), Default::default());
    let mut misses = Vec::new();
    {
        let guard = cache.entries.lock();
        for job in jobs {
            if let Some((bytes, content_hash)) = guard.get(&job.key) {
                out.insert(format!("ul-img:{}", job.id), (bytes.clone(), *content_hash));
            } else {
                misses.push(job);
            }
        }
    }
    if misses.is_empty() {
        return out;
    }

    let loaded: Vec<(String, [u8; 32], Bytes, [u8; 32])> = misses
        .into_par_iter()
        .filter_map(|job| {
            let (raw, mime) = match &job.source {
                JobSource::File { file, mime } => (std::fs::read(file).ok()?, (*mime).to_string()),
                JobSource::DataUrl(url) => decode_data_url(url).ok()?,
            };
            if raw.is_empty() || raw.len() > MAX_ASSET_BYTES {
                return None;
            }
            let (bytes, _) = crop(&raw, &mime, &job.node).unwrap_or((raw, mime));
            let content_hash = *blake3::hash(&bytes).as_bytes();
            Some((job.id, job.key, Bytes::new(bytes), content_hash))
        })
        .collect();

    let mut guard = cache.entries.lock();
    if guard.len() + loaded.len() > MAX_CACHE_ENTRIES {
        guard.clear();
    }
    for (id, key, bytes, content_hash) in loaded {
        guard.insert(key, (bytes.clone(), content_hash));
        out.insert(format!("ul-img:{id}"), (bytes, content_hash));
    }
    out
}

fn sniff_mime(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(b"\x89PNG") {
        "image/png"
    } else if bytes.starts_with(&[0xff, 0xd8]) {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF8") {
        "image/gif"
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else {
        "image/png"
    }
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

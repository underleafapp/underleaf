//! Smaller PDFs: the raster images in a document are scaled down and
//! re-encoded before it is laid out. Fonts are already subset by the PDF
//! writer, so images are where a PDF's weight is.

use std::io::Cursor;

use base64::Engine as _;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat};
use serde_json::Value;

/// How hard to compress: 0 keeps every image as it is.
pub const LEVELS: u8 = 4;

/// Longest image edge in pixels and JPEG quality at each level (0 is untouched).
const PLANS: [(u32, u8); 4] = [(u32::MAX, 100), (2400, 85), (1600, 72), (1000, 55)];

/// Rewrites `img` nodes whose `url` is a PNG or JPEG data URL. An image is
/// only replaced when the new one is smaller.
pub fn compress_images(document: &mut Value, level: u8) {
    let level = usize::from(level.min(LEVELS - 1));
    if level == 0 {
        return;
    }
    let (max_edge, quality) = PLANS[level];
    walk(document, &mut |node| {
        let is_image = node.get("type").and_then(Value::as_str) == Some("img");
        let Some(url) = node.get("url").and_then(Value::as_str).filter(|_| is_image) else { return };
        if let Some(smaller) = shrink(url, max_edge, quality) {
            node["url"] = Value::String(smaller);
        }
    });
}

fn walk(value: &mut Value, visit: &mut impl FnMut(&mut Value)) {
    match value {
        Value::Array(items) => items.iter_mut().for_each(|item| walk(item, visit)),
        Value::Object(map) => {
            visit_node(map, visit);
        }
        _ => {}
    }
}

fn visit_node(map: &mut serde_json::Map<String, Value>, visit: &mut impl FnMut(&mut Value)) {
    let mut node = Value::Object(std::mem::take(map));
    visit(&mut node);
    for key in ["children", "content"] {
        if let Some(children) = node.get_mut(key) {
            walk(children, visit);
        }
    }
    if let Value::Object(done) = node {
        *map = done;
    }
}

fn shrink(url: &str, max_edge: u32, quality: u8) -> Option<String> {
    let rest = url.strip_prefix("data:")?;
    let (meta, payload) = rest.split_once(',')?;
    if !meta.ends_with(";base64") || !(meta.starts_with("image/png") || meta.starts_with("image/jpeg") || meta.starts_with("image/jpg")) {
        return None;
    }
    let original = base64::engine::general_purpose::STANDARD.decode(payload.trim()).ok()?;
    let decoded = image::load_from_memory(&original).ok()?;
    let (w, h) = (decoded.width(), decoded.height());
    let scaled = if w.max(h) > max_edge { decoded.resize(max_edge, max_edge, FilterType::CatmullRom) } else { decoded };
    let mut out = Cursor::new(Vec::new());
    let (mime, bytes) = if scaled.color().has_alpha() {
        // A transparent image stays a PNG; it only shrinks by being scaled.
        if scaled.width() == w && scaled.height() == h {
            return None;
        }
        scaled.write_to(&mut out, ImageFormat::Png).ok()?;
        ("image/png", out.into_inner())
    } else {
        let rgb = DynamicImage::ImageRgb8(scaled.to_rgb8());
        rgb.write_with_encoder(JpegEncoder::new_with_quality(&mut out, quality)).ok()?;
        ("image/jpeg", out.into_inner())
    };
    if bytes.len() >= original.len() {
        return None;
    }
    Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn photo_url(edge: u32) -> String {
        let img = image::RgbImage::from_fn(edge, edge, |x, y| image::Rgb([(x * 7 % 256) as u8, (y * 13 % 256) as u8, ((x * y) % 256) as u8]));
        let mut out = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(img).write_to(&mut out, ImageFormat::Png).unwrap();
        format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(out.into_inner()))
    }

    #[test]
    fn higher_levels_make_smaller_images() {
        let url = photo_url(1800);
        let size = |level| {
            let mut doc = json!({"content": [{"type": "img", "url": url, "children": [{"text": ""}]}]});
            compress_images(&mut doc, level);
            doc["content"][0]["url"].as_str().unwrap().len()
        };
        let sizes: Vec<usize> = (0..LEVELS).map(size).collect();
        assert_eq!(sizes[0], url.len());
        assert!(sizes[1] < sizes[0] && sizes[2] < sizes[1] && sizes[3] < sizes[2], "{sizes:?}");
    }

    #[test]
    fn other_urls_are_left_alone() {
        let mut doc = json!({"content": [{"type": "img", "url": "https://example.com/a.png", "children": [{"text": ""}]}]});
        let before = doc.clone();
        compress_images(&mut doc, 3);
        assert_eq!(doc, before);
    }
}

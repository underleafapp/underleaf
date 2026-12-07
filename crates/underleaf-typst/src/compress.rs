//! Smaller PDFs: the raster images in a document are scaled down and
//! re-encoded before it is laid out. Fonts are already subset by the PDF
//! writer, so images are where a PDF's weight is.

use std::io::Cursor;
use std::num::NonZeroU32;

use base64::Engine as _;
use fast_image_resize::images::Image;
use fast_image_resize::{FilterType, IntoImageView, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageBuffer, ImageFormat, Luma, LumaA, Rgb, Rgba};
use rayon::prelude::*;
use serde_json::Value;

use crate::convert::Resources;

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
    let mut urls: Vec<(usize, String)> = Vec::new();
    let mut index = 0usize;
    walk(document, &mut |node| {
        let is_image = node.get("type").and_then(Value::as_str) == Some("img");
        if is_image && let Some(url) = node.get("url").and_then(Value::as_str) {
            if is_compressible_data_url(url) {
                urls.push((index, url.to_string()));
            }
        }
        index += 1;
    });
    if urls.is_empty() {
        return;
    }
    let updates: Vec<(usize, Option<String>)> = urls
        .into_par_iter()
        .map(|(idx, url)| (idx, shrink(&url, max_edge, quality)))
        .collect();
    let mut by_idx = updates.into_iter().filter_map(|(i, u)| u.map(|u| (i, u))).peekable();
    if by_idx.peek().is_none() {
        return;
    }
    let mut cur = 0usize;
    walk(document, &mut |node| {
        if let Some((target_idx, _)) = by_idx.peek() && *target_idx == cur {
            let (_, smaller) = by_idx.next().unwrap();
            node["url"] = Value::String(smaller);
        }
        cur += 1;
    });
}

/// Compresses raw image bytes inside `Resources` in parallel without Base64 round-trips.
pub fn compress_resources(resources: &mut Resources, level: u8) {
    let level = usize::from(level.min(LEVELS - 1));
    if level == 0 || resources.images.is_empty() {
        return;
    }
    let (max_edge, quality) = PLANS[level];
    let entries: Vec<(String, typst::foundations::Bytes)> = resources
        .images
        .iter()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    let updated: Vec<(String, Vec<u8>)> = entries
        .into_par_iter()
        .filter_map(|(k, bytes)| {
            let raw = bytes.as_slice();
            if !(raw.starts_with(b"\x89PNG") || raw.starts_with(&[0xff, 0xd8])) {
                return None;
            }
            let (_, smaller) = shrink_bytes(raw, max_edge, quality)?;
            Some((k, smaller))
        })
        .collect();
    for (k, bytes) in updated {
        resources.add_image(k, bytes);
    }
}

fn is_compressible_data_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("data:") else { return false };
    let Some((meta, _)) = rest.split_once(',') else { return false };
    meta.ends_with(";base64")
        && (meta.starts_with("image/png") || meta.starts_with("image/jpeg") || meta.starts_with("image/jpg"))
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

fn scaled_dimensions(w: u32, h: u32, max_edge: u32) -> (u32, u32) {
    if w.max(h) <= max_edge || w == 0 || h == 0 {
        return (w, h);
    }
    if w >= h {
        let nh = ((u64::from(h) * u64::from(max_edge) + u64::from(w) / 2) / u64::from(w)).max(1) as u32;
        (max_edge, nh)
    } else {
        let nw = ((u64::from(w) * u64::from(max_edge) + u64::from(h) / 2) / u64::from(h)).max(1) as u32;
        (nw, max_edge)
    }
}

/// SIMD-accelerated resize using `fast_image_resize`, falling back to `image` for exotic pixel formats.
pub fn simd_resize(decoded: DynamicImage, nw: u32, nh: u32) -> DynamicImage {
    let Some(pixel_type) = decoded.pixel_type() else {
        return decoded.resize_exact(nw, nh, image::imageops::FilterType::CatmullRom);
    };
    let (Some(dw), Some(dh)) = (NonZeroU32::new(nw), NonZeroU32::new(nh)) else {
        return decoded;
    };
    let mut dst = Image::new(dw.get(), dh.get(), pixel_type);
    let mut resizer = Resizer::new();
    let opts = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::CatmullRom));
    if resizer.resize(&decoded, &mut dst, &opts).is_err() {
        return decoded.resize_exact(nw, nh, image::imageops::FilterType::CatmullRom);
    }
    let buf = dst.into_vec();
    match pixel_type {
        PixelType::U8 => ImageBuffer::<Luma<u8>, Vec<u8>>::from_raw(nw, nh, buf).map(DynamicImage::ImageLuma8),
        PixelType::U8x2 => ImageBuffer::<LumaA<u8>, Vec<u8>>::from_raw(nw, nh, buf).map(DynamicImage::ImageLumaA8),
        PixelType::U8x3 => ImageBuffer::<Rgb<u8>, Vec<u8>>::from_raw(nw, nh, buf).map(DynamicImage::ImageRgb8),
        PixelType::U8x4 => ImageBuffer::<Rgba<u8>, Vec<u8>>::from_raw(nw, nh, buf).map(DynamicImage::ImageRgba8),
        _ => None,
    }
    .unwrap_or_else(|| decoded.resize_exact(nw, nh, image::imageops::FilterType::CatmullRom))
}

/// Resizes and compresses PNG or JPEG image bytes when the output is smaller than `original`.
pub fn shrink_bytes(original: &[u8], max_edge: u32, quality: u8) -> Option<(&'static str, Vec<u8>)> {
    let decoded = image::load_from_memory(original).ok()?;
    let (w, h) = (decoded.width(), decoded.height());
    let (nw, nh) = scaled_dimensions(w, h, max_edge);
    let scaled = if nw != w || nh != h { simd_resize(decoded, nw, nh) } else { decoded };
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
    Some((mime, bytes))
}

fn shrink(url: &str, max_edge: u32, quality: u8) -> Option<String> {
    let rest = url.strip_prefix("data:")?;
    let (meta, payload) = rest.split_once(',')?;
    if !meta.ends_with(";base64") || !(meta.starts_with("image/png") || meta.starts_with("image/jpeg") || meta.starts_with("image/jpg")) {
        return None;
    }
    let original = base64::engine::general_purpose::STANDARD.decode(payload.trim()).ok()?;
    let (mime, bytes) = shrink_bytes(&original, max_edge, quality)?;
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

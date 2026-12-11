//! Page images. Phase 1 rasterizes each Typst page with `typst-render` on a
//! background thread, at the window's pixel density times the zoom, and keeps
//! the result until the page or the zoom changes. Drawing Typst's frames
//! straight to the GPU (glyph runs, paths, images) replaces this later.

use std::collections::HashMap;
use std::sync::Arc;

use gpui::RenderImage;
use image::{Frame, RgbaImage};
use smallvec::SmallVec;
use typst_layout::Page;

/// The pixel size a page is rasterized at, as an integer so it can be a cache key.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct Density(u32);

impl Density {
    /// Device pixels per typographic point, rounded to 1/64 so small zoom steps share images.
    pub fn new(pixels_per_point: f32) -> Self {
        Density((pixels_per_point * 64.0).round().max(16.0) as u32)
    }

    fn pixels_per_point(self) -> f32 {
        self.0 as f32 / 64.0
    }
}

pub enum Slot {
    Pending,
    Ready(Arc<RenderImage>),
}

/// Images by page content hash and density. A page that a new layout leaves
/// unchanged keeps its hash, so typing re-rasterizes only the pages it moved.
#[derive(Default)]
pub struct PageImages {
    images: HashMap<(u128, Density), Slot>,
}

impl PageImages {
    pub fn get(&self, hash: u128, density: Density) -> Option<&Slot> {
        self.images.get(&(hash, density))
    }

    pub fn start(&mut self, hash: u128, density: Density) {
        self.images.insert((hash, density), Slot::Pending);
    }

    pub fn finish(&mut self, hash: u128, density: Density, image: Arc<RenderImage>) {
        if self.images.contains_key(&(hash, density)) {
            self.images.insert((hash, density), Slot::Ready(image));
        }
    }

    /// Drops images of pages no longer in the document.
    pub fn retain(&mut self, hashes: &[u128]) {
        let live: std::collections::HashSet<u128> = hashes.iter().copied().collect();
        self.images.retain(|(hash, _), _| live.contains(hash));
    }

    /// An image already made for this page at another density, shown while the exact one renders.
    pub fn nearest(&self, hash: u128) -> Option<Arc<RenderImage>> {
        self.images.iter().find_map(|((h, _), slot)| match slot {
            Slot::Ready(image) if *h == hash => Some(image.clone()),
            _ => None,
        })
    }
}

/// A page's identity for the image cache.
pub fn page_hash(page: &Page) -> u128 {
    typst_utils::hash128(page)
}

/// Rasterizes one page. GPUI wants BGRA; tiny-skia gives premultiplied RGBA.
pub fn rasterize(page: &Page, density: Density) -> Arc<RenderImage> {
    let options = typst_render::RenderOptions {
        pixel_per_pt: typst_utils::Scalar::new(density.pixels_per_point() as f64),
        ..Default::default()
    };
    let pixmap = typst_render::render(page, &options);
    let (width, height) = (pixmap.width(), pixmap.height());
    let mut data = pixmap.take();
    for pixel in data.chunks_exact_mut(4) {
        pixel.swap(0, 2);
    }
    let buffer = RgbaImage::from_raw(width, height, data).expect("a pixmap's own size");
    Arc::new(RenderImage::new(SmallVec::from_elem(Frame::new(buffer), 1)))
}

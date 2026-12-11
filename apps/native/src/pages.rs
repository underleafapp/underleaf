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

/// Images by page index and density. A new layout clears it.
#[derive(Default)]
pub struct PageImages {
    images: HashMap<(usize, Density), Slot>,
    generation: u64,
}

impl PageImages {
    #[allow(dead_code)]
    pub fn clear(&mut self) {
        self.images.clear();
        self.generation += 1;
    }

    pub fn generation(&self) -> u64 {
        self.generation
    }

    pub fn get(&self, page: usize, density: Density) -> Option<&Slot> {
        self.images.get(&(page, density))
    }

    pub fn start(&mut self, page: usize, density: Density) {
        self.images.insert((page, density), Slot::Pending);
    }

    /// Stores a finished image unless the document was laid out again meanwhile.
    pub fn finish(&mut self, generation: u64, page: usize, density: Density, image: Arc<RenderImage>) {
        if generation == self.generation {
            self.images.insert((page, density), Slot::Ready(image));
        }
    }

    /// The best image already made for a page at any density, shown while the exact one renders.
    pub fn nearest(&self, page: usize) -> Option<Arc<RenderImage>> {
        self.images.iter().find_map(|((p, _), slot)| match slot {
            Slot::Ready(image) if *p == page => Some(image.clone()),
            _ => None,
        })
    }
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

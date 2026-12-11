//! The document window: Typst pages on a desk, scrolled with a virtual list so
//! only the pages in view are drawn, a toolbar and a right sidebar.

use std::path::PathBuf;
use std::time::Instant;

use gpui::{
    App, Bounds, Context, Entity, FocusHandle, Focusable, ListAlignment, ListState, ObjectFit, Pixels, Render,
    ScrollEvent, SharedString, TitlebarOptions, Window, WindowBackgroundAppearance, WindowBounds, WindowOptions,
    actions, div, img, list, point, prelude::*, px, rgb, rgba, size,
};

use crate::document::Document;
use crate::pages::{Density, PageImages, Slot, rasterize};

actions!(underleaf, [ZoomIn, ZoomOut, ZoomReset, ToggleSidebar, Quit]);

/// Points to logical pixels at 100 percent: 96 pixels per inch over 72 points per inch.
const PX_PER_PT: f32 = 96.0 / 72.0;
const ZOOM_STEPS: [f32; 11] = [0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0, 3.0];
const PAGE_GAP: f32 = 24.0;
const SIDEBAR_WIDTH: f32 = 300.0;
const TOOLBAR_HEIGHT: f32 = 52.0;

pub fn open(cx: &mut App, path: Option<PathBuf>) {
    let bounds = Bounds::centered(None, size(px(1180.0), px(860.0)), cx);
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(bounds)),
        titlebar: Some(TitlebarOptions {
            title: Some("Underleaf".into()),
            appears_transparent: true,
            traffic_light_position: Some(point(px(18.0), px(18.0))),
        }),
        // The system material shows through the clear parts (macOS blur, Mica on Windows).
        window_background: if std::env::var_os("UNDERLEAF_OPAQUE").is_some() {
            WindowBackgroundAppearance::Opaque
        } else if cfg!(target_os = "windows") {
            WindowBackgroundAppearance::MicaBackdrop
        } else {
            WindowBackgroundAppearance::Blurred
        },
        ..Default::default()
    };
    cx.open_window(options, |window, cx| {
        let view = cx.new(|cx| Viewer::new(path, window, cx));
        window.focus(&view.focus_handle(cx), cx);
        view
    })
    .detach_and_log_err(cx);
}

pub struct Viewer {
    document: Option<Document>,
    error: Option<String>,
    zoom_step: usize,
    sidebar: bool,
    images: PageImages,
    list: ListState,
    focus: FocusHandle,
    opened_ms: f64,
    /// The system glass under the sidebar (macOS 26 and later).
    glass: Option<gpui::NativeView>,
}

impl Viewer {
    fn new(path: Option<PathBuf>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let started = Instant::now();
        log::info!("opening");
        let (document, error) = match path {
            Some(path) => match Document::open(&path) {
                Ok(document) => (Some(document), None),
                Err(e) => (None, Some(format!("{}: {e}", path.display()))),
            },
            None => (None, Some("Open a document: underleaf-native path/to/document.underleaf".into())),
        };
        if let Some(document) = &document {
            window.set_window_title(&document.title);
        }
        let count = document.as_ref().map_or(0, |d| d.pages.len());
        log::info!("opened {count} pages in {:?}", started.elapsed());
        Viewer {
            document,
            error,
            zoom_step: 5,
            sidebar: true,
            images: PageImages::default(),
            list: ListState::new(count, ListAlignment::Top, px(800.0)),
            focus: cx.focus_handle(),
            opened_ms: started.elapsed().as_secs_f64() * 1e3,
            glass: crate::glass::sidebar_glass(window, cx),
        }
    }

    fn zoom(&self) -> f32 {
        ZOOM_STEPS[self.zoom_step]
    }

    fn set_zoom_step(&mut self, step: usize, cx: &mut Context<Self>) {
        let step = step.min(ZOOM_STEPS.len() - 1);
        if step != self.zoom_step {
            self.zoom_step = step;
            // Page heights changed: measure them again.
            let count = self.document.as_ref().map_or(0, |d| d.pages.len());
            self.list.reset(count);
            cx.notify();
        }
    }

    /// The page's image at the window's density, rendered in the background on first sight.
    fn page_image(&mut self, index: usize, density: Density, cx: &mut Context<Self>) -> Option<std::sync::Arc<gpui::RenderImage>> {
        match self.images.get(index, density) {
            Some(Slot::Ready(image)) => return Some(image.clone()),
            Some(Slot::Pending) => return self.images.nearest(index),
            None => {}
        }
        let page = self.document.as_ref()?.pages.get(index)?.clone();
        let generation = self.images.generation();
        self.images.start(index, density);
        let task = cx.background_executor().spawn(async move { rasterize(&page, density) });
        cx.spawn(async move |this, cx| {
            let image = task.await;
            let _ = this.update(cx, |this, cx| {
                this.images.finish(generation, index, density, image);
                cx.notify();
            });
        })
        .detach();
        self.images.nearest(index)
    }

    fn render_page(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) -> gpui::AnyElement {
        let Some(page) = self.document.as_ref().and_then(|d| d.pages.get(index)) else {
            return div().into_any_element();
        };
        let page_size = page.frame.size();
        let scale = PX_PER_PT * self.zoom();
        let (width, height) = (page_size.x.to_pt() as f32 * scale, page_size.y.to_pt() as f32 * scale);
        let density = Density::new(scale * window.scale_factor());
        let image = self.page_image(index, density, cx);
        div()
            .w_full()
            .flex()
            .justify_center()
            .pt(px(if index == 0 { PAGE_GAP } else { PAGE_GAP / 2.0 }))
            .pb(px(PAGE_GAP / 2.0))
            .child(
                div()
                    .w(px(width))
                    .h(px(height))
                    .flex_shrink_0()
                    .bg(rgb(0xffffff))
                    .shadow_md()
                    .when_some(image, |page, image| page.child(img(image).size_full().object_fit(ObjectFit::Fill))),
            )
            .into_any_element()
    }

    fn on_scroll(&mut self, event: &ScrollEvent, _window: &mut Window, cx: &mut Context<Self>) {
        // Cmd (macOS) or Ctrl with the wheel or a pinch zooms, as in other document apps.
        if !(event.modifiers.platform || event.modifiers.control) {
            return;
        }
        let dy: Pixels = event.delta.pixel_delta(px(16.0)).y;
        if dy > px(2.0) {
            self.set_zoom_step(self.zoom_step + 1, cx);
        } else if dy < px(-2.0) {
            self.set_zoom_step(self.zoom_step.saturating_sub(1), cx);
        }
        cx.stop_propagation();
    }

    fn toolbar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let title: SharedString = self.document.as_ref().map_or("Underleaf".into(), |d| d.title.clone().into());
        let zoom = format!("{}%", (self.zoom() * 100.0).round());
        div()
            .h(px(TOOLBAR_HEIGHT))
            .flex_shrink_0()
            .flex()
            .items_center()
            .gap_2()
            // Room for the macOS window buttons.
            .pl(px(if cfg!(target_os = "macos") { 92.0 } else { 16.0 }))
            .pr_3()
            .child(div().flex_1().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).truncate().child(title))
            .child(button("−", cx.listener(|this, _, _, cx| this.set_zoom_step(this.zoom_step.saturating_sub(1), cx))))
            .child(div().w(px(48.0)).text_xs().text_center().text_color(rgb(0x6b6b6b)).child(zoom))
            .child(button("+", cx.listener(|this, _, _, cx| this.set_zoom_step(this.zoom_step + 1, cx))))
            .child(button("Sidebar", cx.listener(|this, _, _, cx| {
                this.sidebar = !this.sidebar;
                cx.notify();
            })))
    }

    fn sidebar(&self) -> impl IntoElement {
        let info = self.document.as_ref().map(|d| {
            vec![
                format!("{} pages", d.pages.len()),
                format!("Laid out in {:.0} ms", d.layout_ms),
                format!("Window ready in {:.0} ms", self.opened_ms),
                d.path.display().to_string(),
            ]
        });
        // Clear on purpose: the system material (glass, blur or Mica) is the sidebar's background.
        div()
            .relative()
            .w(px(SIDEBAR_WIDTH))
            .h_full()
            .flex_shrink_0()
            .flex()
            .flex_col()
            .gap_2()
            .p_4()
            .border_l_1()
            .border_color(rgba(0x0000_0014))
            .when_some(self.glass.clone(), |sidebar, glass| sidebar.child(div().absolute().inset_0().child(glass)))
            .child(div().text_sm().font_weight(gpui::FontWeight::SEMIBOLD).child("Document"))
            .children(info.unwrap_or_default().into_iter().map(|line| div().text_xs().text_color(rgb(0x5c5c5c)).child(line)))
    }
}

fn button(label: &'static str, on_click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static) -> impl IntoElement {
    div()
        .id(label)
        .h(px(28.0))
        .min_w(px(28.0))
        .px_2()
        .flex()
        .items_center()
        .justify_center()
        .rounded_full()
        .text_sm()
        .hover(|style| style.bg(rgba(0x0000_000f)))
        .active(|style| style.bg(rgba(0x0000_001f)))
        .on_click(on_click)
        .child(label)
}

impl Focusable for Viewer {
    fn focus_handle(&self, _cx: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Render for Viewer {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let this: Entity<Self> = cx.entity();
        let desk = div()
            .flex_1()
            .h_full()
            .bg(rgba(0x8080_8026))
            .on_scroll(cx.listener(Self::on_scroll))
            .child(match &self.error {
                Some(error) => div().p_6().text_sm().child(error.clone()).into_any_element(),
                None => list(self.list.clone(), move |index, window, cx| {
                    this.update(cx, |this, cx| this.render_page(index, window, cx))
                })
                .size_full()
                .into_any_element(),
            });
        div()
            .key_context("Viewer")
            .track_focus(&self.focus)
            .on_action(cx.listener(|this, _: &ZoomIn, _, cx| this.set_zoom_step(this.zoom_step + 1, cx)))
            .on_action(cx.listener(|this, _: &ZoomOut, _, cx| this.set_zoom_step(this.zoom_step.saturating_sub(1), cx)))
            .on_action(cx.listener(|this, _: &ZoomReset, _, cx| this.set_zoom_step(5, cx)))
            .on_action(cx.listener(|this, _: &ToggleSidebar, _, cx| {
                this.sidebar = !this.sidebar;
                cx.notify();
            }))
            .size_full()
            .flex()
            .flex_col()
            .text_color(rgb(0x1f1f1f))
            .child(self.toolbar(cx))
            .child(div().flex_1().min_h_0().flex().flex_row().child(desk).when(self.sidebar, |row| row.child(self.sidebar())))
    }
}

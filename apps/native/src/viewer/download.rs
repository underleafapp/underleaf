//! The Download dialog, as main's export dialog: a format (PDF or the Underleaf file),
//! the first page as it prints, the PDF's size at each compression level when the
//! document has images to shrink, and a save panel. File > Export as PDF… and Print…
//! open it too, as they do in main. It changes no settings.

use std::sync::Arc;

use gpui::{Context, RenderImage, SharedString, Window, div, prelude::*, px, rgb};
use serde_json::Value;

use super::Viewer;

#[derive(Clone, Copy, PartialEq)]
pub enum Format {
    Pdf,
    Underleaf,
}

/// From the lightest compression to the strongest.
const COMPRESSION: [&str; 4] = ["Original quality", "High quality", "Balanced", "Smallest"];

#[derive(Default)]
pub struct Download {
    pub open: bool,
    pub format: Option<Format>,
    pub compression: u8,
    pub preview: Option<Arc<RenderImage>>,
    /// The PDF's size in bytes at every compression level, once measured.
    pub sizes: Option<Vec<usize>>,
    pub busy: bool,
    pub error: Option<String>,
    /// Bumped on every open, so a late answer for an older opening is dropped.
    generation: u64,
}

fn format_size(bytes: usize) -> String {
    if bytes < 1024 * 1024 {
        return format!("{} KB", (bytes / 1024).max(1));
    }
    let mb = bytes as f64 / (1024.0 * 1024.0);
    if mb < 10.0 { format!("{mb:.1} MB") } else { format!("{} MB", mb.round()) }
}

/// The PDF with images shrunk to `level` (0 leaves them alone).
fn render(value: &Value, path: &std::path::Path, level: u8) -> Result<Vec<u8>, String> {
    let mut document = value.clone();
    let mut resources = crate::document::resources(value, path);
    underleaf_typst::compress::compress_images(&mut document, level);
    underleaf_typst::compress::compress_resources(&mut resources, level);
    let rendered = underleaf_typst::layout(&document, &resources, fonts())?;
    underleaf_typst::pdf(&rendered)
}

fn fonts() -> &'static underleaf_typst::Fonts {
    static FONTS: std::sync::OnceLock<underleaf_typst::Fonts> = std::sync::OnceLock::new();
    FONTS.get_or_init(underleaf_typst::Fonts::embedded)
}

impl Viewer {
    pub(super) fn open_download(&mut self, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        self.coach.exports += 1;
        let generation = self.download.generation + 1;
        self.download = Download { open: true, format: Some(Format::Pdf), generation, ..Default::default() };
        let first = document.pages.first().cloned();
        let value = document.value.clone();
        let path = document.path.clone();
        let preview = cx.background_executor().spawn(async move { first.map(|page| crate::pages::rasterize(&page, crate::pages::Density::new(1.0))) });
        let sizes = cx.background_executor().spawn(async move {
            let (value, path) = (&value, &path);
            std::thread::scope(|scope| {
                let jobs: Vec<_> = (0..underleaf_typst::compress::LEVELS).map(|level| scope.spawn(move || render(value, path, level).map(|pdf| pdf.len()))).collect();
                jobs.into_iter().map(|job| job.join().map_err(|_| "The PDF could not be made.".to_string()).and_then(|r| r)).collect::<Result<Vec<_>, _>>()
            })
        });
        cx.spawn(async move |this, cx| {
            let image = preview.await;
            let _ = this.update(cx, |this, cx| {
                if this.download.generation == generation {
                    this.download.preview = image;
                    cx.notify();
                }
            });
            let sizes = sizes.await;
            let _ = this.update(cx, |this, cx| {
                if this.download.generation == generation {
                    match sizes {
                        Ok(sizes) => this.download.sizes = Some(sizes),
                        Err(e) => this.download.error = Some(e),
                    }
                    cx.notify();
                }
            });
        })
        .detach();
        cx.notify();
    }

    pub(super) fn close_download(&mut self, cx: &mut Context<Self>) {
        self.download.open = false;
        self.download.generation += 1;
        cx.notify();
    }

    /// Without images every level gives the same file, so there is nothing to choose.
    fn can_compress(&self) -> bool {
        self.download.sizes.as_ref().is_some_and(|s| s.len() == COMPRESSION.len() && (s[s.len() - 1] as f64) < s[0] as f64 * 0.95)
    }

    fn run_download(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(document) = &self.document else { return };
        let directory = document.path.parent().map(std::path::Path::to_path_buf).unwrap_or_default();
        let stem = underleaf_render::filename_stem(&document.title);
        let format = self.download.format.unwrap_or(Format::Pdf);
        let file = document.path.to_string_lossy().into_owned();
        // The bytes are made while the save panel is up.
        let bytes: std::sync::mpsc::Receiver<Result<Vec<u8>, String>> = match format {
            Format::Pdf if self.can_compress() && self.download.compression > 0 => {
                let (send, receive) = std::sync::mpsc::channel();
                let (value, path, level) = (document.value.clone(), document.path.clone(), self.download.compression);
                std::thread::spawn(move || {
                    let _ = send.send(render(&value, &path, level));
                });
                receive
            }
            Format::Pdf => document.pdf(),
            Format::Underleaf => {
                self.flush();
                let (send, receive) = std::sync::mpsc::channel();
                let library = underleaf_editor::library::Library::new(crate::home::library_dir());
                let _ = send.send(library.export(&file).map(|(bytes, _)| bytes).map_err(|e| e.to_string()));
                receive
            }
        };
        let name = match format {
            Format::Pdf => format!("{stem}.pdf"),
            Format::Underleaf => format!("{stem}.uleaf"),
        };
        let target = cx.prompt_for_new_path(&directory, Some(&name));
        self.download.busy = true;
        cx.notify();
        cx.spawn_in(window, async move |this, cx| {
            let target = match target.await {
                Ok(Ok(Some(target))) => target,
                _ => {
                    let _ = this.update(cx, |this, cx| {
                        this.download.busy = false;
                        cx.notify();
                    });
                    return;
                }
            };
            let result = cx
                .background_executor()
                .spawn(async move {
                    let bytes = bytes.recv().map_err(|e| e.to_string())??;
                    std::fs::write(&target, bytes).map_err(|e| format!("Underleaf could not write {}: {e}", target.display()))
                })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.download.busy = false;
                match result {
                    Ok(()) => this.close_download(cx),
                    Err(e) => this.download.error = Some(e),
                }
                cx.notify();
            });
        })
        .detach();
    }

    pub(super) fn download_dialog(&mut self, cx: &mut Context<Self>) -> Option<gpui::AnyElement> {
        if !self.download.open {
            return None;
        }
        let title: SharedString = self.document.as_ref().map(|d| d.title.clone()).unwrap_or_default().into();
        let format = self.download.format.unwrap_or(Format::Pdf);
        let segment = |id: &'static str, label: &'static str, value: Format, cx: &mut Context<Self>| {
            let on = format == value;
            div()
                .id(id)
                .flex_1()
                .h(px(28.0))
                .flex()
                .items_center()
                .justify_center()
                .rounded_full()
                .text_sm()
                .when(on, |s| s.bg(crate::theme::surface_raised()).shadow_sm())
                .when(!on, |s| s.text_color(crate::theme::ink_muted()).hover(|s| s.text_color(crate::theme::ink())))
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.download.format = Some(value);
                    cx.notify();
                }))
                .child(label)
        };
        let formats = div()
            .flex()
            .p(px(2.0))
            .rounded_full()
            .bg(crate::theme::pressed())
            .child(segment("format-pdf", "PDF", Format::Pdf, cx))
            .child(segment("format-uleaf", "Underleaf file", Format::Underleaf, cx));

        let muted = |text: String| div().text_xs().text_color(crate::theme::ink_muted()).child(text);
        let body = match format {
            Format::Underleaf => div().child(muted("Everything in this document, images included. Open it again with Import.".into())),
            Format::Pdf => {
                let can = self.can_compress();
                let level = self.download.compression as usize;
                let mut side = div().flex().flex_col().gap_1().flex_1().min_w_0().text_xs();
                match &self.download.sizes {
                    Some(sizes) if can => {
                        let mut stops = div().flex().gap_1();
                        for (i, label) in COMPRESSION.iter().enumerate() {
                            let on = i == level;
                            stops = stops.child(
                                div()
                                    .id(("compression", i))
                                    .flex_1()
                                    .h(px(6.0))
                                    .rounded_full()
                                    .bg(if i <= level { crate::theme::brand() } else { crate::theme::pressed() })
                                    .tooltip(crate::icons::tip(label))
                                    .when(!on, |s| s.hover(|s| s.opacity(0.8)))
                                    .on_click(cx.listener(move |this, _, _, cx| {
                                        this.download.compression = i as u8;
                                        cx.notify();
                                    })),
                            );
                        }
                        side = side
                            .child(
                                div()
                                    .flex()
                                    .justify_between()
                                    .child(div().font_weight(gpui::FontWeight::MEDIUM).child(COMPRESSION[level]))
                                    .child(muted(format!("about {}", format_size(sizes[level])))),
                            )
                            .child(div().py_1().child(stops))
                            .child(div().flex().justify_between().child(muted("Best quality".into())).child(muted("Smaller file".into())));
                    }
                    Some(sizes) => side = side.child(muted(format!("About {}", format_size(sizes[0])))),
                    None if self.download.error.is_none() => side = side.child(muted("Measuring the PDF…".into())),
                    None => {}
                }
                div()
                    .flex()
                    .items_start()
                    .gap_4()
                    .child(
                        div()
                            .w(px(104.0))
                            .h(px(144.0))
                            .flex_shrink_0()
                            .overflow_hidden()
                            .rounded(px(6.0))
                            .border_1()
                            .border_color(crate::theme::line())
                            .bg(gpui::white())
                            .shadow_sm()
                            .when_some(self.download.preview.clone(), |d, image| d.child(gpui::img(image).w(px(104.0)))),
                    )
                    .child(side)
            }
        };
        let busy = self.download.busy;
        let action = match format {
            Format::Pdf => "Download PDF",
            Format::Underleaf => "Download file",
        };
        let dialog = div()
            .id("download-dialog")
            .w(px(480.0))
            .flex()
            .flex_col()
            .rounded(px(12.0))
            .overflow_hidden()
            .bg(crate::theme::surface())
            .border_1()
            .border_color(crate::theme::line())
            .shadow_2xl()
            .occlude()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_4()
                    .p_5()
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(div().font_family(crate::theme::TITLE_FONT).text_base().child("Download"))
                            .child(div().truncate().text_size(px(13.0)).text_color(crate::theme::ink_muted()).child(title)),
                    )
                    .child(formats)
                    .child(body)
                    .when_some(self.download.error.clone(), |d, e| d.child(div().text_xs().text_color(rgb(0xb42318)).child(e))),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_end()
                    .gap_2()
                    .px_5()
                    .py_3()
                    .border_t_1()
                    .border_color(crate::theme::line())
                    .child(super::button("Cancel", cx.listener(|this, _, _, cx| this.close_download(cx))))
                    .child(
                        div()
                            .id("download-run")
                            .h(px(28.0))
                            .px_3()
                            .flex()
                            .items_center()
                            .gap(px(6.0))
                            .rounded_full()
                            .text_sm()
                            .bg(crate::theme::ink())
                            .text_color(crate::theme::surface())
                            .when(busy, |b| b.opacity(0.5))
                            .when(!busy, |b| b.hover(|s| s.opacity(0.9)).on_click(cx.listener(|this, _, window, cx| this.run_download(window, cx))))
                            .child(crate::icons::icon("download-simple", crate::theme::surface()))
                            .child(action),
                    ),
            );
        Some(
            div()
                .id("download-backdrop")
                .absolute()
                .inset_0()
                .flex()
                .items_center()
                .justify_center()
                .bg(gpui::rgba(0x0000_0033))
                .on_mouse_down(gpui::MouseButton::Left, cx.listener(|this, _, _, cx| this.close_download(cx)))
                .child(dialog.on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation()))
                .into_any_element(),
        )
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn sizes_read_as_words() {
        assert_eq!(super::format_size(2_000), "1 KB");
        assert_eq!(super::format_size(3 * 1024 * 1024), "3.0 MB");
        assert_eq!(super::format_size(25 * 1024 * 1024), "25 MB");
    }
}

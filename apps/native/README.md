# Underleaf native (GPUI)

The Underleaf app drawn with [GPUI](https://github.com/zed-industries/gpui)
instead of a web view. It is phase 1 of the GPUI plan: open a document, lay it
out with the Typst engine that writes the PDF (`crates/underleaf-typst`), and
show its pages on a desk with scrolling, zoom and a sidebar over the system
material. Editing comes in phase 2.

This folder is its own Cargo workspace, so building the Tauri app never
compiles GPUI. It needs a recent stable Rust (GPUI uses features newer than
1.97).

```sh
cd apps/native
cargo run --release -- ../../crates/underleaf-typst/samples/paper.underleaf
# Without a window: lay out and save the first page as an image.
cargo run --release -- --snapshot ../../crates/underleaf-typst/samples/paper.underleaf page.png
```

Keys: Cmd/Ctrl + `=` and `-` zoom (or Cmd/Ctrl with the scroll wheel), `0`
resets, `\` toggles the sidebar.

Linux needs `libxkbcommon-dev libxkbcommon-x11-dev libwayland-dev libvulkan-dev
libfontconfig-dev libx11-xcb-dev` to build. CI (`.github/workflows/native.yml`)
builds macOS, Linux and Windows binaries on every change here.

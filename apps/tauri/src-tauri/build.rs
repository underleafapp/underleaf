fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["set_title", "set_window_mode", "set_window_look", "open_editor", "open_settings", "restart_to_update", "print_document", "pdf_sizes", "typst_set_image", "typst_set_figures", "typst_layout", "typst_pdf", "typst_png", "typst_page_count", "mcp_status", "mcp_connect"])),
    )
    .expect("tauri build failed");
}

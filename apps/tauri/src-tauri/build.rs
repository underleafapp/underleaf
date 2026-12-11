fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["set_title", "set_window_mode", "set_window_look", "open_editor", "open_settings", "restart_to_update", "close_window", "print_document", "pdf_sizes", "typst_set_image", "typst_set_figures", "typst_layout", "typst_layout_delta", "typst_pdf", "typst_png", "typst_page_count", "typst_figure", "typst_page_svg", "mcp_status", "mcp_connect", "editor_open", "editor_save", "editor_save_delta", "editor_close", "editor_versions", "editor_version", "editor_compare_version", "editor_checkpoint", "editor_chats", "editor_save_chats", "editor_upload", "markdown_parse_paste", "library_list", "library_preview", "library_templates", "library_create", "library_open", "library_rename", "library_duplicate", "library_trash", "library_restore", "library_delete", "library_import", "library_export", "agents_list", "agents_run", "agents_cancel", "agents_approve", "agents_setup", "agents_setup_cancel", "inline_ai", "native_menu", "native_confirm"])),
    )
    .expect("tauri build failed");
}

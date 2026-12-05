fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["set_title", "restart_to_update", "print_document"])),
    )
    .expect("tauri build failed");
}

//! With the `embedded-fonts` feature, every .otf/.ttf under public/fonts is
//! compiled into the crate, so the engine needs no font folder at run time.

use std::path::{Path, PathBuf};

fn collect(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    paths.sort();
    for path in paths {
        if path.is_dir() {
            collect(&path, out);
        } else if path.extension().and_then(|e| e.to_str()).is_some_and(|e| matches!(e, "otf" | "ttf")) {
            out.push(path);
        }
    }
}

fn main() {
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("embedded_fonts.rs");
    let mut files = vec![];
    if std::env::var_os("CARGO_FEATURE_EMBEDDED_FONTS").is_some() {
        let dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("../../public/fonts").canonicalize().expect("public/fonts");
        println!("cargo:rerun-if-changed={}", dir.display());
        collect(&dir, &mut files);
    }
    let items: Vec<String> = files.iter().map(|f| format!("    include_bytes!({:?}),", f.display().to_string())).collect();
    std::fs::write(out, format!("pub static FONT_FILES: &[&[u8]] = &[\n{}\n];\n", items.join("\n"))).unwrap();
}

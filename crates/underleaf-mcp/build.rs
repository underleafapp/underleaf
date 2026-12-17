//! Packs the editor's pages (the repository's `dist/`, or `UNDERLEAF_PAGES_DIR`) into the binaries, so
//! `underleaf open` serves the editor with nothing to download. Only what the editor needs goes in:
//! `app.html`, `assets/`, `fonts/`, `templates/` and the icons beside them, not the website's pages.
//! Without built pages the archive is empty and `underleaf open` asks for `UNDERLEAF_PAGES`.

use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::CompressionMethod;

const FOLDERS: [&str; 3] = ["assets", "fonts", "templates"];

fn main() {
    println!("cargo:rerun-if-env-changed=UNDERLEAF_PAGES_DIR");
    let pages = std::env::var_os("UNDERLEAF_PAGES_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../../dist"));
    println!("cargo:rerun-if-changed={}", pages.join("app.html").display());
    for folder in FOLDERS {
        println!("cargo:rerun-if-changed={}", pages.join(folder).display());
    }
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("cargo sets OUT_DIR")).join("pages.zip");
    let mut zip = zip::ZipWriter::new(File::create(&out).expect("the pages archive can be written"));
    if pages.join("app.html").is_file() {
        let mut files = vec![];
        for entry in std::fs::read_dir(&pages).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let is_icon = [".png", ".svg", ".ico", ".jpg"].iter().any(|ext| name.ends_with(ext));
            if entry.path().is_file() && (name == "app.html" || is_icon) {
                files.push((name, entry.path()));
            }
        }
        for folder in FOLDERS {
            walk(&pages.join(folder), folder, &mut files);
        }
        files.sort();
        for (name, path) in files {
            // KaTeX's .ttf and .woff: its stylesheet lists them after the .woff2 every browser takes.
            if name.starts_with("assets/KaTeX_") && (name.ends_with(".ttf") || name.ends_with(".woff")) {
                continue;
            }
            // The browser editor's own parser: a served page asks this program instead (`markdown`, served-app.ts).
            if name.ends_with(".wasm") {
                continue;
            }
            let packed = [".woff2", ".png", ".jpg", ".webp", ".gz"].iter().any(|ext| name.ends_with(ext));
            let method = if packed { CompressionMethod::Stored } else { CompressionMethod::Deflated };
            let mut bytes = vec![];
            File::open(&path).and_then(|mut f| f.read_to_end(&mut bytes)).expect("a page file can be read");
            zip.start_file(name, SimpleFileOptions::default().compression_method(method)).expect("the archive takes a file");
            zip.write_all(&bytes).expect("the archive takes a file");
        }
    } else {
        println!("cargo:warning=No built pages at {}: `underleaf open` will need UNDERLEAF_PAGES (run `bun run build` first).", pages.display());
    }
    zip.finish().expect("the pages archive is written");
}

fn walk(dir: &Path, prefix: &str, files: &mut Vec<(String, PathBuf)>) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = format!("{prefix}/{}", entry.file_name().to_string_lossy());
        let path = entry.path();
        if path.is_dir() {
            walk(&path, &name, files);
        } else if path.is_file() {
            files.push((name, path));
        }
    }
}

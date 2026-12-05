//! underleaf-typst <document.underleaf> [-o out.pdf] [--typ out.typ] [--fonts dir] [--figures dir]
//!
//! Lays a document out with Typst and writes the PDF. Images that are not data
//! URLs are read relative to the document; `--figures` holds pre-rendered
//! `<node id>.svg` files for diagrams and charts. Diagnostics go to stdout as JSON.

use std::path::{Path, PathBuf};
use std::time::Instant;

use underleaf_typst::{Fonts, Resources, Summary, layout, pdf, source};

fn main() {
    if let Err(e) = run() {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}

fn collect_images(node: &serde_json::Value, base: &Path, resources: &mut Resources) {
    if node.get("type").and_then(|t| t.as_str()) == Some("img")
        && let Some(url) = node.get("url").and_then(|u| u.as_str())
        && !url.starts_with("data:")
        && !url.contains("://")
        && let Ok(bytes) = std::fs::read(base.join(url))
    {
        resources.images.insert(url.to_string(), bytes);
    }
    for key in ["content", "children"] {
        if let Some(items) = node.get(key).and_then(|c| c.as_array()) {
            for item in items {
                collect_images(item, base, resources);
            }
        }
    }
}

fn run() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let (mut input, mut output, mut typ, mut figures) = (None, None, None, None);
    let mut fonts_dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts"));
    while let Some(a) = args.next() {
        match a.as_str() {
            "-o" | "--output" => output = args.next().map(PathBuf::from),
            "--typ" => typ = args.next().map(PathBuf::from),
            "--fonts" => fonts_dir = args.next().map(PathBuf::from).ok_or("--fonts needs a folder")?,
            "--figures" => figures = args.next().map(PathBuf::from),
            "-h" | "--help" => {
                println!("underleaf-typst <document.underleaf> [-o out.pdf] [--typ out.typ] [--fonts dir] [--figures dir]");
                return Ok(());
            }
            _ => input = Some(PathBuf::from(a)),
        }
    }
    let input = input.ok_or("give a .underleaf file")?;
    let text = std::fs::read_to_string(&input).map_err(|e| format!("{}: {e}", input.display()))?;
    let document: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("{}: {e}", input.display()))?;
    let mut resources = Resources::default();
    collect_images(&document, input.parent().unwrap_or(Path::new(".")), &mut resources);
    if let Some(dir) = figures {
        for entry in std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
            let path = entry.path();
            if path.extension().is_some_and(|e| e == "svg")
                && let (Some(stem), Ok(svg)) = (path.file_stem().and_then(|s| s.to_str()), std::fs::read_to_string(&path))
            {
                resources.figures.insert(stem.to_string(), svg);
            }
        }
    }
    if let Some(typ) = &typ {
        std::fs::write(typ, source(&document, &resources)).map_err(|e| e.to_string())?;
    }
    let t0 = Instant::now();
    let fonts = Fonts::from_dir(&fonts_dir).map_err(|e| format!("fonts in {}: {e}", fonts_dir.display()))?;
    let t1 = Instant::now();
    let rendered = layout(&document, &resources, &fonts)?;
    let t2 = Instant::now();
    let bytes = pdf(&rendered)?;
    let t3 = Instant::now();
    let output = output.unwrap_or_else(|| input.with_extension("pdf"));
    std::fs::write(&output, bytes).map_err(|e| e.to_string())?;
    eprintln!(
        "{} pages → {} (fonts {:.0} ms, layout {:.0} ms, pdf {:.0} ms)",
        rendered.document.pages().len(),
        output.display(),
        (t1 - t0).as_secs_f64() * 1e3,
        (t2 - t1).as_secs_f64() * 1e3,
        (t3 - t2).as_secs_f64() * 1e3
    );
    let summary = Summary { pages: rendered.document.pages().len(), diagnostics: rendered.diagnostics };
    println!("{}", serde_json::to_string_pretty(&summary).unwrap());
    Ok(())
}

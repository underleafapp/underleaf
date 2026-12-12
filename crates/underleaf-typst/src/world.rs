//! The Typst `World` for one document: the generated source, the bundled
//! fonts, and in-memory files (images, the bibliography). Nothing is read from
//! disk or the network while compiling.

use std::sync::Arc;

use rustc_hash::FxHashMap;

use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::{Library, LibraryExt, World};
use typst_utils::LazyHash;

/// Fonts are parsed once and shared by every document.
#[derive(Clone)]
pub struct Fonts {
    pub book: Arc<LazyHash<FontBook>>,
    pub fonts: Arc<Vec<Font>>,
}

impl Fonts {
    pub fn new(fonts: Vec<Font>) -> Self {
        Fonts { book: Arc::new(LazyHash::new(FontBook::from_fonts(&fonts))), fonts: Arc::new(fonts) }
    }

    /// Every font in one file (a collection may hold several).
    pub fn parse(data: Vec<u8>) -> Vec<Font> {
        Font::iter(Bytes::new(data)).collect()
    }

    /// Loads every .otf/.ttf/.ttc under `dir`.
    pub fn from_dir(dir: &std::path::Path) -> std::io::Result<Self> {
        let mut fonts = vec![];
        let mut stack = vec![dir.to_path_buf()];
        while let Some(dir) = stack.pop() {
            let mut entries: Vec<_> = std::fs::read_dir(&dir)?.filter_map(Result::ok).map(|e| e.path()).collect();
            entries.sort();
            for path in entries {
                if path.is_dir() {
                    stack.push(path);
                } else if path.extension().and_then(|e| e.to_str()).is_some_and(|e| matches!(e.to_ascii_lowercase().as_str(), "otf" | "ttf" | "ttc")) {
                    fonts.extend(Self::parse(std::fs::read(&path)?));
                }
            }
        }
        Ok(Self::new(fonts))
    }

    /// The bundled catalog, when built with the `embedded-fonts` feature.
    pub fn embedded() -> Self {
        mod files {
            include!(concat!(env!("OUT_DIR"), "/embedded_fonts.rs"));
        }
        Self::new(files::FONT_FILES.iter().flat_map(|data| Font::iter(Bytes::new(*data))).collect())
    }

    pub fn families(&self) -> Vec<String> {
        let mut names: Vec<String> = self.book.families().map(|(name, _)| name.to_string()).collect();
        names.sort();
        names.dedup();
        names
    }
}

pub fn file_id(path: &str) -> FileId {
    RootedPath::new(VirtualRoot::Project, VirtualPath::new(path).expect("valid virtual path")).intern()
}

struct ChunkSource {
    source: Source,
    generation: u64,
}

pub struct DocumentWorld {
    library: LazyHash<Library>,
    fonts: Fonts,
    main: Source,
    /// `/ul.typ`: helpers the converted source imports (`convert::UL_FIT_COLUMNS`).
    lib: Source,
    main_generation: u64,
    chunks: FxHashMap<FileId, ChunkSource>,
    files: FxHashMap<FileId, Bytes>,
    next_generation: u64,
}

impl DocumentWorld {
    pub fn new(fonts: Fonts, source: String, files: Vec<(String, Bytes)>) -> Self {
        DocumentWorld {
            library: LazyHash::new(Library::default()),
            fonts,
            main: Source::new(file_id("/main.typ"), source),
            lib: Source::new(file_id("/ul.typ"), crate::convert::UL_FIT_COLUMNS.to_string()),
            main_generation: 1,
            chunks: FxHashMap::default(),
            files: files.into_iter().map(|(path, bytes)| (file_id(&path), bytes)).collect(),
            next_generation: 2,
        }
    }

    fn bump_generation(&mut self) -> u64 {
        let g = self.next_generation;
        self.next_generation += 1;
        g
    }

    /// Replaces the in-memory files (cheap: `Bytes` share their data), skipping rebuild when unchanged.
    pub fn set_files(&mut self, files: Vec<(String, Bytes)>) {
        if files.len() == self.files.len()
            && files.iter().all(|(path, bytes)| self.files.get(&file_id(path)) == Some(bytes))
        {
            return;
        }
        self.files = files.into_iter().map(|(path, bytes)| (file_id(&path), bytes)).collect();
    }

    pub fn source(&self) -> &Source {
        &self.main
    }

    pub fn source_ref(&self, id: FileId) -> Option<&Source> {
        if id == self.main.id() {
            Some(&self.main)
        } else {
            self.chunks.get(&id).map(|c| &c.source)
        }
    }

    pub fn source_generation(&self, id: FileId) -> u64 {
        if id == self.main.id() {
            self.main_generation
        } else {
            self.chunks.get(&id).map_or(0, |c| c.generation)
        }
    }

    pub fn set_source(&mut self, text: &str) {
        if self.main.text() != text {
            self.main.replace(text);
            self.main_generation = self.bump_generation();
        }
    }

    pub fn set_chunk(&mut self, id: FileId, text: &str) {
        if id == self.main.id() {
            self.set_source(text);
            return;
        }
        if let Some(existing) = self.chunks.get_mut(&id) {
            if existing.source.text() != text {
                existing.source.replace(text);
                existing.generation = self.next_generation;
                self.next_generation += 1;
            }
            return;
        }
        let generation = self.bump_generation();
        self.chunks.insert(id, ChunkSource { source: Source::new(id, text.to_string()), generation });
    }

    pub fn retain_chunks(&mut self, active: &rustc_hash::FxHashSet<FileId>) {
        self.chunks.retain(|id, _| active.contains(id));
    }
}

impl World for DocumentWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }
    fn book(&self) -> &LazyHash<FontBook> {
        &self.fonts.book
    }
    fn main(&self) -> FileId {
        self.main.id()
    }
    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main.id() {
            Ok(self.main.clone())
        } else if id == self.lib.id() {
            Ok(self.lib.clone())
        } else if let Some(chunk) = self.chunks.get(&id) {
            Ok(chunk.source.clone())
        } else {
            Err(FileError::AccessDenied)
        }
    }
    fn file(&self, id: FileId) -> FileResult<Bytes> {
        self.files.get(&id).cloned().ok_or_else(|| FileError::NotFound(id.vpath().get_without_slash().into()))
    }
    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.fonts.get(index).cloned()
    }
    fn today(&self, _offset: Option<Duration>) -> Option<Datetime> {
        None
    }
}

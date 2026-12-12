//! An Underleaf V2 document (Plate value plus publishing settings) as Typst
//! source. Text goes in as Typst string literals, so nothing a person types
//! can be read as markup. Every block with an id gets a label `<b-…>` so
//! cross-references, and later the editor, can find it in the laid-out frames.

use std::fmt::Write as _;
use std::sync::Arc;

use base64::Engine as _;
use rustc_hash::{FxHashMap, FxHashSet};
use serde::Serialize;
use typst::foundations::Bytes;
use serde_json::{Map, Value};
use typst::syntax::FileId;

use crate::theme::{Theme, is_hex, mix};
use crate::world::file_id;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Diagnostic {
    pub code: String,
    pub severity: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node_id: Option<String>,
}

impl Diagnostic {
    fn new(code: &str, severity: &str, message: impl Into<String>, node_id: Option<&str>) -> Self {
        Diagnostic { code: code.into(), severity: severity.into(), message: message.into(), node_id: node_id.map(String::from) }
    }
}

/// A math formula's place in the generated source, so a formula Typst rejects
/// can be swapped for its LaTeX text without failing the whole document.
#[derive(Debug, Clone)]
pub struct MathSpan {
    pub file_id: FileId,
    pub range: std::ops::Range<usize>,
    pub tex: String,
    pub block: bool,
    pub node_id: Option<String>,
}

/// What the caller supplies besides the document. `Bytes` clones share their
/// data, so a long-lived session hands the same files to every layout.
#[derive(Default, Clone)]
pub struct Resources {
    /// Rendered figures by node id (Mermaid, drawings, charts, plots): SVG, PNG or JPEG bytes.
    pub figures: FxHashMap<String, Bytes>,
    /// Image bytes by URL, for anything that is not a data URL.
    pub images: FxHashMap<String, Bytes>,
    /// Content hashes of `figures` for O(1) incremental conversion cache checks.
    pub figure_hashes: FxHashMap<String, [u8; 32]>,
    /// Content hashes of `images` for O(1) incremental conversion cache checks.
    pub image_hashes: FxHashMap<String, [u8; 32]>,
}

impl Resources {
    /// Adds a figure given as SVG text or as an image data URL.
    pub fn add_figure(&mut self, id: impl Into<String>, figure: &str) {
        let id = id.into();
        let bytes = data_url(figure).map(|(bytes, _)| bytes).unwrap_or_else(|| figure.as_bytes().to_vec());
        let hash = *blake3::hash(&bytes).as_bytes();
        self.figure_hashes.insert(id.clone(), hash);
        self.figures.insert(id, Bytes::new(bytes));
    }

    /// Adds a raw figure (SVG/PNG/JPEG bytes) without data-URL parsing.
    pub fn add_figure_bytes(&mut self, id: impl Into<String>, bytes: Vec<u8>) {
        let id = id.into();
        let hash = *blake3::hash(&bytes).as_bytes();
        self.figure_hashes.insert(id.clone(), hash);
        self.figures.insert(id, Bytes::new(bytes));
    }

    pub fn remove_figure(&mut self, id: &str) {
        self.figures.remove(id);
        self.figure_hashes.remove(id);
    }

    pub fn add_image(&mut self, url: impl Into<String>, bytes: Vec<u8>) {
        self.add_image_bytes(url, Bytes::new(bytes));
    }

    pub fn add_image_bytes(&mut self, url: impl Into<String>, bytes: Bytes) {
        let hash = *blake3::hash(bytes.as_slice()).as_bytes();
        self.add_image_prehashed(url, bytes, hash);
    }

    pub fn add_image_prehashed(&mut self, url: impl Into<String>, bytes: Bytes, hash: [u8; 32]) {
        let url = url.into();
        self.image_hashes.insert(url.clone(), hash);
        self.images.insert(url, bytes);
    }

    pub fn add_figure_shared(&mut self, id: impl Into<String>, bytes: Bytes) {
        let hash = *blake3::hash(bytes.as_slice()).as_bytes();
        self.add_figure_prehashed(id, bytes, hash);
    }

    pub fn add_figure_prehashed(&mut self, id: impl Into<String>, bytes: Bytes, hash: [u8; 32]) {
        let id = id.into();
        self.figure_hashes.insert(id.clone(), hash);
        self.figures.insert(id, bytes);
    }
}

pub struct Converted {
    pub source: String,
    pub files: Vec<(String, Bytes)>,
    pub diagnostics: Vec<Diagnostic>,
    pub math: Vec<MathSpan>,
    pub text: Vec<TextSpan>,
}

/// One text literal in the source that came from a text element (a top-level
/// block, or a paragraph inside a table, callout or column): how the editor maps
/// Typst's glyphs back to its own text offsets.
#[derive(Debug, Clone)]
pub struct TextSpan {
    /// Virtual file containing the literal (`/main.typ` in flat mode, `/c/<id>.typ` in chunked mode).
    pub file_id: FileId,
    /// Byte range of the literal in that file's source, quotes included.
    pub range: std::ops::Range<usize>,
    /// The innermost text element it belongs to.
    pub block: String,
    /// Offset of its first character in the block's text, in UTF-16 units (Slate's offsets).
    pub offset: usize,
    /// The literal's value.
    pub value: String,
}

/// Prefix of the metadata that marks where a code block's line starts (`"ulc:" + the code_line id`).
pub const CODE_LINE_MARK: &str = "ulc:";

pub(crate) fn utf16_len(s: &str) -> usize {
    s.chars().map(char::len_utf16).sum()
}

/// A Typst string literal.
pub fn lit(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => {}
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {}
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// A label name Typst accepts, from a node id.
pub fn label_name(id: &str) -> String {
    let safe: String = id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    format!("b-{safe}")
}

pub(crate) fn color(value: &str) -> String {
    format!("rgb({})", lit(value))
}

fn str_of<'a>(node: &'a Value, key: &str) -> Option<&'a str> {
    node.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

fn node_type(node: &Value) -> &str {
    node.get("type").and_then(Value::as_str).unwrap_or("")
}

fn children(node: &Value) -> &[Value] {
    node.get("children").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])
}

fn is_text(node: &Value) -> bool {
    node.get("text").is_some_and(Value::is_string)
}

/// Print keeps a table of at most this many rows on one page (`TABLE_KEEP_ROWS` in `src/features/page-view/block-kind.ts`).
const TABLE_KEEP_ROWS: usize = 12;

const INLINE_TYPES: &[&str] =
    &["a", "inline_equation", "footnoteReference", "footnoteInput", "date", "ref", "cite", "mention", "kbd"];

fn is_inline(node: &Value) -> bool {
    is_text(node) || INLINE_TYPES.contains(&node_type(node))
}

/// Plain text of a subtree.
pub fn plain_text(node: &Value) -> String {
    if let Some(t) = node.get("text").and_then(Value::as_str) {
        return t.to_string();
    }
    children(node).iter().map(plain_text).collect()
}

fn list_kind(style: &str) -> Option<(&'static str, Option<&'static str>)> {
    // (list | enum | todo, numbering pattern)
    Some(match style {
        "disc" | "circle" | "square" => ("list", None),
        "todo" => ("todo", None),
        "decimal" => ("enum", Some("1.")),
        "lower-alpha" => ("enum", Some("a.")),
        "upper-alpha" => ("enum", Some("A.")),
        "lower-roman" => ("enum", Some("i.")),
        "upper-roman" => ("enum", Some("I.")),
        _ => return None,
    })
}

fn list_style(node: &Value) -> Option<&str> {
    let t = node_type(node);
    if t != "p" && !t.starts_with('h') && t != "blockquote" {
        return None;
    }
    let style = node.get("listStyleType").and_then(Value::as_str)?;
    list_kind(style).map(|_| style)
}

fn indent(node: &Value) -> usize {
    node.get("indent").and_then(Value::as_u64).unwrap_or(1).max(1) as usize
}

/// A width such as "60%", 320 (px) or "320px" as a Typst length.
fn width(value: Option<&Value>) -> Option<String> {
    match value? {
        Value::Number(n) => n.as_f64().filter(|v| *v > 0.0).map(|v| format!("{:.2}pt", v * 0.75)),
        Value::String(s) => {
            let s = s.trim();
            if let Some(p) = s.strip_suffix('%') {
                p.trim().parse::<f64>().ok().filter(|v| *v > 0.0).map(|v| format!("{}%", v.min(100.0)))
            } else {
                s.trim_end_matches("px").trim().parse::<f64>().ok().filter(|v| *v > 0.0).map(|v| format!("{:.2}pt", v * 0.75))
            }
        }
        _ => None,
    }
}

fn align_of(node: &Value) -> Option<&'static str> {
    match node.get("align").and_then(Value::as_str)? {
        "center" => Some("center"),
        "right" | "end" => Some("right"),
        "left" | "start" => Some("left"),
        _ => None,
    }
}

pub(crate) fn data_url(url: &str) -> Option<(Vec<u8>, &'static str)> {
    let rest = url.strip_prefix("data:")?;
    let (meta, payload) = rest.split_once(',')?;
    let mime = meta.split(';').next().unwrap_or("").to_ascii_lowercase();
    let ext = match mime.as_str() {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/gif" => "gif",
        "image/svg+xml" => "svg",
        "image/webp" => "webp",
        _ => return None,
    };
    let bytes = if meta.ends_with(";base64") {
        base64::engine::general_purpose::STANDARD.decode(payload.trim()).ok()?
    } else {
        percent_decode(payload)
    };
    Some((bytes, ext))
}

fn percent_decode(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    out
}

fn sniff(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG") {
        Some("png")
    } else if bytes.starts_with(&[0xff, 0xd8]) {
        Some("jpg")
    } else if bytes.starts_with(b"GIF8") {
        Some("gif")
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else if bytes.iter().take(512).copied().collect::<Vec<_>>().windows(4).any(|w| w == b"<svg") {
        Some("svg")
    } else {
        None
    }
}

/// Greek letters and symbols that read as a function call when a bracket
/// follows them directly (`alpha(x)`, `dot.op(x)`): those need a space.
const MATH_SYMBOLS: &[&str] = &[
    "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi",
    "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega", "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon",
    "Phi", "Psi", "Omega", "infinity", "partial", "nabla", "dots", "ell", "emptyset", "forall", "exists", "dif", "sum", "product",
    "integral",
];

/// tex2typst-rs writes every matrix-like environment as `mat(delim: #none, ...)`, which drops the brackets of
/// `pmatrix`/`bmatrix`/`vmatrix` and the brace of `cases`. Give each one the delimiters its LaTeX environment has.
fn fix_matrix_delimiters(tex: &str, typst: &str) -> String {
    let mut envs: Vec<&str> = vec![];
    let mut rest = tex;
    while let Some(i) = rest.find("\\begin{") {
        rest = &rest[i + 7..];
        if let Some(j) = rest.find('}') {
            let name = &rest[..j];
            if matches!(name, "matrix" | "pmatrix" | "bmatrix" | "Bmatrix" | "vmatrix" | "Vmatrix" | "smallmatrix" | "cases") {
                envs.push(name);
            }
        }
    }
    if envs.is_empty() {
        return typst.to_string();
    }
    let mut it = envs.into_iter();
    rewrite_matrices(typst, &mut it)
}

fn rewrite_matrices(s: &str, envs: &mut std::vec::IntoIter<&str>) -> String {
    const MARK: &str = "mat(delim: #none,";
    let mut out = String::with_capacity(s.len() + 16);
    let mut rest = s;
    while let Some(i) = rest.find(MARK) {
        out.push_str(&rest[..i]);
        let after = &rest[i + MARK.len()..];
        let env = envs.next().unwrap_or("matrix");
        if env != "cases" {
            let delim = match env {
                "pmatrix" => "\"(\"",
                "bmatrix" => "\"[\"",
                "Bmatrix" => "\"{\"",
                "vmatrix" => "\"|\"",
                "Vmatrix" => "\"||\"",
                _ => "#none",
            };
            out.push_str(&format!("mat(delim: {delim},"));
            rest = after;
            continue;
        }
        // cases: find the matching close paren, then turn rows (`;`) and cells (`,`) into branches with `&`.
        let (mut depth, mut in_str, mut end) = (1usize, false, after.len());
        let bytes = after.as_bytes();
        let mut k = 0;
        while k < bytes.len() {
            match bytes[k] {
                b'\\' if in_str => k += 1,
                b'"' => in_str = !in_str,
                b'(' if !in_str => depth += 1,
                b')' if !in_str => {
                    depth -= 1;
                    if depth == 0 {
                        end = k;
                        break;
                    }
                }
                _ => {}
            }
            k += 1;
        }
        let body = rewrite_matrices(&after[..end], envs);
        let (mut rows, mut cells, mut cur) = (vec![], vec![], String::new());
        let (mut depth, mut in_str) = (0i32, false);
        let mut chars = body.chars().peekable();
        while let Some(c) = chars.next() {
            match c {
                '\\' if in_str => {
                    cur.push(c);
                    if let Some(n) = chars.next() {
                        cur.push(n);
                    }
                    continue;
                }
                '"' => in_str = !in_str,
                '(' if !in_str => depth += 1,
                ')' if !in_str => depth -= 1,
                _ => {}
            }
            if !in_str && depth == 0 && (c == ',' || c == ';') {
                cells.push(cur.trim().to_string());
                cur.clear();
                if c == ';' {
                    rows.push(std::mem::take(&mut cells));
                }
            } else {
                cur.push(c);
            }
        }
        cells.push(cur.trim().to_string());
        rows.push(cells);
        let joined: Vec<String> = rows.iter().map(|r| r.join(" & ")).collect();
        out.push_str(&format!("cases({})", joined.join(", ")));
        rest = if end < after.len() { &after[end + 1..] } else { "" };
    }
    out.push_str(rest);
    out
}

/// Typst never breaks inside a word, so a very long unbroken one (a hash, a path, a pasted blob) runs off the
/// page. Adds a zero-width space every 16 characters of any word longer than 24 (URLs are left whole).
pub(crate) fn break_long_words(s: &str) -> String {
    if s.chars().count() <= 24 {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len() + 8);
    for token in s.split_inclusive(char::is_whitespace) {
        let word = token.trim_end();
        if word.chars().count() > 24 && !word.contains("://") && !word.contains('\u{200b}') {
            for (i, c) in word.chars().enumerate() {
                if i > 0 && i % 16 == 0 {
                    out.push('\u{200b}');
                }
                out.push(c);
            }
            out.push_str(&token[word.len()..]);
        } else {
            out.push_str(token);
        }
    }
    out
}

/// Whether a display equation typesets. One that falls back to its LaTeX source is neither numbered nor a
/// reference target, as in the editor, so equation numbers match between the page and the PDF.
fn equation_prints(node: &Value) -> bool {
    let tex = node.get("texExpression").and_then(Value::as_str).unwrap_or("").trim();
    !tex.is_empty() && tex_to_typst(tex).is_some()
}

/// LaTeX math as Typst math, or None when it cannot be converted.
pub fn tex_to_typst(tex: &str) -> Option<String> {
    let converted = tex2typst_rs::tex2typst(tex).ok()?;
    let converted = fix_matrix_delimiters(tex, converted.trim());
    let converted = converted.as_str();
    if converted.is_empty() {
        return None;
    }
    let chars: Vec<char> = converted.chars().collect();
    let mut out = String::with_capacity(converted.len() + 8);
    let mut i = 0;
    let mut in_string = false;
    while i < chars.len() {
        let c = chars[i];
        if c == '"' && (i == 0 || chars[i - 1] != '\\') {
            in_string = !in_string;
        }
        if !in_string && c.is_ascii_alphabetic() && (i == 0 || !(chars[i - 1].is_ascii_alphanumeric() || chars[i - 1] == '.')) {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphabetic() || (chars[i] == '.' && i + 1 < chars.len() && chars[i + 1].is_ascii_alphabetic())) {
                i += 1;
            }
            let mut word: String = chars[start..i].iter().collect();
            // tex2typst-rs still writes the partial derivative symbol as `diff`; Typst 0.15 calls it `partial`.
            if word == "diff" {
                word = "partial".to_string();
            }
            out.push_str(&word);
            if i < chars.len() && chars[i] == '(' && (word.contains('.') || MATH_SYMBOLS.contains(&word.as_str())) {
                out.push(' ');
            }
            continue;
        }
        out.push(c);
        i += 1;
    }
    Some(out)
}

#[derive(Clone, PartialEq, Eq)]
enum ChunkDep {
    Footnote { id: String, hash: Option<[u8; 32]> },
    Target { id: String, kind: Option<&'static str>, heading_text: Option<String> },
    Cite { key: String, valid: bool },
    TopLevel(usize),
}

pub(crate) struct Converter<'a> {
    pub(crate) theme: &'a Theme,
    publishing: &'a Value,
    resources: &'a Resources,
    pub(crate) out: String,
    pub(crate) files: Vec<(String, Bytes)>,
    diagnostics: Vec<Diagnostic>,
    pub(crate) math: Vec<MathSpan>,
    footnotes: FxHashMap<String, &'a Value>,
    footnote_hashes: FxHashMap<String, [u8; 32]>,
    /// Ids that a `ref` may point at, and what they are.
    targets: FxHashMap<String, &'static str>,
    citation_keys: FxHashSet<String>,
    /// Unnumbered headings by id: a reference prints their text.
    heading_text: FxHashMap<String, String>,
    has_bibliography: bool,
    bibliography_done: bool,
    equation_numbering: bool,
    page_label_start: i64,
    page_label_offset: i64,
    chunk_deps: Vec<ChunkDep>,
    pub(crate) current_file_id: FileId,
    /// How many blocks deep the converter is (1 inside a top-level block).
    depth: usize,
    /// Inside a table or callout, whose headings label that block and are not sections.
    in_box: usize,
    /// The shallowest heading level in the document (a contents entry at that level is not indented).
    top_level: usize,
    collecting_box: usize,
    /// The top-level text block whose text is being written, and the offset reached in it.
    current_text: Option<(String, usize)>,
    text: Vec<TextSpan>,
}

impl<'a> Converter<'a> {
    pub(crate) fn diag(&mut self, code: &str, message: impl Into<String>, node: Option<&Value>) {
        let id = node.and_then(|n| str_of(n, "id")).map(String::from);
        self.diagnostics.push(Diagnostic::new(code, "warning", message, id.as_deref()));
    }

    pub(crate) fn label(&self, node: &Value) -> String {
        str_of(node, "id").map(|id| format!(" <{}>", label_name(id))).unwrap_or_default()
    }

    // ---- inline ----------------------------------------------------------

    /// Writes a text leaf, recording its literals when it belongs to a top-level text block.
    fn text_leaf(&mut self, node: &Value) {
        let text = node.get("text").and_then(Value::as_str).unwrap_or("");
        if text.is_empty() {
            return;
        }
        let expr = self.text_expr(node, text);
        if let Some((block, offset)) = self.current_text.clone() {
            let base = self.out.len();
            let mut search = 0;
            let mut piece_offset = offset;
            for piece in text.split('\n') {
                if !piece.is_empty() {
                    let literal = if node.get("code").and_then(Value::as_bool).unwrap_or(false) { lit(piece) } else { lit(&break_long_words(piece)) };
                    if let Some(at) = expr[search..].find(&literal) {
                        let start = base + search + at;
                        self.text.push(TextSpan { file_id: self.current_file_id, range: start..start + literal.len(), block: block.clone(), offset: piece_offset, value: piece.to_string() });
                        search += at + literal.len();
                    }
                }
                piece_offset += utf16_len(piece) + 1;
            }
            self.current_text = Some((block, offset + utf16_len(text)));
        }
        self.out.push_str(&expr);
    }

    fn text_expr(&self, node: &Value, text: &str) -> String {
        let flag = |k: &str| node.get(k).and_then(Value::as_bool).unwrap_or(false);
        let mut parts = vec![];
        for (i, piece) in text.split('\n').enumerate() {
            if i > 0 {
                parts.push("linebreak()".to_string());
            }
            if !piece.is_empty() {
                // Inline code as raw sets it (the mono face at raw's size), but with its literal left in
                // markup so the editor can find its glyphs (a literal handed to `raw` loses its span).
                parts.push(if flag("code") {
                    format!("text(font: ({}, \"JetBrains Mono\"), size: 0.8em * 0.9, hyphenate: false, ligatures: false)[#{}]", lit(self.theme.mono_family), lit(piece))
                } else {
                    lit(&break_long_words(piece))
                });
            }
        }
        // A literal handed to a function loses its source span; one embedded in markup keeps it, which
        // is how the editor maps glyphs back to its text. So marked text goes in as `[#"…"]`.
        let marked = ["subscript", "superscript", "kbd", "bold", "italic", "underline", "strikethrough", "highlight"].iter().any(|k| flag(k))
            || node.get("color").is_some()
            || node.get("backgroundColor").is_some();
        let mut expr = if parts.len() == 1 && !marked { parts.remove(0) } else { format!("[{}]", parts.iter().map(|p| format!("#{p}")).collect::<String>()) };
        if flag("subscript") {
            expr = format!("sub({expr})");
        }
        if flag("superscript") {
            expr = format!("super({expr})");
        }
        if flag("kbd") {
            expr = format!("box(stroke: 0.5pt + {}, radius: 1.5pt, inset: (x: 0.25em), outset: (y: 0.15em), text(font: {}, size: 0.82em, {expr}))", color(self.theme.surface.rule), lit(self.theme.mono_family));
        }
        if flag("bold") {
            expr = format!("strong({expr})");
        }
        if flag("italic") {
            expr = format!("emph({expr})");
        }
        if flag("underline") {
            expr = format!("underline({expr})");
        }
        if flag("strikethrough") {
            expr = format!("strike({expr})");
        }
        if flag("highlight") {
            expr = format!("highlight(fill: {}, {expr})", color(self.theme.surface.mark));
        }
        if let Some(c) = str_of(node, "color").filter(|c| is_hex(c)) {
            expr = format!("text(fill: {}, {expr})", color(c));
        }
        if let Some(c) = str_of(node, "backgroundColor").filter(|c| is_hex(c)) {
            expr = format!("highlight(fill: {}, {expr})", color(c));
        }
        format!("#{expr}")
    }

    fn inline_math(&mut self, tex: &str, node: &Value) {
        match tex_to_typst(tex) {
            Some(m) => {
                let start = self.out.len();
                write!(self.out, "${m}$").ok();
                self.math.push(MathSpan { file_id: self.current_file_id, range: start..self.out.len(), tex: tex.into(), block: false, node_id: str_of(node, "id").map(String::from) });
            }
            _ => {
                self.diag("math-unsupported", format!("This formula could not be converted and prints as LaTeX: {tex}"), Some(node));
                write!(self.out, "#raw({})", lit(tex)).ok();
            }
        }
    }

    fn inlines(&mut self, nodes: &'a [Value]) {
        for node in nodes {
            self.inline(node);
        }
    }

    fn inline(&mut self, node: &'a Value) {
        if is_text(node) {
            self.text_leaf(node);
            return;
        }
        match node_type(node) {
            "a" => {
                let url = str_of(node, "url").or_else(|| str_of(node, "href")).unwrap_or("");
                if url.starts_with("http://") || url.starts_with("https://") || url.starts_with("mailto:") {
                    write!(self.out, "#link({})[#text(fill: {})[", lit(url), color(&self.theme.accent)).ok();
                    self.inlines(children(node));
                    self.out.push_str("]]");
                } else {
                    self.inlines(children(node));
                }
            }
            "inline_equation" => {
                let tex = node.get("texExpression").and_then(Value::as_str).unwrap_or("").trim().to_string();
                if !tex.is_empty() {
                    self.inline_math(&tex, node);
                }
            }
            "footnoteReference" => {
                let id = node.get("identifier").map(|v| v.to_string().trim_matches('"').to_string()).unwrap_or_default();
                let fn_hash = self.footnote_hashes.get(&id).copied();
                self.chunk_deps.push(ChunkDep::Footnote { id: id.clone(), hash: fn_hash });
                if let Some(def) = self.footnotes.get(&id).copied() {
                    // The note prints at the page foot, not in this paragraph's lines.
                    let paused = self.current_text.take();
                    self.out.push_str("#footnote[");
                    let blocks = children(def);
                    for (i, b) in blocks.iter().enumerate() {
                        if i > 0 {
                            self.out.push_str("#parbreak()");
                        }
                        if is_inline(b) { self.inline(b) } else { self.inlines(children(b)) }
                    }
                    self.out.push(']');
                    self.current_text = paused;
                } else {
                    self.diag("footnote-missing", format!("Footnote [^{id}] has no text."), Some(node));
                }
            }
            "date" => {
                let text = str_of(node, "rawDate").or_else(|| str_of(node, "date")).unwrap_or("");
                self.out.push_str(&format!("#{}", lit(text)));
            }
            "ref" => self.reference(node),
            "cite" => self.cite(node),
            "mention" => {
                let text = str_of(node, "value").unwrap_or("");
                self.out.push_str(&format!("#{}", lit(&format!("@{text}"))));
            }
            _ => {
                self.inlines(children(node));
            }
        }
    }

    fn reference(&mut self, node: &Value) {
        let target = str_of(node, "target").unwrap_or("");
        let form = str_of(node, "form").unwrap_or("full");
        let kind = self.targets.get(target).copied();
        let heading = if kind.is_none() { self.heading_text.get(target).cloned() } else { None };
        self.chunk_deps.push(ChunkDep::Target { id: target.to_string(), kind, heading_text: heading.clone() });
        match kind {
            Some(_) if form == "page" => {
                let start = self.page_label_start;
                let offset = self.page_label_offset;
                write!(self.out, "#context {{ let __n = counter(page).at(<{}>).first(); if __n < {start} {{ none }} else {{ __n - {start} + 1 + {offset} }} }}", label_name(target)).ok();
            }
            Some(_) if form == "number" => {
                write!(self.out, "#ref(<{}>, supplement: none)", label_name(target)).ok();
            }
            Some(_) => {
                write!(self.out, "#ref(<{}>)", label_name(target)).ok();
            }
            None if heading.is_some() => {
                let text = heading.unwrap();
                write!(self.out, "#link(<{}>, {})", label_name(target), lit(&text)).ok();
            }
            None => {
                self.diag("reference-missing-target", format!("The cross-reference to {target} points at nothing numbered."), Some(node));
                self.out.push_str("#\"??\"");
            }
        }
    }

    fn cite(&mut self, node: &Value) {
        let keys: Vec<&str> = node.get("keys").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
        let locator = str_of(node, "locator");
        let prose = str_of(node, "form") == Some("prose");
        for (i, key) in keys.iter().enumerate() {
            let valid = self.has_bibliography && self.citation_keys.contains(*key);
            self.chunk_deps.push(ChunkDep::Cite { key: (*key).to_string(), valid });
            if !valid {
                self.diag("citation-missing-entry", format!("No bibliography entry has the key {key}."), Some(node));
                write!(self.out, "#{}", lit(&format!("[{key}]"))).ok();
                continue;
            }
            write!(self.out, "#cite(label({})", lit(key)).ok();
            if let Some(l) = locator.filter(|_| i == keys.len() - 1) {
                write!(self.out, ", supplement: {}", lit(l)).ok();
            }
            if prose {
                self.out.push_str(", form: \"prose\"");
            }
            self.out.push(')');
        }
    }

    /// Inline content of a block: its children, or for a block that holds
    /// blocks, those blocks' text joined.
    /// Starts mapping glyphs to `node`'s own text (see `TextSpan`) if it is a text element with an id
    /// that is not already being mapped; returns what to restore afterwards.
    fn track_text(&mut self, node: &Value) -> Option<Option<(String, usize)>> {
        let id = str_of(node, "id")?;
        if !matches!(node_type(node), "p" | "lic" | "li" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote" | "td" | "th" | "table_cell" | "table_header_cell") {
            return None;
        }
        if self.current_text.as_ref().is_some_and(|(current, _)| current == id) {
            return None;
        }
        Some(self.current_text.replace((id.to_string(), 0)))
    }

    fn block_inlines(&mut self, node: &'a Value) {
        let kids = children(node);
        let restore = self.track_text(node);
        let tracked = self.current_text.as_ref().is_some_and(|(id, _)| Some(id.as_str()) == str_of(node, "id"));
        if tracked && Self::is_empty_text(node) {
            self.empty_line();
        } else {
            self.block_inlines_inner(node, kids);
        }
        if let Some(outer) = restore {
            self.current_text = outer;
        }
    }

    fn block_inlines_inner(&mut self, node: &'a Value, kids: &'a [Value]) {
        let _ = node;
        if kids.iter().all(is_inline) {
            self.inlines(kids);
        } else {
            for (i, k) in kids.iter().enumerate() {
                if i > 0 {
                    self.out.push_str("#linebreak()");
                }
                if is_inline(k) { self.inline(k) } else { self.block_inlines(k) }
            }
        }
    }

    /// An empty text block still takes a line, with a place for the caret: a no-break space (Typst
    /// drops zero-width characters and spaces at a line's end, so they leave no glyph to find),
    /// mapped to offset 0 of the block's text like any typed text.
    fn empty_line(&mut self) {
        let Some((block, offset)) = self.current_text.clone() else { return };
        let literal = lit("\u{a0}");
        let start = self.out.len() + 1;
        self.text.push(TextSpan { file_id: self.current_file_id, range: start..start + literal.len(), block, offset, value: "\u{a0}".to_string() });
        self.out.push('#');
        self.out.push_str(&literal);
    }

    fn is_empty_text(node: &Value) -> bool {
        children(node).iter().all(|c| is_text(c) && c.get("text").and_then(Value::as_str).unwrap_or("").is_empty())
    }

    // ---- blocks ----------------------------------------------------------

    fn blocks(&mut self, nodes: &'a [Value]) {
        let mut i = 0;
        while i < nodes.len() {
            if list_style(&nodes[i]).is_some() {
                let start = i;
                while i < nodes.len() && list_style(&nodes[i]).is_some() {
                    i += 1;
                }
                self.list(&nodes[start..i]);
                continue;
            }
            self.block(&nodes[i]);
            i += 1;
        }
    }

    /// A run of list paragraphs (`listStyleType` plus `indent`) as nested Typst lists.
    fn list(&mut self, items: &'a [Value]) {
        let base = items.iter().map(indent).min().unwrap_or(1);
        let mut i = 0;
        while i < items.len() {
            // One list: consecutive items at the base level of the same kind, with deeper items nested.
            let kind = list_kind(list_style(&items[i]).unwrap_or("disc")).unwrap();
            let start_value = items[i].get("listStart").or(items[i].get("listRestart")).and_then(Value::as_u64);
            let mut entries: Vec<(usize, usize)> = vec![]; // (item index, end of its nested run)
            while i < items.len() {
                let item = &items[i];
                if indent(item) > base {
                    i += 1;
                    continue;
                }
                let k = list_kind(list_style(item).unwrap_or("disc")).unwrap();
                if k != kind || (!entries.is_empty() && item.get("listRestart").is_some()) {
                    break;
                }
                let mut end = i + 1;
                while end < items.len() && indent(&items[end]) > base {
                    end += 1;
                }
                entries.push((i, end));
                i = end;
            }
            if entries.is_empty() {
                // Only deeper items (a list that starts indented): lay them out one level up.
                let mut end = i;
                while end < items.len() && indent(&items[end]) > base {
                    end += 1;
                }
                self.list(&items[i..end]);
                i = end.max(i + 1);
                continue;
            }
            match kind.0 {
                "enum" => {
                    write!(self.out, "#enum(numbering: {}, start: {}, tight: true", lit(kind.1.unwrap_or("1.")), start_value.unwrap_or(1)).ok();
                }
                "todo" => self.out.push_str("#list(marker: none, body-indent: 0pt, tight: true"),
                _ => {
                    let marker = match list_style(&items[entries[0].0]) {
                        Some("circle") => "◦",
                        Some("square") => "▪",
                        _ => "•",
                    };
                    write!(self.out, "#list(marker: [#{}], tight: true", lit(marker)).ok();
                }
            }
            for (idx, end) in entries {
                let item = &items[idx];
                self.out.push_str(", [");
                let tracked = self.depth == 0;
                if tracked {
                    self.current_text = str_of(item, "id").map(|id| (id.to_string(), 0));
                }
                if kind.0 == "todo" {
                    let checked = item.get("checked").and_then(Value::as_bool).unwrap_or(false);
                    write!(
                        self.out,
                        "#box(width: 0.75em, height: 0.75em, stroke: 0.6pt + {}, radius: 1.5pt, fill: {}, baseline: 0.05em)#h(0.5em)",
                        color(self.theme.surface.ink),
                        if checked { color(&self.theme.accent) } else { "none".into() }
                    )
                    .ok();
                }
                self.block_inlines(item);
                if tracked {
                    self.current_text = None;
                }
                if end > idx + 1 {
                    self.out.push('\n');
                    self.list(&items[idx + 1..end]);
                }
                self.out.push(']');
            }
            self.out.push_str(")\n");
        }
    }

    fn paragraph(&mut self, node: &'a Value) {
        let mut wrap: Vec<String> = vec![];
        if let Some(size) = node.get("fontSize").and_then(Value::as_f64).filter(|s| *s > 0.0) {
            wrap.push(format!("set text(size: {size}pt)"));
        }
        if let Some(family) = str_of(node, "fontFamily").and_then(|f| crate::theme::font_family(f).or(Some(f).filter(|f| f.contains(' ')))) {
            wrap.push(format!("set text(font: {})", lit(family)));
        }
        let align = align_of(node);
        if str_of(node, "align") == Some("justify") {
            wrap.push("set par(justify: true)".into());
        }
        let pad = node.get("indent").and_then(Value::as_u64).filter(|n| *n > 0);
        let label = self.label(node);
        let open = !wrap.is_empty() || align.is_some() || pad.is_some();
        if open {
            self.out.push_str("#block(width: 100%)[");
            for w in &wrap {
                write!(self.out, "#{w}\n").ok();
            }
            if let Some(a) = align {
                write!(self.out, "#set align({a})\n").ok();
            }
        }
        if let Some(n) = pad {
            write!(self.out, "#pad(left: {}em)[", n as f64 * 1.5).ok();
        }
        // An empty paragraph still takes a line, as in the editor (`empty_line`).
        self.block_inlines(node);
        if pad.is_some() {
            self.out.push(']');
        }
        if open {
            self.out.push(']');
        }
        self.out.push_str(&label);
        self.out.push_str("\n\n");
    }

    fn block(&mut self, node: &'a Value) {
        self.depth += 1;
        // Every text element with an id, top-level or inside a table, callout or column, maps Typst's
        // glyphs back to its own text, so the editor can place each one where Typst set it.
        let tracked = matches!(node_type(node), "p" | "lic" | "li" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote") && str_of(node, "id").is_some();
        let outer = if tracked { self.current_text.replace((str_of(node, "id").unwrap_or_default().to_string(), 0)) } else { None };
        self.block_inner(node);
        if tracked {
            self.current_text = outer;
        }
        self.depth -= 1;
    }

    fn block_inner(&mut self, node: &'a Value) {
        if is_inline(node) {
            self.inline(node);
            self.out.push_str("\n\n");
            return;
        }
        let t = node_type(node);
        match t {
            "p" | "lic" | "li" => self.paragraph(node),
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                let level = t[1..].parse::<u8>().unwrap_or(1);
                if self.in_box > 0 {
                    write!(self.out, "#heading(level: {level}, numbering: none, outlined: false)[").ok();
                } else {
                    write!(self.out, "#heading(level: {level})[").ok();
                }
                self.block_inlines(node);
                write!(self.out, "]{}\n\n", self.label(node)).ok();
            }
            "blockquote" => {
                write!(
                    self.out,
                    "#block(stroke: (left: 2pt + {}), inset: (left: 1em, y: 0.1em), above: 0.9em, below: 0.9em)[#set text(fill: {})\n",
                    color(self.theme.surface.rule),
                    color(self.theme.surface.muted)
                )
                .ok();
                if children(node).iter().all(is_inline) { self.block_inlines(node) } else { self.blocks(children(node)) }
                write!(self.out, "]{}\n\n", self.label(node)).ok();
            }
            "hr" => self.rule(node),
            "pagebreak" => self.out.push_str("#pagebreak(weak: true)\n\n"),
            "code_block" => {
                let lines = children(node);
                let code: Vec<String> = lines.iter().map(plain_text).collect();
                // `highlight: false` prints the code in one color.
                // A block with no language (or "auto") is highlighted as the language it looks like, as main's editor labels it.
                let lang = crate::code_language::effective(str_of(node, "lang"), &code.join("\n"));
                let lang = lang.as_deref().filter(|l| *l != "plaintext" && *l != "text" && node.get("highlight") != Some(&Value::Bool(false)));
                write!(
                    self.out,
                    "#block(width: 100%, fill: {}, stroke: 0.5pt + {}, radius: {}pt, inset: (x: 0.9em, y: 0.7em), above: 0.9em, below: 0.9em)[",
                    color(self.theme.surface.fill),
                    color(self.theme.surface.rule),
                    self.theme.radius,
                )
                .ok();
                // Typst gives every glyph of a raw block the block's span, so the editor cannot tell
                // which line a glyph came from. Each line starts with an invisible marker naming its
                // `code_line` (see `inspect::walk_glyphs`); the glyph's offset within the line is exact.
                let ids: Vec<Option<&str>> = lines.iter().map(|l| str_of(l, "id")).collect();
                if ids.iter().all(Option::is_some) && !ids.is_empty() {
                    let names: Vec<String> = ids.iter().map(|id| lit(&format!("{CODE_LINE_MARK}{}", id.unwrap_or_default()))).collect();
                    write!(self.out, "#show raw.line: it => metadata(({},).at(it.number - 1)) + it\n", names.join(", ")).ok();
                }
                write!(self.out, "#raw(block: true{}, ", lang.map(|l| format!(", lang: {}", lit(l))).unwrap_or_default()).ok();
                let literal_start = self.out.len();
                // An empty line holds a no-break space, so it has a glyph for the editor's caret (see `empty_line`).
                let shown: Vec<&str> = code.iter().map(|line| if line.is_empty() { "\u{a0}" } else { line.as_str() }).collect();
                self.out.push_str(&lit(&shown.join("\n")));
                if ids.iter().all(Option::is_some) {
                    // One text span per line, so the line's id resolves to its text; the range points inside the
                    // string literal, where no other literal can start, so no glyph ever resolves to it by span.
                    for (i, (id, text)) in ids.iter().zip(&code).enumerate() {
                        let at = literal_start + 1 + i;
                        self.text.push(TextSpan { file_id: self.current_file_id, range: at..at, block: id.unwrap_or_default().to_string(), offset: 0, value: text.clone() });
                    }
                }
                write!(self.out, ")]{}\n\n", self.label(node)).ok();
            }
            "table" => self.table(node),
            "equation" => {
                let tex = node.get("texExpression").and_then(Value::as_str).unwrap_or("").trim().to_string();
                if tex.is_empty() {
                    return;
                }
                match tex_to_typst(&tex) {
                    Some(m) => {
                        let start = self.out.len();
                        write!(self.out, "$ {m} $").ok();
                        self.math.push(MathSpan { file_id: self.current_file_id, range: start..self.out.len(), tex, block: true, node_id: str_of(node, "id").map(String::from) });
                        write!(self.out, "{}\n\n", self.label(node)).ok();
                    }
                    _ => {
                        self.diag("math-unsupported", format!("This formula could not be converted and prints as LaTeX: {tex}"), Some(node));
                        // Unnumbered and not referenceable, as in the editor (see `equation_prints`).
                        write!(self.out, "#[#set math.equation(numbering: none)\n$ #raw({}) $]\n\n", lit(&tex)).ok();
                    }
                }
            }
            "callout" => {
                self.in_box += 1;
                self.callout(node);
                self.in_box -= 1;
            }
            "toc" => self.toc(node),
            "img" => self.image(node),
            "mermaid" | "drawing" | "barchart" | "plot" | "terminal" => self.figure_svg(node),
            "video" | "audio" | "file" | "media_embed" => {
                let url = str_of(node, "url").unwrap_or("");
                let name = str_of(node, "name").or_else(|| str_of(node, "caption")).unwrap_or(url);
                if url.starts_with("http") {
                    write!(self.out, "#link({})[#text(fill: {}, {})]\n\n", lit(url), color(&self.theme.accent), lit(name)).ok();
                } else {
                    write!(self.out, "#{}\n\n", lit(name)).ok();
                }
            }
            "placeholder" | "footnoteDefinition" => {}
            "toggle" => {
                if let Some(title) = str_of(node, "title") {
                    write!(self.out, "#strong({})\n\n", lit(title)).ok();
                }
                if children(node).iter().all(is_inline) { self.paragraph(node) } else { self.blocks(children(node)) }
            }
            "column_group" => self.columns(node),
            "column" => self.blocks(children(node)),
            "bibliography" => self.bibliography(node),
            "theorem" => self.theorem(node),
            "entry" => self.entry(node),
            "code_line" => {
                write!(self.out, "#raw({})\n\n", lit(&plain_text(node))).ok();
            }
            _ => {
                if children(node).iter().all(is_inline) { self.paragraph(node) } else { self.blocks(children(node)) }
            }
        }
    }

    fn rule(&mut self, node: &Value) {
        let variant = str_of(node, "variant").unwrap_or("solid");
        let c = match str_of(node, "color") {
            Some("ink") => self.theme.surface.ink.to_string(),
            Some("accent") => self.theme.accent.clone(),
            _ => self.theme.surface.rule.to_string(),
        };
        let length = if str_of(node, "width") == Some("short") { "30%" } else { "100%" };
        let stroke = |w: &str, dash: Option<&str>| match dash {
            Some(d) => format!("(paint: {}, thickness: {w}, dash: {})", color(&c), lit(d)),
            None => format!("{w} + {}", color(&c)),
        };
        let line = match variant {
            "space" => {
                self.out.push_str("#v(1.2em)\n\n");
                return;
            }
            "thick" => format!("line(length: {length}, stroke: {})", stroke("1.6pt", None)),
            "dashed" => format!("line(length: {length}, stroke: {})", stroke("0.8pt", Some("dashed"))),
            "dotted" => format!("line(length: {length}, stroke: {})", stroke("1pt", Some("dotted"))),
            "double" => format!("stack(spacing: 1.5pt, line(length: {length}, stroke: {s}), line(length: {length}, stroke: {s}))", s = stroke("0.5pt", None)),
            _ => format!("line(length: {length}, stroke: {})", stroke("0.6pt", None)),
        };
        write!(self.out, "#block(above: 1.2em, below: 1.2em, align(center, {line})){}\n\n", self.label(node)).ok();
    }

    fn cell_content(&mut self, cell: &'a Value) {
        let kids = children(cell);
        if kids.iter().all(is_inline) {
            let restore = self.track_text(cell);
            self.inlines(kids);
            if let Some(outer) = restore {
                self.current_text = outer;
            }
        } else {
            for (i, k) in kids.iter().enumerate() {
                if i > 0 {
                    self.out.push_str("#parbreak()");
                }
                if list_style(k).is_some() || !matches!(node_type(k), "p" | "lic" | "li") {
                    self.blocks(std::slice::from_ref(k));
                } else if let Some(a) = align_of(k) {
                    write!(self.out, "#align({a})[").ok();
                    self.block_inlines(k);
                    self.out.push(']');
                } else {
                    self.block_inlines(k);
                }
            }
        }
    }

    fn table(&mut self, node: &'a Value) {
        self.in_box += 1;
        self.table_inner(node);
        self.in_box -= 1;
    }

    fn table_inner(&mut self, node: &'a Value) {
        let rows: Vec<&Value> = children(node).iter().filter(|r| matches!(node_type(r), "tr" | "table_row")).collect();
        if rows.is_empty() {
            return;
        }
        let span = |c: &Value, k: &str| c.get(k).and_then(Value::as_u64).unwrap_or(1).max(1) as usize;
        let columns = rows.iter().map(|r| children(r).iter().map(|c| span(c, "colSpan")).sum::<usize>()).max().unwrap_or(1).max(1);
        let header = children(rows[0]).iter().all(|c| matches!(node_type(c), "th" | "table_header_cell"));
        let sizes: Vec<f64> = node.get("colSizes").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_f64).filter(|v| *v > 0.0).collect()).unwrap_or_default();
        let prefs = if sizes.len() == columns { format!("({},)", sizes.iter().map(|s| format!("{s:.3}")).collect::<Vec<_>>().join(", ")) } else { "none".to_string() };
        let (mins, maxs) = column_measures(&rows, columns, header);
        let rule = color(self.theme.surface.rule);
        let ink = color(self.theme.surface.ink);
        let style = self.theme.tokens.table_style.as_str();
        let (stroke, fill) = match style {
            "grid" => (format!("0.5pt + {rule}"), "none".to_string()),
            "lined" => (format!("(x, y) => (top: if y > 0 {{ 0.5pt + {rule} }}, bottom: 0.5pt + {rule})"), "none".to_string()),
            "striped" => ("none".to_string(), format!("(x, y) => if calc.odd(y) {{ {} }}", color(&mix(&self.theme.accent_soft, self.theme.surface.bg, 0.4)))),
            _ => (
                format!(
                    "(x, y) => (top: if y == 0 {{ 0.8pt + {ink} }} else if y == 1 and {header} {{ 0.5pt + {ink} }}, bottom: 0.8pt + {ink})"
                ),
                "none".to_string(),
            ),
        };
        let caption = node.get("caption").map(|c| match c {
            Value::String(s) => s.trim().to_string(),
            Value::Array(a) => a.iter().map(plain_text).collect::<String>().trim().to_string(),
            _ => String::new(),
        }).filter(|s| !s.is_empty());
        let table_align = align_of(node).unwrap_or("center");
        // The editor and the print stylesheet keep a table of at most TABLE_KEEP_ROWS rows on one page (a longer one
        // flows between rows), so the page view's breaks and the PDF's agree.
        let keep = rows.len() <= TABLE_KEEP_ROWS;
        self.out.push_str("#[#import \"/ul.typ\": ul-fit-columns\n");
        if keep {
            self.out.push_str("#show figure.where(kind: table): set block(breakable: false)\n");
        }
        // A wide table sets its text a little smaller, as typeset tables do.
        if columns >= 7 {
            write!(self.out, "#set text(size: {}em)\n", if columns >= 9 { 0.82 } else { 0.9 }).ok();
        }
        write!(self.out, "#figure(kind: table, supplement: [Table], gap: 0.6em, {}", if caption.is_some() { "" } else { "outlined: false, " }).ok();
        write!(
            self.out,
            "layout(size => {{ let fit = ul-fit-columns(size.width, ({},), ({},), {prefs}, 0.55em); set text(size: if fit.scale == none {{ 1em }} else {{ fit.scale * 1em }}, hyphenate: if fit.tight {{ true }} else {{ auto }}); align({table_align}, table(columns: fit.cols, stroke: {stroke}, fill: {fill}, inset: (x: 0.55em, y: 0.4em), align: left",
            mins.join(", "),
            maxs.join(", ")
        )
        .ok();
        for (ri, row) in rows.iter().enumerate() {
            if ri == 0 && header {
                self.out.push_str(", table.header(");
            }
            for (ci, cell) in children(row).iter().enumerate() {
                if ri == 0 && header && ci > 0 {
                    self.out.push_str(", ");
                } else if !(ri == 0 && header) {
                    self.out.push_str(", ");
                }
                let (cs, rs) = (span(cell, "colSpan"), span(cell, "rowSpan"));
                let is_head = matches!(node_type(cell), "th" | "table_header_cell");
                let mut args = vec![];
                if cs > 1 {
                    args.push(format!("colspan: {cs}"));
                }
                if rs > 1 {
                    args.push(format!("rowspan: {rs}"));
                }
                if let Some(a) = align_of(cell) {
                    args.push(format!("align: {a}"));
                }
                // A cell's own background (main's table color menu) wins over the style's.
                if let Some(c) = str_of(cell, "background").filter(|c| is_hex(c)) {
                    args.push(format!("fill: {}", color(c)));
                } else if is_head && style == "striped" {
                    args.push(format!("fill: {}", color(&self.theme.accent_soft)));
                }
                write!(self.out, "table.cell({}[", args.iter().map(|a| format!("{a}, ")).collect::<String>()).ok();
                if is_head {
                    self.out.push_str("#strong[");
                }
                self.cell_content(cell);
                if is_head {
                    self.out.push(']');
                }
                self.out.push_str("])");
            }
            if ri == 0 && header {
                self.out.push(')');
            }
        }
        self.out.push_str(")) })");
        if let Some(c) = caption {
            write!(self.out, ", caption: figure.caption(position: top, {}))", lit(&c)).ok();
        } else {
            self.out.push(')');
        }
        write!(self.out, "{}", self.label(node)).ok();
        self.out.push_str("]\n\n");
    }

    /// The table of contents: Typst's outline with entries drawn as `style` says (classic, minimal, compact or
    /// plain; see TOC_STYLES in packages/document-export/src/print/toc.ts, which the editor draws from).
    fn toc(&mut self, node: &Value) {
        let title = str_of(node, "title").unwrap_or("Contents");
        let style = match str_of(node, "style") {
            Some(s @ ("minimal" | "compact" | "plain")) => s,
            _ => "classic",
        };
        let depth = node.get("depth").and_then(Value::as_u64).filter(|d| (1..=6).contains(d)).unwrap_or(if style == "compact" { 2 } else { 3 });
        let top = self.top_level.min(6);
        self.chunk_deps.push(ChunkDep::TopLevel(self.top_level));
        let start = self.page_label_start;
        let offset = self.page_label_offset;
        let muted = color(self.theme.surface.muted);
        let (size, gap, lead_gap) = match style {
            "compact" => ("0.92em", "0.2em", "0.45em"),
            "minimal" => ("1em", "0.5em", "1.1em"),
            _ => ("1em", "0.3em", "0.6em"),
        };
        let pages = style != "plain";
        let dots = matches!(style, "classic" | "compact");
        write!(
            self.out,
            "#[\n#show outline.entry: it => {{\n  let __p = counter(page).at(it.element.location()).first()\n  let n = if __p < {start} {{ none }} else {{ __p - {start} + 1 + {offset} }}\n  let top = it.level == {top}\n  set text(size: {size})\n  block(above: if top {{ {lead_gap} }} else {{ {gap} }}, below: 0pt, link(it.element.location(), {{\n    h(1.5em * (it.level - {top}))\n    text(weight: if top {{ \"semibold\" }} else {{ \"regular\" }}, {{ if it.prefix() != none {{ it.prefix(); h(0.5em) }}; it.body() }})\n"
        )
        .ok();
        if pages {
            if dots {
                self.out.push_str("    [ ]; box(width: 1fr, it.fill); [ ]\n");
            } else {
                self.out.push_str("    h(1fr); [ ]\n");
            }
            write!(self.out, "    text(fill: {muted}, [#n])\n").ok();
        }
        write!(
            self.out,
            "  }}))\n}}\n#set outline.entry(fill: {})\n#outline(title: {}, depth: {depth}, indent: 0pt){}\n]\n\n",
            if dots { "repeat(gap: 0.3em)[.]" } else { "none" },
            lit(title),
            self.label(node)
        )
        .ok();
    }

    fn callout(&mut self, node: &'a Value) {
        let (fill, accent) = match str_of(node, "variant").unwrap_or("info") {
            "warning" => ("#fbf0e4", "#d97706"),
            "tip" => ("#e4f3f7", "#0891b2"),
            "note" => ("#eef0f2", "#64748b"),
            "success" => ("#e5f5eb", "#16a34a"),
            "error" | "danger" => ("#fbe7e7", "#dc2626"),
            _ => ("#e7eefd", "#2563eb"),
        };
        let fill = if self.theme.surface.dark { mix(accent, self.theme.surface.bg, 0.82) } else { fill.to_string() };
        write!(
            self.out,
            "#block(width: 100%, fill: {}, stroke: (left: 2.5pt + {}), radius: (right: {}pt), inset: (x: 0.9em, y: 0.7em), above: 0.9em, below: 0.9em, breakable: false)[",
            color(&fill),
            color(accent),
            self.theme.radius
        )
        .ok();
        // The icon the editor shows: in a narrow first column beside the body, or, with a title, in the title line.
        let icon_id = crate::callout_icons::resolve(str_of(node, "icon"));
        let icon_path = format!("/icons/callout-{icon_id}-{}.svg", accent.trim_start_matches('#'));
        self.files.push((icon_path.clone(), Bytes::new(crate::callout_icons::svg(icon_id, accent).into_bytes())));
        let icon = format!("box(height: 1.15em, image({}, width: 1.15em))", lit(&icon_path));
        let title = str_of(node, "title");
        if let Some(title) = title {
            write!(self.out, "#{icon}#h(0.4em)#strong({})#parbreak()", lit(title)).ok();
        } else {
            write!(self.out, "#grid(columns: (1.15em, 1fr), column-gutter: 0.4em, {icon}, [").ok();
        }
        if children(node).iter().all(is_inline) {
            // The callout's own text: mapped like a paragraph's, so the editor finds its lines.
            let restore = str_of(node, "id").map(|id| self.current_text.replace((id.to_string(), 0)));
            if restore.is_some() && Self::is_empty_text(node) {
                self.empty_line();
            } else {
                self.inlines(children(node));
            }
            if let Some(outer) = restore {
                self.current_text = outer;
            }
        } else {
            self.blocks(children(node))
        }
        if title.is_none() {
            self.out.push_str("])");
        }
        write!(self.out, "]{}\n\n", self.label(node)).ok();
    }

    fn caption_text(node: &Value) -> Option<String> {
        match node.get("caption")? {
            Value::String(s) => Some(s.trim().to_string()),
            Value::Array(a) => Some(a.iter().map(plain_text).collect::<String>().trim().to_string()),
            _ => None,
        }
        .filter(|s| !s.is_empty())
    }

    fn figure(&mut self, node: &Value, body: &str) {
        let caption = Self::caption_text(node);
        let align = align_of(node).unwrap_or("center");
        write!(
            self.out,
            "#figure(kind: image, {}align({align}, {body}){})",
            if caption.is_some() { "" } else { "outlined: false, " },
            caption.map(|c| format!(", caption: {}", lit(&c))).unwrap_or_default()
        )
        .ok();
        write!(self.out, "{}\n\n", self.label(node)).ok();
    }

    fn image(&mut self, node: &'a Value) {
        let id = str_of(node, "id").unwrap_or("");
        let url = str_of(node, "url").unwrap_or("");
        let loaded = (!id.is_empty())
            .then(|| self.resources.images.get(&format!("ul-img:{id}")).cloned())
            .flatten()
            .and_then(|bytes| sniff(bytes.as_slice()).map(|ext| (bytes, ext)))
            .or_else(|| data_url(url).map(|(bytes, ext)| (Bytes::new(bytes), ext)))
            .or_else(|| {
                let bytes = self.resources.images.get(url)?.clone();
                let ext = sniff(bytes.as_slice())?;
                Some((bytes, ext))
            });
        let Some((bytes, ext)) = loaded else {
            self.diag("image-missing", format!("The image {} could not be loaded.", if url.starts_with("data:") { "data" } else { url }), Some(node));
            self.figure(node, &format!("block(width: 60%, height: 3em, stroke: (paint: {}, dash: \"dashed\"), align(center + horizon, text(fill: {}, size: 0.85em, \"Image unavailable\")))", color(self.theme.surface.rule), color(self.theme.surface.muted)));
            return;
        };
        let hash = blake3::hash(bytes.as_slice()).to_hex();
        let path = format!("/images/img-{}.{ext}", &hash[..16]);
        self.files.push((path.clone(), bytes));
        let w = width(node.get("width")).unwrap_or_else(|| "100%".into());
        self.figure(node, &format!("image({}, width: {w}, fit: \"contain\")", lit(&path)));
    }

    fn figure_svg(&mut self, node: &'a Value) {
        let id = str_of(node, "id").unwrap_or("");
        // SVG text, or an image (a rasterized diagram).
        if let Some(bytes) = self.resources.figures.get(id).cloned() {
            let ext = sniff(bytes.as_slice()).unwrap_or("svg");
            let path = format!("/figures/{}.{ext}", label_name(id));
            self.files.push((path.clone(), bytes));
            let sized = width(node.get("width"));
            // An unsized diagram keeps its natural size (a 16 px diagram font reads near body size) and
            // is capped to the text width and to a share of the page, so a tall one never fills a page.
            let natural = if sized.is_none() && ext == "svg" && matches!(node_type(node), "mermaid" | "terminal") { svg_natural_size(&self.resources.figures[id]) } else { None };
            if let Some((nw, nh)) = natural {
                // A terminal prints at its own size (13.3 px text is 10 pt) and may run taller.
                let (shrink, max_h) = if node_type(node) == "terminal" { ("1", "20cm") } else { ("0.9", "10.5cm") };
                let body = format!(
                    "layout(size => {{ let w = calc.min(size.width, {nw:.1}pt * 0.75 * {shrink}, {max_h} * {nw:.1} / {nh:.1}); image({}, width: w, fit: \"contain\") }})",
                    lit(&path),
                );
                self.figure(node, &body);
                return;
            }
            let w = sized.unwrap_or_else(|| "100%".into());
            self.figure(node, &format!("image({}, width: {w}, fit: \"contain\")", lit(&path)));
            return;
        }
        let what = match node_type(node) {
            "mermaid" => "diagram",
            "drawing" => "drawing",
            "plot" => "graph",
            "terminal" => "terminal",
            _ => "chart",
        };
        self.diag("figure-not-rendered", format!("This {what} was not rendered."), Some(node));
        self.figure(node, &format!("block(width: 60%, height: 4em, stroke: (paint: {}, dash: \"dashed\"), align(center + horizon, text(fill: {}, size: 0.85em, {})))", color(self.theme.surface.rule), color(self.theme.surface.muted), lit(&format!("{} not rendered", what))));
    }

    fn columns(&mut self, node: &'a Value) {
        let cols: Vec<&Value> = children(node).iter().filter(|c| node_type(c) == "column").collect();
        if cols.is_empty() {
            return;
        }
        let widths: Vec<String> = cols
            .iter()
            .map(|c| c.get("width").and_then(Value::as_str).and_then(|w| w.trim().trim_end_matches('%').parse::<f64>().ok()).filter(|w| *w > 0.0).map(|w| format!("{w:.2}fr")).unwrap_or_else(|| "1fr".into()))
            .collect();
        write!(self.out, "#grid(columns: ({},), column-gutter: 1.2em", widths.join(", ")).ok();
        for c in cols {
            self.out.push_str(", [");
            self.blocks(children(c));
            self.out.push(']');
        }
        write!(self.out, "){}\n\n", self.label(node)).ok();
    }

    fn theorem(&mut self, node: &'a Value) {
        let kind = str_of(node, "kind").unwrap_or("theorem");
        let name = match kind {
            "lemma" => "Lemma",
            "proposition" => "Proposition",
            "corollary" => "Corollary",
            "definition" => "Definition",
            "remark" => "Remark",
            "example" => "Example",
            "proof" => "Proof",
            _ => "Theorem",
        };
        let counter = match kind {
            "theorem" | "lemma" | "proposition" | "corollary" => "theorem",
            other => other,
        };
        let italic = matches!(kind, "theorem" | "lemma" | "proposition" | "corollary");
        let title = str_of(node, "title");
        self.out.push_str("#block(width: 100%, above: 0.9em, below: 0.9em)[");
        if kind == "proof" {
            write!(self.out, "#emph({}). ", lit(title.unwrap_or("Proof"))).ok();
        } else {
            write!(
                self.out,
                "#counter({c}).step()#strong[#{} #context counter({c}).display(){}.] ",
                lit(name),
                title.map(|t| format!(" #{}", lit(&format!("({t})")))).unwrap_or_default(),
                c = lit(&format!("underleaf-{counter}"))
            )
            .ok();
        }
        if italic {
            self.out.push_str("#set text(style: \"italic\")\n");
        }
        let kids = children(node);
        if kids.iter().all(is_inline) {
            self.inlines(kids);
        } else {
            // The first paragraph runs on after the header, as in LaTeX.
            for (i, k) in kids.iter().enumerate() {
                if i == 0 && matches!(node_type(k), "p") && list_style(k).is_none() {
                    self.block_inlines(k);
                    self.out.push_str("\n\n");
                } else {
                    self.blocks(std::slice::from_ref(k));
                }
            }
        }
        if kind == "proof" {
            self.out.push_str("#h(1fr)#sym.qed");
        }
        write!(self.out, "]{}\n\n", self.label(node)).ok();
    }

    fn bibliography(&mut self, node: &'a Value) {
        if self.bibliography_done {
            self.diag("bibliography-duplicate", "Only the first bibliography is printed.", Some(node));
            return;
        }
        self.bibliography_done = true;
        let entries = node.get("entries").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
        if entries.is_empty() {
            return;
        }
        self.files.push(("/references.bib".into(), Bytes::new(bibtex(entries).into_bytes())));
        let style = str_of(node, "style").unwrap_or("ieee");
        let title = str_of(node, "title").unwrap_or("References");
        // Labelled like every block, so the editor knows where it was placed.
        write!(self.out, "#bibliography(\"/references.bib\", style: {}, title: {}, full: true){}\n\n", lit(style), lit(title), self.label(node)).ok();
    }

    // ---- document --------------------------------------------------------

    fn collect(&mut self, nodes: &'a [Value], numbered_depth: usize) {
        for node in nodes {
            let t = node_type(node);
            if t == "footnoteDefinition" {
                let id = node.get("identifier").map(|v| v.to_string().trim_matches('"').to_string()).unwrap_or_default();
                let mut h = blake3::Hasher::new();
                hash_value(node, &mut h);
                self.footnote_hashes.insert(id.clone(), *h.finalize().as_bytes());
                self.footnotes.insert(id, node);
            }
            if t == "bibliography" && !self.has_bibliography {
                self.has_bibliography = true;
                for e in node.get("entries").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]) {
                    if let Some(k) = e.get("key").and_then(Value::as_str) {
                        self.citation_keys.insert(k.to_string());
                    }
                }
            }
            if let Some(id) = str_of(node, "id") {
                let kind = match t {
                    "h1" | "h2" | "h3" | "h4" | "h5" | "h6" if self.collecting_box == 0 && t[1..].parse::<usize>().unwrap_or(9) <= numbered_depth && list_style(node).is_none() => Some("heading"),
                    "img" | "mermaid" | "drawing" | "barchart" | "plot" | "terminal" | "table" => Some("figure"),
                    "equation" if self.equation_numbering && equation_prints(node) => Some("equation"),
                    _ => None,
                };
                if kind == Some("heading") || (t.len() == 2 && t.starts_with('h') && self.collecting_box == 0) {
                    self.top_level = self.top_level.min(t[1..].parse().unwrap_or(6));
                }
                if let Some(k) = kind {
                    self.targets.insert(id.to_string(), k);
                } else if t.len() == 2 && t.starts_with('h') {
                    self.heading_text.insert(id.to_string(), plain_text(node).trim().to_string());
                }
            }
            if t != "bibliography" {
                let boxed = matches!(t, "table" | "callout");
                self.collecting_box += boxed as usize;
                self.collect(children(node), numbered_depth);
                self.collecting_box -= boxed as usize;
            }
        }
    }
}

fn bib_escape(s: &str) -> String {
    s.replace(['{', '}'], "").replace('\\', "")
}

/// Bibliography entries as BibTeX, which Typst reads through Hayagriva.
pub fn bibtex(entries: &[Value]) -> String {
    let mut out = String::new();
    for e in entries {
        let Some(key) = e.get("key").and_then(Value::as_str) else { continue };
        let kind = e.get("type").and_then(Value::as_str).unwrap_or("misc");
        let bib_type = match kind {
            "article" => "article",
            "inproceedings" => "inproceedings",
            "book" => "book",
            "chapter" => "incollection",
            "thesis" => "phdthesis",
            "report" => "techreport",
            "web" => "online",
            _ => "misc",
        };
        let mut fields: Vec<(String, String)> = vec![];
        let get = |k: &str| e.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(bib_escape);
        let names = |k: &str| e.get(k).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(bib_escape).collect::<Vec<_>>().join(" and ")).filter(|s| !s.is_empty());
        if let Some(t) = get("title") {
            fields.push(("title".into(), format!("{{{t}}}")));
        }
        if let Some(a) = names("authors") {
            fields.push(("author".into(), a));
        }
        if let Some(a) = names("editors") {
            fields.push(("editor".into(), a));
        }
        if let Some(y) = e.get("year").and_then(Value::as_u64) {
            fields.push(("year".into(), y.to_string()));
        }
        if let Some(m) = e.get("month").and_then(Value::as_u64) {
            fields.push(("month".into(), m.to_string()));
        }
        if let Some(v) = get("venue") {
            let field = match bib_type {
                "article" => "journal",
                "inproceedings" | "incollection" => "booktitle",
                "phdthesis" => "school",
                "techreport" => "institution",
                _ => "howpublished",
            };
            fields.push((field.into(), v));
        }
        for (k, b) in [("volume", "volume"), ("issue", "number"), ("pages", "pages"), ("publisher", "publisher"), ("edition", "edition"), ("doi", "doi"), ("url", "url"), ("note", "note"), ("accessed", "urldate")] {
            if let Some(v) = get(k) {
                fields.push((b.into(), v));
            }
        }
        writeln!(out, "@{bib_type}{{{key},").ok();
        for (k, v) in fields {
            writeln!(out, "  {k} = {{{v}}},").ok();
        }
        out.push_str("}\n\n");
    }
    out
}

fn positive(value: Option<&Value>, default: f64, max: f64) -> f64 {
    value.and_then(Value::as_f64).filter(|v| *v > 0.0 && *v <= max).unwrap_or(default)
}

fn paper(publishing: &Value) -> (f64, f64) {
    match publishing.get("paperSize").and_then(Value::as_str).unwrap_or("a4") {
        "us-letter" => (215.9, 279.4),
        "legal" => (215.9, 355.6),
        "a3" => (297.0, 420.0),
        "a5" => (148.0, 210.0),
        "b5" => (176.0, 250.0),
        _ => (210.0, 297.0),
    }
}

/// The page margin, the same on every side.
pub fn page_margin_mm(publishing: &Value) -> f64 {
    match publishing.get("margin").and_then(Value::as_str).unwrap_or("normal") {
        "compact" => 15.0,
        "wide" => 35.0,
        _ => 25.0,
    }
}

fn heading_numbering(pattern: &str) -> Option<(&'static str, usize)> {
    // The pattern, and how many heading levels get a number.
    Some(match pattern {
        "1" => ("1", 1),
        "1.1" => ("1.1", 2),
        "1.1.1" => ("1.1.1", 3),
        "I" => ("I", 1),
        "I.1" => ("I.1", 2),
        "a" => ("a", 1),
        "a.1" => ("a.1", 2),
        _ => return None,
    })
}

/// Table columns sized by their content, as a browser sizes an auto table: a table whose text fits
/// on one line per cell takes only the room it needs (`auto` columns); a wider one gives each column
/// at least its longest word and shares the rest by how much text the column holds. Stored column
/// sizes (`prefs`, proportions) are kept, but never below a column's longest word. When even the
/// longest words do not fit, columns share the width by them and the text shrinks to fit them
/// (`scale`); past three quarters, words may hyphenate (`tight`).
/// `mins` and `maxs` are each column's longest word and longest cell, as content to measure.
/// Served as the module `/ul.typ` (`world.rs`), so every chunk can import it.
pub(crate) const UL_FIT_COLUMNS: &str = r#"#let ul-fit-columns(width, mins, maxs, prefs, inset) = {
  let pad = 2 * inset.to-absolute()
  let lo = mins.map(c => measure(c).width + pad)
  let hi = maxs.map(c => measure(c).width + pad).zip(lo).map(((a, b)) => calc.max(a, b))
  let n = lo.len()
  let total-lo = lo.sum()
  if total-lo >= width {
    // Even the longest words do not fit: the text gets smaller (to three quarters at most) so they
    // do, and below that words may hyphenate.
    let scale = width / total-lo
    return (cols: lo.map(w => w * scale), scale: calc.max(scale * 0.98, 0.75), tight: scale < 0.75)
  }
  if prefs != none {
    let want = prefs.map(p => p / prefs.sum() * width)
    for _ in range(3) {
      let fixed = range(n).filter(i => want.at(i) < lo.at(i))
      if fixed.len() == 0 { break }
      let free = range(n).filter(i => i not in fixed)
      let left = width - fixed.map(i => lo.at(i)).sum()
      let share = free.map(i => prefs.at(i)).sum()
      want = range(n).map(i => if i in fixed { lo.at(i) } else if share > 0 { prefs.at(i) / share * left } else { lo.at(i) })
    }
    return (cols: want, scale: none, tight: false)
  }
  if hi.sum() <= width {
    return (cols: hi.map(_ => auto), scale: none, tight: false)
  }
  let flex = range(n).map(i => hi.at(i) - lo.at(i))
  let total-flex = flex.sum()
  let extra = width - total-lo
  (cols: range(n).map(i => lo.at(i) + if total-flex > 0pt { extra * (flex.at(i) / total-flex) } else { extra / n }), scale: none, tight: false)
}
"#;

/// Each column's longest word and longest cell text (header cells bold), for `ul-fit-columns`.
fn column_measures(rows: &[&Value], columns: usize, header: bool) -> (Vec<String>, Vec<String>) {
    let mut mins = vec![(0usize, String::new(), false); columns];
    let mut maxs = vec![(0usize, String::new(), false); columns];
    for (ri, row) in rows.iter().enumerate() {
        let mut col = 0;
        for cell in children(row) {
            let span = cell.get("colSpan").and_then(Value::as_u64).unwrap_or(1).max(1) as usize;
            if span == 1 && col < columns {
                let bold = ri == 0 && header;
                let text = plain_text(cell);
                let text = text.trim();
                let len = text.chars().count();
                if len > maxs[col].0 {
                    maxs[col] = (len, text.to_string(), bold);
                }
                for word in text.split_whitespace() {
                    let n = word.chars().count();
                    if n > mins[col].0 {
                        mins[col] = (n, word.to_string(), bold);
                    }
                }
            }
            col += span;
        }
    }
    let content = |(_, text, bold): (usize, String, bool)| if bold { format!("strong({})", lit(&text)) } else { format!("text({})", lit(&text)) };
    (mins.into_iter().map(content).collect(), maxs.into_iter().map(content).collect())
}

/// The preamble: page, type and every look setting as Typst rules.
fn preamble(theme: &Theme, publishing: &Value, title: &str, has_cover: bool) -> String {
    let (w, h) = paper(publishing);
    let m = page_margin_mm(publishing);
    let size = positive(publishing.get("fontSize"), 11.0, 72.0);
    let leading = positive(publishing.get("lineSpacing"), 0.65, 4.0);
    let justify = publishing.get("justify").and_then(Value::as_bool).unwrap_or(false);
    let two_columns = publishing.get("columns").and_then(Value::as_u64) == Some(2);
    let ink = color(theme.surface.ink);
    let muted = color(theme.surface.muted);
    let s = &mut String::new();
    let page_numbers = publishing.get("pageNumbers").and_then(Value::as_bool) != Some(false) && publishing.get("footer").and_then(Value::as_bool) != Some(false);
    let start = publishing.get("pageNumberStart").and_then(Value::as_i64).filter(|v| *v >= 1).unwrap_or(1) + if has_cover { 1 } else { 0 };
    let offset = publishing.get("pageNumberOffset").and_then(Value::as_i64).unwrap_or(0);
    let margin_text = format!("set text(font: {}, size: {}pt, fill: {muted})", lit(theme.body_family), (size - 2.0).max(7.0));

    writeln!(s, "#set document(title: {})", lit(title)).ok();
    // The number a physical page shows (none before numbering starts): one rule for the footer, the contents and `@` page references.
    writeln!(s, "#let ul-label(n) = if n < {start} {{ none }} else {{ n - {start} + 1 + {offset} }}").ok();
    let header = if publishing.get("header").and_then(Value::as_bool) == Some(true) {
        let text = publishing.get("headerText").and_then(Value::as_str).filter(|t| !t.trim().is_empty()).unwrap_or("{title}");
        let mut parts = vec![];
        for (i, piece) in text.split("{section}").enumerate() {
            if i > 0 {
                parts.push("section".to_string());
            }
            for (j, p) in piece.split("{title}").enumerate() {
                if j > 0 {
                    parts.push(lit(title));
                }
                if !p.is_empty() {
                    parts.push(lit(p));
                }
            }
        }
        let right = if publishing.get("headerSection").and_then(Value::as_bool) == Some(true) { "#h(1fr)#section" } else { "" };
        format!(
            "context {{ if counter(page).get().first() < {start} {{ return none }}; let before = query(heading.where(level: 1).before(here())); let section = if before.len() > 0 {{ before.last().body }} else {{ [] }}; {margin_text}; [#({}){right}] }}",
            if parts.is_empty() { "none".into() } else { parts.join(" + ") }
        )
    } else {
        "none".into()
    };
    let footer_text = publishing.get("footerText").and_then(Value::as_str).filter(|t| !t.trim().is_empty() && publishing.get("footer").and_then(Value::as_bool) != Some(false));
    let footer = if page_numbers || footer_text.is_some() {
        format!(
            "context {{ let n = ul-label(counter(page).get().first()); if n == none {{ return none }}; {margin_text}; grid(columns: (1fr, auto, 1fr), {}, {}, []) }}",
            footer_text.map(lit).unwrap_or("[]".into()),
            if page_numbers { "str(n)".to_string() } else { "[]".into() }
        )
    } else {
        "none".into()
    };
    let watermark = publishing.get("watermark").and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty());
    let background = watermark
        .map(|wm| format!("rotate(-45deg, text(size: 72pt, weight: \"bold\", fill: {}, {}))", color(&mix(theme.surface.muted, theme.surface.bg, 0.8)), lit(wm)))
        .unwrap_or("none".into());
    writeln!(
        s,
        "#set page(width: {w}mm, height: {h}mm, margin: {m}mm, fill: {}, columns: {}, header: {header}, footer: {footer}, header-ascent: 30%, footer-descent: 30%, background: {background})",
        color(theme.surface.bg),
        if two_columns { 2 } else { 1 }
    )
    .ok();
    if two_columns {
        s.push_str("#set columns(gutter: 1.2em)\n");
    }
    writeln!(
        s,
        "#set text(font: ({}, \"Latin Modern Roman\"), size: {size}pt, fill: {ink}, lang: \"en\", hyphenate: {justify}, top-edge: \"ascender\", bottom-edge: \"descender\")",
        lit(theme.body_family)
    )
    .ok();
    let indented = theme.tokens.paragraph_style == "indented";
    writeln!(
        s,
        "#set par(leading: {leading}em, spacing: {}em, justify: {justify}{})",
        if indented { leading } else { leading + theme.paragraph_space },
        if indented { ", first-line-indent: 1.5em" } else { "" }
    )
    .ok();
    writeln!(s, "#show math.equation: set text(font: \"Latin Modern Math\")").ok();
    writeln!(s, "#show raw: set text(font: ({}, \"JetBrains Mono\"), size: 0.8em / 0.8 * 0.8)", lit(theme.mono_family)).ok();
    writeln!(s, "#show raw.where(block: false): set text(size: 0.9em)").ok();
    writeln!(s, "#show link: it => it").ok();
    writeln!(s, "#show bibliography: set heading(level: 2)\n#show bibliography: set par(justify: false)").ok();
    writeln!(s, "#set list(indent: 1em, body-indent: 0.6em, spacing: {}em)", leading + 0.1).ok();
    writeln!(s, "#set enum(indent: 1em, body-indent: 0.5em, spacing: {}em)", leading + 0.1).ok();
    writeln!(s, "#set footnote.entry(separator: line(length: 30%, stroke: 0.5pt + {}))", color(theme.surface.rule)).ok();
    writeln!(s, "#show figure.caption: set text(size: 0.9em, fill: {muted})").ok();
    writeln!(s, "#set figure(gap: 0.45em)").ok();
    writeln!(s, "#show figure.caption.where(kind: table): set align(left)").ok();
    writeln!(s, "#show figure: set block(above: 1em, below: 1em)").ok();
    // A table taller than a page must flow onto the next one; a figure is unbreakable unless told otherwise.
    writeln!(s, "#show figure.where(kind: table): set block(breakable: true)").ok();
    // A display equation wider than the text is scaled down to fit instead of running off the page.
    writeln!(s, "#show math.equation.where(block: true): it => layout(size => {{ let m = measure(it); if m.width > size.width {{ scale(size.width / m.width * 100%, reflow: true, it) }} else {{ it }} }})").ok();
    writeln!(s, "#set table(stroke: none)").ok();
    writeln!(s, "#show table: set text(size: 0.94em)").ok();
    writeln!(s, "#show table: set par(leading: 0.38em, justify: false)").ok();

    // Headings.
    let weight = if theme.tokens.heading_weight == "bold" { "\"bold\"" } else { "\"regular\"" };
    writeln!(
        s,
        "#show heading: set text(font: ({}, \"Latin Modern Roman\"), weight: {weight}, fill: {})",
        lit(theme.heading_family),
        color(&theme.heading)
    )
    .ok();
    writeln!(s, "#show heading: set block(above: {}em, below: 0.45em, sticky: true)", theme.heading_space).ok();
    writeln!(s, "#show heading: set par(leading: 0.22em, justify: false)").ok();
    for (i, ratio) in theme.scale.iter().enumerate() {
        writeln!(s, "#show heading.where(level: {}): set text(size: {:.2}pt)", i + 1, size * ratio).ok();
    }
    writeln!(s, "#show heading.where(level: 5): set text(style: \"italic\")").ok();
    writeln!(s, "#show heading.where(level: 6): set text(fill: {muted})").ok();
    if theme.tokens.heading_color == "accent" {
        writeln!(s, "#show heading.where(level: 4): set text(fill: {ink})\n#show heading.where(level: 5): set text(fill: {ink})").ok();
    }
    if theme.tokens.heading_case == "small-caps" {
        writeln!(s, "#show heading.where(level: 1): smallcaps\n#show heading.where(level: 2): smallcaps\n#show heading.where(level: 3): smallcaps").ok();
    }
    match theme.tokens.heading_style.as_str() {
        "rule" => {
            writeln!(s, "#show heading.where(level: 1): it => block(width: 100%, stroke: (bottom: 0.6pt + {}), inset: (bottom: 0.25em), it)", color(theme.surface.rule)).ok();
            writeln!(s, "#show heading.where(level: 2): it => block(width: 100%, stroke: (bottom: 0.6pt + {}), inset: (bottom: 0.25em), it)", color(theme.surface.rule)).ok();
        }
        "bar" => {
            writeln!(s, "#show heading.where(level: 2): it => block(stroke: (left: 2.5pt + {}), inset: (left: 0.5em), it)", color(&theme.accent)).ok();
        }
        _ => {}
    }
    if let Some((pattern, depth)) = publishing.get("headingNumbering").and_then(Value::as_str).and_then(heading_numbering) {
        // Levels above the first heading (an h2 before any h1) count as zero and are dropped, so that h2 is "1", not "0.1".
        writeln!(s, "#set heading(numbering: (..n) => {{ let p = n.pos(); if p.len() <= {depth} {{ let k = 0; while k < p.len() - 1 and p.at(k) == 0 {{ k += 1 }}; numbering({}, ..p.slice(k)) }} }}, supplement: [Section])", lit(pattern)).ok();
        // Deeper headings get no number, and so no gap where the number would be.
        for level in depth + 1..=6 {
            writeln!(s, "#show heading.where(level: {level}): set heading(numbering: none)").ok();
        }
    }
    if publishing.get("chapterBreaks").and_then(Value::as_bool) == Some(true) {
        writeln!(s, "#show heading.where(level: 1): it => {{ pagebreak(weak: true); it }}").ok();
    }
    s.clone()
}

fn front_matter(c: &mut Converter, fm: &Value, two_columns: bool) {
    let title = str_of(fm, "title");
    let authors: Vec<&Value> = fm.get("authors").and_then(Value::as_array).map(|a| a.iter().collect()).unwrap_or_default();
    let affiliations: Vec<&str> = fm.get("affiliations").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    let abstract_text = str_of(fm, "abstract");
    let keywords: Vec<&str> = fm.get("keywords").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    if title.is_none() && authors.is_empty() && abstract_text.is_none() && keywords.is_empty() && str_of(fm, "subtitle").is_none() && str_of(fm, "date").is_none() {
        return;
    }
    let mut b = String::new();
    // Each field's literals, so the editor can put its caret where Typst set the text
    // (the literal, the field's key as the title block names it, the literal's offset in the field, its text).
    let mut spans: Vec<(String, String, usize, String)> = Vec::new();
    let track = |spans: &mut Vec<(String, String, usize, String)>, key: String, offset: usize, text: &str| -> String {
        let literal = lit(text);
        spans.push((literal.clone(), key, offset, text.to_string()));
        // As markup, so its glyphs carry the literal's span (a string passed as an argument does not).
        format!("[#{literal}]")
    };
    b.push_str("align(center)[");
    if let Some(t) = title {
        let t = track(&mut spans, "title-block:title".into(), 0, t);
        write!(b, "#block(below: 0.5em, text(font: {}, size: 1.75em, weight: \"bold\", fill: {}, {}))", lit(c.theme.heading_family), color(&c.theme.heading), t).ok();
    }
    if let Some(t) = str_of(fm, "subtitle") {
        let t = track(&mut spans, "title-block:subtitle".into(), 0, t);
        write!(b, "#block(below: 0.8em, text(size: 1.15em, fill: {}, {}))", color(c.theme.surface.muted), t).ok();
    }
    if !authors.is_empty() {
        let names: Vec<String> = authors
            .iter()
            .enumerate()
            .map(|(i, a)| {
                let name = track(&mut spans, format!("title-block:authors.{i}.name"), 0, str_of(a, "name").unwrap_or(""));
                let marks: Vec<String> = a.get("affiliations").and_then(Value::as_array).map(|x| x.iter().filter_map(Value::as_u64).map(|i| (i + 1).to_string()).collect()).unwrap_or_default();
                let star = if a.get("corresponding").and_then(Value::as_bool) == Some(true) { "*" } else { "" };
                let sup = format!("{}{star}", marks.join(","));
                if sup.is_empty() { format!("#box({name})") } else { format!("#box[#{name}#super({})]", lit(&sup)) }
            })
            .collect();
        write!(b, "#block(below: 0.4em, text(size: 1.05em)[{}])", names.join("#h(1.2em)")).ok();
    }
    if !affiliations.is_empty() {
        let lines: Vec<String> = affiliations.iter().enumerate().map(|(i, a)| format!("#super({})#{}", lit(&(i + 1).to_string()), track(&mut spans, format!("title-block:affiliations.{i}"), 0, a))).collect();
        write!(b, "#block(below: 0.4em, text(size: 0.9em, fill: {})[{}])", color(c.theme.surface.muted), lines.join("#linebreak()")).ok();
    }
    let emails: Vec<String> = authors.iter().filter_map(|a| str_of(a, "email").map(String::from)).collect();
    if !emails.is_empty() {
        write!(b, "#block(below: 0.4em, text(size: 0.85em, fill: {}, {}))", color(c.theme.surface.muted), lit(&emails.join(", "))).ok();
    }
    if let Some(d) = str_of(fm, "date") {
        let d = track(&mut spans, "title-block:date".into(), 0, d);
        write!(b, "#block(below: 0.4em, text(size: 0.95em, {}))", d).ok();
    }
    b.push(']');
    if let Some(a) = abstract_text {
        let mut paras: Vec<String> = Vec::new();
        let mut at = 0;
        for piece in a.split("\n\n") {
            let trimmed = piece.trim();
            if !trimmed.is_empty() {
                let start = at + utf16_len(&piece[..piece.find(trimmed).unwrap_or(0)]);
                paras.push(track(&mut spans, "title-block:abstract".into(), start, trimmed));
            }
            at += utf16_len(piece) + 2;
        }
        write!(
            b,
            " + block(width: 100%, above: 1.2em)[#set align(left)\n#set par(first-line-indent: 0em)\n#strong(\"Abstract.\") {}]",
            paras.iter().map(|p| format!("#{p}")).collect::<Vec<_>>().join("\n\n")
        )
        .ok();
    }
    if !keywords.is_empty() {
        let k = track(&mut spans, "title-block:keywords".into(), 0, &keywords.join(", "));
        write!(b, " + block(width: 100%, above: 0.8em)[#set align(left)\n#strong(\"Keywords:\") #{}]", k).ok();
    }
    let prefix = if two_columns { "#place(top, float: true, scope: \"parent\", clearance: 1.6em, { " } else { "#block(width: 100%, below: 1.6em, { " };
    let base = c.out.len() + prefix.len();
    write!(c.out, "{prefix}{b} }})\n\n").ok();
    // The literals appear in `b` in the order they were tracked.
    let mut search = 0;
    for (literal, key, offset, value) in spans {
        if let Some(found) = b[search..].find(&literal) {
            let start = base + search + found;
            c.text.push(TextSpan { file_id: c.current_file_id, range: start..start + literal.len(), block: key, offset, value });
            search += found + literal.len();
        }
    }
}

/// A cover page. `setting` is the document's `coverPage` (which may be full bleed); a cover block is never full bleed.
pub(crate) fn cover(c: &mut Converter, cover: &Value, title: &str, setting: bool) {
    let get = |k: &str| str_of(cover, k);
    let variant = get("variant").unwrap_or("centered");
    let full_bleed = setting && c.publishing.get("coverFullBleed").and_then(Value::as_bool) == Some(true);
    let bg = c.publishing.get("coverBackground").and_then(Value::as_str).filter(|v| is_hex(v)).unwrap_or("#111827");
    let ink = if full_bleed { if crate::theme::contrast("#ffffff", bg) >= crate::theme::contrast("#111111", bg) { "#ffffff" } else { "#111111" } } else { c.theme.surface.ink };
    let mut body = String::new();
    if let Some((bytes, ext)) = get("logo").and_then(data_url) {
        c.files.push((format!("/images/cover-logo.{ext}"), Bytes::new(bytes)));
        write!(body, "#image(\"/images/cover-logo.{ext}\", width: auto, height: 30mm, fit: \"contain\")\n#v(8mm)\n").ok();
    }
    let title = get("title").unwrap_or(title);
    write!(body, "#text(font: {}, size: 2.6em, weight: \"bold\", fill: {}, {})\n", lit(c.theme.heading_family), color(if full_bleed { ink } else { &c.theme.heading }), lit(if title.is_empty() { "Untitled" } else { title })).ok();
    if let Some(s) = get("subject") {
        write!(body, "#v(0.6em)\n#text(size: 1.15em, fill: {}, {})\n", color(if full_bleed { ink } else { c.theme.surface.muted }), lit(s)).ok();
    }
    write!(body, "#v(1.6em)\n#line(length: {}, stroke: 1pt + {})\n#v(1.6em)\n", if variant == "centered" { "60%" } else { "40%" }, color(ink)).ok();
    for k in ["author", "college", "registrationNumber"] {
        if let Some(v) = get(k) {
            write!(body, "#text(size: 1.1em, {})\n\n", lit(v)).ok();
        }
    }
    if let Some(lines) = cover.get("lines").and_then(Value::as_array) {
        for l in lines {
            if let (Some(label), Some(value)) = (str_of(l, "label"), str_of(l, "value")) {
                write!(body, "#{}\n\n", lit(&format!("{label}: {value}"))).ok();
            }
        }
    }
    if let Some(d) = get("date") {
        write!(body, "#v(1fr)\n#text(fill: {}, {})\n", color(if full_bleed { ink } else { c.theme.surface.muted }), lit(d)).ok();
    }
    let align = if variant == "centered" { "center + horizon" } else { "left + horizon" };
    if full_bleed {
        write!(c.out, "#page(margin: 0pt, fill: {}, header: none, footer: none, background: none, columns: 1, block(width: 100%, height: 100%, inset: {}mm, fill: {}, text(fill: {})[#set align({align})\n{body}]))\n\n", color(bg), page_margin_mm(c.publishing), color(bg), color(ink)).ok();
    } else {
        write!(c.out, "#page(header: none, footer: none, columns: 1, block(width: 100%, height: 100%)[#set align({align})\n{body}])\n\n").ok();
    }
}

#[derive(Clone)]
pub struct ChunkSourceData {
    pub file_id: FileId,
    pub source: String,
    pub files: Vec<(String, Bytes)>,
    pub diagnostics: Vec<Diagnostic>,
    pub math: Vec<MathSpan>,
    pub text: Vec<TextSpan>,
}

pub struct ChunkedConverted {
    pub main_source: String,
    /// How much of `main_source` is the preamble (page, type and look rules), before any content.
    pub preamble_len: usize,
    pub chunks: Vec<Arc<ChunkSourceData>>,
    pub active_chunk_ids: FxHashSet<FileId>,
    pub files: Vec<(String, Bytes)>,
    pub diagnostics: Vec<Diagnostic>,
}

struct CachedChunk {
    deps: Vec<ChunkDep>,
    data: Arc<ChunkSourceData>,
}

#[derive(Clone)]
struct BlockCollectMeta {
    value_hash: [u8; 32],
    footnotes: Vec<(String, Value, [u8; 32])>,
    first_bib_keys: Option<Vec<String>>,
    targets: Vec<(String, &'static str)>,
    heading_texts: Vec<(String, String)>,
    top_level: usize,
    media_keys: Vec<(Option<String>, Option<String>)>,
    figure_ids: Vec<String>,
}

/// Per-session block conversion cache: unchanged top-level blocks/list runs reuse their Typst source and spans.
#[derive(Default)]
pub struct ConvertCache {
    chunks: FxHashMap<[u8; 32], Arc<CachedChunk>>,
    meta_by_id: FxHashMap<String, Arc<BlockCollectMeta>>,
    meta_numbered: usize,
    meta_eq_numbering: bool,
}

fn hash_value(value: &Value, hasher: &mut blake3::Hasher) {
    match value {
        Value::Null => {
            hasher.update(&[0]);
        }
        Value::Bool(b) => {
            hasher.update(&[1, u8::from(*b)]);
        }
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                hasher.update(&[2, 0]);
                hasher.update(&i.to_le_bytes());
            } else if let Some(u) = n.as_u64() {
                hasher.update(&[2, 1]);
                hasher.update(&u.to_le_bytes());
            } else {
                hasher.update(&[2, 2]);
                hasher.update(&n.as_f64().unwrap_or(0.0).to_bits().to_le_bytes());
            }
        }
        Value::String(s) => {
            hasher.update(&[3]);
            hasher.update(&(s.len() as u64).to_le_bytes());
            hasher.update(s.as_bytes());
        }
        Value::Array(items) => {
            hasher.update(&[4]);
            hasher.update(&(items.len() as u64).to_le_bytes());
            for item in items {
                hash_value(item, hasher);
            }
        }
        Value::Object(map) => {
            hasher.update(&[5]);
            hasher.update(&(map.len() as u64).to_le_bytes());
            for (k, v) in map {
                hasher.update(&(k.len() as u64).to_le_bytes());
                hasher.update(k.as_bytes());
                hash_value(v, hasher);
            }
        }
    }
}

fn scan_block_meta(
    node: &Value,
    numbered_depth: usize,
    equation_numbering: bool,
    collecting_box: usize,
    in_bibliography: bool,
    meta: &mut BlockCollectMeta,
) {
    let t = node_type(node);
    if !in_bibliography {
        if t == "footnoteDefinition" {
            let id = node.get("identifier").map(|v| v.to_string().trim_matches('"').to_string()).unwrap_or_default();
            let mut h = blake3::Hasher::new();
            hash_value(node, &mut h);
            meta.footnotes.push((id, node.clone(), *h.finalize().as_bytes()));
        }
        if t == "bibliography" && meta.first_bib_keys.is_none() {
            let mut keys = Vec::new();
            for e in node.get("entries").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]) {
                if let Some(k) = e.get("key").and_then(Value::as_str) {
                    keys.push(k.to_string());
                }
            }
            meta.first_bib_keys = Some(keys);
        }
        if let Some(id) = str_of(node, "id") {
            let kind = match t {
                "h1" | "h2" | "h3" | "h4" | "h5" | "h6" if collecting_box == 0 && t[1..].parse::<usize>().unwrap_or(9) <= numbered_depth && list_style(node).is_none() => Some("heading"),
                "img" | "mermaid" | "drawing" | "barchart" | "plot" | "terminal" | "table" => Some("figure"),
                "equation" if equation_numbering && equation_prints(node) => Some("equation"),
                _ => None,
            };
            if kind == Some("heading") || (t.len() == 2 && t.starts_with('h') && collecting_box == 0) {
                meta.top_level = meta.top_level.min(t[1..].parse().unwrap_or(6));
            }
            if let Some(k) = kind {
                meta.targets.push((id.to_string(), k));
            } else if t.len() == 2 && t.starts_with('h') {
                meta.heading_texts.push((id.to_string(), plain_text(node).trim().to_string()));
            }
        }
    }
    match t {
        "img" => {
            let id_key = str_of(node, "id").map(|id| format!("ul-img:{id}"));
            let url = str_of(node, "url").filter(|u| !u.starts_with("data:")).map(String::from);
            if id_key.is_some() || url.is_some() {
                meta.media_keys.push((id_key, url));
            }
        }
        "mermaid" | "drawing" | "barchart" | "plot" | "terminal" => {
            if let Some(id) = str_of(node, "id") {
                meta.figure_ids.push(id.to_string());
            }
        }
        _ => {}
    }
    let next_box = collecting_box + usize::from(matches!(t, "table" | "callout"));
    let next_bib = in_bibliography || t == "bibliography";
    for child in children(node) {
        scan_block_meta(child, numbered_depth, equation_numbering, next_box, next_bib, meta);
    }
}

fn collect_block_meta(node: &Value, value_hash: [u8; 32], numbered_depth: usize, equation_numbering: bool) -> BlockCollectMeta {
    let mut meta = BlockCollectMeta {
        value_hash,
        footnotes: Vec::new(),
        first_bib_keys: None,
        targets: Vec::new(),
        heading_texts: Vec::new(),
        top_level: 6,
        media_keys: Vec::new(),
        figure_ids: Vec::new(),
    };
    scan_block_meta(node, numbered_depth, equation_numbering, 0, false, &mut meta);
    meta
}

fn hash_meta_resources(metas: &[Arc<BlockCollectMeta>], resources: &Resources, hasher: &mut blake3::Hasher) {
    for meta in metas {
        for (id_key, url) in &meta.media_keys {
            if let Some(h) = id_key.as_deref().and_then(|k| resources.image_hashes.get(k)) {
                hasher.update(&[6, 1]);
                hasher.update(h);
            } else if let Some(url) = url.as_deref() {
                if let Some(h) = resources.image_hashes.get(url) {
                    hasher.update(&[6, 1]);
                    hasher.update(h);
                } else {
                    hasher.update(&[6, 0]);
                }
            }
        }
        for id in &meta.figure_ids {
            if let Some(h) = resources.figure_hashes.get(id.as_str()) {
                hasher.update(&[7, 1]);
                hasher.update(h);
            } else {
                hasher.update(&[7, 0]);
            }
        }
    }
}

fn deps_valid(deps: &[ChunkDep], c: &Converter<'_>) -> bool {
    deps.iter().all(|dep| match dep {
        ChunkDep::Footnote { id, hash } => c.footnote_hashes.get(id).copied() == *hash,
        ChunkDep::Target { id, kind, heading_text } => {
            let cur_kind = c.targets.get(id.as_str()).copied();
            let cur_heading = if cur_kind.is_none() { c.heading_text.get(id.as_str()) } else { None };
            cur_kind == *kind && cur_heading.map(String::as_str) == heading_text.as_deref()
        }
        ChunkDep::Cite { key, valid } => (c.has_bibliography && c.citation_keys.contains(key)) == *valid,
        ChunkDep::TopLevel(level) => c.top_level == *level,
    })
}

fn page_label_params(publishing: &Value, has_cover: bool) -> (i64, i64) {
    let start = publishing.get("pageNumberStart").and_then(Value::as_i64).filter(|v| *v >= 1).unwrap_or(1) + if has_cover { 1 } else { 0 };
    let offset = publishing.get("pageNumberOffset").and_then(Value::as_i64).unwrap_or(0);
    (start, offset)
}

/// Converts a whole document (`{title, content, publishing, …}`).
pub fn convert(document: &Value, resources: &Resources) -> Converted {
    convert_inner(document, resources, None)
}

/// Converts a whole document while reusing unchanged top-level blocks from `cache`.
pub fn convert_cached(document: &Value, resources: &Resources, cache: &mut ConvertCache) -> Converted {
    convert_inner(document, resources, Some(cache))
}

fn resolve_metas(
    content: &[Value],
    cache: &mut ConvertCache,
    dirty_ids: Option<&FxHashSet<String>>,
    numbered: usize,
    equation_numbering: bool,
) -> Vec<Arc<BlockCollectMeta>> {
    if cache.meta_numbered != numbered || cache.meta_eq_numbering != equation_numbering {
        cache.meta_by_id.clear();
        cache.meta_numbered = numbered;
        cache.meta_eq_numbering = equation_numbering;
    }
    let prev_meta = std::mem::take(&mut cache.meta_by_id);
    let mut next_meta: FxHashMap<String, Arc<BlockCollectMeta>> = FxHashMap::with_capacity_and_hasher(content.len(), Default::default());
    let mut metas: Vec<Arc<BlockCollectMeta>> = Vec::with_capacity(content.len());
    for node in content {
        let id = str_of(node, "id");
        let meta = if let Some(id) = id
            && dirty_ids.is_some_and(|dirty| !dirty.contains(id))
            && let Some(cached) = prev_meta.get(id)
        {
            Arc::clone(cached)
        } else {
            let mut h = blake3::Hasher::new();
            hash_value(node, &mut h);
            let value_hash = *h.finalize().as_bytes();
            if let Some(id) = id
                && let Some(cached) = prev_meta.get(id).filter(|m| m.value_hash == value_hash)
            {
                Arc::clone(cached)
            } else {
                Arc::new(collect_block_meta(node, value_hash, numbered, equation_numbering))
            }
        };
        if let Some(id) = id {
            next_meta.insert(id.to_string(), Arc::clone(&meta));
        }
        metas.push(meta);
    }
    cache.meta_by_id = next_meta;
    metas
}

fn apply_metas<'a>(c: &mut Converter<'a>, metas: &'a [Arc<BlockCollectMeta>]) {
    for meta in metas {
        for (id, val, hash) in &meta.footnotes {
            c.footnotes.insert(id.clone(), val);
            c.footnote_hashes.insert(id.clone(), *hash);
        }
        if !c.has_bibliography
            && let Some(keys) = &meta.first_bib_keys
        {
            c.has_bibliography = true;
            for k in keys {
                c.citation_keys.insert(k.clone());
            }
        }
        c.top_level = c.top_level.min(meta.top_level);
        for (id, kind) in &meta.targets {
            c.targets.insert(id.clone(), *kind);
        }
        for (id, text) in &meta.heading_texts {
            c.heading_text.insert(id.clone(), text.clone());
        }
    }
}

fn resolve_chunks<'a>(
    c: &mut Converter<'a>,
    content: &'a [Value],
    metas: &'a [Arc<BlockCollectMeta>],
    resources: &Resources,
    theme_hash: &[u8; 32],
    cache: &mut ConvertCache,
    chunked_files: bool,
) -> Vec<Arc<ChunkSourceData>> {
    let prev_chunks = std::mem::take(&mut cache.chunks);
    let mut next_chunks: FxHashMap<[u8; 32], Arc<CachedChunk>> = FxHashMap::with_capacity_and_hasher(content.len(), Default::default());
    let mut resolved: Vec<Arc<ChunkSourceData>> = Vec::with_capacity(content.len());
    let mut used_chunk_names: FxHashSet<String> = FxHashSet::with_capacity_and_hasher(content.len(), Default::default());
    let main_id = file_id("/main.typ");

    let mut i = 0;
    let mut seen_bib = false;
    while i < content.len() {
        let (start, end, is_list) = if list_style(&content[i]).is_some() {
            let start = i;
            while i < content.len() && list_style(&content[i]).is_some() {
                i += 1;
            }
            (start, i, true)
        } else {
            let start = i;
            i += 1;
            (start, i, false)
        };
        let slice = &content[start..end];
        let meta_slice = &metas[start..end];
        let contains_bib = !is_list && node_type(&slice[0]) == "bibliography";
        let bib_state = if contains_bib {
            let prior = seen_bib;
            seen_bib = true;
            u8::from(prior)
        } else {
            2
        };

        let chunk_file_id = if chunked_files {
            let name = str_of(&slice[0], "id")
                .map(label_name)
                .filter(|name| used_chunk_names.insert(name.clone()))
                .unwrap_or_else(|| format!("s-{start}"));
            file_id(&format!("/c/{name}.typ"))
        } else {
            main_id
        };

        let mut kh = blake3::Hasher::new();
        kh.update(theme_hash);
        kh.update(&[u8::from(is_list), bib_state, u8::from(chunked_files)]);
        if chunked_files {
            kh.update(chunk_file_id.vpath().get_with_slash().as_bytes());
        }
        for meta in meta_slice {
            kh.update(&meta.value_hash);
        }
        hash_meta_resources(meta_slice, resources, &mut kh);
        let key = *kh.finalize().as_bytes();

        let chunk = if let Some(cached) = prev_chunks.get(&key).filter(|ch| deps_valid(&ch.deps, c)) {
            Arc::clone(cached)
        } else {
            c.out.clear();
            c.files.clear();
            c.diagnostics.clear();
            c.math.clear();
            c.text.clear();
            c.chunk_deps.clear();
            c.current_file_id = chunk_file_id;
            c.bibliography_done = bib_state == 1;
            if is_list {
                c.list(slice);
            } else {
                c.block(&slice[0]);
            }
            Arc::new(CachedChunk {
                deps: std::mem::take(&mut c.chunk_deps),
                data: Arc::new(ChunkSourceData {
                    file_id: chunk_file_id,
                    source: std::mem::take(&mut c.out),
                    files: std::mem::take(&mut c.files),
                    diagnostics: std::mem::take(&mut c.diagnostics),
                    math: std::mem::take(&mut c.math),
                    text: std::mem::take(&mut c.text),
                }),
            })
        };
        resolved.push(Arc::clone(&chunk.data));
        next_chunks.insert(key, chunk);
    }

    cache.chunks = next_chunks;
    resolved
}

struct DocumentContext<'a> {
    theme: Theme,
    publishing_ref: &'a Value,
    title: String,
    content: &'a [Value],
    cover_value: Option<&'a Value>,
    equation_numbering: bool,
    numbered: usize,
    page_label_start: i64,
    page_label_offset: i64,
}

fn prepare_context<'a>(document: &'a Value, empty_map: &'a Value) -> DocumentContext<'a> {
    static EMPTY: Value = Value::Null;
    let publishing = document.get("publishing").filter(|p| p.is_object()).unwrap_or(&EMPTY);
    let publishing_ref = if publishing.is_null() { empty_map } else { publishing };
    let theme = Theme::resolve(publishing_ref);
    let title = document.get("title").and_then(Value::as_str).unwrap_or("Untitled").to_string();
    let content: &[Value] = document.get("content").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    let cover_value = publishing_ref.get("coverPage").filter(|c| c.get("enabled").and_then(Value::as_bool) == Some(true));
    let equation_numbering = publishing_ref.get("equationNumbering").and_then(Value::as_bool) != Some(false);
    let numbered = publishing_ref.get("headingNumbering").and_then(Value::as_str).and_then(heading_numbering).map(|(_, d)| d).unwrap_or(0);
    let (page_label_start, page_label_offset) = page_label_params(publishing_ref, cover_value.is_some());
    DocumentContext {
        theme,
        publishing_ref,
        title,
        content,
        cover_value,
        equation_numbering,
        numbered,
        page_label_start,
        page_label_offset,
    }
}

fn new_converter<'a>(ctx: &'a DocumentContext<'a>, resources: &'a Resources, main_id: FileId) -> Converter<'a> {
    let mut c = Converter {
        theme: &ctx.theme,
        publishing: ctx.publishing_ref,
        resources,
        out: String::new(),
        files: vec![],
        diagnostics: vec![],
        math: vec![],
        footnotes: FxHashMap::default(),
        footnote_hashes: FxHashMap::default(),
        targets: FxHashMap::default(),
        citation_keys: FxHashSet::default(),
        heading_text: FxHashMap::default(),
        has_bibliography: false,
        bibliography_done: false,
        equation_numbering: ctx.equation_numbering,
        page_label_start: ctx.page_label_start,
        page_label_offset: ctx.page_label_offset,
        chunk_deps: vec![],
        current_file_id: main_id,
        depth: 0,
        in_box: 0,
        top_level: 6,
        collecting_box: 0,
        current_text: None,
        text: vec![],
    };
    c.out.push_str(&preamble(&ctx.theme, ctx.publishing_ref, &ctx.title, ctx.cover_value.is_some()));
    if c.equation_numbering {
        c.out.push_str("#set math.equation(numbering: \"(1)\", supplement: [Equation])\n");
    }
    c.out.push('\n');
    c
}

fn emit_cover_and_front_matter(c: &mut Converter<'_>, ctx: &DocumentContext<'_>) {
    if let Some(cv) = ctx.cover_value {
        cover(c, cv, &ctx.title, true);
    }
    if let Some(fm) = ctx.publishing_ref.get("frontMatter") {
        let two = ctx.publishing_ref.get("columns").and_then(Value::as_u64) == Some(2);
        front_matter(c, fm, two);
    }
}

fn convert_inner(document: &Value, resources: &Resources, cache: Option<&mut ConvertCache>) -> Converted {
    let empty_map = Value::Object(Map::new());
    let ctx = prepare_context(document, &empty_map);
    let main_id = file_id("/main.typ");

    let Some(cache) = cache else {
        let mut c = new_converter(&ctx, resources, main_id);
        c.collect(ctx.content, ctx.numbered);
        emit_cover_and_front_matter(&mut c, &ctx);
        c.blocks(ctx.content);
        return Converted { source: c.out, files: c.files, diagnostics: c.diagnostics, math: c.math, text: c.text };
    };

    let metas = resolve_metas(ctx.content, cache, None, ctx.numbered, ctx.equation_numbering);
    let mut c = new_converter(&ctx, resources, main_id);
    apply_metas(&mut c, &metas);
    emit_cover_and_front_matter(&mut c, &ctx);

    let prefix_out = std::mem::take(&mut c.out);
    let mut files = std::mem::take(&mut c.files);
    let mut diagnostics = std::mem::take(&mut c.diagnostics);

    let mut theme_hasher = blake3::Hasher::new();
    hash_value(ctx.publishing_ref, &mut theme_hasher);
    let theme_hash = *theme_hasher.finalize().as_bytes();

    let resolved_chunks = resolve_chunks(&mut c, ctx.content, &metas, resources, &theme_hash, cache, false);
    let total_source_len: usize = prefix_out.len() + resolved_chunks.iter().map(|ch| ch.source.len()).sum::<usize>();
    let total_math: usize = resolved_chunks.iter().map(|ch| ch.math.len()).sum();
    let total_text: usize = resolved_chunks.iter().map(|ch| ch.text.len()).sum();

    let mut source = String::with_capacity(total_source_len);
    source.push_str(&prefix_out);
    let mut math = Vec::with_capacity(total_math);
    let mut text = Vec::with_capacity(total_text);
    let mut seen_files: FxHashSet<String> = files.iter().map(|(p, _)| p.clone()).collect();

    for chunk in resolved_chunks {
        let base = source.len();
        source.push_str(&chunk.source);
        for (path, bytes) in &chunk.files {
            if seen_files.insert(path.clone()) {
                files.push((path.clone(), bytes.clone()));
            }
        }
        if !chunk.diagnostics.is_empty() {
            diagnostics.extend(chunk.diagnostics.iter().cloned());
        }
        for m in &chunk.math {
            math.push(MathSpan {
                file_id: main_id,
                range: m.range.start + base..m.range.end + base,
                tex: m.tex.clone(),
                block: m.block,
                node_id: m.node_id.clone(),
            });
        }
        for t in &chunk.text {
            text.push(TextSpan {
                file_id: main_id,
                range: t.range.start + base..t.range.end + base,
                block: t.block.clone(),
                offset: t.offset,
                value: t.value.clone(),
            });
        }
    }

    Converted { source, files, diagnostics, math, text }
}

/// Converts a document into independent virtual chunk files referenced from `/main.typ` via `#include`,
/// so Typst's `comemo` eval cache hits in O(1) for unchanged blocks and keystrokes skip unchanged AST nodes.
pub fn convert_chunked(
    document: &Value,
    resources: &Resources,
    cache: &mut ConvertCache,
    dirty_ids: Option<&FxHashSet<String>>,
) -> ChunkedConverted {
    let empty_map = Value::Object(Map::new());
    let ctx = prepare_context(document, &empty_map);
    let main_id = file_id("/main.typ");

    let metas = resolve_metas(ctx.content, cache, dirty_ids, ctx.numbered, ctx.equation_numbering);
    let mut c = new_converter(&ctx, resources, main_id);
    apply_metas(&mut c, &metas);
    let preamble_len = c.out.len();
    emit_cover_and_front_matter(&mut c, &ctx);

    let mut main_source = std::mem::take(&mut c.out);
    let mut files = std::mem::take(&mut c.files);
    let mut diagnostics = std::mem::take(&mut c.diagnostics);
    // The title block's text spans are in /main.typ itself.
    let main_text = std::mem::take(&mut c.text);

    let mut theme_hasher = blake3::Hasher::new();
    hash_value(ctx.publishing_ref, &mut theme_hasher);
    let theme_hash = *theme_hasher.finalize().as_bytes();

    let mut chunks = resolve_chunks(&mut c, ctx.content, &metas, resources, &theme_hash, cache, true);
    if !main_text.is_empty() {
        // Carried like a chunk with no source of its own, so the editor's span index finds them.
        chunks.insert(0, Arc::new(ChunkSourceData { file_id: main_id, source: String::new(), files: Vec::new(), diagnostics: Vec::new(), math: Vec::new(), text: main_text }));
    }
    let mut active_chunk_ids: FxHashSet<FileId> = FxHashSet::with_capacity_and_hasher(chunks.len(), Default::default());
    let mut seen_files: FxHashSet<String> = files.iter().map(|(p, _)| p.clone()).collect();

    main_source.reserve(chunks.len() * 32 + 8);
    main_source.push_str("#{\n");
    for chunk in &chunks {
        if !chunk.source.is_empty() {
            active_chunk_ids.insert(chunk.file_id);
            writeln!(main_source, "include {}", lit(chunk.file_id.vpath().get_with_slash())).ok();
        }
        for (path, bytes) in &chunk.files {
            if seen_files.insert(path.clone()) {
                files.push((path.clone(), bytes.clone()));
            }
        }
        if !chunk.diagnostics.is_empty() {
            diagnostics.extend(chunk.diagnostics.iter().cloned());
        }
    }
    main_source.push_str("}\n");

    ChunkedConverted {
        main_source,
        preamble_len,
        chunks,
        active_chunk_ids,
        files,
        diagnostics,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn matrices_and_cases_keep_their_delimiters() {
        let m = tex_to_typst("\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}").unwrap();
        assert!(m.contains("delim: \"(\""), "{m}");
        let c = tex_to_typst("\\begin{cases} 1 & x>0 \\\\ 0 & \\text{otherwise} \\end{cases}").unwrap();
        assert!(c.starts_with("cases(1 & x > 0, 0 & "), "{c}");
    }

    #[test]
    fn long_words_get_break_points_and_urls_do_not() {
        let long = "a".repeat(40);
        assert!(break_long_words(&long).contains('\u{200b}'));
        assert_eq!(break_long_words("short words stay"), "short words stay");
        let url = format!("https://example.com/{}", "a".repeat(40));
        assert_eq!(break_long_words(&url), url);
    }

    #[test]
    fn callouts_draw_their_icon_and_a_failed_formula_is_not_numbered() {
        let doc = json!({"title": "T", "content": [
            {"id": "c1", "type": "callout", "variant": "warning", "icon": "warning", "children": [{"text": "Careful"}]},
            {"id": "e1", "type": "equation", "texExpression": "\\frac{1}{", "children": [{"text": ""}]},
            {"id": "e2", "type": "equation", "texExpression": "x^2", "children": [{"text": ""}]},
        ]});
        let out = convert(&doc, &Resources::default());
        assert!(out.source.contains("/icons/callout-warning-d97706.svg"), "{}", out.source);
        assert!(out.files.iter().any(|(path, _)| path.starts_with("/icons/")));
        assert!(out.source.contains("set math.equation(numbering: none)"));
        assert_eq!(out.source.matches("<b-e1>").count(), 0);
        assert_eq!(out.source.matches("<b-e2>").count(), 1);
    }

    #[test]
    fn short_tables_stay_whole_and_long_ones_flow() {
        let row = |n: usize| json!({"type": "tr", "children": [{"type": "td", "children": [{"type": "p", "children": [{"text": format!("r{n}")}]}]}]});
        let table = |id: &str, rows: usize| json!({"type": "table", "id": id, "children": (0..rows).map(row).collect::<Vec<_>>()});
        let doc = json!({"title": "T", "content": [table("short", 7), table("long", 20)]});
        let source = convert(&doc, &Resources::default()).source;
        assert_eq!(source.matches("set block(breakable: false)").count(), 1, "{source}");
        assert!(source.find("set block(breakable: false)").unwrap() < source.find("<b-long>").unwrap());
    }

    #[test]
    fn cells_keep_their_own_background() {
        let cell = |bg: Option<&str>| {
            let mut c = json!({"type": "td", "children": [{"type": "p", "children": [{"text": "x"}]}]});
            if let Some(bg) = bg {
                c["background"] = json!(bg);
            }
            c
        };
        let doc = json!({"title": "T", "content": [{"type": "table", "id": "t", "children": [{"type": "tr", "children": [cell(Some("#FCE4CD")), cell(Some("red")), cell(None)]}]}]});
        let source = convert(&doc, &Resources::default()).source;
        assert_eq!(source.matches("fill: rgb(\"#fce4cd\")").count() + source.matches("fill: rgb(\"#FCE4CD\")").count(), 1, "{source}");
    }

    #[test]
    fn tables_may_break_across_pages() {
        let doc = json!({"title": "T", "content": []});
        assert!(convert(&doc, &Resources::default()).source.contains("figure.where(kind: table): set block(breakable: true)"));
    }

    #[test]
    fn literals_escape_everything() {
        assert_eq!(lit("a \"b\" \\ #c\n"), "\"a \\\"b\\\" \\\\ #c\\n\"");
    }

    #[test]
    fn converts_marks_and_lists() {
        let doc = json!({"title": "T", "content": [
            {"id": "p1", "type": "p", "children": [{"text": "Hi "}, {"text": "bold", "bold": true, "italic": true}]},
            {"id": "l1", "type": "p", "listStyleType": "disc", "indent": 1, "children": [{"text": "one"}]},
            {"id": "l2", "type": "p", "listStyleType": "disc", "indent": 2, "children": [{"text": "nested"}]},
            {"id": "l3", "type": "p", "listStyleType": "decimal", "indent": 1, "children": [{"text": "first"}]},
        ]});
        let out = convert(&doc, &Resources::default());
        assert!(out.source.contains("#emph(strong([#\"bold\"]))"), "{}", out.source);
        assert!(out.source.contains("#list(marker: [#\"•\"]"), "{}", out.source);
        assert!(out.source.contains("#enum(numbering: \"1.\", start: 1"), "{}", out.source);
        assert!(out.source.contains("<b-p1>"));
    }

    #[test]
    fn code_highlighting_can_be_turned_off() {
        let block = |extra: Value| {
            let mut node = json!({"id": "c1", "type": "code_block", "lang": "rust", "children": [{"type": "code_line", "children": [{"text": "let x = 1;"}]}]});
            node.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            convert(&json!({"title": "T", "content": [node]}), &Resources::default()).source
        };
        assert!(block(json!({})).contains("lang: \"rust\""));
        assert!(block(json!({"highlight": true})).contains("lang: \"rust\""));
        assert!(!block(json!({"highlight": false})).contains("lang: \"rust\""));
    }

    #[test]
    fn spaces_symbols_before_brackets() {
        assert_eq!(tex_to_typst(r"a \cdot \left( b \right)").unwrap(), "a dot.op (b)");
        assert_eq!(tex_to_typst(r"\sqrt{x}").unwrap(), "sqrt(x)");
        assert_eq!(tex_to_typst(r"\frac{\partial L}{\partial w}").unwrap(), "(partial L)/(partial w)");
    }

    #[test]
    fn writes_bibtex() {
        let bib = bibtex(&[json!({"key": "smith2020", "type": "article", "title": "A {study}", "authors": ["Smith, Jane", "Doe, John"], "year": 2020, "venue": "J"})]);
        assert!(bib.contains("@article{smith2020,"));
        assert!(bib.contains("author = {Smith, Jane and Doe, John}"));
        assert!(bib.contains("journal = {J}"));
        assert!(bib.contains("title = {{A study}}"));
    }

    #[test]
    fn cached_conversion_matches_full_conversion_across_edits() {
        let mut doc = json!({
            "title": "Cached Test",
            "publishing": {"headingNumbering": "1.1"},
            "content": [
                {"id": "h1", "type": "h1", "children": [{"text": "Intro"}]},
                {"id": "p1", "type": "p", "children": [{"text": "See "}, {"id": "r1", "type": "ref", "target": "h2", "children": [{"text": ""}]}]},
                {"id": "l1", "type": "p", "listStyleType": "disc", "indent": 1, "children": [{"text": "one"}]},
                {"id": "l2", "type": "p", "listStyleType": "disc", "indent": 1, "children": [{"text": "two"}]},
                {"id": "h2", "type": "h2", "children": [{"text": "Methods"}]},
                {"id": "p2", "type": "p", "children": [{"text": "Original body"}]},
            ]
        });
        let resources = Resources::default();
        let mut cache = ConvertCache::default();
        let first = convert_cached(&doc, &resources, &mut cache);
        let full_first = convert(&doc, &resources);
        assert_eq!(first.source, full_first.source);
        assert_eq!(first.text.len(), full_first.text.len());

        // Edit p2 and h2 (which also updates cross-reference target heading)
        doc["content"][5]["children"][0]["text"] = json!("Updated body");
        doc["content"][4]["children"][0]["text"] = json!("Updated Methods");
        let second = convert_cached(&doc, &resources, &mut cache);
        let full_second = convert(&doc, &resources);
        assert_eq!(second.source, full_second.source);
        assert_eq!(second.text.len(), full_second.text.len());
        for (a, b) in second.text.iter().zip(full_second.text.iter()) {
            assert_eq!(a.range, b.range);
            assert_eq!(a.block, b.block);
            assert_eq!(a.offset, b.offset);
            assert_eq!(a.value, b.value);
        }
    }
}

/// The width and height of an SVG's `viewBox` (or `width`/`height`), in its own units.
fn svg_natural_size(bytes: &[u8]) -> Option<(f64, f64)> {
    let head = std::str::from_utf8(&bytes[..bytes.len().min(2048)]).ok()?;
    let attr = |name: &str| -> Option<String> {
        let at = head.find(&format!("{name}=\""))? + name.len() + 2;
        Some(head[at..].split('"').next()?.to_string())
    };
    if let Some(vb) = attr("viewBox") {
        let n: Vec<f64> = vb.split(|c: char| c.is_whitespace() || c == ',').filter(|t| !t.is_empty()).filter_map(|t| t.parse().ok()).collect();
        if n.len() == 4 && n[2] > 0.0 && n[3] > 0.0 {
            return Some((n[2], n[3]));
        }
    }
    let num = |v: String| v.trim_end_matches("px").parse::<f64>().ok().filter(|x| *x > 0.0);
    Some((num(attr("width")?)?, num(attr("height")?)?))
}

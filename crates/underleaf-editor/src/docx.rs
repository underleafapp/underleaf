//! Word documents (`.docx`) read into Underleaf blocks: headings, paragraphs with their marks, links, lists, quotes,
//! code, tables with merged cells, pictures, equations, footnotes and page breaks. Tracked deletions are left out and
//! tracked insertions kept, as Word shows a document with its changes accepted.

use std::collections::{BTreeMap, HashMap};
use std::io::{Cursor, Read};

use roxmltree::{Document as Xml, Node};
use serde_json::{json, Map, Value};

use crate::omml;

/// A part of the package larger than this is refused rather than unpacked (a small zip can hold gigabytes).
const MAX_PART: u64 = 100 * 1024 * 1024;
/// Blocks nested in blocks (tables in cells, content controls) are read to this depth.
const MAX_DEPTH: usize = 24;
const EMU_PER_PIXEL: f64 = 9525.0;

const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const W_STRICT: &str = "http://purl.oclc.org/ooxml/wordprocessingml/main";
const MATH: &str = "http://schemas.openxmlformats.org/officeDocument/2006/math";
const MATH_STRICT: &str = "http://purl.oclc.org/ooxml/officeDocument/math";

pub struct Docx {
    pub content: Vec<Value>,
    /// The text of a paragraph in Word's Title style, or of an opening first-level heading.
    pub title: Option<String>,
    /// Pictures by file name; blocks name them `assets/<name>`.
    pub assets: BTreeMap<String, Vec<u8>>,
}

type Zip<'a> = zip::ZipArchive<Cursor<&'a [u8]>>;

fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}

fn part(zip: &mut Zip, name: &str) -> Option<Vec<u8>> {
    let file = zip.by_name(name).ok()?;
    let mut out = vec![];
    file.take(MAX_PART + 1).read_to_end(&mut out).ok()?;
    (out.len() as u64 <= MAX_PART).then_some(out)
}

fn xml_part(zip: &mut Zip, name: &str) -> Option<String> {
    let bytes = part(zip, name)?;
    Some(String::from_utf8(bytes).ok()?.trim_start_matches('\u{feff}').to_string())
}

fn is_word(node: Node) -> bool {
    matches!(node.tag_name().namespace(), Some(W | W_STRICT))
}

pub(crate) fn is_math(node: Node) -> bool {
    matches!(node.tag_name().namespace(), Some(MATH | MATH_STRICT))
}

/// An attribute by its local name: Word writes `w:val`, some other programs `val`.
pub(crate) fn attribute<'a>(node: Node<'a, '_>, name: &str) -> Option<&'a str> {
    node.attributes().find(|a| a.name() == name).map(|a| a.value())
}

fn child<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    node.children().find(|c| is_word(*c) && c.tag_name().name() == name)
}

fn child_value<'a>(node: Node<'a, '_>, name: &str) -> Option<&'a str> {
    child(node, name).and_then(|c| attribute(c, "val"))
}

/// A switch such as `<w:b/>`: on unless its value says otherwise; `None` when the element is absent.
fn switch(properties: Node, name: &str) -> Option<bool> {
    let node = child(properties, name)?;
    Some(!matches!(attribute(node, "val"), Some("0" | "false" | "off" | "none")))
}

#[derive(Clone, Default, PartialEq)]
struct Marks {
    bold: bool,
    italic: bool,
    underline: bool,
    strike: bool,
    vertical: Option<&'static str>,
}

impl Marks {
    /// These marks with what `properties` (`w:rPr`) turns on or off.
    fn with(&self, properties: Node) -> Marks {
        let mut marks = self.clone();
        let set = |name: &str, mark: &mut bool| {
            if let Some(on) = switch(properties, name) {
                *mark = on;
            }
        };
        set("b", &mut marks.bold);
        set("i", &mut marks.italic);
        set("u", &mut marks.underline);
        set("strike", &mut marks.strike);
        match child_value(properties, "vertAlign") {
            Some("superscript") => marks.vertical = Some("superscript"),
            Some("subscript") => marks.vertical = Some("subscript"),
            Some(_) => marks.vertical = None,
            None => {}
        }
        marks
    }

    fn text(&self, text: &str) -> Value {
        let mut leaf = Map::new();
        for (on, name) in [(self.bold, "bold"), (self.italic, "italic"), (self.underline, "underline"), (self.strike, "strikethrough")] {
            if on {
                leaf.insert(name.into(), json!(true));
            }
        }
        if let Some(vertical) = self.vertical {
            leaf.insert(vertical.into(), json!(true));
        }
        leaf.insert("text".into(), json!(text));
        Value::Object(leaf)
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    Body,
    Title,
    Heading(u8),
    Quote,
    Code,
    Caption,
}

#[derive(Clone, Default)]
struct Style {
    name: String,
    based_on: Option<String>,
    outline: Option<u8>,
    numbering: Option<(String, usize)>,
    align: Option<&'static str>,
    marks: Marks,
}

struct Level {
    format: String,
    start: u64,
}

struct Reader<'z> {
    zip: Zip<'z>,
    styles: HashMap<String, Style>,
    default_style: Option<String>,
    /// List levels by numbering id.
    lists: HashMap<String, HashMap<usize, Level>>,
    /// The last number given, by numbering id and level.
    counters: HashMap<(String, usize), u64>,
    links: HashMap<String, String>,
    assets: BTreeMap<String, Vec<u8>>,
    /// Pictures already read, by their part in the package.
    pictures: HashMap<String, String>,
    footnotes: Vec<String>,
    title: Option<String>,
}

pub fn is_docx(bytes: &[u8]) -> bool {
    bytes.starts_with(b"PK") && zip::ZipArchive::new(Cursor::new(bytes)).is_ok_and(|mut zip| zip.by_name("word/document.xml").is_ok())
}

pub fn read_docx(bytes: &[u8]) -> Result<Docx, String> {
    let not_word = || "This is not a Word document (.docx). Save an older .doc file as .docx in Word first.".to_string();
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| not_word())?;
    let source = xml_part(&mut zip, "word/document.xml").ok_or_else(not_word)?;
    let damaged = |_| "This Word document is damaged and can't be read.".to_string();
    let xml = Xml::parse(&source).map_err(damaged)?;
    let mut reader = Reader {
        styles: HashMap::new(),
        default_style: None,
        lists: HashMap::new(),
        counters: HashMap::new(),
        links: relationships(&mut zip, "word/_rels/document.xml.rels"),
        assets: BTreeMap::new(),
        pictures: HashMap::new(),
        footnotes: vec![],
        title: None,
        zip,
    };
    reader.read_styles();
    reader.read_numbering();
    let body = xml.root_element().children().find(|n| is_word(*n) && n.tag_name().name() == "body").ok_or_else(not_word)?;
    let mut content = vec![];
    reader.blocks(body, &mut content, 0);
    reader.append_footnotes(&mut content);
    let title = reader.title.take().or_else(|| content.first().filter(|n| n["type"] == "h1").map(plain_text)).map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    if content.is_empty() {
        content.push(paragraph("p", vec![]));
    }
    Ok(Docx { content, title, assets: reader.assets })
}

fn relationships(zip: &mut Zip, name: &str) -> HashMap<String, String> {
    let Some(source) = xml_part(zip, name) else { return HashMap::new() };
    let Ok(xml) = Xml::parse(&source) else { return HashMap::new() };
    xml.root_element().children().filter_map(|r| Some((attribute(r, "Id")?.to_string(), attribute(r, "Target")?.to_string()))).collect()
}

pub(crate) fn plain_text(node: &Value) -> String {
    if let Some(text) = node["text"].as_str() {
        return text.to_string();
    }
    node["children"].as_array().map(|c| c.iter().map(plain_text).collect()).unwrap_or_default()
}

fn paragraph(kind: &str, mut children: Vec<Value>) -> Value {
    if children.is_empty() {
        children.push(json!({ "text": "" }));
    }
    json!({ "type": kind, "id": id(), "children": children })
}

fn alignment(value: Option<&str>) -> Option<&'static str> {
    match value? {
        "center" => Some("center"),
        "right" | "end" => Some("right"),
        "both" | "distribute" => Some("justify"),
        "left" | "start" => Some("left"),
        _ => None,
    }
}

fn list_style(format: &str, level: usize) -> &'static str {
    match format {
        "bullet" => ["disc", "circle", "square"][level % 3],
        "lowerLetter" => "lower-alpha",
        "upperLetter" => "upper-alpha",
        "lowerRoman" => "lower-roman",
        "upperRoman" => "upper-roman",
        _ => "decimal",
    }
}

/// One line of blocks and inline content: a paragraph's runs, cut where a picture, equation or page break stands alone.
#[derive(Default)]
struct Line {
    pieces: Vec<Piece>,
}

enum Piece {
    Inline(Value),
    Block(Value),
}

impl Line {
    fn text(&mut self, marks: &Marks, text: &str) {
        if text.is_empty() {
            return;
        }
        let leaf = marks.text(text);
        // Word cuts a sentence into many runs; those that look the same are one text here.
        if let Some(Piece::Inline(Value::Object(last))) = self.pieces.last_mut() {
            let same = last.contains_key("text") && leaf.as_object().is_some_and(|new| new.len() == last.len() && new.keys().all(|k| last.contains_key(k)));
            if same {
                let joined = format!("{}{text}", last["text"].as_str().unwrap_or_default());
                last.insert("text".into(), json!(joined));
                return;
            }
        }
        self.pieces.push(Piece::Inline(leaf));
    }

    /// The inline content on its own (inside a link), with anything that is a block left out.
    fn link(&mut self, url: &str, words: &mut Vec<Value>) {
        if !words.is_empty() {
            self.pieces.push(Piece::Inline(json!({ "type": "a", "url": url, "id": id(), "children": std::mem::take(words) })));
        }
    }
}

impl Reader<'_> {
    fn read_styles(&mut self) {
        let Some(source) = xml_part(&mut self.zip, "word/styles.xml") else { return };
        let Ok(xml) = Xml::parse(&source) else { return };
        for node in xml.root_element().children().filter(|n| is_word(*n) && n.tag_name().name() == "style") {
            let Some(key) = attribute(node, "styleId") else { continue };
            let mut style = Style { name: child_value(node, "name").unwrap_or(key).to_lowercase(), based_on: child_value(node, "basedOn").map(String::from), ..Default::default() };
            if let Some(p) = child(node, "pPr") {
                style.outline = child_value(p, "outlineLvl").and_then(|v| v.parse().ok());
                style.numbering = numbering_of(p);
                style.align = alignment(child_value(p, "jc"));
            }
            // A heading's or title's own look is the document theme's; only a character style's marks are content.
            if let (Some("character"), Some(r)) = (attribute(node, "type"), child(node, "rPr")) {
                style.marks = Marks::default().with(r);
            }
            if attribute(node, "type") == Some("paragraph") && matches!(attribute(node, "default"), Some("1" | "true")) {
                self.default_style = Some(key.to_string());
            }
            self.styles.insert(key.to_string(), style);
        }
    }

    /// A style and those it is based on, nearest first.
    fn style_chain(&self, key: Option<&str>) -> Vec<&Style> {
        let mut out = vec![];
        let mut next = key.or(self.default_style.as_deref()).and_then(|k| self.styles.get(k));
        while let Some(style) = next {
            out.push(style);
            if out.len() > 16 {
                break;
            }
            next = style.based_on.as_deref().and_then(|k| self.styles.get(k));
        }
        out
    }

    fn read_numbering(&mut self) {
        let Some(source) = xml_part(&mut self.zip, "word/numbering.xml") else { return };
        let Ok(xml) = Xml::parse(&source) else { return };
        let levels = |node: Node| -> HashMap<usize, Level> {
            node.children()
                .filter(|n| is_word(*n) && n.tag_name().name() == "lvl")
                .filter_map(|n| {
                    let level = attribute(n, "ilvl")?.parse().ok()?;
                    let start = child_value(n, "start").and_then(|v| v.parse().ok()).unwrap_or(1);
                    Some((level, Level { format: child_value(n, "numFmt").unwrap_or("decimal").to_string(), start }))
                })
                .collect()
        };
        let named = |name: &'static str| xml.root_element().children().filter(move |n| is_word(*n) && n.tag_name().name() == name);
        for list in named("num") {
            let (Some(key), Some(from)) = (attribute(list, "numId"), child_value(list, "abstractNumId")) else { continue };
            let Some(definition) = named("abstractNum").find(|n| attribute(*n, "abstractNumId") == Some(from)) else { continue };
            let mut found = levels(definition);
            for change in list.children().filter(|n| is_word(*n) && n.tag_name().name() == "lvlOverride") {
                let Some(level) = attribute(change, "ilvl").and_then(|v| v.parse::<usize>().ok()) else { continue };
                found.extend(levels(change));
                if let (Some(start), Some(level)) = (child_value(change, "startOverride").and_then(|v| v.parse().ok()), found.get_mut(&level)) {
                    level.start = start;
                }
            }
            self.lists.insert(key.to_string(), found);
        }
    }

    fn blocks(&mut self, parent: Node, out: &mut Vec<Value>, depth: usize) {
        if depth > MAX_DEPTH {
            return;
        }
        for node in parent.children().filter(|n| n.is_element()) {
            match node.tag_name().name() {
                "p" if is_word(node) => self.paragraph(node, out),
                "tbl" if is_word(node) => {
                    if let Some(table) = self.table(node, depth) {
                        out.push(table);
                    }
                }
                "del" | "moveFrom" | "sectPr" => {}
                "sdt" | "sdtContent" | "ins" | "moveTo" | "customXml" | "smartTag" => self.blocks(node, out, depth + 1),
                "oMathPara" if is_math(node) => out.extend(equations(node)),
                _ => {}
            }
        }
    }

    fn paragraph(&mut self, node: Node, out: &mut Vec<Value>) {
        let properties = child(node, "pPr");
        let chain = self.style_chain(properties.and_then(|p| child_value(p, "pStyle")));
        let kind = kind_of(&chain, properties);
        let align = properties.and_then(|p| child_value(p, "jc")).map_or_else(|| chain.iter().find_map(|s| s.align), |v| alignment(Some(v)));
        let numbering = properties.and_then(numbering_of).or_else(|| {
            chain.iter().find_map(|s| s.numbering.clone())
        });
        let mut line = Line::default();
        self.inline(node, &Marks::default(), &mut line, 0);

        let list = match (&numbering, kind) {
            (Some((list, level)), Kind::Body) if list != "0" => self.list_item(list, *level),
            _ => None,
        };
        let mut text: Vec<Value> = vec![];
        let mut wrote = false;
        let mut finish = |reader: &mut Self, text: &mut Vec<Value>, out: &mut Vec<Value>| {
            let written: String = text.iter().map(plain_text).collect();
            let has_content = !written.trim().is_empty() || text.iter().any(|n| n.get("type").is_some());
            let children = std::mem::take(text);
            if !has_content {
                return;
            }
            let first = !std::mem::replace(&mut wrote, true);
            let mut block = match kind {
                Kind::Title | Kind::Heading(_) => {
                    if kind == Kind::Title && reader.title.is_none() {
                        reader.title = Some(written.trim().to_string());
                    }
                    let level = if let Kind::Heading(level) = kind { level } else { 1 };
                    paragraph(&format!("h{level}"), children)
                }
                Kind::Quote => {
                    let inner = paragraph("p", children);
                    // Quoted paragraphs one after another are one quote.
                    if let Some(last) = out.last_mut().filter(|n| n["type"] == "blockquote") {
                        if let Some(list) = last["children"].as_array_mut() {
                            list.push(inner);
                        }
                        return;
                    }
                    json!({ "type": "blockquote", "id": id(), "children": [inner] })
                }
                Kind::Code => {
                    let lines = written.split('\n').map(|l| json!({ "type": "code_line", "id": id(), "children": [{ "text": l }] }));
                    if let Some(list) = out.last_mut().filter(|n| n["type"] == "code_block").and_then(|n| n["children"].as_array_mut()) {
                        list.extend(lines);
                        return;
                    }
                    json!({ "type": "code_block", "id": id(), "children": lines.collect::<Vec<_>>() })
                }
                Kind::Caption => {
                    // Under a picture or a table, Word's caption is that figure's own.
                    if let Some(figure) = out.last_mut().filter(|n| matches!(n["type"].as_str(), Some("img" | "table")) && n.get("caption").is_none()) {
                        let words = without_number(&written);
                        if !words.is_empty() {
                            figure["caption"] = json!([{ "text": words }]);
                        }
                        return;
                    }
                    paragraph("p", children)
                }
                Kind::Body => paragraph("p", children),
            };
            if let (Some(item), Kind::Body, true) = (&list, kind, first) {
                for (key, value) in item {
                    block[key] = value.clone();
                }
            }
            if let (Some(align), Kind::Body | Kind::Caption | Kind::Title | Kind::Heading(_)) = (align, kind) {
                if align != "left" {
                    block["align"] = json!(align);
                }
            }
            out.push(block);
        };
        for piece in line.pieces {
            match piece {
                Piece::Inline(value) => text.push(value),
                Piece::Block(value) => {
                    finish(self, &mut text, out);
                    out.push(value);
                }
            }
        }
        finish(self, &mut text, out);
    }

    /// The list fields of the next item of `list` at `level`: its marker, its depth and, when numbered, its number.
    fn list_item(&mut self, list: &str, level: usize) -> Option<Map<String, Value>> {
        let level = level.min(8);
        let (format, start) = self.lists.get(list).and_then(|l| l.get(&level)).map(|l| (l.format.clone(), l.start)).unwrap_or(("bullet".into(), 1));
        if format == "none" {
            return None;
        }
        let number = self.counters.get(&(list.to_string(), level)).map_or(start, |n| n + 1).max(1);
        self.counters.insert((list.to_string(), level), number);
        // An item starts the levels under it again.
        self.counters.retain(|(l, deep), _| l != list || *deep <= level);
        let mut item = Map::new();
        item.insert("indent".into(), json!(level + 1));
        item.insert("listStyleType".into(), json!(list_style(&format, level)));
        if format != "bullet" {
            item.insert("listStart".into(), json!(number));
        }
        Some(item)
    }

    fn inline(&mut self, parent: Node, marks: &Marks, line: &mut Line, depth: usize) {
        if depth > MAX_DEPTH {
            return;
        }
        for node in parent.children().filter(|n| n.is_element()) {
            if is_math(node) {
                match node.tag_name().name() {
                    "oMath" => {
                        let tex = omml::to_tex(node);
                        if !tex.is_empty() {
                            line.pieces.push(Piece::Inline(json!({ "type": "inline_equation", "texExpression": tex, "id": id(), "children": [{ "text": "" }] })));
                        }
                    }
                    "oMathPara" => line.pieces.extend(equations(node).into_iter().map(Piece::Block)),
                    _ => {}
                }
                continue;
            }
            match node.tag_name().name() {
                "r" => self.run(node, marks, line),
                "hyperlink" => {
                    let url = attribute(node, "id").and_then(|key| self.links.get(key)).filter(|url| is_web_link(url)).cloned();
                    let mut inner = Line::default();
                    self.inline(node, marks, &mut inner, depth + 1);
                    match url {
                        Some(url) => {
                            // Word underlines links with a style or by hand; here the link itself shows that. A link
                            // holds only text here: a picture or an equation in it stands on its own, between its words.
                            let mut words = vec![];
                            for piece in inner.pieces {
                                match piece {
                                    Piece::Inline(leaf) if leaf.get("text").is_some() => words.push(without_underline(leaf)),
                                    other => {
                                        line.link(&url, &mut words);
                                        line.pieces.push(other);
                                    }
                                }
                            }
                            line.link(&url, &mut words);
                        }
                        None => line.pieces.extend(inner.pieces),
                    }
                }
                "del" | "moveFrom" | "pPr" => {}
                "ins" | "moveTo" | "smartTag" | "sdt" | "sdtContent" | "fldSimple" | "customXml" | "dir" | "bdo" => self.inline(node, marks, line, depth + 1),
                _ => {}
            }
        }
    }

    fn run(&mut self, run: Node, marks: &Marks, line: &mut Line) {
        let mut marks = marks.clone();
        if let Some(properties) = child(run, "rPr") {
            // Hidden text is hidden in Word too.
            if switch(properties, "vanish") == Some(true) {
                return;
            }
            if let Some(style) = child_value(properties, "rStyle").and_then(|key| self.styles.get(key)) {
                let from = &style.marks;
                marks.bold |= from.bold;
                marks.italic |= from.italic;
                marks.strike |= from.strike;
                marks.underline |= from.underline;
                marks.vertical = marks.vertical.or(from.vertical);
            }
            marks = marks.with(properties);
        }
        for node in run.children().filter(|n| n.is_element()) {
            match node.tag_name().name() {
                "t" => line.text(&marks, node.text().unwrap_or_default()),
                "tab" => line.text(&marks, "\t"),
                "cr" => line.text(&marks, "\n"),
                "noBreakHyphen" => line.text(&marks, "\u{2011}"),
                "br" => match attribute(node, "type") {
                    Some("page") => line.pieces.push(Piece::Block(json!({ "type": "pagebreak", "id": id(), "children": [{ "text": "" }] }))),
                    Some("column") => {}
                    _ => line.text(&marks, "\n"),
                },
                "footnoteReference" | "endnoteReference" => {
                    if let Some(key) = attribute(node, "id") {
                        let key = format!("{}:{key}", if node.tag_name().name() == "footnoteReference" { "footnotes" } else { "endnotes" });
                        let number = self.footnotes.iter().position(|k| *k == key).unwrap_or_else(|| {
                            self.footnotes.push(key);
                            self.footnotes.len() - 1
                        }) + 1;
                        line.pieces.push(Piece::Inline(json!({ "type": "footnoteReference", "identifier": number.to_string(), "id": id(), "children": [{ "text": "" }] })));
                    }
                }
                "drawing" | "pict" | "object" => self.pictures_in(node, line),
                // A newer drawing with an older copy beside it: one of the two, whichever holds a picture.
                "AlternateContent" => {
                    for branch in node.children().filter(|n| n.is_element()) {
                        let before = line.pieces.len();
                        self.pictures_in(branch, line);
                        if line.pieces.len() > before {
                            break;
                        }
                    }
                }
                _ => {}
            }
        }
    }

    fn pictures_in(&mut self, drawing: Node, line: &mut Line) {
        let width = drawing.descendants().find(|n| n.tag_name().name() == "extent").and_then(|n| attribute(n, "cx")?.parse::<f64>().ok()).map(|cx| (cx / EMU_PER_PIXEL).round()).filter(|w| (8.0..=4000.0).contains(w));
        let alt = drawing.descendants().find(|n| n.tag_name().name() == "docPr").and_then(|n| attribute(n, "descr")).map(str::trim).filter(|t| !t.is_empty());
        let keys: Vec<&str> = drawing
            .descendants()
            .filter_map(|n| match n.tag_name().name() {
                "blip" => attribute(n, "embed"),
                "imagedata" => attribute(n, "id"),
                _ => None,
            })
            .collect();
        for key in keys {
            let Some(target) = self.links.get(key).cloned() else { continue };
            line.pieces.push(Piece::Block(match self.picture(&target) {
                Some(name) => {
                    let mut image = json!({ "type": "img", "url": format!("assets/{name}"), "id": id(), "children": [{ "text": "" }] });
                    if let Some(width) = width {
                        image["width"] = json!(width);
                    }
                    if let Some(alt) = alt {
                        image["alt"] = json!(alt.chars().take(1000).collect::<String>());
                    }
                    image
                }
                // Said in the document, so a missing figure is not found out later in print.
                None => paragraph("p", vec![json!({ "text": "A picture here could not be imported from Word.", "italic": true })]),
            }));
        }
    }

    /// The asset name of a picture in the package, or `None` for a kind a page can't show (EMF, WMF, TIFF).
    fn picture(&mut self, target: &str) -> Option<String> {
        if let Some(name) = self.pictures.get(target) {
            return Some(name.clone());
        }
        let place = if let Some(absolute) = target.strip_prefix('/') { absolute.to_string() } else { format!("word/{target}") };
        let bytes = part(&mut self.zip, &place)?;
        let extension = picture_extension(&bytes)?;
        let name = format!("image-{}.{extension}", self.assets.len() + 1);
        self.assets.insert(name.clone(), bytes);
        self.pictures.insert(target.to_string(), name.clone());
        Some(name)
    }

    fn table(&mut self, table: Node, depth: usize) -> Option<Value> {
        let look = child(table, "tblPr").and_then(|p| child(p, "tblLook"));
        let first_row_is_head = look.is_some_and(|l| {
            attribute(l, "firstRow").map(|v| v == "1" || v == "true").or_else(|| attribute(l, "val").and_then(|v| u32::from_str_radix(v, 16).ok()).map(|bits| bits & 0x20 != 0)).unwrap_or(false)
        });
        let mut rows: Vec<Vec<Value>> = vec![];
        // The cell each column's vertical merge started in, as (row, cell).
        let mut merges: HashMap<usize, (usize, usize)> = HashMap::new();
        for row in descend_wrapped(table, "tr") {
            let properties = child(row, "trPr");
            if properties.is_some_and(|p| child(p, "del").is_some()) {
                continue;
            }
            let head = properties.and_then(|p| switch(p, "tblHeader")).unwrap_or(false) || (rows.is_empty() && first_row_is_head);
            let mut cells: Vec<Value> = vec![];
            let mut column = properties.and_then(|p| child_value(p, "gridBefore")).and_then(|v| v.parse().ok()).unwrap_or(0usize).min(64);
            for _ in 0..column {
                cells.push(json!({ "type": "td", "id": id(), "children": [paragraph("p", vec![])] }));
            }
            for cell in descend_wrapped(row, "tc") {
                let properties = child(cell, "tcPr");
                let span = properties.and_then(|p| child_value(p, "gridSpan")).and_then(|v| v.parse::<usize>().ok()).unwrap_or(1).clamp(1, 64);
                let merge = properties.and_then(|p| child(p, "vMerge"));
                if merge.is_some_and(|m| attribute(m, "val") != Some("restart")) {
                    if let Some((r, c)) = merges.get(&column).copied() {
                        let grown = rows[r][c]["rowSpan"].as_u64().unwrap_or(1) + 1;
                        rows[r][c]["rowSpan"] = json!(grown);
                        column += span;
                        continue;
                    }
                }
                let mut children = vec![];
                self.blocks(cell, &mut children, depth + 1);
                let mut children = flatten_cell(children);
                if children.is_empty() {
                    children.push(paragraph("p", vec![]));
                }
                let mut value = json!({ "type": if head { "th" } else { "td" }, "id": id(), "children": children });
                if span > 1 {
                    value["colSpan"] = json!(span);
                }
                if merge.is_some() {
                    merges.insert(column, (rows.len(), cells.len()));
                } else {
                    merges.remove(&column);
                }
                cells.push(value);
                column += span;
            }
            if cells.is_empty() {
                // Every cell of this row belongs to the ones above: the row itself is only their height.
                for (r, c) in merges.values() {
                    if let Some(span) = rows[*r][*c]["rowSpan"].as_u64().filter(|s| *s > 1) {
                        rows[*r][*c]["rowSpan"] = json!(span - 1);
                    }
                }
                continue;
            }
            rows.push(cells);
        }
        if rows.is_empty() {
            return None;
        }
        let rows: Vec<Value> = rows.into_iter().map(|cells| json!({ "type": "tr", "id": id(), "children": cells })).collect();
        Some(json!({ "type": "table", "id": id(), "children": rows }))
    }

    /// The notes the text refers to, in the order it does.
    fn append_footnotes(&mut self, content: &mut Vec<Value>) {
        let wanted = self.footnotes.clone();
        for (kind, element) in [("footnotes", "footnote"), ("endnotes", "endnote")] {
            if !wanted.iter().any(|k| k.starts_with(kind)) {
                continue;
            }
            let Some(source) = xml_part(&mut self.zip, &format!("word/{kind}.xml")) else { continue };
            let Ok(xml) = Xml::parse(&source) else { continue };
            let links = relationships(&mut self.zip, &format!("word/_rels/{kind}.xml.rels"));
            let of_document = std::mem::replace(&mut self.links, links);
            for (index, key) in wanted.iter().enumerate() {
                let Some(key) = key.strip_prefix(kind).and_then(|k| k.strip_prefix(':')) else { continue };
                let Some(note) = xml.root_element().children().find(|n| n.tag_name().name() == element && attribute(*n, "id") == Some(key)) else { continue };
                let mut children = vec![];
                self.blocks(note, &mut children, 1);
                let mut children = flatten_cell(children);
                // Word puts a space between the note's number and its text.
                if let Some(first) = children.first_mut().and_then(|p| p["children"].get_mut(0)) {
                    if let Some(text) = first["text"].as_str().map(|t| t.trim_start().to_string()) {
                        first["text"] = json!(text);
                    }
                }
                if children.is_empty() {
                    children.push(paragraph("p", vec![]));
                }
                content.push(json!({ "type": "footnoteDefinition", "identifier": (index + 1).to_string(), "id": id(), "children": children }));
            }
            self.links = of_document;
        }
    }
}

fn numbering_of(properties: Node) -> Option<(String, usize)> {
    let numbering = child(properties, "numPr")?;
    Some((child_value(numbering, "numId")?.to_string(), child_value(numbering, "ilvl").and_then(|v| v.parse().ok()).unwrap_or(0)))
}

fn kind_of(chain: &[&Style], properties: Option<Node>) -> Kind {
    if let Some(level) = properties.and_then(|p| child_value(p, "outlineLvl")).and_then(|v| v.parse::<u8>().ok()) {
        return if level < 9 { Kind::Heading((level + 1).min(6)) } else { Kind::Body };
    }
    for style in chain {
        let name = style.name.as_str();
        if let Some(level) = name.strip_prefix("heading ").and_then(|n| n.trim().parse::<u8>().ok()) {
            return Kind::Heading(level.clamp(1, 6));
        }
        match name {
            "title" => return Kind::Title,
            "quote" | "intense quote" | "block text" => return Kind::Quote,
            "caption" => return Kind::Caption,
            "html preformatted" | "source code" | "code" | "code block" | "macro text" | "plain text" => return Kind::Code,
            _ => {}
        }
        if let Some(level) = style.outline.filter(|l| *l < 9) {
            return Kind::Heading((level + 1).min(6));
        }
    }
    Kind::Body
}

/// Rows of a table or cells of a row, also those inside content controls or tracked insertions.
fn descend_wrapped<'a, 'i>(parent: Node<'a, 'i>, name: &str) -> Vec<Node<'a, 'i>> {
    fn walk<'a, 'i>(parent: Node<'a, 'i>, name: &str, depth: usize, out: &mut Vec<Node<'a, 'i>>) {
        for node in parent.children().filter(|n| is_word(*n)) {
            let tag = node.tag_name().name();
            if tag == name {
                out.push(node);
            } else if depth < 8 && matches!(tag, "sdt" | "sdtContent" | "ins" | "customXml") {
                walk(node, name, depth + 1, out);
            }
        }
    }
    let mut out = vec![];
    walk(parent, name, 0, &mut out);
    out
}

/// What a table cell or a note can hold: a table inside it becomes its cells' paragraphs, a page break goes.
fn flatten_cell(blocks: Vec<Value>) -> Vec<Value> {
    let mut out = vec![];
    for block in blocks {
        match block["type"].as_str() {
            Some("pagebreak") => {}
            Some("table") => {
                for row in block["children"].as_array().into_iter().flatten() {
                    for cell in row["children"].as_array().into_iter().flatten() {
                        out.extend(cell["children"].as_array().cloned().unwrap_or_default());
                    }
                }
            }
            _ => out.push(block),
        }
    }
    out
}

fn equations(paragraph: Node) -> Vec<Value> {
    paragraph
        .children()
        .filter(|n| is_math(*n) && n.tag_name().name() == "oMath")
        .map(omml::to_tex)
        .filter(|tex| !tex.is_empty())
        .map(|tex| json!({ "type": "equation", "texExpression": tex, "id": id(), "children": [{ "text": "" }] }))
        .collect()
}

fn without_underline(mut leaf: Value) -> Value {
    if let Some(map) = leaf.as_object_mut() {
        map.remove("underline");
    }
    leaf
}

/// "Figure 3: A caption" without the number, which the document gives its figures itself.
fn without_number(text: &str) -> String {
    let text = text.trim();
    let mut words = text.splitn(3, char::is_whitespace);
    let (label, number, rest) = (words.next().unwrap_or(""), words.next().unwrap_or(""), words.next().unwrap_or(""));
    let numbered = matches!(label.to_lowercase().as_str(), "figure" | "fig." | "table") && number.starts_with(|c: char| c.is_ascii_digit()) && number.chars().all(|c| c.is_ascii_digit() || matches!(c, '.' | ':' | '-'));
    if numbered { rest.trim_start_matches([':', '.', '-', '–', ' ']).to_string() } else { text.to_string() }
}

fn is_web_link(url: &str) -> bool {
    let url = url.to_ascii_lowercase();
    ["http://", "https://", "mailto:", "tel:"].iter().any(|scheme| url.starts_with(scheme))
}

/// The extension for a picture a page can show, told by its first bytes.
pub(crate) fn picture_extension(bytes: &[u8]) -> Option<&'static str> {
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(512)]).to_ascii_lowercase();
    Some(match bytes {
        b if b.starts_with(b"\x89PNG") => "png",
        b if b.starts_with(&[0xFF, 0xD8, 0xFF]) => "jpg",
        b if b.starts_with(b"GIF8") => "gif",
        b if b.starts_with(b"BM") => "bmp",
        b if b.len() >= 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" => "webp",
        b if b.len() >= 12 && &b[4..8] == b"ftyp" && matches!(&b[8..12], b"avif" | b"avis") => "avif",
        _ if head.contains("<svg") => "svg",
        _ => return None,
    })
}

//! Markdown and Word files brought into the library.

use std::io::{Cursor, Write};
use std::path::Path;

use serde_json::Value;
use underleaf_editor::library::Library;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n rest of a picture";
const NAMESPACES: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing""#;

fn docx(body: &str, more: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(vec![]));
    let options = zip::write::SimpleFileOptions::default();
    let document = format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><w:document {NAMESPACES}><w:body>{body}<w:sectPr/></w:body></w:document>");
    zip.start_file("word/document.xml", options).unwrap();
    zip.write_all(document.as_bytes()).unwrap();
    for (name, bytes) in more {
        zip.start_file(*name, options).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

fn import(root: &Path, bytes: &[u8], name: &str, folder: Option<&Path>) -> Value {
    let path = Library::new(root).import(bytes, name, folder).unwrap();
    serde_json::from_slice(&std::fs::read(root.join(path)).unwrap()).unwrap()
}

fn text(node: &Value) -> String {
    node["text"].as_str().map(String::from).unwrap_or_else(|| node["children"].as_array().map(|c| c.iter().map(text).collect()).unwrap_or_default())
}

fn kinds(document: &Value) -> Vec<String> {
    document["content"].as_array().unwrap().iter().map(|n| n["type"].as_str().unwrap().to_string()).collect()
}

const STYLES: &str = r#"
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Kop1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Mine"><w:name w:val="My heading"/><w:basedOn w:val="Kop1"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/></w:style>
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Source Code"/></w:style>
<w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style>"#;

const NUMBERING: &str = r#"
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>"#;

fn word_part(name: &str, inner: &str) -> Vec<u8> {
    format!("<w:{name} {NAMESPACES}>{inner}</w:{name}>").into_bytes()
}

fn styled(style: &str, words: &str) -> String {
    format!(r#"<w:p><w:pPr><w:pStyle w:val="{style}"/></w:pPr><w:r><w:t>{words}</w:t></w:r></w:p>"#)
}

fn item(list: u8, level: u8, words: &str) -> String {
    format!(r#"<w:p><w:pPr><w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="{list}"/></w:numPr></w:pPr><w:r><w:t>{words}</w:t></w:r></w:p>"#)
}

#[test]
#[ignore = "Word (.docx) import is temporarily disabled"]
fn a_word_document_keeps_its_structure() {
    let dir = tempfile::tempdir().unwrap();
    let body = [
        styled("Title", "Field report"),
        styled("Mine", "Findings"),
        r#"<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve">One </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>bo</w:t></w:r><w:r><w:rPr><w:b w:val="1"/></w:rPr><w:t>ld</w:t></w:r><w:r><w:rPr><w:rStyle w:val="Strong"/><w:i/></w:rPr><w:t> both</w:t></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:ins><w:r><w:t> kept</w:t></w:r></w:ins><w:hyperlink r:id="rId1"><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>link</w:t></w:r></w:hyperlink><w:r><w:footnoteReference w:id="2"/></w:r></w:p>"#.into(),
        "<w:p/>".into(),
        item(1, 0, "dot"), item(1, 1, "deeper"),
        item(2, 0, "first"), item(2, 1, "a"), item(2, 1, "b"), item(2, 0, "second"), item(2, 1, "a again"),
        styled("Quote", "Said"), styled("Quote", "twice"),
        styled("Code", "let x = 1"), styled("Code", "let y = 2"),
        r#"<w:p><w:r><w:t>Before</w:t></w:r><w:r><w:drawing><wp:inline><wp:extent cx="1905000" cy="952500"/><wp:docPr id="1" name="x" descr="A chart"/><a:blip r:embed="rId2"/></wp:inline></w:drawing></w:r><w:r><w:br w:type="page"/></w:r><w:r><w:t>After</w:t></w:r></w:p>"#.into(),
        r#"<w:p><w:r><w:drawing><wp:inline><a:blip r:embed="rId3"/></wp:inline></w:drawing></w:r></w:p>"#.into(),
        styled("Caption", "Not under a picture"),
        r#"<w:p><m:oMathPara><m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:sSup><m:e><m:r><m:t>b</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:den></m:f></m:oMath></m:oMathPara></w:p>"#.into(),
    ]
    .concat();
    let links = br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="https://example.com/a" TargetMode="External"/><Relationship Id="rId2" Target="media/image1.png"/><Relationship Id="rId3" Target="media/image2.emf"/></Relationships>"#;
    let notes = word_part("footnotes", r#"<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> The note.</w:t></w:r></w:p></w:footnote>"#);
    let bytes = docx(&body, &[
        ("word/styles.xml", &word_part("styles", STYLES)),
        ("word/numbering.xml", &word_part("numbering", NUMBERING)),
        ("word/_rels/document.xml.rels", links),
        ("word/footnotes.xml", &notes),
        ("word/media/image1.png", PNG),
        ("word/media/image2.emf", b"\x01\x00\x00\x00"),
    ]);
    let document = import(dir.path(), &bytes, "report final (2).docx", None);
    assert_eq!(document["title"], "Field report");
    assert_eq!(kinds(&document), ["h1", "h1", "p", "p", "p", "p", "p", "p", "p", "p", "blockquote", "code_block", "p", "img", "pagebreak", "p", "p", "p", "equation", "footnoteDefinition"]);
    let content = document["content"].as_array().unwrap();
    let line = content[2]["children"].as_array().unwrap();
    assert_eq!(content[2]["align"], "center");
    assert_eq!((line[1]["text"].as_str(), &line[1]["bold"]), (Some("bold"), &Value::Bool(true)));
    assert_eq!((&line[2]["bold"], &line[2]["italic"]), (&Value::Bool(true), &Value::Bool(true)));
    assert_eq!(text(&content[2]), "One bold both keptlink");
    assert_eq!(line[4]["url"], "https://example.com/a");
    assert!(line[4]["children"][0].get("underline").is_none());
    assert_eq!(line[5]["identifier"], "1");
    let list: Vec<_> = content[3..10].iter().map(|n| (n["listStyleType"].as_str().unwrap(), n["indent"].as_u64().unwrap(), n["listStart"].as_u64())).collect();
    assert_eq!(list, [("disc", 1, None), ("circle", 2, None), ("decimal", 1, Some(1)), ("lower-alpha", 2, Some(1)), ("lower-alpha", 2, Some(2)), ("decimal", 1, Some(2)), ("lower-alpha", 2, Some(1))]);
    assert_eq!(content[10]["children"].as_array().unwrap().len(), 2);
    assert_eq!(content[11]["children"].as_array().unwrap().len(), 2);
    assert_eq!(content[13]["url"], "Field report.assets/image-1.png");
    assert_eq!((content[13]["width"].as_f64(), content[13]["alt"].as_str()), (Some(200.0), Some("A chart")));
    assert_eq!(std::fs::read(dir.path().join("Field report.assets/image-1.png")).unwrap(), PNG);
    assert!(text(&content[16]).contains("could not be imported"));
    assert_eq!(content[18]["texExpression"], "\\frac{a}{{b}^{2}}");
    assert_eq!(text(&content[19]), "The note.");
}

#[test]
#[ignore = "Word (.docx) import is temporarily disabled"]
fn a_word_table_keeps_its_header_and_merged_cells() {
    let dir = tempfile::tempdir().unwrap();
    let cell = |properties: &str, words: &str| format!("<w:tc><w:tcPr>{properties}</w:tcPr><w:p><w:r><w:t>{words}</w:t></w:r></w:p></w:tc>");
    let body = [
        r#"<w:tbl><w:tblPr><w:tblLook w:val="04A0" w:firstRow="1"/></w:tblPr><w:tr>"#.to_string(),
        cell(r#"<w:gridSpan w:val="2"/>"#, "Head"), cell("", "C"),
        "</w:tr><w:tr>".into(),
        cell(r#"<w:vMerge w:val="restart"/>"#, "Tall"), cell("", "1"), cell("", "2"),
        "</w:tr><w:tr>".into(),
        cell("<w:vMerge/>", ""), cell("", "3"), cell("", "4"),
        "</w:tr></w:tbl>".into(),
        styled("Caption", "Table 2: Numbers"),
    ]
    .concat();
    let document = import(dir.path(), &docx(&body, &[("word/styles.xml", &word_part("styles", STYLES))]), "Numbers.docx", None);
    assert_eq!(document["title"], "Numbers");
    assert_eq!(kinds(&document), ["table"]);
    let table = &document["content"][0];
    assert_eq!(text(&table["caption"][0]), "Numbers");
    let rows = table["children"].as_array().unwrap();
    assert_eq!((rows[0]["children"][0]["type"].as_str(), rows[0]["children"][0]["colSpan"].as_u64()), (Some("th"), Some(2)));
    assert_eq!((rows[1]["children"][0]["type"].as_str(), rows[1]["children"][0]["rowSpan"].as_u64()), (Some("td"), Some(2)));
    assert_eq!(rows[2]["children"].as_array().unwrap().len(), 2);
}

#[test]
fn a_file_that_is_not_what_it_says_is_refused_and_nothing_is_written() {
    let dir = tempfile::tempdir().unwrap();
    let library = Library::new(dir.path());
    for (bytes, name) in [(&b"plain text"[..], "x.docx"), (b"PK\x03\x04 broken", "x.docx"), (b"\xff\xfe\x00", "x.md"), (b"anything", "x.doc"), (b"text", "x.uleaf")] {
        assert!(library.import(bytes, name, None).is_err(), "{name}");
    }
    assert!(library.import(&docx("<w:p><w:r></w:p>", &[]), "x.docx", None).unwrap_err().contains("temporarily disabled"));
    assert!(library.import(&docx("<w:p><w:r><w:t>Hello</w:t></w:r></w:p>", &[]), "unnamed", None).unwrap_err().contains("temporarily disabled"));
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}

#[test]
fn markdown_comes_in_with_the_pictures_beside_it() {
    let dir = tempfile::tempdir().unwrap();
    let from = dir.path().join("notes");
    std::fs::create_dir_all(from.join("my pics")).unwrap();
    std::fs::write(from.join("my pics/a.png"), PNG).unwrap();
    std::fs::write(dir.path().join("outside.png"), PNG).unwrap();
    let library = dir.path().join("library");
    std::fs::create_dir_all(&library).unwrap();
    let source = "# Trip notes\n\nHello **there**.\n\n![One](my%20pics/a.png)\n\n![Out](../outside.png)\n\n- [x] done\n";
    let document = import(&library, source.as_bytes(), "trip.md", Some(&from));
    assert_eq!(document["title"], "Trip notes");
    assert_eq!(kinds(&document), ["h1", "p", "img", "img", "p"]);
    assert_eq!(document["content"][2]["url"], "Trip notes.assets/image-1.png");
    assert_eq!(std::fs::read(library.join("Trip notes.assets/image-1.png")).unwrap(), PNG);
    // Nothing outside the file's own folder is copied.
    assert_eq!(document["content"][3]["url"], "../outside.png");
    // A second import is another document; a file with no heading is called after its name.
    assert_eq!(import(&library, source.as_bytes(), "trip.md", None)["title"], "Trip notes");
    assert_eq!(import(&library, b"Just words.", "shopping list.markdown", None)["title"], "shopping list");
    assert_eq!(import(&library, b"---\ntitle: Paper\nauthor: Ada\n---\n\nText", "x.md", None)["publishing"]["frontMatter"]["title"], "Paper");
}

#[test]
fn markdown_import_keeps_layout_settings_and_bibliography() {
    let dir = tempfile::tempdir().unwrap();
    let source = b"---\nmax-pages: none\nheading-numbering: off\npaper-size: a4\nfont-size: 13\n---\n\nWords [@book].\n\n```bibtex\n@book{book, title={Book}, author={Ada Writer}, year={2026}}\n```\n";
    let document = import(dir.path(), source, "layout.md", None);
    let publishing = &document["publishing"];
    assert_eq!(publishing["paperSize"], "a4");
    assert_eq!(publishing["fontSize"].as_f64(), Some(13.0));
    assert!(publishing.get("maxPages").is_none() && publishing.get("headingNumbering").is_none());
    assert_eq!(kinds(&document), ["p", "bibliography"]);
    assert_eq!(document["content"][1]["entries"][0]["key"], "book");
}

#[test]
fn markdown_import_skips_an_occupied_asset_directory() {
    let dir = tempfile::tempdir().unwrap();
    let occupied = dir.path().join("Note.assets");
    std::fs::create_dir(&occupied).unwrap();
    std::fs::write(occupied.join("image-1.png"), b"existing").unwrap();
    std::fs::write(dir.path().join("source.png"), PNG).unwrap();

    let doc = import(dir.path(), b"![Picture](source.png)", "Note.md", Some(dir.path()));
    assert_eq!(doc["content"][0]["url"], "Note 2.assets/image-1.png");
    assert_eq!(std::fs::read(occupied.join("image-1.png")).unwrap(), b"existing");
    assert_eq!(std::fs::read(dir.path().join("Note 2.assets/image-1.png")).unwrap(), PNG);
}

#[test]
#[ignore = "Word (.docx) import is temporarily disabled"]
fn a_linked_picture_or_equation_is_kept() {
    let dir = tempfile::tempdir().unwrap();
    let body = r#"<w:p><w:hyperlink r:id="rId1"><w:r><w:t xml:space="preserve">see </w:t></w:r><m:oMath><m:r><m:t>x</m:t></m:r></m:oMath><w:r><w:t> here</w:t></w:r></w:hyperlink></w:p><w:p><w:hyperlink r:id="rId1"><w:r><w:drawing><wp:inline><a:blip r:embed="rId2"/></wp:inline></w:drawing></w:r></w:hyperlink></w:p>"#;
    let links = br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="https://example.com/a" TargetMode="External"/><Relationship Id="rId2" Target="media/image1.png"/></Relationships>"#;
    let document = import(dir.path(), &docx(body, &[("word/_rels/document.xml.rels", links), ("word/media/image1.png", PNG)]), "linked.docx", None);
    assert_eq!(kinds(&document), ["p", "img"]);
    let line: Vec<_> = document["content"][0]["children"].as_array().unwrap().iter().filter_map(|n| n["type"].as_str()).collect();
    assert_eq!(line, ["a", "inline_equation", "a"]);
}

#[test]
fn importing_beside_pictures_adds_nothing_to_texts() {
    let dir = tempfile::tempdir().unwrap();
    let document = import(dir.path(), b"# Title\n\nSome **bold** text.\n", "notes.md", Some(dir.path()));
    assert!(!document.to_string().contains(r#""children":null"#), "{document}");
}

#[test]
fn front_matter_that_cannot_be_read_stays_on_the_page() {
    let dir = tempfile::tempdir().unwrap();
    let source = b"---\ntitle: Paper\nauthors:\n  - name: Ada\n    email: ada\n---\n\nText";
    let document = import(dir.path(), source, "paper.md", None);
    assert_eq!(kinds(&document), ["code_block", "p"]);
    assert_eq!(text(&document["content"][0]["children"][1]), "title: Paper");
    assert_eq!(text(&document["content"][0]["children"][4]), "    email: ada");
}

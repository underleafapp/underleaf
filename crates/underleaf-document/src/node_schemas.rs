//! The node-specific data schemas (`schema.ts`, `references.ts`, `theorem.ts`,
//! `drawing-shapes.ts`): what a mermaid, drawing, chart, plot, reference,
//! citation, bibliography, theorem or entry node must hold.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;

use crate::schema::*;

pub const CITATION_STYLES: &[&str] = &["ieee", "apa", "chicago-author-date", "mla", "nature", "vancouver", "harvard-cite-them-right", "association-for-computing-machinery", "american-physics-society", "springer-basic"];
pub const BIBLIOGRAPHY_ENTRY_TYPES: &[&str] = &["article", "inproceedings", "book", "chapter", "thesis", "report", "web", "misc"];
pub const THEOREM_KINDS: &[&str] = &["theorem", "lemma", "proposition", "corollary", "definition", "remark", "example", "proof"];

static CITATION_KEY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[!$&'()*+\-./0-9:;<=>?@A-Z\[\]^_`a-z|]{1,128}$").unwrap());
pub const CITATION_KEY_RULE: &str = "Citation keys are 1-128 printable ASCII characters without spaces or any of , { } \" # % ~ \\";
static PAGES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[0-9A-Za-z]+(?:\s*[-–]\s*[0-9A-Za-z]+)?$").unwrap());
static DOI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^10\.[0-9]{4,9}/\S+$").unwrap());
static ISO_DATE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$").unwrap());

pub fn citation_key() -> S {
    S::Str { min: None, max: None, pattern: Some((&CITATION_KEY, CITATION_KEY_RULE)) }
}
fn trimmed(min: usize, max: usize) -> S {
    S::Trimmed { min: Some(min), max: Some(max), pattern: None }
}
fn names() -> S {
    S::Arr { item: Box::new(trimmed(1, 200)), min: Some(1), max: Some(100) }
}
fn opt(name: &'static str, schema: S) -> (&'static str, S, bool) {
    (name, schema, true)
}

pub fn bibliography_entry() -> S {
    let short = || trimmed(1, 300);
    strict_object(vec![
        ("key", citation_key(), false),
        ("type", S::Enum(BIBLIOGRAPHY_ENTRY_TYPES), false),
        ("title", trimmed(1, 1000), false),
        opt("authors", names()),
        opt("editors", names()),
        opt("year", S::IntRange { min: Some(1000.0), max: Some(2200.0) }),
        opt("month", S::IntRange { min: Some(1.0), max: Some(12.0) }),
        opt("venue", short()),
        opt("volume", trimmed(1, 40)),
        opt("issue", trimmed(1, 40)),
        opt("pages", S::Trimmed { min: None, max: None, pattern: Some((&PAGES, "Use a page or range such as 12 or 12-19")) }),
        opt("publisher", short()),
        opt("institution", short()),
        opt("edition", trimmed(1, 40)),
        opt("doi", S::Trimmed { min: None, max: None, pattern: Some((&DOI, "Use a bare DOI such as 10.1145/3290605.3300233")) }),
        opt("url", S::HttpUrl { max: 2000 }),
        opt("accessed", S::Str { min: None, max: None, pattern: Some((&ISO_DATE, "Use YYYY-MM-DD")) }),
        opt("note", trimmed(1, 500)),
    ])
}

pub fn bibliography_entries() -> S {
    array_max(bibliography_entry(), 2000)
}

pub fn bibliography_node() -> S {
    object(vec![("entries", bibliography_entries(), false), ("style", S::Enum(CITATION_STYLES), true), ("title", S::Trimmed { min: None, max: Some(80), pattern: None }, true)])
}

pub fn cite_keys() -> S {
    S::Arr { item: Box::new(citation_key()), min: Some(1), max: Some(20) }
}
pub fn cite_node() -> S {
    object(vec![("keys", cite_keys(), false), ("locator", trimmed(1, 80), true), ("form", S::Enum(&["normal", "prose"]), true)])
}
pub fn ref_target() -> S {
    S::Str { min: Some(1), max: Some(256), pattern: None }
}
pub fn ref_node() -> S {
    object(vec![("target", ref_target(), false), ("form", S::Enum(&["full", "number", "page"]), true)])
}
pub fn theorem_node() -> S {
    object(vec![("kind", S::Enum(THEOREM_KINDS), false), ("title", string_max(300), true)])
}

pub fn mermaid_node() -> S {
    object(vec![
        ("source", string(), false),
        ("theme", S::Enum(&["default", "neutral", "forest", "dark"]), true),
        ("caption", string(), true),
        ("width", S::Union(vec![S::Num { min: None, exclusive_min: Some(0.0), max: None }, trimmed(1, 128)]), true),
        ("align", S::Enum(&["center", "left", "right", "justify", "start", "end"]), true),
    ])
}

pub fn terminal_node() -> S {
    object(vec![
        ("source", S::Str { min: None, max: Some(100_000), pattern: None }, false),
        ("title", string_max(200), true),
        ("theme", S::Enum(&["dark", "light"]), true),
        ("chrome", S::Enum(&["mac", "plain", "none"]), true),
        ("caption", string(), true),
        ("width", S::Union(vec![S::Num { min: None, exclusive_min: Some(0.0), max: None }, trimmed(1, 128)]), true),
        ("align", S::Enum(&["center", "left", "right", "justify", "start", "end"]), true),
    ])
}

fn coord() -> S {
    S::Num { min: Some(-50.0), exclusive_min: None, max: Some(300.0) }
}
fn coord_pair() -> S {
    S::Tuple(vec![coord(), coord()])
}
fn point() -> S {
    S::Union(vec![
        coord_pair(),
        trimmed(1, 160),
        strict_object(vec![
            ("ref", trimmed(1, 128), false),
            ("anchor", trimmed(1, 32), true),
            ("dx", S::Num { min: Some(-200.0), exclusive_min: None, max: Some(200.0) }, true),
            ("dy", S::Num { min: Some(-200.0), exclusive_min: None, max: Some(200.0) }, true),
        ]),
    ])
}
fn points(min: usize) -> S {
    S::Arr { item: Box::new(coord_pair()), min: Some(min), max: Some(500) }
}
fn color() -> S {
    trimmed(1, 64)
}
fn extent() -> S {
    S::Num { min: None, exclusive_min: Some(0.0), max: Some(200.0) }
}

fn shape(kind: &'static str, specific: Vec<(&'static str, S, bool)>) -> (&'static str, S) {
    let mut fields = vec![("kind", S::Literal(kind), false)];
    fields.extend(specific);
    fields.extend(vec![
        ("id", trimmed(1, 128), true),
        ("color", color(), true),
        ("weight", S::Num { min: Some(0.5), exclusive_min: None, max: Some(20.0) }, true),
        ("dashed", S::Bool, true),
        ("fill", color(), true),
        ("label", string_max(200), true),
        ("labelSize", S::Num { min: Some(1.0), exclusive_min: None, max: Some(20.0) }, true),
    ]);
    (kind, strict_object(fields))
}

pub fn drawing_shapes() -> S {
    let size = || S::Tuple(vec![extent(), extent()]);
    array_max(
        S::Tagged {
            key: "kind",
            variants: vec![
                shape("line", vec![("from", point(), false), ("to", point(), false)]),
                shape("arrow", vec![("from", point(), false), ("to", point(), false), ("head", S::Enum(&["end", "start", "both"]), true)]),
                shape("rect", vec![("at", point(), false), ("size", size(), false), ("radius", S::Num { min: Some(0.0), exclusive_min: None, max: Some(50.0) }, true)]),
                shape("ellipse", vec![("center", point(), false), ("radius", S::Union(vec![extent(), size()]), false)]),
                shape("polygon", vec![("points", points(3), false)]),
                shape("polyline", vec![("points", points(2), false)]),
                shape("curve", vec![("points", points(2), false), ("closed", S::Bool, true)]),
                shape("text", vec![("at", point(), false), ("text", S::Str { min: Some(1), max: Some(500), pattern: None }, false), ("size", S::Num { min: Some(1.0), exclusive_min: None, max: Some(20.0) }, true), ("align", S::Enum(&["left", "center", "right"]), true)]),
            ],
        },
        500,
    )
}

pub fn drawing_stroke() -> S {
    object(vec![
        ("id", number(), false),
        ("pen", S::Str { min: Some(1), max: None, pattern: None }, false),
        ("color", S::Str { min: Some(1), max: None, pattern: None }, false),
        ("size", S::Num { min: None, exclusive_min: Some(0.0), max: None }, false),
        ("opacity", S::Num { min: Some(0.0), exclusive_min: None, max: Some(1.0) }, false),
        ("points", S::Arr { item: Box::new(S::Arr { item: Box::new(number()), min: Some(2), max: Some(3) }), min: Some(1), max: None }, false),
        ("erase", S::Bool, true),
    ])
}

pub fn drawing_strokes() -> S {
    array(drawing_stroke())
}

pub fn drawing_height() -> S {
    S::IntRange { min: Some(80.0), max: Some(2400.0) }
}

pub fn drawing_node() -> S {
    object(vec![("strokes", drawing_strokes(), false), ("shapes", drawing_shapes(), true), ("boardHeight", drawing_height(), true), ("caption", string(), true)])
}

/// The node-specific data schema (`NODE_SPECIFIC_SCHEMAS`), shared by validation and MCP JSON Schema output.
pub fn node_data_schema(kind: &str) -> Option<S> {
    Some(match kind {
        "mermaid" => mermaid_node(),
        "terminal" => terminal_node(),
        "drawing" => drawing_node(),
        "barchart" => barchart_node(),
        "plot" => plot_node(),
        "ref" => ref_node(),
        "cite" => cite_node(),
        "bibliography" => bibliography_node(),
        "theorem" => theorem_node(),
        "entry" => entry_node(),
        _ => return None,
    })
}

/// The first problem a node's own data has, by node type (`NODE_SPECIFIC_SCHEMAS`).
pub fn node_data_issue(node: &Value) -> Option<Issue> {
    let kind = node.get("type")?.as_str()?;
    let schema = node_data_schema(kind)?;
    let issue = check(&schema, node);
    if issue.is_some() || kind != "bibliography" {
        return issue;
    }
    let mut seen = HashSet::new();
    for (index, entry) in node["entries"].as_array()?.iter().enumerate() {
        let key = entry.get("key")?.as_str()?;
        if !seen.insert(key) {
            return Some(Issue { path: vec!["entries".into(), index.to_string(), "key".into()], message: format!("Duplicate citation key {key}"), soft: true });
        }
    }
    None
}

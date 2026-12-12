//! The settings a block stores, shown in the Block tab while the block is
//! selected or holds the caret: the web panel's block options
//! (block-options*.tsx) as data, so the native tab and the web one list the
//! same fields with the same defaults.

use serde_json::{Value, json};

/// How a choice is stored.
#[derive(Clone, Copy)]
pub enum Store {
    Text,
    Number,
}

pub enum Control {
    /// One of a few values; `unset` is the value stored as no field at all.
    Choice { key: &'static str, choices: &'static [(&'static str, &'static str)], default: &'static str, unset: Option<&'static str>, store: Store },
    /// On or off; `default` is what no field means, and the default is stored as no field.
    Switch { key: &'static str, default: bool },
    /// Free text; empty removes the field. `rich` stores it as text leaves (`[{text}]`).
    Text { key: &'static str, placeholder: &'static str, rich: bool },
    /// Data written as lines of text (a chart's table, a graph's functions or range).
    Data { data: Data, placeholder: &'static str },
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Data {
    /// `Label, Series, …` then one row per label.
    ChartTable,
    /// One expression per line.
    Functions,
    /// `low, high` for x or y; empty fits y to the curves.
    XRange,
    YRange,
    /// A long text field, newlines kept.
    Long(&'static str),
    /// A list of records, one per line, their fields split by ` | `.
    Rows(&'static str, &'static [&'static str]),
    /// A resume's sections: `# Section`, entries `title | right | subtitle | right | tags`, `- bullet`, skills `Label: value`.
    Resume,
}

impl Data {
    pub fn multiline(self) -> bool {
        matches!(self, Data::ChartTable | Data::Functions | Data::Long(_) | Data::Rows(..) | Data::Resume)
    }
}

const fn data(label: &'static str, data: Data, placeholder: &'static str) -> Field {
    Field { label, control: Control::Data { data, placeholder } }
}

fn num(value: &Value) -> String {
    value.as_f64().map(|n| if n.fract() == 0.0 { format!("{}", n as i64) } else { n.to_string() }).unwrap_or_default()
}

/// The data as the text the field shows.
pub fn data_text(node: &Value, data: Data) -> String {
    match data {
        Data::ChartTable => {
            let datasets = node.get("datasets").and_then(Value::as_array).cloned().unwrap_or_default();
            let mut lines = vec![std::iter::once("Label".to_string()).chain(datasets.iter().map(|d| d.get("label").and_then(Value::as_str).unwrap_or("Series").to_string())).collect::<Vec<_>>().join(", ")];
            for (row, label) in node.get("labels").and_then(Value::as_array).into_iter().flatten().enumerate() {
                let cells = datasets.iter().map(|d| d.pointer(&format!("/data/{row}")).map(num).unwrap_or_default());
                lines.push(std::iter::once(label.as_str().unwrap_or_default().to_string()).chain(cells).collect::<Vec<_>>().join(", "));
            }
            lines.join("\n")
        }
        Data::Functions => node.get("functions").and_then(Value::as_array).into_iter().flatten().filter_map(|f| f.get("expression").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"),
        Data::Long(key) => node.get(key).and_then(Value::as_str).unwrap_or_default().to_string(),
        Data::Resume => resume_text(node),
        Data::Rows(key, columns) => node
            .get(key)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .map(|row| columns.iter().map(|c| row.get(*c).and_then(Value::as_str).unwrap_or_default()).collect::<Vec<_>>().join(" | ").trim_end_matches([' ', '|']).to_string())
            .collect::<Vec<_>>()
            .join("\n"),
        Data::XRange | Data::YRange => {
            let (low, high) = if data == Data::XRange { ("xMin", "xMax") } else { ("yMin", "yMax") };
            match (node.get(low), node.get(high)) {
                (Some(l), Some(h)) => format!("{}, {}", num(l), num(h)),
                _ => String::new(),
            }
        }
    }
}

/// Writes the field's text back; text that doesn't read leaves the node as it was.
pub fn set_data(node: &mut Value, data: Data, text: &str) {
    let Some(object) = node.as_object_mut() else { return };
    match data {
        Data::ChartTable => {
            let mut rows = text.lines().map(|l| l.split(',').map(|c| c.trim().to_string()).collect::<Vec<_>>()).filter(|r| r.iter().any(|c| !c.is_empty()));
            let Some(header) = rows.next() else { return };
            let series: Vec<String> = header.into_iter().skip(1).collect();
            let rows: Vec<Vec<String>> = rows.collect();
            let old = object.get("datasets").and_then(Value::as_array).cloned().unwrap_or_default();
            let datasets: Vec<Value> = series
                .iter()
                .enumerate()
                .map(|(i, label)| {
                    let mut dataset = old.get(i).cloned().unwrap_or_else(|| json!({}));
                    dataset["label"] = json!(label);
                    dataset["data"] = json!(rows.iter().map(|r| r.get(i + 1).and_then(|c| c.parse::<f64>().ok()).unwrap_or(0.0)).collect::<Vec<_>>());
                    dataset
                })
                .collect();
            object.insert("labels".into(), json!(rows.iter().map(|r| r[0].clone()).collect::<Vec<_>>()));
            object.insert("datasets".into(), json!(datasets));
        }
        Data::Functions => {
            let old = object.get("functions").and_then(Value::as_array).cloned().unwrap_or_default();
            let functions: Vec<Value> = text
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .take(8)
                .enumerate()
                .map(|(i, expression)| {
                    let mut function = old.get(i).cloned().unwrap_or_else(|| json!({}));
                    function["expression"] = json!(expression);
                    function
                })
                .collect();
            if !functions.is_empty() {
                object.insert("functions".into(), json!(functions));
            }
        }
        Data::Resume => {
            object.insert("sections".into(), resume_sections(text));
        }
        Data::Long(key) => {
            if text.trim().is_empty() {
                object.remove(key);
            } else {
                object.insert(key.into(), json!(text.trim_end()));
            }
        }
        Data::Rows(key, columns) => {
            let rows: Vec<Value> = text
                .lines()
                .filter(|l| !l.trim().is_empty())
                .map(|line| {
                    let cells: Vec<&str> = line.split('|').map(str::trim).collect();
                    let row: serde_json::Map<String, Value> =
                        columns.iter().zip(cells).filter(|(_, cell)| !cell.is_empty()).map(|(c, cell)| (c.to_string(), json!(cell))).collect();
                    Value::Object(row)
                })
                .collect();
            object.insert(key.into(), json!(rows));
        }
        Data::XRange | Data::YRange => {
            let (low, high) = if data == Data::XRange { ("xMin", "xMax") } else { ("yMin", "yMax") };
            let parts: Vec<f64> = text.split([',', ' ']).filter(|p| !p.is_empty() && *p != "to").filter_map(|p| p.trim().parse().ok()).collect();
            match parts.as_slice() {
                [l, h] if l < h => {
                    object.insert(low.into(), json!(l));
                    object.insert(high.into(), json!(h));
                }
                [] if data == Data::YRange => {
                    object.remove(low);
                    object.remove(high);
                }
                _ => {}
            }
        }
    }
}

pub struct Field {
    pub label: &'static str,
    pub control: Control,
}

const fn choice(label: &'static str, key: &'static str, choices: &'static [(&'static str, &'static str)], default: &'static str, unset: Option<&'static str>) -> Field {
    Field { label, control: Control::Choice { key, choices, default, unset, store: Store::Text } }
}
const fn number(label: &'static str, key: &'static str, choices: &'static [(&'static str, &'static str)], default: &'static str) -> Field {
    Field { label, control: Control::Choice { key, choices, default, unset: None, store: Store::Number } }
}
const fn switch(label: &'static str, key: &'static str, default: bool) -> Field {
    Field { label, control: Control::Switch { key, default } }
}
const fn text(label: &'static str, key: &'static str, placeholder: &'static str) -> Field {
    Field { label, control: Control::Text { key, placeholder, rich: false } }
}
const fn rich(label: &'static str, key: &'static str, placeholder: &'static str) -> Field {
    Field { label, control: Control::Text { key, placeholder, rich: true } }
}

const WIDTHS: &[(&str, &str)] = &[("¼", "25%"), ("½", "50%"), ("¾", "75%"), ("Full", "100%")];
const PLACEMENTS: &[(&str, &str)] = &[("Left", "left"), ("Center", "center"), ("Right", "right")];
const MERMAID_THEMES: &[(&str, &str)] = &[("Document", "default"), ("Neutral", "neutral"), ("Forest", "forest"), ("Dark", "dark")];
const CHART_TYPES: &[(&str, &str)] = &[
    ("Bar", "bar"),
    ("Horizontal bar", "horizontalBar"),
    ("Stacked bar", "stackedBar"),
    ("Stacked horizontal bar", "stackedHorizontalBar"),
    ("Line", "line"),
    ("Area", "area"),
    ("Scatter", "scatter"),
    ("Pie", "pie"),
    ("Donut", "donut"),
];
const BAR_RADII: &[(&str, &str)] = &[("Square", "0"), ("Soft", "3"), ("Round", "8")];
const TERMINAL_THEMES: &[(&str, &str)] = &[("Dark", "dark"), ("Light", "light")];
const TERMINAL_WINDOWS: &[(&str, &str)] = &[("Window", "mac"), ("Title only", "plain"), ("None", "none")];
const CALLOUTS: &[(&str, &str)] = &[("Info", "info"), ("Warning", "warning"), ("Tip", "tip"), ("Note", "note"), ("Success", "success"), ("Error", "error")];
const THEOREMS: &[(&str, &str)] = &[
    ("Theorem", "theorem"),
    ("Lemma", "lemma"),
    ("Proposition", "proposition"),
    ("Corollary", "corollary"),
    ("Definition", "definition"),
    ("Remark", "remark"),
    ("Example", "example"),
    ("Proof", "proof"),
];
const TOC_STYLES: &[(&str, &str)] = &[("Classic", "classic"), ("Minimal", "minimal"), ("Compact", "compact"), ("Plain", "plain")];
const TOC_LEVELS: &[(&str, &str)] = &[("Headings only", "1"), ("2", "2"), ("3", "3"), ("4", "4"), ("5", "5"), ("6", "6")];
const DIVIDERS: &[(&str, &str)] = &[("Line", "solid"), ("Thick line", "thick"), ("Double line", "double"), ("Dashed", "dashed"), ("Dotted", "dotted"), ("Blank space", "space")];
const DIVIDER_COLORS: &[(&str, &str)] = &[("Light", "rule"), ("Text", "ink"), ("Accent", "accent")];
const DIVIDER_WIDTHS: &[(&str, &str)] = &[("Full width", "full"), ("Short", "short")];
const CITATION_STYLES: &[(&str, &str)] = &[
    ("IEEE", "ieee"),
    ("APA", "apa"),
    ("Chicago (author-date)", "chicago-author-date"),
    ("MLA", "mla"),
    ("Nature", "nature"),
    ("Vancouver", "vancouver"),
    ("Harvard", "harvard-cite-them-right"),
    ("ACM", "association-for-computing-machinery"),
    ("APS", "american-physics-society"),
    ("Springer", "springer-basic"),
];
pub const BULLETS: &[(&str, &str)] = &[("• Disc", "disc"), ("◦ Circle", "circle"), ("▪ Square", "square")];
pub const NUMBERS: &[(&str, &str)] = &[("1, 2, 3", "decimal"), ("a, b, c", "lower-alpha"), ("A, B, C", "upper-alpha"), ("i, ii, iii", "lower-roman"), ("I, II, III", "upper-roman")];

/// Each callout kind's fill and accent (`CALLOUT_VARIANTS`).
pub fn callout_colors(variant: &str) -> (&'static str, &'static str) {
    match variant {
        "warning" => ("#fbf0e4", "#d97706"),
        "tip" => ("#e4f3f7", "#0891b2"),
        "note" => ("#eef0f2", "#64748b"),
        "success" => ("#e5f5eb", "#16a34a"),
        "error" => ("#fbe7e7", "#dc2626"),
        _ => ("#e7eefd", "#2563eb"),
    }
}

/// The callout's kind (`danger` is read as `error`).
pub fn callout_variant(node: &Value) -> &'static str {
    let v = node.get("variant").and_then(Value::as_str).unwrap_or("info");
    let v = if v == "danger" { "error" } else { v };
    CALLOUTS.iter().find(|(_, id)| *id == v).map_or("info", |(_, id)| id)
}

/// Fills offered beside the kind's own: the six kinds' fills.
pub const CALLOUT_FILLS: &[&str] = &["#e7eefd", "#fbf0e4", "#e4f3f7", "#eef0f2", "#e5f5eb", "#fbe7e7"];

/// Sets a callout's own fill, or removes it (`None`) so the kind's fill shows.
pub fn set_callout_fill(node: &mut Value, fill: Option<&str>) {
    if let Some(object) = node.as_object_mut() {
        match fill {
            Some(fill) => object.insert("backgroundColor".into(), json!(fill)),
            None => object.remove("backgroundColor"),
        };
    }
}

/// The icon each callout kind shows (`CALLOUT_VARIANT_ICONS`): picking a kind sets it and clears a custom fill.
pub fn callout_icon(variant: &str) -> &'static str {
    match variant {
        "warning" => "warning",
        "tip" => "lightbulb",
        "note" => "note",
        "success" => "check",
        "error" => "flame",
        _ => "info",
    }
}

/// The block's section title and fields, by its type (and, for list items, its marker).
pub fn fields(node: &Value) -> Option<(&'static str, Vec<Field>)> {
    let kind = node.get("type")?.as_str()?;
    let figure = |title: &'static str, mut extra: Vec<Field>| {
        let mut all = vec![choice("Width", "width", WIDTHS, "", None), choice("Position", "align", PLACEMENTS, "center", None)];
        all.push(if kind == "img" { rich("Caption", "caption", "No caption") } else { text("Caption", "caption", "No caption") });
        all.append(&mut extra);
        Some((title, all))
    };
    match kind {
        "img" => figure("Image", vec![text("Alt text", "alt", "Describe the image for screen readers")]),
        "mermaid" => figure("Diagram", vec![choice("Colors", "theme", MERMAID_THEMES, "default", None)]),
        "drawing" => figure("Drawing", vec![]),
        "terminal" => figure(
            "Terminal",
            vec![text("Title", "title", "None"), choice("Theme", "theme", TERMINAL_THEMES, "dark", None), choice("Frame", "chrome", TERMINAL_WINDOWS, "mac", None)],
        ),
        "barchart" => {
            let pie = matches!(node.get("chartType").and_then(Value::as_str), Some("pie" | "donut"));
            let series = node.get("datasets").and_then(Value::as_array).map_or(0, Vec::len);
            let mut extra = vec![choice("Type", "chartType", CHART_TYPES, "bar", None), text("Title", "title", "None")];
            if node.get("chartType").and_then(Value::as_str) != Some("scatter") {
                extra.push(data("Data", Data::ChartTable, "Label, Series"));
            }
            if !pie {
                extra.push(text("X axis", "xAxisLabel", "No label"));
                extra.push(text("Y axis", "yAxisLabel", "No label"));
            }
            extra.push(switch("Show values", "showValues", pie));
            extra.push(switch("Legend", "showLegend", series > 1));
            if !pie {
                extra.push(switch("Grid lines", "showGrid", true));
                extra.push(switch("Start at zero", "beginAtZero", false));
                extra.push(number("Bar corners", "barRadius", BAR_RADII, "3"));
            }
            figure("Chart", extra)
        }
        "plot" => {
            let functions = node.get("functions").and_then(Value::as_array).map_or(0, Vec::len);
            figure(
                "Graph",
                vec![
                    data("Functions", Data::Functions, "sin(x)"),
                    data("x from, to", Data::XRange, "-10, 10"),
                    data("y from, to", Data::YRange, "Fit the curves"),
                    text("Title", "title", "None"),
                    text("X axis", "xAxisLabel", "No label"),
                    text("Y axis", "yAxisLabel", "No label"),
                    switch("Grid lines", "showGrid", true),
                    switch("Legend", "showLegend", functions > 1),
                ],
            )
        }
        "code_block" => Some(("Code", vec![text("Language", "lang", "Plain text"), switch("Syntax highlighting", "highlight", true)])),
        "table" => Some(("Table", vec![rich("Caption", "caption", "No caption")])),
        "equation" => Some(("Equation", vec![text("Caption", "caption", "No caption")])),
        "callout" => Some(("Callout", vec![choice("Kind", "variant", CALLOUTS, "info", None), text("Title", "title", "None")])),
        "theorem" => Some(("Theorem", vec![choice("Kind", "kind", THEOREMS, "theorem", None), text("Title", "title", "None")])),
        "toc" => Some(("Table of contents", vec![text("Title", "title", "Contents"), choice("Style", "style", TOC_STYLES, "classic", Some("classic")), number("Levels", "depth", TOC_LEVELS, "3")])),
        "hr" => Some((
            "Divider",
            vec![choice("Style", "variant", DIVIDERS, "solid", Some("solid")), choice("Color", "color", DIVIDER_COLORS, "rule", Some("rule")), choice("Length", "width", DIVIDER_WIDTHS, "full", Some("full"))],
        )),
        "entry" => entry_fields(node),
        "bibliography" => Some(("Bibliography", vec![choice("Citation style", "style", CITATION_STYLES, "ieee", None), text("Title", "title", "References")])),
        "column_group" => Some(("Columns", Vec::new())),
        _ => {
            let marker = node.get("listStyleType").and_then(Value::as_str)?;
            let numbered = NUMBERS.iter().any(|(_, v)| *v == marker);
            (BULLETS.iter().any(|(_, v)| *v == marker) || numbered).then(|| (if numbered { "Numbered list" } else { "Bulleted list" }, Vec::new()))
        }
    }
}

/// A record block's layout and fields (`ENTRY_KIND_DEFINITIONS` in entry.ts). The web editor edits
/// them in place on the page; here they are a form, with lists one record per line.
fn entry_fields(node: &Value) -> Option<(&'static str, Vec<Field>)> {
    const PROBLEM: &[(&str, &str)] = &[("Standard", "standard"), ("Boxed", "boxed")];
    const STATS: &[(&str, &str)] = &[("Plain", "plain"), ("Cards", "cards")];
    const TIMELINE: &[(&str, &str)] = &[("Vertical", "vertical"), ("Compact", "compact")];
    const SIGNATURE: &[(&str, &str)] = &[("Side by side", "side-by-side"), ("Stacked", "stacked")];
    const COVER: &[(&str, &str)] = &[("Centered", "centered"), ("Minimal", "minimal"), ("Academic", "academic")];
    let layout = |choices: &'static [(&'static str, &'static str)]| choice("Layout", "variant", choices, choices[0].1, Some(choices[0].1));
    Some(match node.get("kind")?.as_str()? {
        "problem" => ("Problem", vec![layout(PROBLEM), text("Title", "title", "Optional, shown after the number"), data("Question", Data::Long("question"), ""), data("Solution", Data::Long("solution"), "")]),
        "stats" => ("Key figures", vec![layout(STATS), text("Caption", "title", "Optional, shown above the figures"), data("Figures: value | label", Data::Rows("figures", &["value", "label"]), "")]),
        "timeline" => ("Timeline", vec![layout(TIMELINE), text("Caption", "title", "Optional, shown above the timeline"), data("Milestones: date | milestone", Data::Rows("milestones", &["date", "event"]), "")]),
        "memo" => (
            "Memo header",
            vec![
                layout(PROBLEM),
                text("Heading", "title", "Memorandum"),
                text("To", "to", "All staff"),
                text("From", "from", "Jane Doe, CEO"),
                text("Cc", "cc", ""),
                text("Date", "date", "28 November 2026"),
                text("Subject", "subject", "Office move"),
            ],
        ),
        "signature" => (
            "Signatures",
            vec![
                layout(SIGNATURE),
                text("Caption", "title", "Optional, e.g. Agreed and accepted"),
                data("Signers: name | title", Data::Rows("signers", &["name", "role"]), ""),
                switch("Date line under each signature", "dateLine", false),
            ],
        ),
        "cover" => (
            "Cover page",
            vec![
                layout(COVER),
                text("Title", "title", "Untitled"),
                text("Subject", "subject", "Subject or subtitle"),
                text("Author", "author", "Author"),
                text("Organization", "college", "University or organization"),
                text("Registration number", "registrationNumber", "Registration or ID number"),
                text("Date", "date", "Date"),
            ],
        ),
        "invoice" => (
            "Invoice",
            vec![
                text("Title", "title", "Invoice"),
                text("Number", "number", "INV-0042"),
                text("Issued", "issued", "1 Dec 2026"),
                text("Due", "due", "31 Dec 2026"),
                text("Currency", "currency", "$"),
                text("Tax rate (%)", "taxRate", "10"),
                data("From", Data::Long("from"), ""),
                data("Bill to", Data::Long("billTo"), ""),
                data("Items: description | quantity | price", Data::Rows("items", &["description", "quantity", "price"]), ""),
                data("Notes", Data::Long("notes"), ""),
            ],
        ),
        "resume" => (
            "Resume",
            vec![
                text("Name", "name", "Jane Doe"),
                data("Links: label | address", Data::Rows("links", &["label", "url"]), ""),
                data("Sections", Data::Resume, ""),
            ],
        ),
        _ => return None,
    })
}

const ENTRY_PARTS: [&str; 5] = ["title", "titleRight", "subtitle", "subtitleRight", "tags"];

fn resume_text(node: &Value) -> String {
    let mut out = Vec::new();
    for section in node.get("sections").and_then(Value::as_array).into_iter().flatten() {
        out.push(format!("# {}", section.get("title").and_then(Value::as_str).unwrap_or_default()));
        for entry in section.get("entries").and_then(Value::as_array).into_iter().flatten() {
            let parts: Vec<&str> = ENTRY_PARTS.iter().map(|k| entry.get(*k).and_then(Value::as_str).unwrap_or_default()).collect();
            out.push(parts.join(" | ").trim_end_matches([' ', '|']).to_string());
            for bullet in entry.get("bullets").and_then(Value::as_array).into_iter().flatten() {
                out.push(format!("- {}", bullet.as_str().unwrap_or_default()));
            }
        }
        for line in section.get("lines").and_then(Value::as_array).into_iter().flatten() {
            let label = line.get("label").and_then(Value::as_str).unwrap_or_default();
            let value = line.get("value").and_then(Value::as_str).unwrap_or_default();
            out.push(format!("{label}: {value}").trim_end().to_string());
        }
    }
    out.join("\n")
}

fn resume_sections(text: &str) -> Value {
    let mut sections: Vec<serde_json::Map<String, Value>> = Vec::new();
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(title) = line.strip_prefix('#') {
            let mut section = serde_json::Map::new();
            section.insert("title".into(), json!(title.trim()));
            sections.push(section);
            continue;
        }
        if sections.is_empty() {
            let mut section = serde_json::Map::new();
            section.insert("title".into(), json!(""));
            sections.push(section);
        }
        let section = sections.last_mut().expect("a section");
        if let Some(bullet) = line.strip_prefix("- ").or_else(|| (line == "-").then_some("")) {
            let entries = section.entry("entries").or_insert_with(|| json!([])).as_array_mut().expect("entries");
            if entries.is_empty() {
                entries.push(json!({}));
            }
            let entry = entries.last_mut().expect("an entry");
            entry.as_object_mut().expect("entry").entry("bullets").or_insert_with(|| json!([])).as_array_mut().expect("bullets").push(json!(bullet.trim()));
        } else if !line.contains('|') && line.contains(':') {
            let (label, value) = line.split_once(':').expect("a colon");
            let mut item = serde_json::Map::new();
            item.insert("label".into(), json!(label.trim()));
            if !value.trim().is_empty() {
                item.insert("value".into(), json!(value.trim()));
            }
            section.entry("lines").or_insert_with(|| json!([])).as_array_mut().expect("lines").push(Value::Object(item));
        } else {
            let entry: serde_json::Map<String, Value> =
                ENTRY_PARTS.iter().zip(line.split('|').map(str::trim)).filter(|(_, v)| !v.is_empty()).map(|(k, v)| (k.to_string(), json!(v))).collect();
            section.entry("entries").or_insert_with(|| json!([])).as_array_mut().expect("entries").push(Value::Object(entry));
        }
    }
    json!(sections)
}

/// The items of the list `id` belongs to: the run of top-level list blocks around it at its indent
/// (deeper items between them belong to nested lists), as Plate's `getListSiblings`.
pub fn list_siblings(content: &[Value], id: &str) -> Vec<usize> {
    let Some(at) = content.iter().position(|b| b.get("id").and_then(Value::as_str) == Some(id)) else { return Vec::new() };
    let indent = |b: &Value| b.get("indent").and_then(Value::as_u64).unwrap_or(0);
    let is_list = |b: &Value| b.get("listStyleType").is_some();
    let level = indent(&content[at]);
    let mut items = vec![at];
    let mut i = at;
    while i > 0 && is_list(&content[i - 1]) && indent(&content[i - 1]) >= level {
        i -= 1;
        if indent(&content[i]) == level {
            items.insert(0, i);
        }
    }
    let mut j = at;
    while j + 1 < content.len() && is_list(&content[j + 1]) && indent(&content[j + 1]) >= level {
        j += 1;
        if indent(&content[j]) == level {
            items.push(j);
        }
    }
    items
}

/// Where a numbered list starts (`listRestart` on its first item).
pub fn list_start(content: &[Value], id: &str) -> u64 {
    list_siblings(content, id).first().and_then(|i| content[*i].get("listRestart")).and_then(Value::as_u64).unwrap_or(1)
}

pub const COLUMN_LAYOUTS: &[(&str, &[&str])] = &[
    ("Two even columns", &["50%", "50%"]),
    ("Wide left", &["66.67%", "33.33%"]),
    ("Wide right", &["33.33%", "66.67%"]),
    ("Three even columns", &["33.33%", "33.33%", "33.33%"]),
];

fn share(width: &Value) -> f64 {
    width.as_str().and_then(|w| w.trim_end_matches('%').parse().ok()).unwrap_or(0.0)
}

/// The layout a row of columns matches, by their shares.
pub fn column_layout(group: &Value) -> Option<usize> {
    let widths: Vec<f64> = group.get("children")?.as_array()?.iter().map(|c| share(c.get("width").unwrap_or(&Value::Null))).collect();
    let total: f64 = widths.iter().sum();
    COLUMN_LAYOUTS.iter().position(|(_, layout)| {
        layout.len() == widths.len() && total > 0.0 && {
            let target: f64 = layout.iter().map(|w| share(&json!(w))).sum();
            widths.iter().zip(layout.iter()).all(|(w, t)| (w / total - share(&json!(t)) / target).abs() < 0.02)
        }
    })
}

/// Sets a row's columns to a layout: widths change, a new column starts empty, a removed column's
/// blocks move into the last column kept (as Plate's `setColumns`).
pub fn set_column_layout(group: &mut Value, layout: usize, new_id: impl Fn() -> String) {
    let widths = COLUMN_LAYOUTS[layout].1;
    let Some(columns) = group.get_mut("children").and_then(Value::as_array_mut) else { return };
    while columns.len() > widths.len() {
        let removed = columns.pop().expect("a column");
        let moved = removed.get("children").and_then(Value::as_array).cloned().unwrap_or_default();
        if let Some(last) = columns.last_mut().and_then(|c| c.get_mut("children")).and_then(Value::as_array_mut) {
            last.extend(moved);
        }
    }
    while columns.len() < widths.len() {
        columns.push(json!({ "type": "column", "id": new_id(), "children": [{ "type": "p", "id": new_id(), "children": [{ "text": "" }] }] }));
    }
    for (column, width) in columns.iter_mut().zip(widths) {
        column["width"] = json!(width);
    }
}

/// The value a choice shows: the stored one, or its default.
pub fn current(node: &Value, key: &str, default: &str) -> String {
    match node.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ if key == "variant" && node.get("type").and_then(Value::as_str) == Some("hr") => {
            // Older dividers keep their line in `style`.
            node.get("style").and_then(Value::as_str).map(|s| if s == "spacer" || s == "invisible" { "space".to_string() } else { s.to_string() }).unwrap_or_else(|| default.to_string())
        }
        _ => default.to_string(),
    }
}

pub fn switched(node: &Value, key: &str, default: bool) -> bool {
    node.get(key).and_then(Value::as_bool).unwrap_or(default)
}

/// The text a text field shows (`[{text}]` leaves joined).
pub fn text_of(node: &Value, key: &str) -> String {
    match node.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(leaves)) => leaves.iter().filter_map(|l| l.get("text").and_then(Value::as_str)).collect(),
        _ => String::new(),
    }
}

/// Applies a choice to a node.
pub fn set_choice(node: &mut Value, key: &str, value: &str, unset: Option<&str>, store: Store) {
    let Some(object) = node.as_object_mut() else { return };
    if unset == Some(value) {
        object.remove(key);
    } else {
        let stored = match store {
            Store::Text => json!(value),
            Store::Number => value.parse::<f64>().map(|n| if n.fract() == 0.0 { json!(n as i64) } else { json!(n) }).unwrap_or(json!(value)),
        };
        object.insert(key.into(), stored);
    }
    let kind = object.get("type").and_then(Value::as_str).unwrap_or_default().to_string();
    if kind == "callout" && key == "variant" {
        object.insert("icon".into(), json!(callout_icon(value)));
        object.remove("backgroundColor");
    }
    if kind == "hr" && key == "variant" {
        object.remove("style");
    }
}

pub fn set_switch(node: &mut Value, key: &str, on: bool, default: bool) {
    let Some(object) = node.as_object_mut() else { return };
    if on == default {
        object.remove(key);
    } else {
        object.insert(key.into(), json!(on));
    }
}

pub fn set_text(node: &mut Value, key: &str, text: &str, rich: bool) {
    let Some(object) = node.as_object_mut() else { return };
    if text.is_empty() {
        object.remove(key);
    } else {
        object.insert(key.into(), if rich { json!([{ "text": text }]) } else { json!(text) });
    }
}

/// A table's header row: every cell of its first row is a header cell.
pub fn table_header(table: &Value) -> bool {
    let cells = table.pointer("/children/0/children").and_then(Value::as_array);
    cells.is_some_and(|cells| !cells.is_empty() && cells.iter().all(|c| c.get("type").and_then(Value::as_str) == Some("th")))
}

pub fn set_table_header(table: &mut Value, on: bool) {
    if let Some(cells) = table.pointer_mut("/children/0/children").and_then(Value::as_array_mut) {
        for cell in cells {
            cell["type"] = json!(if on { "th" } else { "td" });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_store_only_what_differs() {
        let mut hr = json!({ "type": "hr", "style": "dashed", "children": [{ "text": "" }] });
        assert_eq!(current(&hr, "variant", "solid"), "dashed", "older dividers read their style");
        set_choice(&mut hr, "variant", "solid", Some("solid"), Store::Text);
        assert!(hr.get("variant").is_none() && hr.get("style").is_none());
        let mut callout = json!({ "type": "callout", "backgroundColor": "#fff" });
        set_choice(&mut callout, "variant", "tip", None, Store::Text);
        assert_eq!(callout["icon"], "lightbulb");
        assert!(callout.get("backgroundColor").is_none());
        set_callout_fill(&mut callout, Some("#fbe7e7"));
        assert_eq!(callout["backgroundColor"], "#fbe7e7");
        set_callout_fill(&mut callout, None);
        assert!(callout.get("backgroundColor").is_none());
        assert_eq!(callout_variant(&json!({ "variant": "danger" })), "error");
        assert_eq!(callout_colors("tip").1, "#0891b2");
        let mut chart = json!({ "type": "barchart" });
        set_choice(&mut chart, "barRadius", "8", None, Store::Number);
        assert_eq!(chart["barRadius"], 8);
        set_switch(&mut chart, "showGrid", true, true);
        assert!(chart.get("showGrid").is_none());
        let mut img = json!({ "type": "img" });
        set_text(&mut img, "caption", "A cat", true);
        assert_eq!(text_of(&img, "caption"), "A cat");
        assert!(fields(&json!({ "type": "p", "listStyleType": "decimal" })).is_some());
        let list = json!([
            { "id": "a", "type": "p", "listStyleType": "decimal", "indent": 1 },
            { "id": "b", "type": "p", "listStyleType": "disc", "indent": 2 },
            { "id": "c", "type": "p", "listStyleType": "decimal", "indent": 1, "listRestart": 3 },
            { "id": "d", "type": "p" },
            { "id": "e", "type": "p", "listStyleType": "decimal", "indent": 1 },
        ]);
        let content = list.as_array().unwrap();
        assert_eq!(list_siblings(content, "c"), vec![0, 2]);
        assert_eq!(list_siblings(content, "b"), vec![1]);
        assert_eq!(list_siblings(content, "e"), vec![4]);
        let mut group = json!({ "type": "column_group", "children": [
            { "type": "column", "width": "50%", "children": [{ "type": "p", "children": [{ "text": "L" }] }] },
            { "type": "column", "width": "50%", "children": [{ "type": "p", "children": [{ "text": "R" }] }] },
        ] });
        assert_eq!(column_layout(&group), Some(0));
        set_column_layout(&mut group, 3, || "n".into());
        assert_eq!(column_layout(&group), Some(3));
        set_column_layout(&mut group, 1, || "n".into());
        assert_eq!(group["children"].as_array().unwrap().len(), 2);
        assert_eq!(group["children"][1]["children"].as_array().unwrap().len(), 2, "the removed column's blocks move over");
        assert!(fields(&json!({ "type": "p" })).is_none());
        let mut chart = json!({ "type": "barchart", "labels": ["Q1", "Q2"], "datasets": [{ "label": "A", "data": [1, 2], "color": "#f00" }] });
        assert_eq!(data_text(&chart, Data::ChartTable), "Label, A\nQ1, 1\nQ2, 2");
        set_data(&mut chart, Data::ChartTable, "Label, A, B\nQ1, 3, 4\nQ3, 5, x");
        assert_eq!(chart["labels"], json!(["Q1", "Q3"]));
        assert_eq!(chart["datasets"][0], json!({ "label": "A", "data": [3.0, 5.0], "color": "#f00" }));
        assert_eq!(chart["datasets"][1]["data"], json!([4.0, 0.0]));
        let mut plot = json!({ "type": "plot", "functions": [{ "expression": "x", "color": "red" }], "xMin": -10, "xMax": 10 });
        set_data(&mut plot, Data::Functions, "x^2\ncos(x)");
        assert_eq!(plot["functions"][0], json!({ "expression": "x^2", "color": "red" }));
        set_data(&mut plot, Data::XRange, "0 to 5");
        assert_eq!(data_text(&plot, Data::XRange), "0, 5");
        set_data(&mut plot, Data::YRange, "");
        assert_eq!(data_text(&plot, Data::YRange), "");
        let mut stats = json!({ "type": "entry", "kind": "stats" });
        set_data(&mut stats, Data::Rows("figures", &["value", "label"]), "42% | Growth\n18");
        assert_eq!(stats["figures"], json!([{ "value": "42%", "label": "Growth" }, { "value": "18" }]));
        assert_eq!(data_text(&stats, Data::Rows("figures", &["value", "label"])), "42% | Growth\n18");
        assert!(fields(&json!({ "type": "entry", "kind": "invoice" })).is_some());
        let text = "# Experience\nEngineer | 2024 | Acme | Remote\n- Cut build time\n# Technical Skills\nLanguages: Rust, TypeScript";
        let mut resume = json!({ "type": "entry", "kind": "resume" });
        set_data(&mut resume, Data::Resume, text);
        assert_eq!(resume["sections"][0]["entries"][0], json!({ "title": "Engineer", "titleRight": "2024", "subtitle": "Acme", "subtitleRight": "Remote", "bullets": ["Cut build time"] }));
        assert_eq!(resume["sections"][1]["lines"][0], json!({ "label": "Languages", "value": "Rust, TypeScript" }));
        assert_eq!(data_text(&resume, Data::Resume), text);
    }
}

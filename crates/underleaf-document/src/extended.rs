//! The text, link, element-property and table operations (`extended-operations.ts`).
//!
//! Property values for the simple blocks are checked here. Blocks whose data has a
//! schema of its own (drawing, charts, plots, entries, bibliography, citations,
//! references, theorems) are reported as not yet editable this way until their
//! data validation is ported.

use serde_json::{Map, Value};

use crate::state::DocumentState;

#[derive(Clone, Debug, PartialEq)]
pub enum Extended {
    SetText { node_id: String, path: Vec<usize>, text: String },
    SetTextMarks { node_id: String, path: Vec<usize>, marks: Map<String, Value> },
    SetElementProperties { node_id: String, properties: Map<String, Value>, unset: Vec<String> },
    WrapTextInLink { node_id: String, path: Vec<usize>, start: usize, end: usize, link_id: String, url: String, target: Option<String> },
    UnwrapLink { link_id: String },
    SetTableCellContent { table_id: String, row_index: usize, cell_index: usize, content: Vec<Value> },
    InsertTableRow { table_id: String, index: usize, row: Value },
    RemoveTableRow { table_id: String, row_id: String },
    InsertTableColumn { table_id: String, index: usize, cells: Vec<Value> },
    RemoveTableColumn { table_id: String, index: usize },
}

pub const NAMES: &[&str] = &["setText", "setTextMarks", "setElementProperties", "wrapTextInLink", "unwrapLink", "setTableCellContent", "insertTableRow", "removeTableRow", "insertTableColumn", "removeTableColumn"];

const ROW_TYPES: &[&str] = &["tr", "table_row"];
const CELL_TYPES: &[&str] = &["td", "th", "table_cell", "table_header_cell"];
const MARKS: &[&str] = &["bold", "italic", "underline", "strikethrough", "code", "subscript", "superscript", "color", "backgroundColor", "fontFamily", "fontSize"];

fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

fn id_arg(args: &Map<String, Value>, key: &str) -> Result<String, String> {
    match args.get(key).and_then(Value::as_str).map(str::trim) {
        Some(s) if !s.is_empty() && utf16_len(s) <= 256 => Ok(s.to_string()),
        _ if args.get(key).is_none() && key == "linkId" => Err("Invalid linkId: linkId is required (a new, unused id for the link)".into()),
        _ if args.get(key).is_none() => Err(format!("Invalid {key}: {key} is required")),
        _ => Err(format!("Invalid {key}: expected an id of 1 to 256 characters")),
    }
}

fn index_arg(args: &Map<String, Value>, key: &str) -> Result<usize, String> {
    args.get(key).and_then(Value::as_u64).map(|n| n as usize).ok_or_else(|| if args.get(key).is_none() { format!("Invalid {key}: {key} is required") } else { format!("Invalid {key}: expected a whole number of 0 or more") })
}

fn path_arg(args: &Map<String, Value>) -> Result<Vec<usize>, String> {
    let items = args.get("path").and_then(Value::as_array).filter(|p| !p.is_empty() && p.len() <= 64).ok_or("Invalid path")?;
    items.iter().map(|v| v.as_u64().map(|n| n as usize).ok_or_else(|| "Invalid path".to_string())).collect()
}

fn nodes_arg(args: &Map<String, Value>, key: &str) -> Result<Vec<Value>, String> {
    args.get(key).and_then(Value::as_array).filter(|a| a.len() <= 10_000).cloned().ok_or_else(|| format!("Invalid {key}"))
}

fn only(args: &Map<String, Value>, allowed: &[&str]) -> Result<(), String> {
    match args.keys().find(|k| !allowed.contains(&k.as_str())) {
        Some(key) => Err(format!("Unrecognized key: \"{key}\"")),
        None => Ok(()),
    }
}

fn find_node<'a>(nodes: &'a [Value], id: &str) -> Option<&'a Value> {
    for node in nodes {
        if node.get("id").and_then(Value::as_str) == Some(id) {
            return Some(node);
        }
        if let Some(found) = node.get("children").and_then(Value::as_array).and_then(|c| find_node(c, id)) {
            return Some(found);
        }
    }
    None
}

fn find_node_mut<'a>(nodes: &'a mut [Value], id: &str) -> Option<&'a mut Value> {
    for node in nodes {
        if node.get("id").and_then(Value::as_str) == Some(id) {
            return Some(node);
        }
        if let Some(found) = node.get_mut("children").and_then(Value::as_array_mut).and_then(|c| find_node_mut(c, id)) {
            return Some(found);
        }
    }
    None
}

fn is_leaf(value: &Value) -> bool {
    value.as_object().is_some_and(|m| m.get("text").is_some_and(Value::is_string) && !m.contains_key("type") && !m.contains_key("children"))
}

fn leaf_at<'a>(root: &'a Value, path: &[usize]) -> Option<&'a Value> {
    let mut current = root;
    for index in path {
        current = current.get("children")?.as_array()?.get(*index)?;
    }
    Some(current)
}

fn parent_and_index<'a>(root: &'a mut Value, path: &[usize]) -> Option<(&'a mut Vec<Value>, usize)> {
    let (last, parents) = path.split_last()?;
    let mut current = root;
    for index in parents {
        current = current.get_mut("children")?.as_array_mut()?.get_mut(*index)?;
    }
    let children = current.get_mut("children")?.as_array_mut()?;
    (*last < children.len()).then_some((children, *last))
}

/// Mirrors `safeDocumentUrl`.
fn safe_url(value: &str, allow_mail: bool) -> bool {
    let n = value.trim();
    if n.is_empty() || utf16_len(value) > 4096 || n.chars().any(|c| c <= '\u{1f}' || c == '\u{7f}') {
        return false;
    }
    let lower = n.to_ascii_lowercase();
    if ["blob:", "javascript:", "data:"].iter().any(|p| lower.starts_with(p)) {
        return false;
    }
    let scheme = lower.find(':').filter(|&i| i > 0 && lower[..i].chars().next().is_some_and(|c| c.is_ascii_alphabetic()) && lower[..i].chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))).map(|i| &lower[..i]);
    match scheme {
        None => true,
        Some("http" | "https") => true,
        Some("mailto" | "tel") => allow_mail,
        Some(_) => false,
    }
}

fn is_number(v: &Value) -> bool {
    v.is_number()
}
fn positive(v: &Value) -> bool {
    v.as_f64().is_some_and(|n| n.is_finite() && n > 0.0)
}
fn short(v: &Value) -> bool {
    v.as_str().is_some_and(|s| utf16_len(s) <= 4096)
}
fn align(v: &Value) -> bool {
    matches!(v.as_str(), Some("left" | "right" | "center" | "justify" | "start" | "end"))
}
/// A length: a positive number, or "50%", "320px", "12em" (or pt, rem, cm, mm, in), or "auto".
fn width(v: &Value) -> bool {
    positive(v)
        || v.as_str().map(str::trim).is_some_and(|s| {
            let number = s.trim_end_matches(|c: char| c.is_ascii_alphabetic() || c == '%');
            let unit = &s[number.len()..];
            s == "auto" || (number.parse::<f64>().is_ok_and(|n| n.is_finite() && n > 0.0) && ["", "%", "px", "pt", "em", "rem", "cm", "mm", "in"].contains(&unit))
        })
}
/// Where a figure sits: text alignments (justify, start, end) are for text.
fn figure_align(v: &Value) -> bool {
    matches!(v.as_str(), Some("left" | "right" | "center"))
}
fn caption(v: &Value) -> bool {
    v.is_string() || v.is_array()
}
fn enum_of(v: &Value, options: &[&str]) -> bool {
    v.as_str().is_some_and(|s| options.contains(&s))
}
fn positive_int(v: &Value) -> bool {
    v.as_u64().is_some_and(|n| n > 0)
}
fn bounded_int(v: &Value, max: u64) -> bool {
    v.as_u64().is_some_and(|n| n <= max)
}
fn crop(v: &Value) -> bool {
    let Some(map) = v.as_object() else { return false };
    if map.keys().any(|k| !["x", "y", "width", "height"].contains(&k.as_str())) {
        return false;
    }
    let get = |k: &str| map.get(k).and_then(Value::as_f64).filter(|n| n.is_finite());
    let (Some(x), Some(y), Some(w), Some(h)) = (get("x"), get("y"), get("width"), get("height")) else { return false };
    x >= 0.0 && y >= 0.0 && w > 0.0 && h > 0.0 && x + w <= 1.0 && y + h <= 1.0
}

enum Field {
    Known(fn(&Value) -> bool),
    /// The block's data has a schema of its own that is not ported yet.
    Pending,
}

fn text_block(field: &str) -> Option<Field> {
    Some(Field::Known(match field {
        "align" => align,
        "fontFamily" => short,
        "fontSize" | "lineSpacing" => positive,
        _ => return None,
    }))
}

fn list_field(field: &str) -> Option<Field> {
    Some(Field::Known(match field {
        "checked" => |v| v.is_boolean(),
        "indent" => |v| bounded_int(v, 100),
        "listStyleType" => |v| enum_of(v, &["disc", "circle", "square", "decimal", "lower-alpha", "upper-alpha", "lower-roman", "upper-roman", "todo"]),
        "listStart" | "listRestart" => positive_int,
        _ => return None,
    }))
}

fn cell_field(field: &str) -> Option<Field> {
    Some(Field::Known(match field {
        "align" => align,
        "verticalAlign" => |v| enum_of(v, &["top", "middle", "bottom"]),
        "colSpan" | "rowSpan" => positive_int,
        _ => return None,
    }))
}

fn media_field(field: &str, extra: &[&str]) -> Option<Field> {
    if !extra.contains(&field) {
        return None;
    }
    Some(Field::Known(match field {
        "url" | "imageUrl" | "alt" | "title" | "name" | "source" | "icon" | "lang" | "identifier" | "texExpression" | "xAxisLabel" | "yAxisLabel" => short,
        "width" | "height" => width,
        "align" => figure_align,
        "caption" => caption,
        "crop" => crop,
        _ => return None,
    }))
}

fn field_kind(node_type: &str, field: &str) -> Option<Field> {
    match node_type {
        "p" => text_block(field).or_else(|| list_field(field)),
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => text_block(field),
        "blockquote" => text_block(field).filter(|_| field != "lineSpacing"),
        "li" | "lic" => list_field(field),
        "a" => match field {
            "url" | "href" | "title" => Some(Field::Known(short)),
            "target" => Some(Field::Known(|v| enum_of(v, &["_self", "_blank"]))),
            _ => None,
        },
        "table" => match field {
            "caption" => Some(Field::Known(caption)),
            "columnWidths" => Some(Field::Known(|v| v.as_array().is_some_and(|a| a.iter().all(|x| x.is_string() || is_number(x))))),
            "align" => Some(Field::Known(align)),
            _ => None,
        },
        "tr" | "table_row" => (field == "align").then_some(Field::Known(align)),
        "td" | "th" | "table_cell" | "table_header_cell" => cell_field(field),
        "hr" => match field {
            "variant" => Some(Field::Known(|v| enum_of(v, &["solid", "thick", "double", "dashed", "dotted", "space"]))),
            "color" => Some(Field::Known(|v| enum_of(v, &["rule", "ink", "accent"]))),
            "width" => Some(Field::Known(|v| enum_of(v, &["full", "short"]))),
            _ => None,
        },
        "code_block" => match field {
            "lang" => Some(Field::Known(short)),
            "highlight" => Some(Field::Known(|v| v.is_boolean())),
            _ => None,
        },
        "code_syntax" => (field == "lang").then_some(Field::Known(short)),
        "equation" => media_field(field, &["texExpression", "caption"]),
        "inline_equation" => media_field(field, &["texExpression"]),
        "callout" => match field {
            "variant" => Some(Field::Known(|v| enum_of(v, &["info", "warning", "tip", "note", "success", "error"]))),
            "icon" | "title" => Some(Field::Known(short)),
            _ => None,
        },
        "img" => media_field(field, &["url", "imageUrl", "width", "height", "align", "caption", "crop", "alt", "title"]),
        "file" => media_field(field, &["url", "name", "align", "caption", "title"]),
        "mermaid" => match field {
            "theme" => Some(Field::Known(|v| enum_of(v, &["default", "neutral", "forest", "dark"]))),
            _ => media_field(field, &["source", "caption", "width", "align"]),
        },
        "terminal" => match field {
            "source" => Some(Field::Known(|v| v.as_str().is_some_and(|s| utf16_len(s) <= 100_000))),
            "title" => Some(Field::Known(|v| v.as_str().is_some_and(|s| utf16_len(s) <= 200))),
            "theme" => Some(Field::Known(|v| enum_of(v, &["dark", "light"]))),
            "chrome" => Some(Field::Known(|v| enum_of(v, &["mac", "plain", "none"]))),
            _ => media_field(field, &["caption", "width", "align"]),
        },
        "column" => (field == "width").then_some(Field::Known(width)),
        "date" => (field == "date").then_some(Field::Known(|v| v.as_str().is_some_and(is_iso_date))),
        "footnoteDefinition" | "footnoteReference" | "footnoteInput" | "footnote" => (field == "identifier").then_some(Field::Known(short)),
        "drawing" => ["strokes", "shapes", "caption", "width", "align"].contains(&field).then(|| match field {
            "caption" | "width" | "align" => media_field(field, &["caption", "width", "align"]).unwrap(),
            _ => Field::Pending,
        }),
        "barchart" => match field {
            "chartType" | "labels" | "datasets" | "barRadius" => Some(Field::Pending),
            "title" | "xAxisLabel" | "yAxisLabel" | "caption" | "width" | "align" => media_field(field, &["title", "xAxisLabel", "yAxisLabel", "caption", "width", "align"]).or(Some(Field::Known(short))),
            "showValues" | "showLegend" | "showGrid" | "beginAtZero" => Some(Field::Known(|v| v.is_boolean())),
            _ => None,
        },
        "plot" => match field {
            "functions" => Some(Field::Pending),
            "xMin" | "xMax" | "yMin" | "yMax" => Some(Field::Known(|v| v.as_f64().is_some_and(f64::is_finite))),
            "showGrid" | "showLegend" => Some(Field::Known(|v| v.is_boolean())),
            "title" | "xAxisLabel" | "yAxisLabel" | "caption" | "width" | "align" => media_field(field, &["xAxisLabel", "yAxisLabel", "caption", "width", "align"]).or(Some(Field::Known(short))),
            _ => None,
        },
        "ref" => ["target", "form"].contains(&field).then_some(Field::Pending),
        "cite" => ["keys", "locator", "form"].contains(&field).then_some(Field::Pending),
        "theorem" => ["kind", "title"].contains(&field).then_some(Field::Pending),
        "bibliography" => ["entries", "style", "title"].contains(&field).then_some(Field::Pending),
        "entry" => crate::schema::entry_field(field).map(|_| Field::Pending),
        _ => None,
    }
}

/// Block data with a schema of its own (charts, plots, entries).
fn pending_schema(node_type: &str, field: &str) -> Option<crate::schema::S> {
    use crate::schema as s;
    Some(match (node_type, field) {
        ("barchart", "chartType") => s::chart_type(),
        ("barchart", "labels") => s::chart_labels(),
        ("barchart", "datasets") => s::chart_datasets(),
        ("barchart", "barRadius") => s::S::Num { min: Some(0.0), exclusive_min: None, max: Some(20.0) },
        ("plot", "functions") => s::plot_functions(),
        ("entry", key) => s::entry_field(key)?,
        ("drawing", "strokes") => crate::node_schemas::drawing_strokes(),
        ("drawing", "shapes") => crate::node_schemas::drawing_shapes(),
        ("ref", "target") => crate::node_schemas::ref_target(),
        ("ref", "form") => s::S::Enum(&["full", "number", "page"]),
        ("cite", "keys") => crate::node_schemas::cite_keys(),
        ("cite", "locator") => s::S::Trimmed { min: Some(1), max: Some(80), pattern: None },
        ("cite", "form") => s::S::Enum(&["normal", "prose"]),
        ("theorem", "kind") => s::S::Enum(crate::node_schemas::THEOREM_KINDS),
        ("theorem", "title") => s::string_max(300),
        ("bibliography", "entries") => crate::node_schemas::bibliography_entries(),
        ("bibliography", "style") => s::S::Enum(crate::node_schemas::CITATION_STYLES),
        ("bibliography", "title") => s::S::Trimmed { min: None, max: Some(80), pattern: None },
        _ => return None,
    })
}

fn is_iso_date(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10 && b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() })
}

fn editable(node_type: &str) -> bool {
    matches!(node_type, "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote" | "li" | "lic" | "a" | "table" | "tr" | "table_row" | "td" | "th" | "table_cell" | "table_header_cell" | "hr" | "code_block" | "code_syntax" | "equation" | "inline_equation" | "callout" | "img" | "file" | "mermaid" | "drawing" | "barchart" | "plot" | "terminal" | "column" | "date" | "footnoteDefinition" | "footnoteReference" | "footnoteInput" | "footnote" | "ref" | "cite" | "theorem" | "entry" | "bibliography")
}

fn rows(table: &Value) -> Option<Vec<&Value>> {
    let rows: Vec<&Value> = table.get("children")?.as_array()?.iter().collect();
    for row in &rows {
        let kind = row.get("type").and_then(Value::as_str)?;
        if !ROW_TYPES.contains(&kind) {
            return None;
        }
        for cell in row.get("children")?.as_array()? {
            if !CELL_TYPES.contains(&cell.get("type").and_then(Value::as_str).unwrap_or("")) {
                return None;
            }
        }
    }
    Some(rows)
}

fn has_merged_cells(rows: &[&Value]) -> bool {
    rows.iter().any(|row| {
        row["children"].as_array().is_some_and(|cells| {
            cells.iter().any(|c| c.get("rowSpan").and_then(Value::as_f64).unwrap_or(1.0) > 1.0 || c.get("colSpan").and_then(Value::as_f64).unwrap_or(1.0) > 1.0)
        })
    })
}

fn column_count(rows: &[&Value]) -> Option<usize> {
    let counts: Vec<usize> = rows.iter().map(|r| r["children"].as_array().map_or(0, Vec::len)).collect();
    match counts.first() {
        None => Some(0),
        Some(first) => counts.iter().all(|c| c == first).then_some(*first),
    }
}

fn has_stable_ids(value: &Value) -> bool {
    match value {
        Value::Object(map) => {
            if map.get("type").is_some_and(Value::is_string) && map.get("children").is_some_and(Value::is_array) {
                if !map.get("id").and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty()) {
                    return false;
                }
                return map["children"].as_array().unwrap().iter().all(has_stable_ids);
            }
            true
        }
        _ => true,
    }
}

fn table<'a>(state: &'a DocumentState, id: &str) -> Option<&'a Value> {
    find_node(&state.content, id).filter(|n| n.get("type").and_then(Value::as_str) == Some("table"))
}

/// Parses one operation like `generateExtendedNativeOperation`; `None` when `name` is not one of ours.
pub fn generate(name: &str, args: &Map<String, Value>, state: &DocumentState) -> Option<Result<Extended, String>> {
    NAMES.contains(&name).then(|| generate_checked(name, args, state))
}

fn generate_checked(name: &str, args: &Map<String, Value>, state: &DocumentState) -> Result<Extended, String> {
    let operation = parse(name, args)?;
    match validate(&operation, state) {
        Some(issue) => Err(issue),
        None => Ok(operation),
    }
}

fn parse(name: &str, args: &Map<String, Value>) -> Result<Extended, String> {
    Ok(match name {
        "setText" => {
            only(args, &["nodeId", "path", "text"])?;
            let text = args.get("text").and_then(Value::as_str).filter(|t| utf16_len(t) <= 1_000_000).ok_or("Invalid text")?;
            Extended::SetText { node_id: id_arg(args, "nodeId")?, path: path_arg(args)?, text: text.to_string() }
        }
        "setTextMarks" => {
            only(args, &["nodeId", "path", "marks"])?;
            let marks = args.get("marks").and_then(Value::as_object).ok_or("Invalid marks")?;
            for (key, value) in marks {
                let key_ok = !key.trim().is_empty() && utf16_len(key.trim()) <= 64;
                let value_ok = value.is_boolean() || value.is_null() || value.as_str().is_some_and(|s| utf16_len(s) <= 256);
                if !key_ok || !value_ok {
                    return Err("Invalid marks".into());
                }
            }
            Extended::SetTextMarks { node_id: id_arg(args, "nodeId")?, path: path_arg(args)?, marks: marks.clone() }
        }
        "setElementProperties" => {
            only(args, &["nodeId", "properties", "unset"])?;
            let properties = match args.get("properties") {
                None => Map::new(),
                Some(Value::Object(m)) => m.clone(),
                _ => return Err("Invalid properties".into()),
            };
            let unset = match args.get("unset") {
                None => vec![],
                Some(Value::Array(a)) => a.iter().map(|v| v.as_str().map(str::trim).filter(|s| !s.is_empty() && utf16_len(s) <= 64).map(str::to_string).ok_or_else(|| "Invalid unset".to_string())).collect::<Result<_, _>>()?,
                _ => return Err("Invalid unset".into()),
            };
            Extended::SetElementProperties { node_id: id_arg(args, "nodeId")?, properties, unset }
        }
        "wrapTextInLink" => {
            only(args, &["nodeId", "path", "start", "end", "linkId", "url", "target"])?;
            let end = index_arg(args, "end")?;
            if end == 0 {
                return Err("Too small: expected number to be >0".into());
            }
            let url = args.get("url").and_then(Value::as_str).map(str::trim).filter(|u| !u.is_empty() && utf16_len(u) <= 4096).ok_or("Invalid url")?;
            let target = match args.get("target") {
                None => None,
                Some(Value::String(t)) if t == "_self" || t == "_blank" => Some(t.clone()),
                _ => return Err("Invalid option: expected one of \"_self\"|\"_blank\"".into()),
            };
            Extended::WrapTextInLink { node_id: id_arg(args, "nodeId")?, path: path_arg(args)?, start: index_arg(args, "start")?, end, link_id: id_arg(args, "linkId")?, url: url.to_string(), target }
        }
        "unwrapLink" => {
            only(args, &["linkId"])?;
            Extended::UnwrapLink { link_id: id_arg(args, "linkId")? }
        }
        "setTableCellContent" => {
            only(args, &["tableId", "rowIndex", "cellIndex", "content"])?;
            Extended::SetTableCellContent { table_id: id_arg(args, "tableId")?, row_index: index_arg(args, "rowIndex")?, cell_index: index_arg(args, "cellIndex")?, content: nodes_arg(args, "content")? }
        }
        "insertTableRow" => {
            only(args, &["tableId", "index", "row"])?;
            Extended::InsertTableRow { table_id: id_arg(args, "tableId")?, index: index_arg(args, "index")?, row: args.get("row").cloned().unwrap_or(Value::Null) }
        }
        "removeTableRow" => {
            only(args, &["tableId", "rowId"])?;
            Extended::RemoveTableRow { table_id: id_arg(args, "tableId")?, row_id: id_arg(args, "rowId")? }
        }
        "insertTableColumn" => {
            only(args, &["tableId", "index", "cells"])?;
            Extended::InsertTableColumn { table_id: id_arg(args, "tableId")?, index: index_arg(args, "index")?, cells: nodes_arg(args, "cells")? }
        }
        _ => {
            only(args, &["tableId", "index"])?;
            Extended::RemoveTableColumn { table_id: id_arg(args, "tableId")?, index: index_arg(args, "index")? }
        }
    })
}

fn text_leaf<'a>(state: &'a DocumentState, node_id: &str, path: &[usize]) -> Option<&'a Value> {
    let leaf = leaf_at(find_node(&state.content, node_id)?, path)?;
    is_leaf(leaf).then_some(leaf)
}

/// A table cell holds blocks, as the editor and the Markdown codec write it: text or inline nodes put
/// straight into a cell go into one paragraph (keeping the paragraph's id when the cell had one).
fn wrap_inline_cell(cell: &mut Value, id: Option<Value>) {
    let Some(children) = cell.get("children").and_then(Value::as_array) else { return };
    let inline = |c: &Value| c.get("text").is_some() || matches!(c.get("type").and_then(Value::as_str), Some("a" | "inline_equation" | "footnoteReference" | "cite" | "ref" | "date" | "mention"));
    if children.is_empty() || !children.iter().all(inline) {
        return;
    }
    let id = id.unwrap_or_else(|| Value::String(format!("{}-p", cell.get("id").and_then(Value::as_str).unwrap_or("cell"))));
    let paragraph = serde_json::json!({ "type": "p", "id": id, "children": children });
    cell["children"] = Value::Array(vec![paragraph]);
}

fn short_json(value: &Value) -> String {
    let text = value.to_string();
    if text.chars().count() > 60 { format!("{}…", text.chars().take(60).collect::<String>()) } else { text }
}

fn validate(operation: &Extended, state: &DocumentState) -> Option<String> {
    match operation {
        Extended::SetText { node_id, path, .. } => text_leaf(state, node_id, path).is_none().then(|| "The text leaf was not found".into()),
        Extended::SetTextMarks { node_id, path, marks } => {
            if text_leaf(state, node_id, path).is_none() {
                return Some("The text leaf was not found".into());
            }
            marks.keys().any(|k| !MARKS.contains(&k.as_str())).then(|| "A mark name is not supported by the native editor".into())
        }
        Extended::SetElementProperties { node_id, properties, unset } => {
            let Some(node) = find_node(&state.content, node_id).filter(|n| n.get("type").is_some_and(Value::is_string)) else { return Some(format!("The element was not found: no block or inline element has the ID {node_id}")) };
            let kind = node["type"].as_str().unwrap();
            if !editable(kind) {
                return Some(format!("Element properties are not editable for {kind}"));
            }
            if properties.is_empty() && unset.is_empty() {
                return Some("Provide at least one property to set or unset".into());
            }
            if unset.iter().any(|f| field_kind(kind, f).is_none()) {
                return Some(format!("A property cannot be unset for {kind}"));
            }
            if let Some(field) = properties.keys().find(|f| field_kind(kind, f).is_none()) {
                return Some(format!("A property is not supported for {kind}: {field} is not one of its properties (the guide resource underleaf://guide/operations lists each block's properties)"));
            }
            for (field, value) in properties {
                let valid = match field_kind(kind, field) {
                    Some(Field::Known(check)) => {
                        check(value)
                            && match field.as_str() {
                                "url" | "href" => value.as_str().is_some_and(|s| safe_url(s, kind == "a")),
                                "imageUrl" => value.as_str().is_some_and(|s| safe_url(s, false)),
                                _ => true,
                            }
                    }
                    _ => false,
                };
                if matches!(field_kind(kind, field), Some(Field::Pending)) {
                    let Some(schema) = pending_schema(kind, field) else {
                        return Some(format!("Editing {field} on {kind} is not available in this engine yet"));
                    };
                    if let Some(issue) = crate::schema::check(&schema, value) {
                        return Some(format!("A property value is invalid for the native editor: {kind}.{field}: {}", issue.message));
                    }
                    continue;
                }
                if !valid {
                    let hint = match field.as_str() {
                        "width" | "height" => " (give a percent such as \"50%\" or pixels such as 320)",
                        "align" => " (give \"left\", \"center\" or \"right\")",
                        _ => "",
                    };
                    return Some(format!("A property value is invalid for the native editor: {kind}.{field} cannot be {}{hint}", short_json(value)));
                }
            }
            if unset.iter().any(|f| properties.contains_key(f)) {
                return Some("A property cannot be set and unset in the same operation".into());
            }
            None
        }
        Extended::WrapTextInLink { node_id, path, start, end, link_id, url, .. } => {
            let Some(leaf) = text_leaf(state, node_id, path) else { return Some("The text leaf was not found".into()) };
            let len = utf16_len(leaf["text"].as_str().unwrap());
            if start >= end || *end > len {
                return Some("The link selection must be a non-empty range within the text leaf".into());
            }
            if !safe_url(url, true) {
                return Some("The link URL must use a safe web or mail link".into());
            }
            find_node(&state.content, link_id).map(|_| "The new link ID is already in use".into())
        }
        Extended::UnwrapLink { link_id } => {
            let ok = find_node(&state.content, link_id).is_some_and(|n| n.get("type").and_then(Value::as_str) == Some("a") && n.get("children").is_some_and(Value::is_array));
            (!ok).then(|| "The link element was not found".into())
        }
        Extended::SetTableCellContent { table_id, row_index, cell_index, .. } => {
            let found = table(state, table_id).and_then(rows).and_then(|r| r.get(*row_index).and_then(|row| row["children"].as_array()?.get(*cell_index).map(|_| ()))).is_some();
            (!found).then(|| format!("The table cell was not found: table {table_id} has no cell {cell_index} in row {row_index} (both count from 0)"))
        }
        Extended::InsertTableRow { table_id, index, row } => {
            let Some(rows) = table(state, table_id).and_then(rows) else { return Some(format!("The target table or inserted row is invalid: {table_id} is not a table")) };
            let Some(cells) = row.as_object().filter(|r| ROW_TYPES.contains(&r.get("type").and_then(Value::as_str).unwrap_or(""))).and_then(|r| r.get("children")).and_then(Value::as_array) else {
                return Some("The target table or inserted row is invalid: the row must be a {\"type\": \"tr\", \"children\": [cells]} element".into());
            };
            if *index > rows.len() {
                return Some("The table row index is outside the table".into());
            }
            if !has_stable_ids(row) {
                return Some("Every inserted element must include its stable ID".into());
            }
            if has_merged_cells(&rows) {
                return Some("Row edits for tables with merged cells are not supported".into());
            }
            let ok = column_count(&rows).is_some_and(|w| cells.len() == w) && cells.iter().all(|c| CELL_TYPES.contains(&c.get("type").and_then(Value::as_str).unwrap_or("")));
            (!ok).then(|| "The inserted row must match the table's current cell count and structure".into())
        }
        Extended::RemoveTableRow { table_id, row_id } => {
            let found = table(state, table_id).and_then(rows).is_some_and(|r| r.iter().any(|row| row.get("id").and_then(Value::as_str) == Some(row_id)));
            (!found).then(|| "The table row was not found".into())
        }
        Extended::InsertTableColumn { table_id, index, cells } => {
            let Some(rows) = table(state, table_id).and_then(rows) else { return Some("The target table is invalid".into()) };
            if has_merged_cells(&rows) {
                return Some("Column edits for tables with merged cells are not supported".into());
            }
            if !column_count(&rows).is_some_and(|w| *index <= w) || cells.len() != rows.len() {
                return Some("A new column requires one cell for every structurally consistent table row".into());
            }
            let ok = cells.iter().all(|c| has_stable_ids(c) && CELL_TYPES.contains(&c.get("type").and_then(Value::as_str).unwrap_or("")));
            (!ok).then(|| "Every inserted table cell must have a canonical type and stable IDs, e.g. {\"id\":\"c1\",\"type\":\"td\",\"children\":[{\"id\":\"c1p\",\"type\":\"p\",\"children\":[{\"text\":\"Cell\"}]}]}".into())
        }
        Extended::RemoveTableColumn { table_id, index } => {
            let Some(rows) = table(state, table_id).and_then(rows) else { return Some("The target table is invalid".into()) };
            if has_merged_cells(&rows) {
                return Some("Column edits for tables with merged cells are not supported".into());
            }
            (!column_count(&rows).is_some_and(|w| *index < w)).then(|| "The table column was not found".into())
        }
    }
}

fn utf16_slice(text: &str, start: usize, end: usize) -> String {
    let units: Vec<u16> = text.encode_utf16().skip(start).take(end - start).collect();
    String::from_utf16_lossy(&units)
}

fn segment(leaf: &Map<String, Value>, text: String, keep_id: bool) -> Value {
    let mut out = Map::new();
    for (k, v) in leaf {
        if k != "id" && k != "text" {
            out.insert(k.clone(), v.clone());
        }
    }
    if keep_id {
        if let Some(id) = leaf.get("id").filter(|v| v.is_string()) {
            out.insert("id".into(), id.clone());
        }
    }
    out.insert("text".into(), Value::String(text));
    Value::Object(out)
}

fn unwrap_link(nodes: &mut Vec<Value>, id: &str) -> bool {
    for index in 0..nodes.len() {
        let is_link = nodes[index].get("id").and_then(Value::as_str) == Some(id) && nodes[index].get("type").and_then(Value::as_str) == Some("a") && nodes[index].get("children").is_some_and(Value::is_array);
        if is_link {
            let children = nodes[index]["children"].as_array().cloned().unwrap_or_default();
            nodes.splice(index..=index, children);
            return true;
        }
        if let Some(children) = nodes[index].get_mut("children").and_then(Value::as_array_mut) {
            if unwrap_link(children, id) {
                return true;
            }
        }
    }
    false
}

fn table_rows_mut(table: &mut Value) -> Option<Vec<&mut Value>> {
    Some(table.get_mut("children")?.as_array_mut()?.iter_mut().collect())
}

/// Applies one operation to a copy of the state; `None` when its target has gone.
pub fn apply(state: &DocumentState, operation: &Extended) -> Option<DocumentState> {
    let mut next = state.clone();
    match operation {
        Extended::SetText { node_id, path, text } => {
            let root = find_node_mut(&mut next.content, node_id)?;
            let (siblings, index) = parent_and_index(root, path)?;
            if !is_leaf(&siblings[index]) {
                return None;
            }
            siblings[index]["text"] = Value::String(text.clone());
        }
        Extended::SetTextMarks { node_id, path, marks } => {
            let root = find_node_mut(&mut next.content, node_id)?;
            let (siblings, index) = parent_and_index(root, path)?;
            if !is_leaf(&siblings[index]) {
                return None;
            }
            let leaf = siblings[index].as_object_mut()?;
            for (mark, value) in marks {
                if value.is_null() || value == &Value::Bool(false) || value.as_str() == Some("") {
                    leaf.remove(mark);
                } else {
                    leaf.insert(mark.clone(), value.clone());
                }
            }
        }
        Extended::SetElementProperties { node_id, properties, unset } => {
            let node = find_node_mut(&mut next.content, node_id)?.as_object_mut()?;
            for field in unset {
                node.remove(field);
            }
            for (k, v) in properties {
                node.insert(k.clone(), v.clone());
            }
            // Shapes are the drawing's source: rebuild their strokes, or drop them when shapes are unset.
            if node.get("type").and_then(Value::as_str) == Some("drawing") && (properties.contains_key("shapes") || unset.iter().any(|f| f == "shapes")) {
                if !node.get("shapes").is_some_and(Value::is_array) {
                    if let Some(strokes) = node.get_mut("strokes").and_then(Value::as_array_mut) {
                        strokes.retain(|s| !crate::drawing_shapes::is_shape_stroke(s));
                    }
                }
                let mut value = Value::Object(std::mem::take(node));
                crate::drawing_shapes::with_compiled_shapes(&mut value);
                if let Value::Object(map) = value {
                    *node = map;
                }
            }
        }
        Extended::WrapTextInLink { node_id, path, start, end, link_id, url, target } => {
            let root = find_node_mut(&mut next.content, node_id)?;
            let (siblings, index) = parent_and_index(root, path)?;
            let leaf = siblings[index].as_object()?.clone();
            let text = leaf.get("text")?.as_str()?.to_string();
            let len = utf16_len(&text);
            let mut parts = vec![];
            let mut keep_id = true;
            if *start > 0 {
                parts.push(segment(&leaf, utf16_slice(&text, 0, *start), keep_id));
                keep_id = false;
            }
            let selected = segment(&leaf, utf16_slice(&text, *start, *end), keep_id);
            keep_id = false;
            let mut link = Map::new();
            link.insert("id".into(), Value::String(link_id.clone()));
            link.insert("type".into(), "a".into());
            link.insert("url".into(), Value::String(url.clone()));
            if let Some(t) = target {
                link.insert("target".into(), Value::String(t.clone()));
            }
            link.insert("children".into(), Value::Array(vec![selected]));
            parts.push(Value::Object(link));
            if *end < len {
                parts.push(segment(&leaf, utf16_slice(&text, *end, len), keep_id));
            }
            siblings.splice(index..=index, parts);
        }
        Extended::UnwrapLink { link_id } => {
            if !unwrap_link(&mut next.content, link_id) {
                return None;
            }
        }
        Extended::SetTableCellContent { table_id, row_index, cell_index, content } => {
            let table = find_node_mut(&mut next.content, table_id)?;
            let mut rows = table_rows_mut(table)?;
            let cell = rows.get_mut(*row_index)?.get_mut("children")?.as_array_mut()?.get_mut(*cell_index)?;
            let kept = cell.get("children").and_then(|c| c.get(0)).filter(|p| p.get("type").and_then(Value::as_str) == Some("p")).and_then(|p| p.get("id")).cloned();
            cell["children"] = Value::Array(content.clone());
            wrap_inline_cell(cell, kept);
        }
        Extended::InsertTableRow { table_id, index, row } => {
            let children = find_node_mut(&mut next.content, table_id)?.get_mut("children")?.as_array_mut()?;
            let mut row = row.clone();
            for cell in row.get_mut("children").and_then(Value::as_array_mut).into_iter().flatten() {
                wrap_inline_cell(cell, None);
            }
            children.insert((*index).min(children.len()), row);
        }
        Extended::RemoveTableRow { table_id, row_id } => {
            let children = find_node_mut(&mut next.content, table_id)?.get_mut("children")?.as_array_mut()?;
            let at = children.iter().position(|r| r.get("id").and_then(Value::as_str) == Some(row_id))?;
            children.remove(at);
        }
        Extended::InsertTableColumn { table_id, index, cells } => {
            let table = find_node_mut(&mut next.content, table_id)?;
            for (row, cell) in table_rows_mut(table)?.into_iter().zip(cells) {
                let children = row.get_mut("children")?.as_array_mut()?;
                let mut cell = cell.clone();
                wrap_inline_cell(&mut cell, None);
                children.insert((*index).min(children.len()), cell);
            }
        }
        Extended::RemoveTableColumn { table_id, index } => {
            let table = find_node_mut(&mut next.content, table_id)?;
            for row in table_rows_mut(table)? {
                let children = row.get_mut("children")?.as_array_mut()?;
                if *index < children.len() {
                    children.remove(*index);
                }
            }
        }
    }
    Some(next)
}

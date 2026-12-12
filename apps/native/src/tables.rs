//! Tables as the web editor stores them: `table` > `tr` > `th`/`td` > paragraphs.
//! Moving between cells (Tab, Shift+Tab) and adding or removing rows and columns.

use serde_json::{Value, json};

use crate::editing::{self, new_id};

/// Where a paragraph sits in a table: (table id, row, column).
pub fn cell_of(document: &Value, paragraph: &str) -> Option<(String, usize, usize)> {
    let path = editing::path_of(document, paragraph)?;
    // content[t] > tr[r] > cell[c] > p
    if path.len() < 4 {
        return None;
    }
    let table = &document["content"][path[0]];
    (table.get("type")?.as_str()? == "table").then(|| (table["id"].as_str().unwrap_or_default().to_string(), path[1], path[2]))
}

fn rows(document: &Value, table: &str) -> Option<Vec<Value>> {
    editing::block(document, table)?.get("children")?.as_array().cloned()
}

/// The first paragraph of a cell.
pub fn cell_paragraph(document: &Value, table: &str, row: usize, column: usize) -> Option<String> {
    let rows = rows(document, table)?;
    rows.get(row)?.get("children")?.as_array()?.get(column)?.get("children")?.as_array()?.first()?.get("id")?.as_str().map(str::to_string)
}

/// The size of the table: (rows, columns of the widest row).
pub fn size(document: &Value, table: &str) -> (usize, usize) {
    let rows = rows(document, table).unwrap_or_default();
    let columns = rows.iter().filter_map(|r| r.get("children").and_then(Value::as_array).map(Vec::len)).max().unwrap_or(0);
    (rows.len(), columns)
}

fn cell(header: bool) -> Value {
    json!({ "id": new_id(), "type": if header { "th" } else { "td" }, "children": [{ "id": new_id(), "type": "p", "children": [{ "text": "" }] }] })
}

/// Adds an empty row after `after` (cells as wide as that row). Returns its first paragraph.
pub fn add_row(document: &mut Value, table: &str, after: usize) -> Option<String> {
    let node = editing::block_mut(document, table)?;
    let rows = node.get_mut("children")?.as_array_mut()?;
    let columns = rows.get(after)?.get("children")?.as_array()?.len().max(1);
    let row = json!({ "id": new_id(), "type": "tr", "children": (0..columns).map(|_| cell(false)).collect::<Vec<_>>() });
    let first = row["children"][0]["children"][0]["id"].as_str().map(str::to_string);
    rows.insert(after + 1, row);
    first
}

/// Adds an empty column after `after` in every row (a header cell in a header row).
pub fn add_column(document: &mut Value, table: &str, after: usize) -> bool {
    let Some(node) = editing::block_mut(document, table) else { return false };
    if let Some(sizes) = node.get_mut("colSizes").and_then(Value::as_array_mut) {
        // Stored sizes are proportions: the new column takes an equal share.
        let share = sizes.iter().filter_map(Value::as_f64).sum::<f64>() / sizes.len().max(1) as f64;
        sizes.insert((after + 1).min(sizes.len()), json!(share));
    }
    let Some(rows) = node.get_mut("children").and_then(Value::as_array_mut) else { return false };
    for row in rows {
        let Some(cells) = row.get_mut("children").and_then(Value::as_array_mut) else { continue };
        let header = cells.first().and_then(|c| c.get("type")).and_then(Value::as_str) == Some("th");
        cells.insert((after + 1).min(cells.len()), cell(header));
    }
    true
}

/// Sets or clears (`None`) the background of the cells in rows `rows` and columns `columns`
/// (main's table color menu stores it as the cell's `background`).
pub fn set_background(document: &mut Value, table: &str, rows: std::ops::RangeInclusive<usize>, columns: std::ops::RangeInclusive<usize>, color: Option<&str>) -> bool {
    let Some(all) = editing::block_mut(document, table).and_then(|n| n.get_mut("children")).and_then(Value::as_array_mut) else { return false };
    let mut changed = false;
    for (_, row) in all.iter_mut().enumerate().filter(|(r, _)| rows.contains(r)) {
        let Some(cells) = row.get_mut("children").and_then(Value::as_array_mut) else { continue };
        for (_, cell) in cells.iter_mut().enumerate().filter(|(c, _)| columns.contains(c)) {
            let Some(object) = cell.as_object_mut() else { continue };
            changed |= match color {
                Some(color) => object.insert("background".into(), json!(color)).as_ref() != Some(&json!(color)),
                None => object.remove("background").is_some(),
            };
        }
    }
    changed
}

/// Removes a row; never the last one.
pub fn remove_row(document: &mut Value, table: &str, row: usize) -> bool {
    let Some(rows) = editing::block_mut(document, table).and_then(|n| n.get_mut("children")).and_then(Value::as_array_mut) else { return false };
    if rows.len() <= 1 || row >= rows.len() {
        return false;
    }
    rows.remove(row);
    true
}

/// Removes a column from every row; never the last one.
pub fn remove_column(document: &mut Value, table: &str, column: usize) -> bool {
    let Some(node) = editing::block_mut(document, table) else { return false };
    if let Some(sizes) = node.get_mut("colSizes").and_then(Value::as_array_mut)
        && column < sizes.len()
        && sizes.len() > 1
    {
        sizes.remove(column);
    }
    let Some(rows) = node.get_mut("children").and_then(Value::as_array_mut) else { return false };
    if rows.iter().all(|r| r["children"].as_array().is_none_or(|c| c.len() <= 1)) {
        return false;
    }
    for row in rows {
        if let Some(cells) = row.get_mut("children").and_then(Value::as_array_mut)
            && column < cells.len()
            && cells.len() > 1
        {
            cells.remove(column);
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_and_grows_and_shrinks() {
        let mut doc = json!({"content": [{"id": "t", "type": "table", "colSizes": [1, 1], "children": [
            {"id": "r0", "type": "tr", "children": [{"id": "a", "type": "th", "children": [{"id": "pa", "type": "p", "children": [{"text": "A"}]}]}, {"id": "b", "type": "th", "children": [{"id": "pb", "type": "p", "children": [{"text": "B"}]}]}]},
            {"id": "r1", "type": "tr", "children": [{"id": "c", "type": "td", "children": [{"id": "pc", "type": "p", "children": [{"text": "1"}]}]}, {"id": "d", "type": "td", "children": [{"id": "pd", "type": "p", "children": [{"text": "2"}]}]}]}
        ]}]});
        assert_eq!(cell_of(&doc, "pd"), Some(("t".into(), 1, 1)));
        assert_eq!(cell_paragraph(&doc, "t", 0, 1).as_deref(), Some("pb"));
        let new = add_row(&mut doc, "t", 1).unwrap();
        assert_eq!(cell_of(&doc, &new), Some(("t".into(), 2, 0)));
        assert!(add_column(&mut doc, "t", 0));
        assert_eq!(size(&doc, "t"), (3, 3));
        assert_eq!(doc["content"][0]["children"][0]["children"][1]["type"], "th");
        assert_eq!(doc["content"][0]["colSizes"].as_array().unwrap().len(), 3);
        assert!(remove_column(&mut doc, "t", 1));
        assert!(remove_row(&mut doc, "t", 2));
        assert_eq!(size(&doc, "t"), (2, 2));
        assert_eq!(cell_paragraph(&doc, "t", 1, 1).as_deref(), Some("pd"));
    }

    #[test]
    fn cells_take_a_background_and_lose_it() {
        let cell = || json!({"type": "td", "children": [{"id": new_id(), "type": "p", "children": [{"text": ""}]}]});
        let mut doc = json!({"content": [{"id": "t", "type": "table", "children": [
            {"type": "tr", "children": [cell(), cell()]},
            {"type": "tr", "children": [cell(), cell()]},
        ]}]});
        assert!(set_background(&mut doc, "t", 0..=1, 1..=1, Some("#FCE4CD")));
        assert_eq!(doc["content"][0]["children"][1]["children"][1]["background"], "#FCE4CD");
        assert!(doc["content"][0]["children"][0]["children"][0].get("background").is_none());
        assert!(!set_background(&mut doc, "t", 0..=1, 1..=1, Some("#FCE4CD")));
        assert!(set_background(&mut doc, "t", 0..=1, 0..=1, None));
        assert!(!serde_json::to_string(&doc).unwrap().contains("background"));
    }
}

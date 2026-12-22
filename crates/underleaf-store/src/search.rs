//! Search across the library: which documents have some words in their title or text.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};

use serde::Serialize;
use serde_json::Value;

use crate::io::read_bounded;
use crate::library::list_documents;

/// A longer document is searched by its title only.
const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;
const MAX_MATCHES: usize = 200;
/// Text kept between searches, so each letter typed does not read every file again.
const MAX_KEPT_BYTES: usize = 64 * 1024 * 1024;
const BEFORE: usize = 32;
const AFTER: usize = 90;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Match {
    /// Relative to the library folder, with forward slashes.
    pub path: String,
    /// The words around the first match in the text; none when only the title matches.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
}

/// A document's text as last read, and the time and size its file had then.
type Kept = HashMap<PathBuf, (String, u64, Arc<str>)>;
static KEPT: LazyLock<Mutex<Kept>> = LazyLock::new(Default::default);

pub fn search_documents(root: &Path, query: &str) -> Vec<Match> {
    let needle = collapse(query).to_lowercase();
    if needle.is_empty() {
        return vec![];
    }
    let mut matches = vec![];
    for file in list_documents(root, &[], false).files {
        if matches.len() >= MAX_MATCHES {
            break;
        }
        let snippet = text_of(&root.join(&file.path), &file.modified_at, file.size).and_then(|text| snippet(&text, &needle));
        if snippet.is_some() || file.title.to_lowercase().contains(&needle) {
            matches.push(Match { path: file.path, snippet });
        }
    }
    matches
}

fn text_of(file: &Path, modified: &str, size: u64) -> Option<Arc<str>> {
    if let Some((at, bytes, text)) = KEPT.lock().unwrap_or_else(|e| e.into_inner()).get(file) {
        if at == modified && *bytes == size {
            return Some(text.clone());
        }
    }
    let value: Value = serde_json::from_slice(&read_bounded(file, MAX_FILE_BYTES).ok()?).ok()?;
    let mut raw = String::new();
    let front = &value["publishing"]["frontMatter"];
    for key in ["title", "subtitle", "abstract"] {
        if let Some(text) = front[key].as_str() {
            raw.push_str(text);
            raw.push('\n');
        }
    }
    gather(&value["content"], &mut raw);
    let text: Arc<str> = collapse(&raw).into();
    let mut kept = KEPT.lock().unwrap_or_else(|e| e.into_inner());
    if kept.values().map(|(_, _, t)| t.len()).sum::<usize>() + text.len() > MAX_KEPT_BYTES {
        kept.clear();
    }
    kept.insert(file.to_path_buf(), (modified.to_string(), size, text.clone()));
    Some(text)
}

/// The words a reader sees: text, captions, and the source of code, equations and diagrams.
fn gather(node: &Value, out: &mut String) {
    match node {
        // A bullet of a résumé entry.
        Value::String(text) => {
            out.push_str(text);
            out.push('\n');
        }
        Value::Array(items) => items.iter().for_each(|item| gather(item, out)),
        Value::Object(map) => {
            if let Some(text) = map.get("text").and_then(Value::as_str) {
                out.push_str(text);
                return;
            }
            let block = !matches!(map.get("type").and_then(Value::as_str), Some("a" | "inline_equation" | "cite" | "ref" | "footnoteReference" | "date" | "mention"));
            for key in ["title", "name", "source", "texExpression", "caption"] {
                match map.get(key) {
                    Some(Value::String(text)) => out.push_str(text),
                    Some(value @ Value::Array(_)) => gather(value, out),
                    _ => continue,
                }
                if block {
                    out.push('\n');
                }
            }
            if let Some(children) = map.get("children") {
                gather(children, out);
            }
            // A résumé's or record's own fields.
            for key in ["sections", "entries", "bullets", "rows"] {
                if let Some(value @ Value::Array(_)) = map.get(key) {
                    gather(value, out);
                }
            }
            if block {
                out.push('\n');
            }
        }
        _ => {}
    }
}

fn collapse(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn snippet(text: &str, needle: &str) -> Option<String> {
    let lower = text.to_lowercase();
    let at = lower.find(needle)?;
    // Lowercasing changes some letters' length ("İ"); the snippet is then cut from the lowercase text.
    let source = if lower.len() == text.len() && text.is_char_boundary(at) && text.is_char_boundary(at + needle.len()) { text } else { lower.as_str() };
    let start = source[..at].char_indices().rev().nth(BEFORE - 1).map_or(0, |(i, _)| source[i..at].find(' ').map_or(i, |space| i + space + 1));
    let end = source[at + needle.len()..].char_indices().nth(AFTER).map_or(source.len(), |(i, _)| at + needle.len() + i);
    Some(format!("{}{}{}", if start > 0 { "…" } else { "" }, source[start..end].trim(), if end < source.len() { "…" } else { "" }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, name: &str, title: &str, content: Value) {
        let mut document = underleaf_document::create_blank_document(title, &uuid::Uuid::new_v4().to_string(), "2026-01-01T00:00:00.000Z");
        document.content = content.as_array().unwrap().clone();
        std::fs::write(root.join(name), document.to_file_bytes()).unwrap();
    }

    #[test]
    fn finds_words_in_text_captions_and_titles_across_marks() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "a.underleaf", "Trip", serde_json::json!([
            { "type": "p", "id": "1", "children": [{ "text": "We took the slow " }, { "text": "ferry to Naxos", "bold": true }, { "text": " in May." }] },
            { "type": "img", "id": "2", "url": "x.png", "caption": [{ "text": "The harbour" }], "children": [{ "text": "" }] },
        ]));
        write(dir.path(), "b.underleaf", "Ferry times", serde_json::json!([{ "type": "p", "id": "1", "children": [{ "text": "Nothing here." }] }]));
        let found = |query: &str| search_documents(dir.path(), query);
        let ferry = found("  SLOW   ferry ");
        assert_eq!(ferry.len(), 1);
        assert_eq!(ferry[0].path, "a.underleaf");
        assert!(ferry[0].snippet.as_deref().unwrap().contains("slow ferry to Naxos"));
        assert_eq!(found("harbour").len(), 1);
        assert_eq!(found("ferry").len(), 2);
        assert!(found("ferry").iter().any(|m| m.path == "b.underleaf" && m.snippet.is_none()));
        assert!(found("zebra").is_empty() && found("  ").is_empty());
        // A changed file is read again.
        write(dir.path(), "a.underleaf", "Trip", serde_json::json!([{ "type": "p", "id": "1", "children": [{ "text": "Now by train." }] }]));
        assert!(found("harbour").is_empty());
        assert_eq!(found("train").len(), 1);
    }

    #[test]
    fn a_snippet_is_cut_at_letters_of_any_length() {
        let text = format!("{} needle {}", "é ".repeat(100), "日本語".repeat(100));
        let cut = snippet(&text, "needle").unwrap();
        assert!(cut.starts_with('…') && cut.ends_with('…') && cut.contains("needle"));
        assert!(snippet("İstanbul needle", "needle").unwrap().contains("needle"));
    }
}

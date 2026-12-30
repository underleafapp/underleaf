//! Clipboard Markdown into Plate nodes: the one paste parser, for the app (through the engine), the
//! editor served by `underleaf open` and the browser editor (compiled to WebAssembly, crates/underleaf-wasm).

use serde_json::{json, Value};

use crate::parse::{parse_with_inspection, ParseContext};

fn strings(value: &Value) -> Vec<String> {
    value.as_array().map(|items| items.iter().filter_map(Value::as_str).map(String::from).collect()).unwrap_or_default()
}

/// Quotes nested deeper than this are flattened to it on paste: thousands of `>` overflowed the parser's stack.
const MAX_QUOTE_DEPTH: usize = 64;

/// The text with every line's run of `>` markers cut to [`MAX_QUOTE_DEPTH`].
fn cap_quote_depth(markdown: &str) -> std::borrow::Cow<'_, str> {
    static QUOTES: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"(?m)^[ \t]*>(?:[ \t]*>)*").unwrap());
    if !QUOTES.find_iter(markdown).any(|m| m.as_str().matches('>').count() > MAX_QUOTE_DEPTH) {
        return std::borrow::Cow::Borrowed(markdown);
    }
    QUOTES.replace_all(markdown, |found: &regex::Captures| {
        let run = &found[0];
        if run.matches('>').count() > MAX_QUOTE_DEPTH { ">".repeat(MAX_QUOTE_DEPTH) } else { run.to_string() }
    })
}

/// `{ markdown, existingIds?, citationKeys?, hasBibliography? }` to `{ nodes, bibtexImports }`, or null when
/// the text is not Markdown the editor should take (the caller then inserts it as plain text).
pub fn parse_paste(request: &Value) -> Value {
    let markdown = cap_quote_depth(request["markdown"].as_str().unwrap_or_default());
    let mut inspection = None;
    let result = parse_with_inspection(
        &markdown,
        &ParseContext {
            existing_ids: strings(&request["existingIds"]),
            citation_keys: strings(&request["citationKeys"]),
            has_bibliography: request["hasBibliography"].as_bool().unwrap_or(false),
            id_factory: None,
            known_bare_citations_only: true,
            regenerate_conflicts: true,
            known_ids: vec![],
        },
        |pre| {
            if request["inspect"] == true {
                inspection = Some(json!({
                    "source": pre.source,
                    "hasExtensions": !pre.fences.is_empty(),
                }));
            }
        },
    );
    let front_matter = result.front_matter.filter(|fields| !fields.is_empty());
    let invalid = result.diagnostics.iter().any(|d| d.severity == "error" && d.code == "markdown-invalid-content");
    let mut answer = Value::Null;
    if !invalid && !(result.content.is_empty() && result.bibtex_imports.is_empty() && front_matter.is_none()) {
        answer = json!({ "nodes": result.content, "bibtexImports": result.bibtex_imports });
        if let Some(fields) = front_matter {
            answer["frontMatter"] = Value::Object(fields);
        }
    }
    if let Some(mut inspection) = inspection {
        inspection["parsed"] = answer;
        return inspection;
    }
    answer
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn front_matter_comes_back_for_the_title_block() {
        let answer = parse_paste(&json!({ "markdown": "---\ntitle: Pasted paper\nauthor: Ada\n---\n\n# Intro\n\nText." }));
        assert_eq!(answer["frontMatter"]["title"], "Pasted paper");
        assert_eq!(answer["nodes"][0]["type"], "h1");
        let alone = parse_paste(&json!({ "markdown": "---\ntitle: Only this\n---\n" }));
        assert_eq!(alone["frontMatter"]["title"], "Only this");
    }

    #[test]
    fn thousands_of_nested_quotes_paste_without_overflowing() {
        let answer = parse_paste(&json!({ "markdown": format!("{}deep", ">".repeat(2000)) }));
        assert!(answer.to_string().contains("deep"));
        let answer = parse_paste(&json!({ "markdown": format!("{}deep", "> ".repeat(2000)) }));
        assert!(answer.to_string().contains("deep"));
    }

    #[test]
    fn markdown_becomes_nodes_with_ids_new_to_the_document() {
        let answer = parse_paste(&json!({ "markdown": "# Methods {#sec-methods}\n\nSee page @sec-methods{.page} for details.", "existingIds": ["sec-methods"] }));
        let nodes = answer["nodes"].as_array().expect("nodes");
        assert_eq!(nodes[0]["type"], "h1");
        assert_ne!(nodes[0]["id"], "sec-methods", "an ID the document already has is made new");
        let refs: Vec<&Value> = nodes[1]["children"].as_array().unwrap().iter().filter(|c| c["type"] == "ref").collect();
        assert_eq!(refs[0]["form"], "page");
    }

    #[test]
    fn an_unknown_bare_key_stays_text_and_nothing_gives_null() {
        let answer = parse_paste(&json!({ "markdown": "Hello @someone{.page} there." }));
        assert!(answer.to_string().contains("@someone{.page}"));
        assert_eq!(parse_paste(&json!({ "markdown": "" })), Value::Null);
    }

    #[test]
    fn inspection_uses_the_codec_source_and_keeps_the_parsed_result() {
        let answer = parse_paste(&json!({
            "markdown": "# Methods {#sec-methods}\n\n```mermaid\nA --> B\n```",
            "inspect": true
        }));
        assert_eq!(answer["hasExtensions"], true);
        assert!(!answer["source"].as_str().unwrap().contains("{#sec-methods}"));
        assert_eq!(answer["parsed"]["nodes"][0]["id"], "sec-methods");
        assert_eq!(answer["parsed"]["nodes"][1]["type"], "mermaid");
    }
}

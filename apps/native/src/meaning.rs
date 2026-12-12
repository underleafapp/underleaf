//! Find by meaning (`src/features/find/meaning.ts`): the document's text blocks go to the
//! chosen agent as numbered passages in one tool-free question, and it names the ones about the query.

use serde_json::Value;

const PASSAGE_CHARS: usize = 240;
const MAX_PASSAGES: usize = 300;
const MAX_TOTAL_CHARS: usize = 40_000;
const MAX_RESULTS: usize = 12;

/// One passage the model reads: the block to jump to and its text.
#[derive(Clone, Debug, PartialEq)]
pub struct Passage {
    pub block: String,
    pub text: String,
}

fn is_text_block(node: &Value) -> bool {
    node.get("children").and_then(Value::as_array).is_some_and(|c| !c.is_empty() && c.iter().all(|c| c.get("text").and_then(Value::as_str).is_some()))
}

/// The document's text blocks as passages, in reading order, trimmed to what one question can hold.
pub fn collect(document: &Value) -> Vec<Passage> {
    fn walk(nodes: &[Value], inherited: Option<&str>, out: &mut Vec<Passage>, total: &mut usize) {
        for node in nodes {
            if out.len() >= MAX_PASSAGES || *total >= MAX_TOTAL_CHARS {
                return;
            }
            let own = node.get("id").and_then(Value::as_str).or(inherited);
            if is_text_block(node) {
                let raw: String = node["children"].as_array().unwrap().iter().filter_map(|c| c["text"].as_str()).collect();
                let text = raw.split_whitespace().collect::<Vec<_>>().join(" ");
                let Some(own) = own.filter(|_| !text.is_empty()) else { continue };
                let clipped = if text.chars().count() > PASSAGE_CHARS { format!("{}…", text.chars().take(PASSAGE_CHARS).collect::<String>()) } else { text };
                *total += clipped.chars().count();
                out.push(Passage { block: own.to_string(), text: clipped });
            } else if let Some(children) = node.get("children").and_then(Value::as_array) {
                walk(children, own, out, total);
            }
        }
    }
    let mut out = Vec::new();
    walk(document.get("content").and_then(Value::as_array).map_or(&[][..], Vec::as_slice), None, &mut out, &mut 0);
    out
}

/// The question for the agent: the instruction and the numbered passages.
pub fn prompt(query: &str, passages: &[Passage]) -> String {
    let instruction = [
        "Below is a document as numbered passages.".to_string(),
        format!("Find every passage that is about: {}", query.trim()),
        "Match on meaning, not on exact words: a passage counts when it covers the topic in other words too.".into(),
        format!("Answer with ONLY a JSON array of passage numbers, most relevant first, at most {MAX_RESULTS} (for example [4, 9]). Answer [] when nothing fits."),
    ]
    .join("\n");
    let list = passages.iter().enumerate().map(|(i, p)| format!("[{}] {}", i + 1, p.text)).collect::<Vec<_>>().join("\n");
    underleaf_agents::inline_ai::inline_ai_prompt(&instruction, &list)
}

/// The passages named in the answer, in its order, once each. Unknown numbers are ignored.
pub fn parse(answer: &str, passages: &[Passage]) -> Vec<Passage> {
    let Some(start) = answer.find('[') else { return Vec::new() };
    let Some(len) = answer[start..].find(']') else { return Vec::new() };
    let mut seen = std::collections::HashSet::new();
    answer[start + 1..start + len]
        .split(|c: char| !c.is_ascii_digit())
        .filter_map(|n| n.parse::<usize>().ok())
        .filter(|n| *n >= 1 && *n <= passages.len() && seen.insert(*n))
        .take(MAX_RESULTS)
        .map(|n| passages[n - 1].clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn numbers_passages_and_reads_the_answer() {
        let doc = json!({ "content": [
            { "id": "a", "type": "h1", "children": [{ "text": "Memory" }] },
            { "id": "b", "type": "p", "children": [{ "text": "  We   cut memory " }, { "text": "use." }] },
            { "id": "t", "type": "table", "children": [{ "type": "tr", "children": [{ "type": "td", "children": [{ "type": "p", "children": [{ "text": "cell" }] }] }] }] },
            { "id": "e", "type": "p", "children": [{ "text": " " }] },
        ] });
        let passages = collect(&doc);
        assert_eq!(passages.iter().map(|p| (p.block.as_str(), p.text.as_str())).collect::<Vec<_>>(), [("a", "Memory"), ("b", "We cut memory use."), ("t", "cell")]);
        assert!(prompt("ram", &passages).contains("[2] We cut memory use."));
        let found = parse("Sure: [3, 2, 2, 9]", &passages);
        assert_eq!(found.iter().map(|p| p.block.as_str()).collect::<Vec<_>>(), ["t", "b"]);
        assert!(parse("none", &passages).is_empty());
    }
}

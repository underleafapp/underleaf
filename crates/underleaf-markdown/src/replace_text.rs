//! `replaceText {find, replace, all?, nodeId?}` (`replace-text.ts`,
//! `replace-markdown-match.ts`): plain find-and-replace for agents, the same
//! contract as an editor's Edit tool. It expands into native `setText` operations
//! on the text leaves that contain the match (and `setPublishing` for front-matter
//! text). Text that is not plain text but occurs in the compact Markdown (a table
//! row, a chart's JSON, `@thm-main`, a `:::` fence) rewrites the blocks that
//! contain it from their Markdown with `replaceWithMarkdown`.

use std::sync::LazyLock;

use fancy_regex::Regex as Fancy;
use regex::Regex;
use serde_json::{Map, Value, json};
use underleaf_document::DocumentState;

use crate::codec::{SerializeOptions, serialize_blocks};
use crate::expand::OpRequest;
use crate::front_matter::{Split, cover_field_in_yaml, front_matter_yaml, parse_front_matter, split_front_matter};
use crate::preprocess::PANDOC_INFO_ATTRIBUTES;
use crate::shared::{js_trim, utf16_len};

pub struct ReplaceTextArgs {
    pub find: String,
    pub replace: String,
    pub all: bool,
    pub node_id: Option<String>,
}

// ---- finding text in the compact Markdown the way an agent remembers it ----

static ID_ANNOTATION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[ \t]*\{#[^\s{}]+\}|[ \t]+#[^\s{}]+").unwrap());
static DIV_NAME_BEFORE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\{\.[A-Za-z][A-Za-z0-9_-]*$").unwrap());
static SUPPLEMENT_BEFORE_REF: LazyLock<Fancy> = LazyLock::new(|| {
    Fancy::new(r"(?i)(^|[\s(])(?:figures?|figs?\.|tables?|tabs?\.|sections?|secs?\.|§|equations?|eqs?\.|eqns?\.|theorems?|thms?\.|lemmas?|definitions?|defs?\.|corollar(?:y|ies)|propositions?|props?\.|remarks?|examples?|appendix|appendices|algorithms?|alg\.)[ \t\u{00a0}~]+(?=@[A-Za-z])").unwrap()
});
static TYPED_QED: LazyLock<Fancy> = LazyLock::new(|| Fancy::new(r"[ \t]*(?:∎|□|■|◻|◼|\(QED\)|Q\.E\.D\.|QED\.?)[ \t]*(?=\n|$)").unwrap());
static KEEP_IDS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\{#|\{\.[A-Za-z][A-Za-z0-9_-]*[^}\n]*#").unwrap());
const LOOSE: &str = "[]{},:";
const ESCAPABLE: &str = "\\`*_{}[]()#+-.!|<>~$@^";

pub struct MarkdownMatch {
    pub start: usize,
    pub end: usize,
    pub ids: Vec<(usize, String)>,
}

fn is_word(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

fn escape(c: char) -> String {
    if ".*+?^${}()|[]\\".contains(c) { format!("\\{c}") } else { c.to_string() }
}

fn pattern(find: &str) -> Fancy {
    let chars: Vec<char> = js_trim(find).chars().collect();
    let mut source = String::new();
    let mut index = 0;
    while index < chars.len() {
        let c = chars[index];
        if c.is_whitespace() {
            let mut end = index;
            while end + 1 < chars.len() && chars[end + 1].is_whitespace() {
                end += 1;
            }
            let before = index.checked_sub(1).map(|i| chars[i]);
            let after = chars.get(end + 1).copied();
            source.push_str(if before.is_some_and(is_word) && after.is_some_and(is_word) { r"(?:\s|\\(?=\n))+" } else { r"(?:\s|\\(?=\n))*" });
            index = end + 1;
            continue;
        }
        let previous = index.checked_sub(1).map(|i| chars[i]);
        if let Some(p) = previous {
            if !p.is_whitespace() && (LOOSE.contains(c) || LOOSE.contains(p)) {
                source.push_str(r"\s*");
            }
        }
        if ESCAPABLE.contains(c) && previous != Some('\\') {
            source.push_str(r"(?:\\)?");
        }
        source.push_str(&escape(c));
        index += 1;
    }
    Fancy::new(&source).unwrap_or_else(|_| Fancy::new("$^").unwrap())
}

/// Matches of `find` in `source`, in source coordinates, with the IDs skipped inside each.
pub fn find_in_markdown(source: &str, find: &str) -> Vec<MarkdownMatch> {
    if js_trim(find).is_empty() {
        return vec![];
    }
    let find = PANDOC_INFO_ATTRIBUTES.replace_all(find, |c: &regex::Captures| format!("{{#{}}} {}", &c[1], js_trim(&c[2]))).into_owned();
    let find = SUPPLEMENT_BEFORE_REF.replace_all(&find, "$1").into_owned();
    let find = TYPED_QED.replace_all(&find, "").into_owned();
    let keep_ids = KEEP_IDS.is_match(&find);
    let mut stripped = String::new();
    let mut origin: Vec<usize> = Vec::new();
    let mut removed: Vec<(usize, String)> = Vec::new();
    let mut cursor = 0;
    let annotations: Vec<regex::Match> = if keep_ids {
        vec![]
    } else {
        ID_ANNOTATION
            .find_iter(source)
            .filter(|m| !m.as_str().trim_start().starts_with('#') || DIV_NAME_BEFORE.is_match(&source[..m.start()]))
            .collect()
    };
    for m in annotations {
        for i in cursor..m.start() {
            origin.push(i);
        }
        stripped.push_str(&source[cursor..m.start()]);
        removed.push((stripped.len(), js_trim(m.as_str()).to_string()));
        cursor = m.end();
    }
    for i in cursor..source.len() {
        origin.push(i);
    }
    stripped.push_str(&source[cursor..]);
    origin.push(source.len());

    let re = pattern(&find);
    let mut matches = Vec::new();
    for m in re.find_iter(&stripped).flatten() {
        if m.as_str().is_empty() {
            continue;
        }
        let (from, to) = (m.start(), m.end());
        matches.push(MarkdownMatch {
            start: origin[from],
            end: origin[to - 1] + 1,
            ids: removed.iter().filter(|(at, _)| *at > from && *at < to).map(|(at, text)| (at - from, text.clone())).collect(),
        });
    }
    matches
}

fn squash(text: &str) -> String {
    text.chars().filter(|c| !c.is_whitespace()).collect()
}

/// The replacement with each skipped `{#id}` put back after the unchanged text that preceded it.
pub fn with_kept_ids(matched: &str, replace: &str, ids: &[(usize, String)]) -> String {
    if ids.is_empty() {
        return replace.to_string();
    }
    let stripped_match = ID_ANNOTATION.replace_all(matched, "").into_owned();
    let mut result = replace.to_string();
    let mut sorted: Vec<&(usize, String)> = ids.iter().collect();
    sorted.sort_by(|a, b| b.0.cmp(&a.0));
    for (offset, text) in sorted {
        let before: Vec<char> = squash(&stripped_match[..(*offset).min(stripped_match.len())]).chars().collect();
        let chars: Vec<(usize, char)> = result.char_indices().collect();
        let mut consumed = 0;
        let mut at: Option<usize> = None;
        let mut index = 0;
        loop {
            if consumed == before.len() {
                at = Some(chars.get(index).map_or(result.len(), |c| c.0));
                break;
            }
            let Some(&(_, c)) = chars.get(index) else { break };
            if c.is_whitespace() {
                index += 1;
                continue;
            }
            if Some(&c) != before.get(consumed) {
                break;
            }
            consumed += 1;
            index += 1;
        }
        if let Some(at) = at {
            if !result.contains(text.as_str()) {
                let head = result[..at].trim_end_matches([' ', '\t']).to_string();
                result = format!("{head} {text}{}", &result[at..]);
            }
        }
    }
    result
}

// ---- replaceText ----

struct LeafMatch {
    node_id: String,
    path: Vec<usize>,
    text: String,
    count: usize,
}

fn count_of(text: &str, find: &str) -> usize {
    if find.is_empty() { 0 } else { text.matches(find).count() }
}

fn collect_leaves(nodes: &[Value], out: &mut Vec<LeafMatch>, find: &str, owner: Option<(&str, &[usize])>) {
    for (index, node) in nodes.iter().enumerate() {
        let Some(map) = node.as_object() else { continue };
        if let (Some(Value::String(text)), None, Some((id, path))) = (map.get("text"), map.get("type"), owner) {
            let count = count_of(text, find);
            if count > 0 {
                let mut p = path.to_vec();
                p.push(index);
                out.push(LeafMatch { node_id: id.to_string(), path: p, text: text.clone(), count });
            }
            continue;
        }
        let Some(Value::Array(children)) = map.get("children") else { continue };
        let own = map.get("id").and_then(Value::as_str).filter(|s| !s.is_empty());
        match (own, owner) {
            (Some(id), _) => collect_leaves(children, out, find, Some((id, &[]))),
            (None, Some((id, path))) => {
                let mut p = path.to_vec();
                p.push(index);
                collect_leaves(children, out, find, Some((id, &p)));
            }
            (None, None) => collect_leaves(children, out, find, None),
        }
    }
}

fn plain_text(node: &Value) -> String {
    match node {
        Value::Object(m) => match (m.get("text"), m.get("children")) {
            (Some(Value::String(t)), _) => t.clone(),
            (_, Some(Value::Array(c))) => c.iter().map(plain_text).collect(),
            _ => String::new(),
        },
        _ => String::new(),
    }
}

fn find_by_id<'a>(nodes: &'a [Value], id: &str) -> Option<&'a Value> {
    for node in nodes {
        if node.get("id").and_then(Value::as_str) == Some(id) {
            return Some(node);
        }
        if let Some(found) = node.get("children").and_then(Value::as_array).and_then(|c| find_by_id(c, id)) {
            return Some(found);
        }
    }
    None
}

fn clip_text(text: &str, max: usize) -> String {
    static WS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+").unwrap());
    let single = js_trim(&WS.replace_all(text, " ")).to_string();
    if utf16_len(&single) <= max {
        return single;
    }
    let mut out = String::new();
    let mut n = 0;
    for c in single.chars() {
        n += c.len_utf16();
        if n > max - 1 {
            break;
        }
        out.push(c);
    }
    out.push('…');
    out
}

fn not_found(find: &str, scope: &[Value]) -> String {
    static WORDS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\p{L}\p{N}][\p{L}\p{N}.%-]*").unwrap());
    let base = format!("\"{}\" was not found in the document text or front matter (as it stands after any earlier operations in this batch).", clip_text(find, 160));
    let lower = find.to_lowercase();
    let mut words: Vec<String> = Vec::new();
    for m in WORDS.find_iter(&lower) {
        let w = m.as_str().to_string();
        if !words.contains(&w) && utf16_len(&w) >= 3 {
            words.push(w);
        }
    }
    if words.is_empty() {
        return base;
    }
    let mut best: Option<(String, String, f64)> = None;
    fn visit(nodes: &[Value], words: &[String], best: &mut Option<(String, String, f64)>) {
        for node in nodes {
            let Some(map) = node.as_object() else { continue };
            let text = plain_text(node);
            if let (Some(id), false) = (map.get("id").and_then(Value::as_str), text.is_empty()) {
                let lower = text.to_lowercase();
                let score = words.iter().filter(|w| lower.contains(w.as_str())).count() as f64 / words.len() as f64;
                let better = match best {
                    None => true,
                    Some((_, t, s)) => score > *s || (score == *s && utf16_len(&text) < utf16_len(t)),
                };
                if better {
                    *best = Some((id.to_string(), text, score));
                }
            }
            if let Some(Value::Array(c)) = map.get("children") {
                visit(c, words, best);
            }
        }
    }
    visit(scope, &words, &mut best);
    match best {
        Some((id, text, score)) if score >= 0.5 => format!("{base} Closest text, in {{#{id}}}: \"{}\". Copy the find text from it, or replace that block with replaceWithMarkdown.", clip_text(&text, 240)),
        _ => base,
    }
}

struct Span {
    start: usize,
    end: usize,
    id: Option<String>,
}

struct Found {
    first: usize,
    last: usize,
    m: MarkdownMatch,
}

fn markdown_matches(state: &DocumentState, find: &str, node_id: Option<&str>) -> (String, Vec<Span>, Vec<Found>) {
    let blocks = serialize_blocks(&state.content, &SerializeOptions::default());
    let mut source = String::new();
    let mut spans = Vec::new();
    for (index, block) in blocks.iter().enumerate() {
        if index > 0 {
            source.push_str(block.join_previous);
        }
        let start = source.len();
        source.push_str(&block.markdown);
        spans.push(Span { start, end: source.len(), id: block.id.clone() });
    }
    let mut found = Vec::new();
    for m in find_in_markdown(&source, find) {
        let Some(first) = spans.iter().position(|s| s.end > m.start) else { continue };
        let mut last = first;
        while last + 1 < spans.len() && spans[last].end < m.end {
            last += 1;
        }
        if let Some(id) = node_id {
            if !spans[first..=last].iter().any(|s| s.id.as_deref() == Some(id)) {
                continue;
            }
        }
        found.push(Found { first, last, m });
    }
    (source, spans, found)
}

enum ViaMarkdown {
    Ops { operations: Vec<OpRequest>, count: usize },
}

fn markdown_replacement(state: &DocumentState, args: &ReplaceTextArgs) -> Result<Option<ViaMarkdown>, String> {
    let (source, spans, matches) = markdown_matches(state, &args.find, args.node_id.as_deref());
    if matches.is_empty() {
        return Ok(None);
    }
    if matches.len() > 1 && !args.all {
        let mut ids: Vec<String> = Vec::new();
        for m in &matches {
            let id = spans[m.first].id.clone().unwrap_or_else(|| "?".into());
            if !ids.contains(&id) {
                ids.push(id);
            }
        }
        let listed: Vec<String> = ids.iter().map(|i| format!("\"{i}\"")).collect();
        return Err(format!(
            "\"{}\" matches {} times in the document Markdown (in {}). Add surrounding text so it matches once, pass nodeId, or set all: true.",
            args.find,
            matches.len(),
            listed.join(", ")
        ));
    }
    let mut runs: Vec<(usize, usize)> = Vec::new();
    for m in &matches {
        match runs.last_mut() {
            Some(prev) if m.first <= prev.1 => prev.1 = prev.1.max(m.last),
            _ => runs.push((m.first, m.last)),
        }
    }
    let mut operations = Vec::new();
    for (first, last) in runs {
        let ids: Vec<Option<&String>> = spans[first..=last].iter().map(|s| s.id.as_ref()).collect();
        if ids.iter().any(Option::is_none) {
            return Err(format!("\"{}\" is inside a block without an ID; replace it with replaceWithMarkdown.", args.find));
        }
        let ids: Vec<String> = ids.into_iter().flatten().cloned().collect();
        let (start, end) = (spans[first].start, spans[last].end);
        let mut text = String::new();
        let mut cursor = start;
        for f in &matches {
            if f.m.start < start || f.m.start >= end {
                continue;
            }
            let matched = &source[f.m.start..f.m.end];
            text.push_str(&source[cursor..f.m.start]);
            text.push_str(&with_kept_ids(matched, js_trim(&args.replace), &f.m.ids));
            cursor = f.m.end;
        }
        text.push_str(&source[cursor..end]);
        if js_trim(&text).is_empty() {
            operations.push(OpRequest::new("removeNodes", json!({ "nodeIds": ids })));
        } else {
            // A figure's source (a chart's JSON, a plot's functions) that the replacement leaves unreadable would
            // become a code block: refuse instead, so the figure and its references stay.
            let before = crate::parse::parse_underleaf_markdown(&source[start..end], &crate::parse::ParseContext::default());
            let after = crate::parse::parse_underleaf_markdown(&text, &crate::parse::ParseContext::default());
            let broken = |d: &&crate::shared::Diagnostic| d.severity == "error" && d.code.contains("fence-invalid");
            if let Some(problem) = after.diagnostics.iter().find(broken).filter(|_| !before.diagnostics.iter().any(|d| broken(&d))) {
                return Err(format!("Replacing \"{}\" would break {}: {} Nothing was changed; edit that block's source with replaceWithMarkdown or setElementProperties.", clip_text(&args.find, 120), ids.iter().map(|i| format!("\"{i}\"")).collect::<Vec<_>>().join(", "), problem.message));
            }
            // A find that runs across blocks can merge a heading into the text around it: refuse rather than lose it.
            let kinds = |content: &[Value]| -> Vec<(String, String)> {
                content.iter().filter_map(|b| Some((b.get("id")?.as_str()?.to_string(), b.get("type")?.as_str()?.to_string()))).collect()
            };
            let (was, now) = (kinds(&before.content), kinds(&after.content));
            if let Some((id, kind)) = was.iter().find(|(id, kind)| kind.len() == 2 && kind.starts_with('h') && !now.iter().any(|(i, k)| i == id && k == kind)) {
                return Err(format!(
                    "Replacing \"{}\" would turn the {kind} heading {{#{id}}} into body text, because the find runs across blocks. Nothing was changed; replace within one block, or rewrite those blocks with replaceWithMarkdown.",
                    clip_text(&args.find, 120)
                ));
            }
            operations.push(OpRequest::new("replaceWithMarkdown", json!({ "nodeIds": ids, "markdown": text })));
        }
    }
    Ok(Some(ViaMarkdown::Ops { operations, count: matches.len() }))
}

static MARKDOWN_SYNTAX: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)\[@|(?:^|[\s(\[])@[A-Za-z]|\$|\*\*|`|\n|\{#|^:::").unwrap());
static MARKDOWN_TOKENS: LazyLock<Vec<Regex>> = LazyLock::new(|| {
    [r"\[@", r"(?:^|[\s(\[])@[A-Za-z]", r"\$", r"\*\*", r"`", r"\n", r"\{#", r"(?m)^:::", r"\[\^"].iter().map(|p| Regex::new(p).unwrap()).collect()
});

fn adds_markdown(find: &str, replace: &str) -> bool {
    MARKDOWN_TOKENS.iter().any(|t| t.find_iter(replace).count() > t.find_iter(find).count())
}

const FRONT_MATTER_TEXT: [&str; 3] = ["title", "subtitle", "abstract"];

/// Expands a `replaceText` into native operations (`setText`, `setPublishing`, or `replaceWithMarkdown`).
/// A match inside the front matter's YAML spelling (`subtitle: Q3`, `number-sections: true`) is not read yet.
pub fn expand_replace_text(state: &DocumentState, args: &ReplaceTextArgs) -> Result<Vec<OpRequest>, String> {
    let (find, replace) = (&args.find, &args.replace);
    let mut scope: Vec<Value> = state.content.clone();
    if let Some(id) = &args.node_id {
        let Some(root) = find_by_id(&state.content, id) else { return Err(format!("Node \"{id}\" was not found.")) };
        scope = vec![root.clone()];
    }
    let mut leaves = Vec::new();
    collect_leaves(&scope, &mut leaves, find, None);
    let front: Option<&Map<String, Value>> = if args.node_id.is_none() { state.publishing.get("frontMatter").and_then(Value::as_object) } else { None };
    let front_fields: Vec<&str> = front.map(|f| FRONT_MATTER_TEXT.iter().copied().filter(|k| f.get(*k).and_then(Value::as_str).is_some_and(|s| s.contains(find.as_str()))).collect()).unwrap_or_default();
    let leaf_total: usize = leaves.iter().map(|l| l.count).sum();
    let total = leaf_total + front.map_or(0, |f| front_fields.iter().map(|k| count_of(f[*k].as_str().unwrap(), find)).sum());

    let writes_markdown = MARKDOWN_SYNTAX.is_match(replace) && adds_markdown(find, replace);
    if let Some(ViaMarkdown::Ops { operations, count }) = markdown_replacement(state, args)? {
        if count > leaf_total || (writes_markdown && count == leaf_total) {
            if !front_fields.is_empty() && !args.all {
                return Err(format!("\"{find}\" matches in the document and in the front matter; add surrounding text so it matches once, or set all: true."));
            }
            let mut all = operations;
            if let (false, Some(front)) = (front_fields.is_empty(), front) {
                let mut updated = front.clone();
                for k in &front_fields {
                    updated.insert((*k).into(), Value::String(front[*k].as_str().unwrap().replace(find.as_str(), replace)));
                }
                let mut publishing = state.publishing.clone();
                publishing.insert("frontMatter".into(), Value::Object(updated));
                all.push(OpRequest::new("setPublishing", json!({ "publishing": publishing })));
            }
            return Ok(all);
        }
    }
    if total == 0 {
        if let Some(via_yaml) = front_matter_replacement(state, args) {
            return via_yaml;
        }
        let blocks: Vec<String> = scope.iter().filter(|n| plain_text(n).contains(find.as_str())).filter_map(|n| n.get("id").and_then(Value::as_str).map(str::to_string)).collect();
        return Err(if blocks.is_empty() {
            not_found(find, &scope)
        } else {
            let listed: Vec<String> = blocks.iter().map(|i| format!("\"{i}\"")).collect();
            format!("\"{find}\" spans formatting, a citation or a reference in {}; replace a shorter run of plain text, or that block with replaceWithMarkdown.", listed.join(", "))
        });
    }
    if total > 1 && !args.all {
        let mut where_: Vec<String> = leaves.iter().map(|l| l.node_id.clone()).collect();
        where_.extend(front_fields.iter().map(|f| format!("frontMatter.{f}")));
        let mut unique: Vec<String> = Vec::new();
        for w in where_ {
            if !unique.contains(&w) {
                unique.push(w);
            }
        }
        let listed: Vec<String> = unique.iter().map(|i| format!("\"{i}\"")).collect();
        return Err(format!("\"{find}\" matches {total} times (in {}). Add surrounding words so it matches once, pass nodeId, or set all: true.", listed.join(", ")));
    }
    let mut operations: Vec<OpRequest> = leaves.iter().map(|l| OpRequest::new("setText", json!({ "nodeId": l.node_id, "path": l.path, "text": l.text.replace(find.as_str(), replace) }))).collect();
    if let (false, Some(front)) = (front_fields.is_empty(), front) {
        let mut updated = front.clone();
        for k in &front_fields {
            updated.insert((*k).into(), Value::String(front[*k].as_str().unwrap().replace(find.as_str(), replace)));
        }
        let mut publishing = state.publishing.clone();
        publishing.insert("frontMatter".into(), Value::Object(updated));
        operations.push(OpRequest::new("setPublishing", json!({ "publishing": publishing })));
    }
    Ok(operations)
}

/// Text in the YAML front matter that a compact read shows (`subtitle: Q3 2026`, `number-sections: true`,
/// a `cover:` field): edit that YAML and read it back, as a write would. The edited YAML replaces the
/// title block, so removing a line removes that field.
fn front_matter_replacement(state: &DocumentState, args: &ReplaceTextArgs) -> Option<Result<Vec<OpRequest>, String>> {
    if args.node_id.is_some() {
        return None;
    }
    let publishing = &state.publishing;
    let numbered = publishing.get("headingNumbering").and_then(Value::as_str).is_some_and(|s| !s.is_empty());
    let stored = parse_front_matter(publishing.get("frontMatter"));
    // The read shows plain YAML; agents that quote every value (as older reads did) match the quoted form.
    let forms: Vec<String> = [false, true].iter().map(|quoted| front_matter_yaml(stored.as_ref(), numbered.then_some(true), publishing.get("coverPage"), publishing.get("maxPages"), *quoted)).collect();
    if forms[0].is_empty() {
        return None;
    }
    let (yaml, matches) = forms.iter().map(|yaml| (yaml.clone(), find_in_markdown(yaml, &args.find))).find(|(_, m)| !m.is_empty())?;
    // Only edit through YAML that reads back to exactly the stored title block; anything else could lose a field.
    let echo = split_front_matter(&format!("{yaml}\n"));
    let stored_map = stored.unwrap_or_default();
    let reads_back = matches!(&echo, Split::Ok { front_matter, .. } if underleaf_document::canonical::canonical_json(&Value::Object(front_matter.clone())) == underleaf_document::canonical::canonical_json(&Value::Object(stored_map.clone())));
    if !reads_back {
        return Some(Err("This title block has details the front-matter YAML cannot show exactly (such as an affiliation no author uses), so it was not edited as text. Change it with updatePublishing {frontMatter: {...}}, which merges field by field.".into()));
    }
    let (find, replace) = (&args.find, &args.replace);
    if matches.len() > 1 && !args.all {
        return Some(Err(format!("\"{}\" matches {} times in the front matter. Add surrounding text so it matches once, or set all: true.", clip_text(find, 120), matches.len())));
    }
    // Matches start after the find's leading indentation; take the same indentation off the replacement.
    let lead: String = find.trim_start_matches('\n').chars().take_while(|c| *c == ' ' || *c == '\t').collect();
    let body = replace.trim_start_matches('\n');
    let replacement = if !lead.is_empty() && body.starts_with(&lead) { body[lead.len()..].to_string() } else { body.trim_start().to_string() };
    let mut edited = yaml.clone();
    for m in matches.iter().rev() {
        edited = format!("{}{}{}", &edited[..m.start], replacement, &edited[m.end..]);
    }
    let set_publishing = |next: Map<String, Value>| Some(Ok(vec![OpRequest::new("setPublishing", json!({ "publishing": next }))]));
    match split_front_matter(&format!("{edited}\n")) {
        Split::None => {
            static FENCES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^---\s*|\s*---$").unwrap());
            if js_trim(&FENCES.replace_all(&edited, "")).is_empty() {
                let mut next = Map::new();
                next.insert("frontMatter".into(), Value::Null);
                next.insert("headingNumbering".into(), Value::Null);
                next.insert("maxPages".into(), Value::Null);
                return set_publishing(next);
            }
            Some(Err("That edit leaves the front matter unreadable (it must stay `---` / key: value lines / `---`). Replace a value, not the fences.".into()))
        }
        Split::Invalid { message, .. } => Some(Err(message)),
        Split::Ok { front_matter, number_sections, cover, max_pages, .. } => {
            let mut next = Map::new();
            next.insert("frontMatter".into(), if front_matter.is_empty() { Value::Null } else { Value::Object(front_matter) });
            next.insert("maxPages".into(), match max_pages { Some(Some(n)) => json!(n), _ => Value::Null });
            if number_sections == Some(true) && !numbered {
                next.insert("headingNumbering".into(), json!("1"));
            }
            if number_sections != Some(true) && numbered {
                next.insert("headingNumbering".into(), Value::Null);
            }
            let current = publishing.get("coverPage").and_then(Value::as_object);
            if let Some(cover) = cover {
                // Fields YAML cannot show (a logo, a font) are kept; the ones it shows are replaced as edited.
                let mut merged: Map<String, Value> = current.map(|c| c.iter().filter(|(k, _)| !cover_field_in_yaml(k)).map(|(k, v)| (k.clone(), v.clone())).collect()).unwrap_or_default();
                for (k, v) in cover {
                    merged.insert(k, v);
                }
                next.insert("coverPage".into(), Value::Object(merged));
            } else if let Some(current) = current.filter(|c| c.get("enabled") != Some(&Value::Bool(false))) {
                let mut disabled = current.clone();
                disabled.insert("enabled".into(), Value::Bool(false));
                next.insert("coverPage".into(), Value::Object(disabled));
            }
            set_publishing(next)
        }
    }
}

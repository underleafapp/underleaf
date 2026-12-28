//! Static reference data served to agents, edited by hand: the advertised tools, the guides, the operation
//! catalogue, node schemas, fonts and built-in format specs.

use std::sync::LazyLock;

use serde_json::Value;

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("bundled MCP asset is valid JSON")
}

pub static TOOLS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/tools.json")));
pub static RESOURCES: LazyLock<Value> = LazyLock::new(|| {
    let mut resources = parse(include_str!("../assets/resources.json"));
    let uri = "underleaf://guide/workspace";
    let skill = include_str!("../../../skills/underleaf/SKILL.md");
    let body = skill.split_once("\n---\n").map_or(skill, |(_, text)| text.trim());
    resources.as_array_mut().expect("resource list").push(serde_json::json!({
        "name":"underleaf-workspace", "uri":uri, "mimeType":"text/markdown",
        "description":"Draft, edit, review and inspect a live document.",
        "contents":[{"uri":uri,"mimeType":"text/markdown","text":body}]
    }));
    resources
});
pub static CAPABILITIES: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/capabilities.json")));
pub static NODE_SCHEMAS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/node-schemas.json")));
pub static FONTS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/fonts.json")));
pub static FORMATS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/formats.json")));
const INSTRUCTIONS: &str = include_str!("../assets/instructions.txt");

/// Sent to every client on initialize, so an agent that has not loaded the skill knows how to present a draft.
pub fn server_instructions(project_root: &str, document: Option<&std::path::Path>) -> String {
    let start = match document {
        Some(path) => format!("Edit only the open document {}. The target is automatic. Use the supplied verified selection and revision when available. Otherwise read the relevant content first. The person controls sharing in the app.", serde_json::Value::String(path.to_string_lossy().into_owned())),
        None => format!(r#"The default library is {}. Resume with underleaf_read editor_context or document_list (sort: recent). For a highlight, use editor_context. When passage.verified is true, use its block IDs and expectedRevision directly. Clarify ambiguous selections.
Use underleaf_document create for a new document or open with target to resume. Show editorUrl immediately in the visible built-in browser side panel. Reuse one tab per document. If there is no built-in browser, give one private local link. Do not also open a file preview, desktop window or PDF. For longer drafts start with the opening section and append as you work. Use open=false for unattended or file-only creation. On editorWarning retry open, never create again.
Group writes with one fresh reviewId per request. Use underleaf_document share_status to look up a saved link without publishing. Only on request, underleaf_document share with enabled=true publishes or updates a read-only link after sign-in. Use enabled=false to revoke it."#, serde_json::Value::String(project_root.into())),
    };
    INSTRUCTIONS.replace("{{START}}", &start)
}

/// A compact single-call cheat-sheet of valid themes, style tokens, front-matter keys, block fences, and drawing rules.
pub fn quick_reference() -> Value {
    serde_json::json!({
        "themes": underleaf_document::theme::theme_ids(),
        "styleTokens": {
            "surface": underleaf_document::theme::SURFACE_IDS,
            "accent": "#rrggbb (contrast >= 3:1)",
            "bodyFont": underleaf_document::theme::THEME_TEXT_FONTS,
            "headingFont": underleaf_document::theme::THEME_TEXT_FONTS,
            "monoFont": underleaf_document::theme::THEME_MONO_FONTS,
            "typeScale": ["compact", "standard", "expressive"],
            "headingWeight": ["regular", "bold"],
            "headingColor": ["ink", "accent"],
            "headingStyle": ["plain", "rule", "bar"],
            "spacing": ["tight", "normal", "airy"],
            "corners": ["square", "soft", "round"],
            "tableStyle": ["minimal", "lined", "striped", "grid"],
            "paragraphStyle": ["spaced", "indented"],
            "headingCase": ["normal", "small-caps"]
        },
        "frontMatterYaml": [
            "title", "subtitle", "author", "affiliation", "abstract", "keywords", "date",
            "number-sections", "heading-numbering", "cover", "max-pages",
            "theme", "style (map)", "font-size", "margin (compact|normal|wide)", "line-spacing",
            "justify", "columns (1|2)", "paper-size", "header", "header-text", "header-section",
            "footer", "footer-text", "equation-numbering", "chapter-breaks", "page-numbers",
            "page-number-start", "page-number-offset", "watermark", "cover-full-bleed", "cover-background"
        ],
        "fences": {
            "chart": "```chart {#fig-id} {\"chartType\":\"bar|horizontalBar|stackedBar|line|area|scatter|pie|donut\",\"labels\":[...],\"datasets\":[{\"label\":\"...\",\"data\":[...]}],\"caption\":\"...\"}",
            "plot": "```plot {#fig-id} {\"functions\":[\"sin(x)\"],\"xMin\":-6,\"xMax\":6,\"caption\":\"...\"}",
            "mermaid": "```mermaid {#fig-id} caption=\"...\" (flowchart, sequenceDiagram, stateDiagram-v2, erDiagram, gantt, mindmap, timeline)",
            "drawing": "```drawing {#fig-id} {\"shapes\":[{\"kind\":\"rect\",\"id\":\"a\",\"at\":[10,20],\"size\":[20,10],\"label\":\"A\"},{\"kind\":\"arrow\",\"from\":\"a.right\",\"to\":\"b.left\"}]} (100x75 grid; anchors: center|top|bottom|left|right|top-left|top-right|bottom-left|bottom-right or {ref,anchor,dx?,dy?}; use local/data-URL SVG in img for organic illustrations)",
            "terminal": "```terminal {#fig-id} title=\"zsh\" caption=\"...\" (raw output, ANSI colors kept; lines starting '$ ' are commands)",
            "entry": "```entry {\"kind\":\"stats|timeline|memo|signature|problem|resume|invoice\", ...}",
            "divs": ["::: {.callout variant=\"info|tip|warning|note|success|error\" title=\"...\"}", "::: {.columns} / ::: {.column width=\"50%\"}", "::: {.theorem|lemma|proposition|corollary|definition|remark|example|proof #id title=\"...\"}"]
        },
        "workflow": [
            "Single-shot: create(title, fileName, publishing?, markdown, open=false) or CLI `underleaf build file.md --pdf`.",
            "Correctness: trust `diagnostics` from writes and `document_check` (refs, citations, KaTeX, drawing bounds/overlaps, refused fences).",
            "Visual checks: use `drawing_preview(nodeId)` for instant zero-Chromium SVG; `document_layout` skips PDF/PNG; `document_preview` supports `contactSheet: true` or `pages: [1, 3, 7]` in one pass."
        ]
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn an_agent_in_the_app_is_not_told_to_share() {
        let scoped = super::server_instructions("/docs", Some(std::path::Path::new("/docs/a.underleaf")));
        assert!(!scoped.contains("underleaf_document share"), "{scoped}");
        assert!(super::server_instructions("/docs", None).contains("underleaf_document share"));
    }
}

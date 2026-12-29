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
pub static NODE_SCHEMAS: LazyLock<Value> = LazyLock::new(|| {
    let raw = parse(include_str!("../assets/node-schemas.json"));
    let inline_child = &raw["inlineChild"];
    let mut nodes = serde_json::Map::new();
    for (kind, meta) in raw["nodes"].as_object().expect("node schema map") {
        let mut properties = serde_json::Map::new();
        properties.insert("id".into(), serde_json::json!({"type": "string", "minLength": 1}));
        properties.insert("type".into(), serde_json::json!({"type": "string", "const": kind}));
        properties.insert("children".into(), serde_json::json!({"type": "array", "items": {"$ref": "#/$defs/__schema0"}}));
        let mut required = vec![Value::from("id"), Value::from("type"), Value::from("children")];
        let mut editable = serde_json::Map::new();

        if let Some(schema) = underleaf_document::node_schemas::node_data_schema(kind) {
            let generated = schema.to_json_schema();
            if let Some(props) = generated.get("properties").and_then(Value::as_object) {
                for (k, v) in props {
                    properties.insert(k.clone(), v.clone());
                    editable.insert(k.clone(), v.clone());
                }
            }
            if let Some(req) = generated.get("required").and_then(Value::as_array) {
                required.extend(req.iter().cloned());
            }
            if let Some(extra) = meta.get("extraEditableProperties").and_then(Value::as_object) {
                for (k, v) in extra {
                    editable.insert(k.clone(), v.clone());
                }
            }
        } else {
            if let Some(props) = meta.get("properties").and_then(Value::as_object) {
                for (k, v) in props { properties.insert(k.clone(), v.clone()); }
            }
            if let Some(req) = meta.get("required").and_then(Value::as_array) {
                required.extend(req.iter().cloned());
            }
            if let Some(edit) = meta.get("editableProperties").and_then(Value::as_object) {
                for (k, v) in edit { editable.insert(k.clone(), v.clone()); }
            }
        }

        nodes.insert(kind.clone(), serde_json::json!({
            "id": kind,
            "label": kind,
            "description": meta["description"],
            "schema": {
                "$schema": "https://json-schema.org/draft/2020-12/schema",
                "type": "object",
                "properties": properties,
                "required": required,
                "additionalProperties": {},
                "$defs": { "__schema0": inline_child },
            },
            "example": meta["example"],
            "editableProperties": editable,
            "metadata": { "documentVersion": 2 },
        }));
    }
    Value::Object(nodes)
});
pub static FONTS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/fonts.json")));
pub static FORMATS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/formats.json")));
const INSTRUCTIONS: &str = include_str!("../assets/instructions.txt");

/// Sent to every client on initialize, so an agent that has not loaded the skill knows how to present a draft.
pub fn server_instructions(project_root: &str, document: Option<&std::path::Path>) -> String {
    let start = match document {
        Some(path) => format!("Edit only the open document {}. The target is automatic. Use the supplied verified selection and revision when available. Otherwise read the relevant content first. Preserve the document's formatting unless asked to change it. The person controls sharing in the app.", serde_json::Value::String(path.to_string_lossy().into_owned())),
        None => format!(r#"The default library is {}. Resume with underleaf_read editor_context or document_list (sort: recent). For a highlight, use editor_context. When passage.verified is true, use its block IDs and expectedRevision directly. Clarify ambiguous selections.
Use underleaf_document create for a new document or open with target to resume. Show editorUrl immediately in the visible built-in browser side panel. Reuse one tab per document. If there is no built-in browser, give one private local link. Do not also open a file preview, desktop window or PDF. For longer live drafts start with the opening section and append as you work. For file-only work send the whole draft with create(markdown,publishing?,open=false). On editorWarning retry open, never create again.
Use Markdown and the person's default formatting unless they request a particular style. For a page limit use optimize_layout with targetPages and check targetMet. Add outputPath to create for a PDF; on pdfError retry only export_pdf.
Group writes with one fresh reviewId per request. Use underleaf_document share_status to look up a saved link without publishing. Only on request, underleaf_document share with enabled=true publishes or updates a read-only link after sign-in. Use enabled=false to revoke it."#, serde_json::Value::String(project_root.into())),
    };
    let rollback = if document.is_some() { "undo" } else { "undo/restore" };
    INSTRUCTIONS.replace("{{START}}", &start).replace("{{ROLLBACK}}", rollback)
}

/// A compact single-call cheat-sheet of valid themes, style tokens, front-matter keys, block fences, and drawing rules.
pub fn quick_reference(scoped: bool) -> Value {
    use underleaf_document::theme;
    let mut tokens = serde_json::Map::new();
    for &key in theme::STYLE_TOKEN_NAMES {
        tokens.insert(key.into(), match theme::token_options(key) {
            Some(values) => serde_json::json!(values),
            None => serde_json::json!(format!("#rrggbb (contrast >= {}:1)", theme::MIN_ACCENT_CONTRAST)),
        });
    }
    serde_json::json!({
        "themes": theme::theme_ids(),
        "brief": if scoped { Value::Null } else { serde_json::json!({
            "action":"create","open":false,"fileName":"workshop.underleaf","outputPath":"workshop.pdf",
            "brief":{"title":"Add a Saturday workshop","audience":"Library board","pages":1,"intent":"proposal",
                "decision":"Fund a weekend class.","metrics":[{"value":"42","label":"Waitlisted readers"}],
                "comparison":{"title":"Enrollment","headers":["Class","Seats"],"rows":[["Art","24"],["Music","30"]]},
                "chart":{"title":"Waitlist by class","labels":["Art","Music"],"values":[26,16]},
                "sections":[{"heading":"Next step","text":"Confirm room availability."}]}
        }) },
        "styleTokens": tokens,
        "paperSizes": underleaf_document::design_policy::PAPER_SIZES,
        "example": "---\ntitle: Field notes\ntheme: report\nstyle:\n  accent: \"#0f766e\"\n  body-font: lora\nmargin: compact\n---\n\n# Findings {#findings}\n\nWe counted thirteen samples.",
        "frontMatterYaml": [
            "title", "subtitle", "author", "affiliation", "abstract", "keywords", "date",
            "number-sections", "heading-numbering", "cover", "max-pages",
            "theme", "style (map)", "font-size", "margin (compact|normal|wide)", "line-spacing",
            "justify", "columns (1|2)", "paper-size", "header", "header-text", "header-section",
            "footer", "footer-text", "equation-numbering", "chapter-breaks", "page-numbers",
            "page-number-start", "page-number-offset", "watermark", "cover-full-bleed", "cover-background"
        ],
        "fences": {
            "chart": "```chart {#fig-results}\n{\"chartType\":\"bar\",\"labels\":[\"A\",\"B\"],\"datasets\":[{\"label\":\"Count\",\"data\":[5,8]}],\"caption\":\"Results\"}\n```",
            "plot": "```plot {#fig-wave}\n{\"functions\":[\"sin(x)\"],\"xMin\":-6,\"xMax\":6,\"caption\":\"Sine wave\"}\n```",
            "mermaid": "```mermaid {#fig-flow} caption=\"Flow\"\nflowchart LR\n  A --> B\n```",
            "drawing": "```drawing {#fig-system}\n{\"shapes\":[{\"kind\":\"rect\",\"id\":\"a\",\"at\":[10,20],\"size\":[20,10],\"label\":\"A\"},{\"kind\":\"rect\",\"id\":\"b\",\"at\":[60,20],\"size\":[20,10],\"label\":\"B\"},{\"kind\":\"arrow\",\"from\":\"a.right\",\"to\":\"b.left\"}]}\n```",
            "terminal": "```terminal {#fig-cli} title=\"zsh\"\n$ echo hello\nhello\n```",
            "entry": "```entry\n{\"kind\":\"stats\",\"figures\":[{\"value\":\"13\",\"label\":\"Samples\"}]}\n```",
            "divs": ["::: {.callout variant=\"tip\" title=\"Tip\"}\nSave a copy.\n:::", "::: {.columns}\n::: {.column width=\"50%\"}\nLeft\n:::\n::: {.column width=\"50%\"}\nRight\n:::\n:::", "::: {.lemma #lemma-one}\nEvery square is a rectangle.\n:::"]
        },
        "chartTypes": ["bar","horizontalBar","stackedBar","stackedHorizontalBar","line","area","scatter","pie","donut"],
        "entryKinds": ["stats","timeline","memo","signature","problem","resume","invoice"],
        "drawing": "Grid: 100 wide, boardHeight / 8 tall. Set boardHeight (integer 80–2400, default 600) in a drawing fence or with setElementProperties. Example: boardHeight 320 gives 100×40. from/to/at/center take [x,y], id.anchor or {ref,anchor,dx?,dy?}. Anchors: center, top, bottom, left, right, top-left, top-right, bottom-left, bottom-right. Use unique shape ids.",
        "workflow": [
            if scoped { "Work in the open document with insert_markdown, replace_markdown or operations. The target is automatic." }
            else { "For file-only work: create(title, fileName, publishing?, markdown, open=false) or CLI `underleaf build file.md --pdf`." },
            "Correctness: trust `diagnostics` from writes and `document_check` (refs, citations, KaTeX, drawing bounds/overlaps, refused fences).",
            "Use drawing_preview(nodeId) for SVG, document_layout for positions or document_preview for images. pages:[1,3] selects pages. contactSheet:true tiles the selection or the first 24.",
            "document_layout(quality:true,contactSheet:true) checks print layout and tiles flagged pages only. For requested fixes, optimize_layout(expectedRevision,targetPages?) measures changes; dryRun:false saves improvements."
        ]
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn an_agent_in_the_app_is_not_told_to_share() {
        let scoped = super::server_instructions("/docs", Some(std::path::Path::new("/docs/a.underleaf")));
        assert!(!scoped.contains("underleaf_document share"), "{scoped}");
        assert!(!scoped.contains("create(") && !scoped.contains("undo/restore"), "{scoped}");
        assert!(super::server_instructions("/docs", None).contains("underleaf_document share"));
    }

    #[test]
    fn node_schemas_hydrate_from_rust_validators() {
        let nodes = super::NODE_SCHEMAS.as_object().expect("object");
        assert_eq!(nodes.len(), 47);
        for (kind, entry) in nodes {
            assert_eq!(entry["id"], *kind);
            assert_eq!(entry["schema"]["properties"]["type"]["const"], *kind);
            assert!(entry["schema"]["$defs"]["__schema0"].is_object());
            if let Some(schema) = underleaf_document::node_schemas::node_data_schema(kind) {
                let generated = schema.to_json_schema();
                for (prop, spec) in generated["properties"].as_object().expect("props") {
                    assert_eq!(&entry["schema"]["properties"][prop], spec, "{kind}.{prop}");
                    assert_eq!(&entry["editableProperties"][prop], spec, "{kind}.{prop}");
                }
            }
        }
        for fields in [&nodes["drawing"]["schema"]["properties"], &nodes["drawing"]["editableProperties"]] {
            assert_eq!(fields["shapes"]["items"]["oneOf"][0]["properties"]["from"]["anyOf"][2]["required"], serde_json::json!(["ref"]));
        }
    }
}

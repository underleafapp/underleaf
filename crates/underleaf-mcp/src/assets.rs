//! Static reference data served to agents, generated from the TypeScript sources once
//! (`tests/gen-assets.ts`) and checked in: the advertised tools, the guides, the operation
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
        Some(path) => format!("Work on the open document: {}. Read it for its block IDs and revision before writing.", serde_json::Value::String(path.to_string_lossy().into_owned())),
        None => format!("For a substantial new document start with draft {{scope: {{kind: \"local\", rootPath: {}}}, fileName, title, markdown}}. Write just the opening section first. If underleaf_canvas is listed, use it for draft and open and let the host show the editor. Otherwise use underleaf_document and show editorUrl immediately in the built-in browser or as a private local link. Append coherent sections with insertMarkdown as you work. For a short or unattended document use underleaf_document create in one call.", serde_json::Value::String(project_root.into())),
    };
    let instructions = INSTRUCTIONS.replace("{{START}}", &start);
    if document.is_none() {
        return instructions;
    }
    // An agent in the app can't share (only the person can): leave share out of what it is told.
    instructions.replace(SHARE_SENTENCES, " The person shares a link with Share in the app.")
}

const SHARE_SENTENCES: &str = " underleaf_document share {target} publishes a read-only copy and returns shareUrl; it requires the person to be signed in. Share again to update the same link.";

#[cfg(test)]
mod tests {
    #[test]
    fn an_agent_in_the_app_is_not_told_to_share() {
        assert!(super::INSTRUCTIONS.contains(super::SHARE_SENTENCES));
        let scoped = super::server_instructions("/docs", Some(std::path::Path::new("/docs/a.underleaf")));
        assert!(!scoped.contains("underleaf_document share"), "{scoped}");
        assert!(super::server_instructions("/docs", None).contains("underleaf_document share"));
    }
}

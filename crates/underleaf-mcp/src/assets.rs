//! Static reference data served to agents, generated from the TypeScript sources once
//! (`tests/gen-assets.ts`) and checked in: the advertised tools, the guides, the operation
//! catalogue, node schemas, fonts and built-in format specs.

use std::sync::LazyLock;

use serde_json::Value;

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("bundled MCP asset is valid JSON")
}

pub static TOOLS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/tools.json")));
pub static RESOURCES: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/resources.json")));
pub static CAPABILITIES: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/capabilities.json")));
pub static NODE_SCHEMAS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/node-schemas.json")));
pub static FONTS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/fonts.json")));
pub static FORMATS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/formats.json")));
pub static FORMAT_SPECS: LazyLock<Value> = LazyLock::new(|| parse(include_str!("../assets/format-specs.json")));
const INSTRUCTIONS: &str = include_str!("../assets/instructions.txt");

/// Sent to every client on initialize, so an agent that has not loaded the skill starts with the one-call workflow.
pub fn server_instructions(project_root: &str) -> String {
    INSTRUCTIONS.replace("\"{{ROOT}}\"", &serde_json::to_string(project_root).unwrap_or_default())
}

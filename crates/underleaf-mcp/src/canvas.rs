//! An Apps-capable host gets a dedicated presentation tool. Keep ordinary
//! document actions (especially deletes and exports) free of UI metadata.
use rmcp::{RoleServer, service::RequestContext};
use serde_json::{Value, json};

pub const TOOL: &str = "underleaf_canvas";
pub const URI: &str = "ui://underleaf/editor-v2.html";
const MIME: &str = "text/html;profile=mcp-app";

pub fn supported(ctx: &RequestContext<RoleServer>) -> bool {
    let info = ctx.peer.peer_info();
    info.as_ref()
        .and_then(|info| info.capabilities.extensions.as_ref())
        .and_then(|ext| ext.get("io.modelcontextprotocol/ui"))
        .and_then(|ui| ui.get("mimeTypes"))
        .and_then(Value::as_array)
        .is_some_and(|types| types.iter().any(|t| t == MIME))
}

pub fn tool() -> Value {
    let mut tool = crate::assets::TOOLS[0].clone();
    tool["name"] = json!(TOOL);
    tool["description"] = json!(
        "Prefer this for interactive documents. Show the editable Underleaf canvas in chat. draft{scope,title?,fileName?,markdown?,starter?,view?} starts a new document with just the opening section. open{target,view?} resumes one. Continue with underleaf_apply in the same canvas. Only offer editorUrl if embedding fails."
    );
    tool["inputSchema"]["properties"]["action"]["enum"] = json!(["draft", "open"]);
    tool["_meta"] = json!({"ui":{"resourceUri":URI}});
    tool
}

pub fn resource() -> Value {
    json!({"uri":URI,"mimeType":MIME,"name":"Underleaf editor"})
}

pub fn contents() -> Value {
    // Hosts can preload before the tool runs. Reserve the actual editor origin
    // now so the host never needs a wildcard or the editor's private key.
    let frames: Vec<_> = crate::editor_server::editor_origin().into_iter().collect();
    json!({"uri":URI,"mimeType":MIME,"text":include_str!("../assets/canvas.html"),
        "_meta":{"ui":{"csp":{"frameDomains":frames},"prefersBorder":true,"availableDisplayModes":["inline","fullscreen"]}}})
}

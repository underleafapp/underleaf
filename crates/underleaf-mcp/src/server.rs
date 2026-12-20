//! The MCP protocol side, on rmcp: tools, guide resources and instructions over stdio.

use std::sync::Arc;

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, Implementation, ListResourcesResult, ListToolsResult, PaginatedRequestParams, ReadResourceRequestParams, ReadResourceResponse, ReadResourceResult,
    ServerCapabilities, ServerConfig,
};
use rmcp::service::RequestContext;
use rmcp::{ErrorData as McpError, RoleServer, ServerHandler, ServiceExt};
use serde_json::{json, Value};

use crate::{assets, canvas};
use crate::run_command::{self, CommandConfig};
use crate::sources::{self, SourcesConfig};
use crate::runtime::Runtime;

#[derive(Clone)]
pub struct UnderleafServer {
    runtime: Arc<Runtime>,
    /// Set when the app offers `underleaf_run` (`--commands ask|turbo`).
    commands: Option<CommandConfig>,
    /// The person's material for the document (`--sources`), read with `underleaf_sources`.
    sources: Arc<SourcesConfig>,
}

impl UnderleafServer {
    pub fn new(runtime: Arc<Runtime>) -> UnderleafServer {
        UnderleafServer { runtime, commands: None, sources: Arc::new(SourcesConfig::default()) }
    }

    pub fn with_sources(mut self, sources: SourcesConfig) -> UnderleafServer {
        self.sources = Arc::new(sources);
        self
    }

    pub fn with_commands(mut self, commands: Option<CommandConfig>) -> UnderleafServer {
        self.commands = commands;
        self
    }
}

fn internal(message: impl Into<String>) -> McpError {
    McpError::internal_error(message.into(), None)
}

fn from_json<T: serde::de::DeserializeOwned>(value: Value) -> Result<T, McpError> {
    serde_json::from_value(value).map_err(|e| internal(e.to_string()))
}

impl ServerHandler for UnderleafServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().enable_resources().build())
            .with_server_info(Implementation::new("underleaf", option_env!("UNDERLEAF_VERSION").unwrap_or(env!("CARGO_PKG_VERSION"))))
            .with_instructions(assets::server_instructions(&self.runtime.root.to_string_lossy(), self.runtime.only.as_deref()))
    }

    async fn list_tools(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListToolsResult, McpError> {
        let mut tools = crate::surface::tools(&self.runtime);
        if self.runtime.only.is_none() && canvas::supported(&_context) {
            if let Some(list) = tools.as_array_mut() { list.push(canvas::tool(&self.runtime)); }
        }
        if self.commands.is_some() {
            if let Some(list) = tools.as_array_mut() {
                list.push(run_command::definition());
            }
        }
        if !self.sources.is_empty() {
            if let Some(list) = tools.as_array_mut() {
                list.push(sources::definition());
            }
        }
        from_json(json!({ "tools": tools }))
    }

    async fn call_tool(&self, request: CallToolRequestParams, _context: RequestContext<RoleServer>) -> Result<CallToolResponse, McpError> {
        let runtime = self.runtime.clone();
        let name = request.name.to_string();
        let mut arguments = request.arguments.map(Value::Object).unwrap_or(Value::Null);
        if name == sources::TOOL && !self.sources.is_empty() {
            let config = self.sources.clone();
            let output = tokio::task::spawn_blocking(move || sources::run(&config, &arguments)).await.map_err(|e| internal(e.to_string()))?;
            let mut content = vec![json!({ "type": "text", "text": output.text })];
            if let Some((mime, data)) = output.image {
                content.push(json!({ "type": "image", "data": data, "mimeType": mime }));
            }
            let mut result = json!({ "content": content });
            if output.is_error {
                result["isError"] = true.into();
            }
            let result: CallToolResult = from_json(result)?;
            return Ok(result.into());
        }
        // Images the agent read from its sources are copied beside the document when a write places them.
        if name != run_command::TOOL && !self.sources.is_empty() {
            self.sources.materialize(&arguments.to_string());
        }
        let name = if name == canvas::TOOL && canvas::supported(&_context) && self.runtime.only.is_none()
            && matches!(arguments["action"].as_str(), Some("create" | "open")) {
            if arguments["action"] == "create" { arguments["open"] = json!(true); }
            "underleaf_document".to_string()
        } else { name };
        let preview = name == "underleaf_read" && arguments["action"] == "document_preview";
        let commands = self.commands.clone().filter(|_| name == run_command::TOOL);
        let output = tokio::task::spawn_blocking(move || match commands {
            Some(config) => run_command::run(&config, &runtime.root, &arguments),
            None => runtime.call_mcp(&name, &arguments),
        }).await.map_err(|e| internal(e.to_string()))?;
        let mut result = json!({ "content": [{ "type": "text", "text": output.text }] });
        if let Some(mut structured) = output.structured {
            if preview && !output.is_error {
                let image = structured.as_object_mut().and_then(|m| m.remove("png"))
                    .ok_or_else(|| internal("No PNG returned by the printer."))?;
                result["content"] = json!([{"type":"text","text":structured.to_string()},
                    {"type":"image","mimeType":"image/png","data":image}]);
            }
            result["structuredContent"] = structured;
        }
        if output.is_error {
            result["isError"] = true.into();
        }
        let result: CallToolResult = from_json(result)?;
        Ok(result.into())
    }

    async fn list_resources(&self, _request: Option<PaginatedRequestParams>, _context: RequestContext<RoleServer>) -> Result<ListResourcesResult, McpError> {
        let mut resources: Vec<Value> = assets::RESOURCES
            .as_array()
            .into_iter()
            .flatten()
            .map(|r| json!({ "uri": r["uri"], "name": r["name"], "title": r.get("title"), "description": r.get("description"), "mimeType": r.get("mimeType") }))
            .collect();
        if self.runtime.only.is_none() && canvas::supported(&_context) { resources.push(canvas::resource()); }
        from_json(json!({ "resources": resources }))
    }

    async fn read_resource(&self, request: ReadResourceRequestParams, _context: RequestContext<RoleServer>) -> Result<ReadResourceResponse, McpError> {
        if request.uri.as_str() == canvas::URI && self.runtime.only.is_none() && canvas::supported(&_context) {
            let content = tokio::task::spawn_blocking(canvas::contents).await.map_err(|e| internal(e.to_string()))?;
            let result: ReadResourceResult = from_json(json!({"contents":[content]}))?;
            return Ok(result.into());
        }
        let found = assets::RESOURCES.as_array().into_iter().flatten().find(|r| r["uri"] == request.uri.as_str());
        let Some(resource) = found else { return Err(McpError::resource_not_found(format!("Unknown resource {}; resources/list names the ones there are.", request.uri.chars().take(200).collect::<String>()), None)) };
        let result: ReadResourceResult = from_json(json!({ "contents": resource["contents"] }))?;
        Ok(result.into())
    }
}

/// Runs the MCP server on stdin and stdout until the client disconnects.
pub async fn serve_stdio(root: impl Into<std::path::PathBuf>) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    serve_stdio_with(root, None).await
}

/// The same, offering `underleaf_run` when `commands` is set.
pub async fn serve_stdio_with(root: impl Into<std::path::PathBuf>, commands: Option<CommandConfig>) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    serve_stdio_full(root, commands, SourcesConfig::default()).await
}

/// The same, offering `underleaf_sources` over `sources` when it names any folder.
pub async fn serve_stdio_full(root: impl Into<std::path::PathBuf>, commands: Option<CommandConfig>, sources: SourcesConfig) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let root: std::path::PathBuf = root.into();
    // Said at start, not on the first call: a root that is not a folder makes every call fail.
    if !root.is_dir() {
        let what = if root.exists() { "is a file, not a folder" } else { "does not exist" };
        return Err(format!("--root {} {what}. Point --root at the folder that holds the documents.", root.display()).into());
    }
    let runtime = Arc::new(Runtime::new(root).scoped(sources.document.clone()));
    let service = UnderleafServer::new(runtime)
        .with_commands(commands)
        .with_sources(sources)
        .serve(crate::stdio_guard::guarded(tokio::io::stdin(), tokio::io::stdout()))
        .await
        .map_err(|error| -> Box<dyn std::error::Error + Send + Sync> {
            if error.to_string().contains("initialize") {
                format!("the client's first message was not an MCP initialize request ({error})").into()
            } else {
                error.into()
            }
        })?;
    // Until the client disconnects, or stops this server with a signal (as agents' apps do with idle servers):
    // either way the caller then lets a page open on the editor carry on (editor_server::hand_to_linger).
    tokio::select! {
        waited = service.waiting() => { waited?; }
        () = stop_signal() => {}
    }
    Ok(())
}

#[cfg(unix)]
async fn stop_signal() {
    use tokio::signal::unix::{signal, SignalKind};
    let (Ok(mut terminate), Ok(mut interrupt), Ok(mut hangup)) = (signal(SignalKind::terminate()), signal(SignalKind::interrupt()), signal(SignalKind::hangup())) else {
        return std::future::pending().await;
    };
    tokio::select! {
        _ = terminate.recv() => {}
        _ = interrupt.recv() => {}
        _ = hangup.recv() => {}
    }
}

#[cfg(not(unix))]
async fn stop_signal() {
    if tokio::signal::ctrl_c().await.is_err() {
        std::future::pending::<()>().await;
    }
}

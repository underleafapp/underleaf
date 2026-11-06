import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { registerReadTool } from "./action-tool"
import { actorForMcp, CORE_TOOL_NAMES, limitMcpTools } from "./common"
import { registerAssetTools } from "./assets"
import { registerDiscoveryTools } from "./discovery"
import { registerDocumentTools } from "./documents"
import { registerGuideResources } from "./guides"
import { registerImportHistoryCopyTools } from "./import-history-copy"
import { registerRenderAuthTools } from "./render-auth"
import { registerUnderleafResources } from "./resources"
import { registerTemplateTools } from "./templates"

export type McpToolSet = "all" | "core"

/**
 * `core` offers only what writing a document needs (document, apply, read, render, history,
 * describe): a smaller tool list on every agent turn. Import, templates, assets, cloud copy,
 * jobs and auth stay available through the CLI.
 */
export function registerUnderleafTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string, toolSet: McpToolSet = "all"): void {
  if (toolSet === "core") limitMcpTools(server, CORE_TOOL_NAMES)
  registerDiscoveryTools(server, runtime)
  registerDocumentTools(server, runtime)
  registerAssetTools(server, runtime, projectRoot)
  registerTemplateTools(server, runtime)
  registerImportHistoryCopyTools(server, runtime, projectRoot)
  registerRenderAuthTools(server, runtime, projectRoot)
  registerReadTool(server, { runtime, actor: actorForMcp(runtime) })
  registerUnderleafResources(server, runtime)
  registerGuideResources(server, runtime)
}

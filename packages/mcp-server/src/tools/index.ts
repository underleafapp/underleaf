import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { registerReadTool } from "./action-tool"
import { actorForMcp } from "./common"
import { registerAssetTools } from "./assets"
import { registerDiscoveryTools } from "./discovery"
import { registerDocumentTools } from "./documents"
import { registerGuideResources } from "./guides"
import { registerImportHistorySyncTools } from "./import-history-sync"
import { registerRenderAuthTools } from "./render-auth"
import { registerUnderleafResources } from "./resources"
import { registerTemplateTools } from "./templates"

export function registerUnderleafTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string): void {
  registerDiscoveryTools(server, runtime)
  registerDocumentTools(server, runtime)
  registerAssetTools(server, runtime, projectRoot)
  registerTemplateTools(server, runtime)
  registerImportHistorySyncTools(server, runtime, projectRoot)
  registerRenderAuthTools(server, runtime, projectRoot)
  registerReadTool(server, { runtime, actor: actorForMcp(runtime) })
  registerUnderleafResources(server, runtime)
  registerGuideResources(server, runtime)
}

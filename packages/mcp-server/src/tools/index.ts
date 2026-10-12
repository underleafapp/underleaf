import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { registerAssetTools } from "./assets"
import { registerDiscoveryTools } from "./discovery"
import { registerDocumentTools } from "./documents"
import { registerImportHistorySyncTools } from "./import-history-sync"
import { registerRenderAuthAiTools } from "./render-auth-ai"
import { registerUnderleafResources } from "./resources"
import { registerTemplateTools } from "./templates"

export function registerUnderleafTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string): void {
  registerDiscoveryTools(server, runtime)
  registerDocumentTools(server, runtime)
  registerAssetTools(server, runtime, projectRoot)
  registerTemplateTools(server, runtime)
  registerImportHistorySyncTools(server, runtime, projectRoot)
  registerRenderAuthAiTools(server, runtime, projectRoot)
  registerUnderleafResources(server, runtime)
}

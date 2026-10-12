export interface BrowserToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: {
    readOnlyHint: boolean
    destructiveHint?: boolean
    idempotentHint?: boolean
    openWorldHint?: boolean
  }
}

export interface AgentBridgeRelayOptions {
  port?: number
  allowedOrigins?: Iterable<string>
  listTimeoutMs?: number
  callTimeoutMs?: number
  disconnectedTabGraceMs?: number
  path?: string
  tlsCert?: string
  tlsKey?: string
  onToolsChanged?: (tools: BrowserToolDefinition[]) => void
  onStatusChanged?: (status: Record<string, unknown>) => void
}

export interface AgentBridgeRelay {
  start(): Promise<{ host: string; port: number }>
  close(): Promise<void>
  getTools(options?: { signal?: AbortSignal }): Promise<BrowserToolDefinition[]>
  execute(name: string, args: unknown, options?: { signal?: AbortSignal }): Promise<unknown>
  getStatus(): Record<string, unknown>
  getEndpoint(): string
  listUnderleafTabs(): Promise<Record<string, unknown>>
  selectUnderleafTab(args?: unknown): Promise<Record<string, unknown>>
}

export function createAgentBridgeRelay(options?: AgentBridgeRelayOptions): AgentBridgeRelay
export function parseAllowedOrigins(appOrigin?: string): Set<string>
export const MANAGEMENT_TOOLS: readonly BrowserToolDefinition[]
export const MANAGEMENT_TOOL_NAMES: Set<string>

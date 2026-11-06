import type { McpServer, ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { CallToolResult, ServerNotification, ServerRequest, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js"
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js"
import { normalizeAdapterError } from "@underleaf/application-core/errors"
import { AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import type { AgentErrorCode } from "@underleaf/contracts/agent/results"
import type { OperationActor } from "@underleaf/application-core/documents"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { z } from "zod"

const MAX_STRUCTURED_RESULT_BYTES = 2_000_000
const SECRET_FIELDS = new Set(["deviceCode", "accessToken", "refreshToken", "authorization", "bytes"])
const registeredToolNames = new WeakMap<McpServer, Set<string>>()

export interface McpToolContext {
  runtime: UnderleafAgentRuntime
  actor: OperationActor
}

export function actorForMcp(runtime: UnderleafAgentRuntime): OperationActor {
  return { ...runtime.actor, source: "mcp" }
}

/** Tools a server offers when started with `--tools core`: write, read, render and roll back documents. */
export const CORE_TOOL_NAMES: ReadonlySet<string> = new Set([
  "underleaf_document", "underleaf_apply", "underleaf_read", "underleaf_render", "underleaf_history", "underleaf_describe",
])
const toolAllowLists = new WeakMap<McpServer, ReadonlySet<string>>()

/** Offer only these tools (and their read actions) on this server; every other registration is skipped. */
export function limitMcpTools(server: McpServer, names: ReadonlySet<string>): void {
  toolAllowLists.set(server, names)
}

/** False when the server was limited to a tool set that leaves this tool out. */
export function isMcpToolOffered(server: McpServer, name: string): boolean {
  return toolAllowLists.get(server)?.has(name) ?? true
}

export function getRegisteredMcpToolNames(server: McpServer): ReadonlySet<string> {
  return new Set(registeredToolNames.get(server))
}

export function registerMcpTool<Schema extends z.ZodType>(
  server: McpServer,
  context: McpToolContext,
  name: string,
  description: string,
  inputSchema: Schema,
  handler: (input: z.output<Schema>, context: McpToolContext, signal?: AbortSignal) => unknown | Promise<unknown>,
  annotations?: ToolAnnotations,
  advertisedSchema?: z.ZodType,
  inputHint?: (input: unknown) => string | undefined,
): ReturnType<McpServer["registerTool"]> | undefined {
  if (!isMcpToolOffered(server, name)) return undefined
  const callback = async (input: unknown, extra: RequestHandlerExtra<ServerRequest, ServerNotification>): Promise<CallToolResult> => {
    try {
      const parsed = inputSchema.safeParse(input)
      if (!parsed.success) throw new McpToolInputError(parsed.error.issues, inputHint?.(input))
      const result = await handler(parsed.data, context, extra.signal)
      return successResult(result)
    } catch (error) {
      return errorResult(error)
    }
  }
  // MCP's callback conditional types cannot reduce a generic Zod 4 schema. This cast stays at
  // the transport boundary, after the exact runtime schema has parsed and narrowed the input.
  // `advertisedSchema` is a compact, permissive description that keeps tools/list small. The exact
  // `inputSchema` above always runs again in the callback, so validation stays strict.
  const registered = server.registerTool<Schema, Schema>(name, {
    description, inputSchema: (advertisedSchema ?? inputSchema) as Schema,
    annotations: { readOnlyHint: false, destructiveHint: annotations?.readOnlyHint !== true, openWorldHint: false, ...annotations },
  }, callback as unknown as ToolCallback<Schema>)
  let names = registeredToolNames.get(server)
  if (!names) {
    names = new Set()
    registeredToolNames.set(server, names)
  }
  names.add(name)
  return registered
}

/**
 * A compact read returns its metadata as one JSON line and then the Markdown, unescaped, in one text
 * block. It carries no structuredContent: clients such as Claude Code show only structuredContent
 * when it is present, which would hide the Markdown the agent asked for.
 */
function compactReadResult(safe: unknown): CallToolResult | null {
  if (!safe || typeof safe !== "object" || Array.isArray(safe)) return null
  const { markdown, content: _content, ...metadata } = safe as Record<string, unknown>
  if ((safe as { format?: unknown }).format !== "compact" || typeof markdown !== "string") return null
  const json = JSON.stringify(metadata)
  if (new TextEncoder().encode(json).byteLength + new TextEncoder().encode(markdown).byteLength > MAX_STRUCTURED_RESULT_BYTES) return errorResult(new McpResultTooLargeError())
  return { content: [{ type: "text" as const, text: `${json}\n\n${markdown}` }] }
}

function successResult(value: unknown): CallToolResult {
  const safe = sanitize(value)
  const compact = compactReadResult(safe)
  if (compact) return compact
  const json = JSON.stringify(safe)
  if (new TextEncoder().encode(json).byteLength > MAX_STRUCTURED_RESULT_BYTES) {
    return errorResult(new McpResultTooLargeError())
  }
  const structuredContent = asStructuredContent(safe)
  return {
    content: [{ type: "text" as const, text: json }],
    structuredContent,
    ...(isDomainFailure(structuredContent) ? { isError: true } : {}),
  }
}

function errorResult(error: unknown): CallToolResult {
  const normalized = normalizeToolError(error)
  const message = normalized.message.slice(0, 2_000) || "The Underleaf tool could not complete the request."
  const details = normalized.details ? sanitizeErrorDetails(normalized.details) : undefined
  const result = {
    apiVersion: AGENT_API_VERSION,
    ok: false,
    error: {
      code: normalized.code as AgentErrorCode,
      message,
      retryable: normalized.retryable,
      ...(normalized.recoveryAction ? { recoveryAction: normalized.recoveryAction.slice(0, 1_000) } : {}),
      ...(details ? { details } : {}),
    },
  }
  let json = JSON.stringify(result)
  if (new TextEncoder().encode(json).byteLength > MAX_STRUCTURED_RESULT_BYTES) {
    const compact = {
      apiVersion: AGENT_API_VERSION,
      ok: false,
      error: {
        code: normalized.code as AgentErrorCode,
        message: "The tool failed, but its error details exceed the 2 MB MCP response limit.",
        retryable: normalized.retryable,
      },
    }
    json = JSON.stringify(compact)
    return { content: [{ type: "text" as const, text: json }], structuredContent: compact, isError: true }
  }
  return { content: [{ type: "text" as const, text: json }], structuredContent: result, isError: true }
}

function normalizeToolError(error: unknown) {
  if (isAgentBridgeError(error)) {
    const bridgeCode = error.code
    let code: AgentErrorCode
    switch (bridgeCode) {
      case "TIMEOUT": code = "TIMEOUT"; break
      case "CANCELLED":
      case "BRIDGE_CLOSED": code = "CANCELLED"; break
      case "INVALID_ARGUMENTS": code = "INVALID_INPUT"; break
      case "INVALID_MESSAGE":
      case "INVALID_RESPONSE": code = "INTERNAL"; break
      case "TOO_MANY_REQUESTS": code = "BUSY"; break
      case "TAB_SELECTION_CHANGED": code = "CONFLICT"; break
      default: code = "CAPABILITY_UNAVAILABLE"
    }
    return normalizeAdapterError({
      code,
      message: error.message,
      retryable: code === "TIMEOUT" || code === "BUSY" || code === "CAPABILITY_UNAVAILABLE",
      details: { bridgeCode },
    })
  }
  return normalizeAdapterError(error, "The Underleaf tool could not complete the request.")
}

function isAgentBridgeError(error: unknown): error is Error & { code: string } {
  return error !== null
    && typeof error === "object"
    && (error as { name?: unknown }).name === "AgentBridgeError"
    && typeof (error as { code?: unknown }).code === "string"
}

function sanitizeErrorDetails(details: Record<string, unknown>): Record<string, unknown> | undefined {
  try {
    const safe = sanitize(details)
    return safe && typeof safe === "object" && !Array.isArray(safe) ? safe as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

function sanitize(value: unknown, ancestors = new WeakSet<object>()): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("MCP results must contain finite numbers")
    return value
  }
  if (typeof value === "undefined") return null
  if (value instanceof Uint8Array) return { byteLength: value.byteLength }
  if (value instanceof ArrayBuffer) return { byteLength: value.byteLength }
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new TypeError("MCP results cannot contain cycles")
    ancestors.add(value)
    try { return value.map((item) => sanitize(item, ancestors)) } finally { ancestors.delete(value) }
  }
  if (typeof value !== "object") throw new TypeError("MCP results must be JSON serializable")
  if (ancestors.has(value)) throw new TypeError("MCP results cannot contain cycles")
  if (value instanceof Date) return value.toISOString()
  ancestors.add(value)
  try {
    const record = value as Record<string, unknown>
    return Object.fromEntries(Object.entries(record)
      .filter(([key]) => !SECRET_FIELDS.has(key))
      .map(([key, item]) => [key, sanitize(item, ancestors)]))
  } finally {
    ancestors.delete(value)
  }
}

function asStructuredContent(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : { result: value }
}

function isDomainFailure(value: Record<string, unknown>): boolean {
  if (value.ok === false || value.success === false || value.status === "failed") return true
  const operation = value.operation
  return operation !== null
    && typeof operation === "object"
    && !Array.isArray(operation)
    && (operation as Record<string, unknown>).ok === false
}

class McpResultTooLargeError extends Error {
  readonly code = "INVALID_INPUT" as const
  readonly retryable = false
  constructor() {
    super("The result exceeds the 2 MB MCP response limit. Request a smaller page or lower the document read byte budget.")
    this.name = "McpResultTooLargeError"
  }
}

class McpToolInputError extends Error {
  readonly code = "INVALID_INPUT" as const
  readonly retryable = false
  constructor(issues: readonly z.core.$ZodIssue[] = [], hint?: string) {
    const detail = issues.slice(0, 6).map((issue) => `${issue.path.length ? issue.path.join(".") : "(input)"}: ${issue.message}`).join("; ")
    super(`The tool input does not match its schema${detail ? ` (${detail.slice(0, 800)})` : ""}.${hint ? ` ${hint.slice(0, 600)}` : ""}`)
    this.name = "McpToolInputError"
  }
}

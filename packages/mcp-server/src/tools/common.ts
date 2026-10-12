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
): ReturnType<McpServer["registerTool"]> {
  const callback = async (input: unknown, extra: RequestHandlerExtra<ServerRequest, ServerNotification>): Promise<CallToolResult> => {
    try {
      const parsed = inputSchema.safeParse(input)
      if (!parsed.success) throw new McpToolInputError()
      const result = await handler(parsed.data, context, extra.signal)
      return successResult(result)
    } catch (error) {
      return errorResult(error)
    }
  }
  // MCP's callback conditional types cannot reduce a generic Zod 4 schema. This cast stays at
  // the transport boundary, after the exact runtime schema has parsed and narrowed the input.
  const registered = server.registerTool<Schema, Schema>(name, {
    description, inputSchema,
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

function successResult(value: unknown): CallToolResult {
  const safe = sanitize(value)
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
  const normalized = normalizeAdapterError(error, "The Underleaf tool could not complete the request.")
  const result = {
    apiVersion: AGENT_API_VERSION,
    ok: false,
    error: {
      code: normalized.code as AgentErrorCode,
      message: normalized.message,
      retryable: normalized.retryable,
      ...(normalized.recoveryAction ? { recoveryAction: normalized.recoveryAction } : {}),
      ...(normalized.details ? { details: sanitize(normalized.details) as Record<string, unknown> } : {}),
    },
  }
  const json = JSON.stringify(result)
  return { content: [{ type: "text" as const, text: json }], structuredContent: result, isError: true }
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
  return value.ok === false || value.success === false || value.status === "failed"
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
  constructor() {
    super("The tool input does not match its declared schema.")
    this.name = "McpToolInputError"
  }
}

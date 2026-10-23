import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { ImportDestination } from "@underleaf/application-core/import"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { z } from "zod"

const MAX_RESOURCE_BYTES = 512_000
const PAGE_SCHEMA = z.object({
  profile: z.string().trim().min(1).max(64).optional(),
  documentId: z.string().trim().min(1).max(256).optional(),
  templateId: z.string().trim().min(1).max(256).optional(),
  reviewId: z.string().trim().min(1).max(256).optional(),
  artifactId: z.string().trim().min(1).max(256).optional(),
  offset: z.string().regex(/^(0|[1-9]\d{0,6})$/).optional(),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional(),
}).strict()

/** Read-only URI resources reuse domain service access checks and impose a hard response cap. */
export function registerUnderleafResources(server: McpServer, runtime: UnderleafAgentRuntime): void {
  registerTemplate(server, "underleaf-document", "underleaf://documents/{profile}/{documentId}/{offset}/{limit}", "A bounded page of one cloud document, including native title, publishing settings, variables, and revision.", async (uri, values, signal) => {
    const page = parsePage(values, ["profile", "documentId", "offset", "limit"])
    const result = await runtime.documents.read({
      target: { kind: "cloud", profile: page.profile!, documentId: page.documentId! },
      offset: page.offset!,
      limit: boundedLimit(page.limit!, 100),
      maxBytes: 250_000,
    }, signal)
    return jsonResource(uri, result)
  })

  registerTemplate(server, "underleaf-import-review", "underleaf://reviews/{reviewId}/{offset}/{limit}", "A bounded native-content page from an import review. Asset bytes are omitted and represented by metadata.", async (uri, values, signal) => {
    const page = parsePage(values, ["reviewId", "offset", "limit"])
    const review = await runtime.imports.readReview(page.reviewId!, {
      offset: page.offset!,
      limit: boundedLimit(page.limit!, 50),
    }, { signal })
    return jsonResource(uri, {
      reviewId: review.reviewId,
      createdAt: review.createdAt,
      converterVersion: review.converterVersion,
      sourceDigest: review.sourceDigest,
      settingsDigest: review.settingsDigest,
      ...(review.principalId === undefined ? {} : { principalId: review.principalId }),
      expiresAt: review.expiresAt,
      ...(review.target === undefined ? {} : { target: resourceTarget(review.target) }),
      ...(review.destination === undefined ? {} : { destination: resourceDestination(review.destination) }),
      candidate: review.candidate,
      diagnostics: review.diagnostics,
      ...(review.pagination === undefined ? {} : { pagination: review.pagination }),
      assets: review.assets.map(({ nodeId, assetId, mimeType, sha256, bytes, width, height }) => ({
        nodeId, assetId, mimeType, sha256, byteLength: bytes.byteLength,
        ...(width === undefined ? {} : { width }),
        ...(height === undefined ? {} : { height }),
      })),
    })
  })

  registerTemplate(server, "underleaf-render-artifact", "underleaf://artifacts/{artifactId}", "Metadata for one locally available render artifact. Artifact bytes and local filesystem paths are never returned.", async (uri, values, signal) => {
    const { artifactId } = requiredVariables(values, ["artifactId"])
    const result = await runtime.jobs.artifact({ artifactId: artifactId! }, signal)
    return jsonResource(uri, { artifact: result.artifact })
  })

  registerTemplate(server, "underleaf-template-page", "underleaf://templates/{profile}/{templateId}/{offset}/{limit}", "A bounded page of one authorized native template, with its title, publishing settings, and variables.", async (uri, values, signal) => {
    const page = parsePage(values, ["profile", "templateId", "offset", "limit"])
    const { summary, definition } = await runtime.templates.read({ profile: page.profile!, templateId: page.templateId! }, signal)
    const offset = page.offset!
    const limit = boundedLimit(page.limit!, 50)
    const content = definition.state.content.slice(offset, offset + limit)
    const nextOffset = offset + content.length
    return jsonResource(uri, {
      summary,
      state: {
        ...definition.state,
        content,
      },
      pagination: {
        offset,
        limit,
        totalItems: definition.state.content.length,
        hasMore: nextOffset < definition.state.content.length,
        ...(nextOffset < definition.state.content.length ? { nextOffset } : {}),
      },
    })
  })

  registerTemplate(server, "underleaf-account-overview", "underleaf://account/{profile}", "The signed-in profile's sanitized plan, bounded AI usage, and settings links.", async (uri, values, signal) => {
    const { profile } = requiredVariables(values, ["profile"])
    return jsonResource(uri, await runtime.account.overview({ profile: profile! }, signal))
  })
}

function resourceTarget(target: DocumentTarget) {
  if (target.kind === "local") return { kind: "local" as const }
  if (target.kind === "cloud") return target
  return { kind: "live" as const, connectionId: target.connectionId, documentId: target.documentId }
}

function resourceDestination(destination: ImportDestination) {
  return destination.kind === "local" ? { kind: "local" as const } : destination
}

interface JsonResourceContent {
  uri: string
  mimeType: "application/json"
  text: string
}

type JsonResourceResult = { contents: [JsonResourceContent] }
type ResourceReader = (uri: URL, variables: Record<string, string | string[]>, signal?: AbortSignal) => Promise<JsonResourceResult>

function registerTemplate(server: McpServer, name: string, uriTemplate: string, description: string, read: ResourceReader): void {
  server.registerResource(name, new ResourceTemplate(uriTemplate, { list: undefined }), {
    description,
    mimeType: "application/json",
  }, async (uri, variables, extra) => read(uri, variables, extra.signal))
}

function parsePage(variables: Record<string, string | string[]>, required: readonly string[]) {
  const value = requiredVariables(variables, required)
  const parsed = PAGE_SCHEMA.safeParse(value)
  if (!parsed.success) throw new ResourceInputError("The resource URI contains invalid path values.")
  const offset = parsed.data.offset === undefined ? undefined : Number(parsed.data.offset)
  const limit = parsed.data.limit === undefined ? undefined : Number(parsed.data.limit)
  if (offset !== undefined && offset > 1_000_000) throw new ResourceInputError("The requested resource offset exceeds the supported limit.")
  return { ...parsed.data, offset, limit }
}

function requiredVariables(variables: Record<string, string | string[]>, required: readonly string[]): Record<string, string | undefined> {
  const value: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(variables)) {
    if (typeof entry === "string") {
      try {
        // The SDK's URI-template matcher returns the raw matched path segment. Decode
        // it here so IDs expanded with encodeURIComponent round-trip to the service.
        value[key] = decodeURIComponent(entry)
      } catch {
        throw new ResourceInputError("The resource URI contains invalid path encoding.")
      }
    }
  }
  const parsed = PAGE_SCHEMA.safeParse(value)
  if (!parsed.success || required.some((name) => typeof parsed.data[name as keyof typeof parsed.data] !== "string")) {
    throw new ResourceInputError("The resource URI is missing a required path value.")
  }
  return parsed.data
}

function boundedLimit(value: number | undefined, maximum: number): number {
  if (value === undefined || value > maximum) throw new ResourceInputError(`Choose a resource page size from 1 to ${maximum}.`)
  return value
}

function jsonResource(uri: URL, value: unknown): JsonResourceResult {
  const text = JSON.stringify(sanitizeResource(value))
  if (new TextEncoder().encode(text).byteLength > MAX_RESOURCE_BYTES) {
    throw new ResourceInputError("The resource response exceeds 512 KB. Request a smaller page.")
  }
  return { contents: [{ uri: uri.href, mimeType: "application/json", text }] }
}

function sanitizeResource(value: unknown, ancestors = new WeakSet<object>()): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    if (typeof value === "string" && /^data:[^,]*;base64,/i.test(value)) return "[embedded data omitted]"
    return value
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new ResourceInputError("Resource data contains a non-finite number.")
    return value
  }
  if (value instanceof Uint8Array) return { byteLength: value.byteLength }
  if (value instanceof ArrayBuffer) return { byteLength: value.byteLength }
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new ResourceInputError("Resource data contains a cycle.")
    ancestors.add(value)
    try { return value.map((item) => item === undefined ? null : sanitizeResource(item, ancestors)) } finally { ancestors.delete(value) }
  }
  if (typeof value !== "object") throw new ResourceInputError("Resource data is not JSON serializable.")
  if (ancestors.has(value)) throw new ResourceInputError("Resource data contains a cycle.")
  ancestors.add(value)
  try {
    const omitted = new Set(["bytes", "accessToken", "refreshToken", "resumeToken", "deviceCode", "filePath", "localPath"])
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([key, item]) => !omitted.has(key) && item !== undefined)
      .map(([key, item]) => [key, sanitizeResource(item, ancestors)]))
  } finally { ancestors.delete(value) }
}

class ResourceInputError extends Error {
  readonly code = "INVALID_INPUT" as const
  readonly retryable = false
  constructor(message: string) { super(message); this.name = "ResourceInputError" }
}

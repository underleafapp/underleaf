import {
  CURRENT_DOCUMENT_SCHEMA_REVISION,
  CURRENT_DOCUMENT_VERSION,
  createEmptyContent,
  UNDERLEAF_DOCUMENT_SCHEMA,
  type UnderleafDocument,
} from "@/editor/document/schema"
import type { CreateApplicationDocumentInput } from "./application-types"

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

async function operationDigest(operationId: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("Secure document identity generation is unavailable")
  const data = new TextEncoder().encode(`underleaf:application-create:v2:${operationId}`)
  return bytesToHex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", data)))
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function withStableNodeIds(value: unknown, nodeIdPrefix: string): unknown {
  let sequence = 0

  const visit = (current: unknown): unknown => {
    if (Array.isArray(current)) return current.map(visit)
    if (!isPlainRecord(current)) return current
    const next: Record<string, unknown> = { ...current }
    const children = current.children
    if (typeof current.type === "string" && Array.isArray(children)) {
      next.id = `n-${nodeIdPrefix}-${sequence++}`
      next.children = children.map(visit)
    } else if (typeof current.id === "string") {
      // Text leaves can carry IDs too. Re-key them so a retry always builds
      // the same collision-free persisted payload from the same operationId.
      next.id = `n-${nodeIdPrefix}-${sequence++}`
    }
    return next
  }

  return visit(value)
}

/** Construct a retry-stable V2 create payload from a validated tool request. */
export async function buildApplicationDocument(
  input: CreateApplicationDocumentInput,
  now = new Date().toISOString(),
): Promise<UnderleafDocument> {
  const digest = await operationDigest(input.operationId)
  const rawContent = input.content === undefined ? createEmptyContent() : input.content
  const content = withStableNodeIds(rawContent, digest.slice(0, 20))
  const candidate = {
    version: CURRENT_DOCUMENT_VERSION,
    schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
    id: `tool-${digest}`,
    title: input.title?.trim() || "Untitled document",
    content,
    publishing: input.publishing ?? {},
    variables: input.variables ?? [],
    createdAt: now,
    updatedAt: now,
  }
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(candidate)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    throw new Error(`Document content does not match the native V2 schema${first ? `: ${first.message}` : ""}`)
  }
  return parsed.data
}

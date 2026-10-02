import { json } from "./response"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"

export const MAX_DOC_NODES = 500
export const MAX_NODE_DATA = 256_000
export const MAX_DRAFT_NODES = DOCUMENT_POLICY.maxNodes
export const MAX_DRAFT_NODE_DATA = DOCUMENT_POLICY.maxDataBytes
export const MAX_TITLE = 500
export const MAX_DRAFT_BODY = DOCUMENT_POLICY.maxRequestBytes
export const MAX_SNAPSHOT_DATA = DOCUMENT_POLICY.maxDataBytes
export const MAX_SNAPSHOTS_PER_DRAFT = 100
export const MAX_SESSION_NODES = 500
export const MAX_TEMPLATES = 100
export const MAX_TEMPLATE_SIZE = 1024 * 1024
export const MAX_MARKETPLACE_CONTENT = 2 * 1024 * 1024
export const MAX_MARKETPLACE_PREAMBLE = 10_000
export const MAX_MARKETPLACE_TAGS = 20
export const MAX_MARKETPLACE_TAG_LENGTH = 50
export const MAX_MARKETPLACE_NAME = 100
export const MAX_MARKETPLACE_DESCRIPTION = 500
export const MAX_LOG_EVENTS = 20
export const MAX_LOG_MESSAGE = 8_000
export const MAX_LOG_CONTEXT = 16_000
export const MAX_LOG_BODY = 256 * 1024
export const MAX_AI_TEXT = 32_768
export const MAX_AI_NODES = 200
export const MAX_AI_NODE_DATA = 64_000
export const MAX_ERROR_TEXT = 8_000
export const MAX_AGENT_BODY = 10 * 1024 * 1024
export const MAX_HELP_AGENT_BODY = 512 * 1024

type JsonResult<T> = { ok: true; body: T } | { ok: false; response: Response }

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

/**
 * Read and parse a JSON request body while enforcing a maximum size.
 * Prefers the Content-Length header for a cheap early rejection; falls back
 * to reading the text when the header is missing (chunked bodies).
 */
export async function readJsonBody<T>(request: Request, maxBytes: number, headers?: Record<string, string>): Promise<JsonResult<T>> {
  const contentLength = request.headers.get("Content-Length")
  if (contentLength) {
    const parsed = Number(contentLength)
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      return { ok: false, response: json({ error: "Request body too large" }, 413, headers) }
    }
  }

  let text: string
  try {
    text = await request.text()
  } catch {
    return { ok: false, response: json({ error: "Invalid request body" }, 400, headers) }
  }

  if (utf8ByteLength(text) > maxBytes) {
    return { ok: false, response: json({ error: "Request body too large" }, 413, headers) }
  }

  try {
    return { ok: true, body: JSON.parse(text) as T }
  } catch {
    return { ok: false, response: json({ error: "Invalid JSON body" }, 400, headers) }
  }
}

/** Serialized UTF-8 byte length of a value; saturates on un-serializable input. */
export function serializedSize(value: unknown): number {
  try {
    return utf8ByteLength(JSON.stringify(value))
  } catch {
    return Number.MAX_SAFE_INTEGER
  }
}

/** Parse an integer query param, clamping to [0, max], falling back otherwise. */
export function sanitizeInt(raw: string | null, fallback: number, max: number): number {
  if (raw === null || raw === "") return fallback
  const normalized = raw.trim()
  if (!/^\d+$/.test(normalized)) return fallback
  const parsed = Number(normalized)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(parsed, max)
}

/** Coerce to a string and cap its length. */
export function truncate(value: unknown, max: number): string {
  if (typeof value !== "string") return ""
  return value.length > max ? value.slice(0, max) : value
}

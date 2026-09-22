import { z } from "zod"
import { problem } from "./response"

/** Decode a route segment without allowing malformed percent escapes to reject the request. */
export function decodePathSegment(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

export type JsonBodyResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: "too_large" | "invalid_json" | "invalid_schema"; response: Response }

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

/**
 * Read, size-check, decode, and validate an untrusted JSON body in one
 * boundary. Schemas run only after the byte limit has been enforced.
 */
export async function parseJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes: number,
  headers?: Record<string, string>,
): Promise<JsonBodyResult<T>> {
  const contentLength = request.headers.get("Content-Length")
  if (contentLength) {
    const parsedLength = Number(contentLength)
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return {
        ok: false,
        reason: "too_large",
        response: problem("Request body too large", 413, "PAYLOAD_TOO_LARGE", headers),
      }
    }
  }

  let text: string
  try {
    text = await request.text()
  } catch {
    return {
      ok: false,
      reason: "invalid_json",
      response: problem("Invalid request body", 400, "INVALID_JSON", headers),
    }
  }

  if (utf8ByteLength(text) > maxBytes) {
    return {
      ok: false,
      reason: "too_large",
      response: problem("Request body too large", 413, "PAYLOAD_TOO_LARGE", headers),
    }
  }

  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return {
      ok: false,
      reason: "invalid_json",
      response: problem("Invalid JSON body", 400, "INVALID_JSON", headers),
    }
  }

  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    return {
      ok: false,
      reason: "invalid_schema",
      response: problem("Invalid request body", 400, "INVALID_REQUEST", headers, parsed.error.issues),
    }
  }
  return { ok: true, data: parsed.data }
}

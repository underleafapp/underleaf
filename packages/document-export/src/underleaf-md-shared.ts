/**
 * Shared vocabulary of the Underleaf Markdown dialect. Private-use sentinels
 * carry block IDs, citation groups and captured fences through the standard
 * Markdown/Plate parser; they are stripped from every input so a document can
 * never spoof one.
 */
export const ID_OPEN = ""
export const ID_CLOSE = ""
export const CITE_OPEN = ""
export const CITE_CLOSE = ""
export const FENCE_OPEN = ""
export const FENCE_CLOSE = ""
export const SENTINEL_PATTERN = /[\u0000-]/g

/** Longest node ID the dialect reads or writes. */
export const MAX_ID_LENGTH = 256
/** An ID that can be written as `{#id}`. */
export const WRITABLE_ID = /^[^\s{}\\-]{1,256}$/
/** A citation key or node ID written without braces: `@key`. */
export const PLAIN_KEY = /^[A-Za-z0-9_](?:[A-Za-z0-9_:.-]*[A-Za-z0-9_])?$/
/** A key inside `@{...}`. */
export const BRACED_KEY = /^[^{}\s\\-]{1,256}$/
export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export type MarkdownDiagnosticCode =
  | "markdown-fence-invalid"
  | "markdown-duplicate-id"
  | "markdown-orphan-id"
  | "markdown-citation-invalid"
  | "bibtex-key-conflict"
  | string

export interface MarkdownDiagnostic {
  code: MarkdownDiagnosticCode
  severity: "info" | "warning" | "error"
  message: string
  /** Top-level block the observation is about. */
  path?: string[]
}

export type Json = Record<string, unknown>

export function isRecord(value: unknown): value is Json {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/** 32-bit FNV-1a fingerprint used for deterministic generated IDs. */
export function fingerprint(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, "0")
}

/** Every element ID at any depth. */
export function collectElementIds(nodes: unknown, into = new Set<string>()): Set<string> {
  const pending: unknown[] = Array.isArray(nodes) ? [...nodes] : [nodes]
  while (pending.length) {
    const node = pending.pop()
    if (!isRecord(node)) continue
    if (typeof node.id === "string") into.add(node.id)
    if (Array.isArray(node.children)) pending.push(...node.children)
  }
  return into
}

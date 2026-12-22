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
export const BRACED_KEY = /^[^{}\s\\-]{1,256}$/
const IMAGE_WITH_ATTRIBUTES = /^( {0,3}!\[.*\]\(.*\))((?:[ \t]*\{[^{}]*\})+)[ \t]*$/
const ATTRIBUTE = /^(?:#\S+|\.[\w-]+|[\w-]+=(?:"[^"]*"|'[^']*'|\S+))$/
const ATTRIBUTE_TOKEN = /[^\s"']+(?:"[^"]*"|'[^']*')?/g

/**
 * A picture written with pandoc attributes after it, `![x](a.png) {#fig-a width="50%"}`: the image,
 * its ID if one is given, and the attributes Markdown does not carry (set them with
 * `setElementProperties`). `null` when the braces are not attributes.
 */
export function imageAttributes(line: string): { image: string; id?: string; dropped: string[] } | null {
  const match = IMAGE_WITH_ATTRIBUTES.exec(line)
  if (!match) return null
  let id: string | undefined
  const dropped: string[] = []
  for (const block of match[2]!.matchAll(/\{([^{}]*)\}/g)) {
    const tokens = block[1]!.match(ATTRIBUTE_TOKEN) ?? []
    if (!tokens.length || !tokens.every((token) => ATTRIBUTE.test(token))) return null
    for (const token of tokens) {
      if (!token.startsWith("#")) { dropped.push(token); continue }
      const name = token.slice(1)
      if (!WRITABLE_ID.test(name) || id !== undefined) return null
      id = name
    }
  }
  return { image: match[1]!, ...(id === undefined ? {} : { id }), dropped }
}

export type MarkdownDiagnosticCode =
  | "markdown-fence-invalid"
  | "markdown-duplicate-id"
  | "markdown-orphan-id"
  | "markdown-citation-invalid"
  | "markdown-image-attributes"
  | "bibtex-key-conflict"
  | string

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

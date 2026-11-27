export interface AgentDocumentDigestInput {
  content: unknown
  title: string
  publishing?: Readonly<Record<string, unknown>>
  variables?: readonly { key: string; value: string }[]
}

function canonicalPersistedJson(value: unknown, inArray = false, ancestors = new WeakSet<object>()): string {
  if (value === null) return "null"
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value) ?? "null"
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Agent document digests require finite numbers")
    return JSON.stringify(value) ?? "null"
  }
  if (value === undefined) {
    if (inArray) return "null"
    throw new TypeError("Agent document digests cannot serialize undefined values")
  }
  if (typeof value !== "object") throw new TypeError("Agent document digests accept JSON values only")
  if (ancestors.has(value)) throw new TypeError("Agent document digests cannot serialize cyclic state")
  ancestors.add(value)
  try {
    if (Array.isArray(value)) {
      const entries: string[] = []
      for (let index = 0; index < value.length; index += 1) {
        entries.push(index in value ? canonicalPersistedJson(value[index], true, ancestors) : "null")
      }
      return `[${entries.join(",")}]`
    }
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Agent document digests accept plain objects only")
    const record = value as Record<string, unknown>
    const entries = Object.keys(record).sort().flatMap((key) => {
      const item = record[key]
      if (item === undefined) return []
      return [`${JSON.stringify(key)}:${canonicalPersistedJson(item, false, ancestors)}`]
    })
    return `{${entries.join(",")}}`
  } finally {
    ancestors.delete(value)
  }
}

/** Stable digest of a document's persisted state, used to detect divergence between copies. */
export function computeAgentDocumentDigest(document: AgentDocumentDigestInput): string {
  const publishing = Object.fromEntries(Object.entries(document.publishing ?? {}).filter(([, value]) => value !== undefined))
  const serialized = canonicalPersistedJson({
    content: document.content,
    title: document.title,
    publishing,
    variables: document.variables ?? [],
  })
  let hash = 2_166_136_261
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index)
    hash = Math.imul(hash, 16_777_619)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

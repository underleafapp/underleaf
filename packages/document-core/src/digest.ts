import type { UnderleafDocument } from "./schema"

/** Deterministic, runtime-neutral digest used for optimistic document commands. */
export function canonicalJson(value: unknown): string {
  const ancestors = new Set<object>()

  const serialize = (current: unknown, inArray = false): string => {
    if (current === null) return "null"
    if (typeof current === "string" || typeof current === "boolean") return JSON.stringify(current)
    if (typeof current === "number") {
      if (!Number.isFinite(current)) throw new TypeError("Canonical JSON requires finite numbers")
      return JSON.stringify(current)
    }
    if (current === undefined || typeof current === "function" || typeof current === "symbol") {
      if (inArray) return "null"
      throw new TypeError("Canonical JSON cannot serialize an undefined top-level value")
    }
    if (typeof current === "bigint") throw new TypeError("Canonical JSON cannot serialize bigint values")
    if (typeof current !== "object") throw new TypeError("Canonical JSON contains an unsupported value")
    if (ancestors.has(current)) throw new TypeError("Canonical JSON cannot serialize cyclic data")
    ancestors.add(current)
    try {
      if (Array.isArray(current)) {
        const entries: string[] = []
        for (let index = 0; index < current.length; index += 1) {
          entries.push(index in current ? serialize(current[index], true) : "null")
        }
        return `[${entries.join(",")}]`
      }
      const prototype = Object.getPrototypeOf(current)
      if (prototype !== Object.prototype && prototype !== null) throw new TypeError("Canonical JSON accepts only plain objects")
      const record = current as Record<string, unknown>
      const entries = Object.keys(record).sort().flatMap((key) => {
        const entry = record[key]
        if (entry === undefined || typeof entry === "function" || typeof entry === "symbol") return []
        return [`${JSON.stringify(key)}:${serialize(entry)}`]
      })
      return `{${entries.join(",")}}`
    } finally {
      ancestors.delete(current)
    }
  }

  return serialize(value)
}

export async function digest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(value))
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error("Secure SHA-256 digest is unavailable in this runtime")
  const hash = await subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export async function digestBytes(value: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error("Secure SHA-256 digest is unavailable in this runtime")
  const ownedBytes = new Uint8Array(value.byteLength)
  ownedBytes.set(value)
  const hash = await subtle.digest("SHA-256", ownedBytes.buffer)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

/**
 * Revision of the editable native state. Volatile timestamps and target
 * metadata are deliberately excluded so every runtime derives the same value.
 */
export async function documentRevision(document: Pick<UnderleafDocument, "content" | "title" | "publishing" | "variables">): Promise<string> {
  const value = await digest({
    content: document.content,
    title: document.title,
    publishing: document.publishing,
    variables: document.variables,
  })
  return `sha256:${value}`
}

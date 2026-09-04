import type { Value } from "platejs"
import type { PublishingSettings, VariableDefinition } from "@/editor/document/schema"

function canonicalStringify(val: unknown): string {
  if (val === null || typeof val !== "object") {
    return JSON.stringify(val)
  }
  if (Array.isArray(val)) {
    return `[${val.map(canonicalStringify).join(",")}]`
  }
  const keys = Object.keys(val as Record<string, unknown>).sort()
  const entries: string[] = []
  for (const k of keys) {
    const v = (val as Record<string, unknown>)[k]
    if (v !== undefined) {
      entries.push(`${JSON.stringify(k)}:${canonicalStringify(v)}`)
    }
  }
  return `{${entries.join(",")}}`
}

export function computeDocumentDigest(state: { content: Value; title: string; publishing: PublishingSettings; variables: VariableDefinition[] }): string {
  const serialized = canonicalStringify(state)
  let hash = 2166136261
  for (let index = 0; index < serialized.length; index++) {
    hash ^= serialized.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}


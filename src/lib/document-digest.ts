import type { Value } from "platejs"
import type { PublishingSettings, VariableDefinition } from "@/editor/document/schema"

export function computeDocumentDigest(state: { content: Value; title: string; publishing: PublishingSettings; variables: VariableDefinition[] }): string {
  const serialized = JSON.stringify(state)
  let hash = 2166136261
  for (let index = 0; index < serialized.length; index++) {
    hash ^= serialized.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

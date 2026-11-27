import type { PublishingSettings, VariableDefinition } from "@/contracts/document/schema"
import { computePersistedDocumentDigest } from "@/editor/document/persistence-semantics"

/**
 * Compatibility facade for the shared V2 persisted-field digest. Keeping this
 * name stable avoids forcing editor and agent consumers to migrate together.
 */
export function computeDocumentDigest(state: {
  content: unknown
  title: string
  publishing: PublishingSettings | Record<string, unknown>
  variables: VariableDefinition[]
}): string {
  return computePersistedDocumentDigest(state)
}

import type { UnderleafDocument } from "@/editor/document/schema"

const KEY = "underleaf.agentCreationTimes.v1"
const LIMIT = 1000
interface Receipt { owner: string; id: string; createdAt: string; updatedAt: string }
let fallback: Receipt[] = []

/** Keep creation request bytes stable even if a committed save is not yet readable. */
export function stabilizeCreationTimes(document: UnderleafDocument, owner: string): UnderleafDocument {
  let receipts = fallback
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]")
    if (Array.isArray(value) && value.length <= LIMIT) {
      receipts = value.filter((entry): entry is Receipt => entry && typeof entry === "object"
        && typeof entry.owner === "string" && typeof entry.id === "string"
        && typeof entry.createdAt === "string" && typeof entry.updatedAt === "string")
    }
  } catch { /* Memory fallback still protects retries in this page. */ }
  let receipt = receipts.find((entry) => entry.owner === owner && entry.id === document.id)
  if (!receipt) {
    receipt = { owner, id: document.id, createdAt: document.createdAt, updatedAt: document.updatedAt }
    receipts = [...receipts.slice(-(LIMIT - 1)), receipt]
    try { localStorage.setItem(KEY, JSON.stringify(receipts)) } catch { /* Storage may be disabled. */ }
  }
  fallback = receipts
  return { ...document, createdAt: receipt.createdAt, updatedAt: receipt.updatedAt }
}

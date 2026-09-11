import { computeAgentDocumentDigest, type AgentDocumentState } from "./document"

export interface DocumentDiff {
  changed: boolean
  changedNodeIds: string[]
  summary: string
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`
  return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonicalStringify((value as Record<string, unknown>)[key])}`).join(",")}}`
}

function sameJson(left: unknown, right: unknown): boolean {
  return canonicalStringify(left) === canonicalStringify(right)
}

/**
 * Produce a deterministic, user-safe summary from the actual staged state.
 * Model-provided `changesMade` is intentionally not used as the source of
 * truth here; it is only a claim that can be checked against this diff.
 */
export function summarizeDocumentDiff(before: AgentDocumentState, after: AgentDocumentState): DocumentDiff {
  const beforeIds = before.content.map((node) => node.id)
  const afterIds = after.content.map((node) => node.id)
  const beforeById = new Map(before.content.map((node) => [node.id, node] as const))
  const afterById = new Map(after.content.map((node) => [node.id, node] as const))

  const inserted = afterIds.filter((id) => !beforeById.has(id))
  const removed = beforeIds.filter((id) => !afterById.has(id))
  const changed = afterIds.filter((id) => {
    const previous = beforeById.get(id)
    const current = afterById.get(id)
    return previous !== undefined && current !== undefined && !sameJson(previous, current)
  })
  const reordered = beforeIds.length === afterIds.length
    && beforeIds.some((id, index) => id !== afterIds[index])
    && beforeIds.every((id) => afterById.has(id))

  const parts: string[] = []
  if (inserted.length > 0) parts.push(`inserted ${inserted.length} node${inserted.length === 1 ? "" : "s"} (${inserted.join(", ")})`)
  if (removed.length > 0) parts.push(`removed ${removed.length} node${removed.length === 1 ? "" : "s"} (${removed.join(", ")})`)
  if (changed.length > 0) parts.push(`updated ${changed.length} node${changed.length === 1 ? "" : "s"} (${changed.join(", ")})`)
  if (reordered) parts.push("reordered document nodes")
  if (before.title !== after.title) parts.push("updated the document title")
  if (!sameJson(before.publishing, after.publishing)) parts.push("updated publishing settings")
  if (!sameJson(before.variables, after.variables)) parts.push("updated document variables")

  const digestChanged = computeAgentDocumentDigest(before) !== computeAgentDocumentDigest(after)
  return {
    changed: digestChanged,
    changedNodeIds: [...new Set([
      ...afterIds.filter((id) => inserted.includes(id) || changed.includes(id)),
      ...removed,
    ])],
    summary: parts.length > 0 ? parts.join("; ") : "No document changes were applied.",
  }
}

/** A request with an edit verb should not silently complete as a no-op. */
export function isLikelyMutationRequest(request: string): boolean {
  const text = request.trim()
  if (!text) return false

  const mutationVerb = /\b(add|append|arrange|change|clean|convert|correct|create|delete|edit|ensure|expand|fix|format|generate|improve|include|insert|make|move|organize|polish|prepend|proofread|remove|replace|restructure|rewrite|shorten|set|summari[sz]e|translate|update|write)\b/i
  if (!mutationVerb.test(text)) return false

  // Questions asking for advice or a report are read-only even when they
  // mention an edit verb ("what should I change?", "what changed?"). Allow
  // direct polite imperatives such as "Can you add a code block?".
  const directPoliteEdit = /^(?:can|could|would)\s+you\s+(?:please\s+)?(?:add|append|arrange|change|clean|convert|correct|create|delete|edit|ensure|expand|fix|format|generate|improve|include|insert|make|move|organize|polish|prepend|proofread|remove|replace|restructure|rewrite|shorten|set|summari[sz]e|translate|update|write)\b/i
  const adviceQuestion = /^(?:what|which|how|why|when|where|who|should\s+i|do\s+i|does\s+it|did\s+it|is\s+it|are\s+there|tell\s+me|show\s+me|can\s+you\s+(?:tell|explain|show))\b/i
  if (adviceQuestion.test(text) && !directPoliteEdit.test(text)) return false
  if (/^(?:please\s+)?(?:do\s+not|don't|never)\b.*\b(?:change|edit|update|modify|rewrite)\b/i.test(text)) return false

  return true
}

/**
 * A no-op is valid for a read-only request, or when the agent explicitly
 * explains that no change was necessary. This prevents a generic "Done"
 * response from masking a failed edit on mutation requests.
 */
export function hasExplicitNoChangeOutcome(args: { validation?: unknown; message?: unknown }): boolean {
  const text = `${typeof args.validation === "string" ? args.validation : ""} ${typeof args.message === "string" ? args.message : ""}`
  return /\b(no changes?|unchanged|nothing (?:needed|to (?:change|do|update|edit))|already (?:correct|present|matches)|read[- ]only|does not require (?:a )?change|did not require (?:a )?change)\b/i.test(text)
}

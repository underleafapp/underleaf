import deepEqual from "fast-deep-equal"

import type { PublishingSettings, UnderleafDocument, VariableDefinition } from "./schema"

export interface PersistedDocumentInput {
  content: unknown
  title: string
  publishing?: PublishingSettings | Record<string, unknown>
  variables?: VariableDefinition[]
  id?: string
}

export interface PersistedDocumentProjection {
  content: unknown
  title: string
  publishing: Record<string, unknown>
  variables: VariableDefinition[]
  id?: string
}

export interface PersistedProjectionOptions {
  /** Include document identity for equality/conflict checks, not content digests. */
  includeIdentity?: boolean
}

/** Remove transport-only undefined values without changing user-provided values. */
export function normalizePersistedPublishing(
  publishing: PublishingSettings | Record<string, unknown> = {},
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(publishing).filter(([, value]) => value !== undefined))
}

/**
 * Return exactly the fields that participate in V2 draft equality and digest
 * semantics. Created/updated timestamps and editor runtime state are absent.
 */
export function projectPersistedDocument(
  source: PersistedDocumentInput,
  options: PersistedProjectionOptions = {},
): PersistedDocumentProjection {
  const projection: PersistedDocumentProjection = {
    content: source.content,
    title: source.title,
    publishing: normalizePersistedPublishing(source.publishing),
    variables: source.variables ?? [],
  }
  if (options.includeIdentity && typeof source.id === "string") projection.id = source.id
  return projection
}

function emptyParagraphProjection(content: unknown): unknown {
  if (!Array.isArray(content) || content.length !== 1) return content
  const first = content[0] as { type?: unknown; children?: unknown[] }
  const empty = first?.type === "p"
    && Array.isArray(first.children)
    && first.children.length === 1
    && (first.children[0] as { text?: unknown })?.text === ""
  if (!empty) return content
  const { id: _id, ...semantic } = first as Record<string, unknown>
  const leaf = { ...(first.children![0] as Record<string, unknown>) }
  for (const mark of ["bold", "italic", "underline", "strikethrough", "code"]) if (leaf[mark] === false) delete leaf[mark]
  semantic.children = [leaf]
  return [semantic]
}

/**
 * Compare persisted fields while retaining the historical empty-document
 * equivalence used when a freshly hydrated Plate editor normalizes its first
 * paragraph. Runtime/editor-only fields never enter this comparison.
 */
export function arePersistedDocumentFieldsEqual(
  a: PersistedDocumentInput,
  b: PersistedDocumentInput,
  options: PersistedProjectionOptions = { includeIdentity: true },
): boolean {
  const left = projectPersistedDocument(a, options)
  const right = projectPersistedDocument(b, options)
  if (!deepEqual(left.title, right.title)) return false
  if (options.includeIdentity && !deepEqual(left.id, right.id)) return false
  if (!deepEqual(left.content, right.content)
    && !deepEqual(emptyParagraphProjection(left.content), emptyParagraphProjection(right.content))) {
    return false
  }
  return deepEqual(left.publishing, right.publishing)
    && deepEqual(left.variables, right.variables)
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`
  const keys = Object.keys(value as Record<string, unknown>).sort()
  const entries: string[] = []
  for (const key of keys) {
    const child = (value as Record<string, unknown>)[key]
    if (child !== undefined) entries.push(`${JSON.stringify(key)}:${canonicalStringify(child)}`)
  }
  return `{${entries.join(",")}}`
}

/** Stable, lightweight digest for dirty detection and optimistic snapshots. */
export function computePersistedDocumentDigest(source: PersistedDocumentInput): string {
  const serialized = canonicalStringify(projectPersistedDocument(source))
  let hash = 2166136261
  for (let index = 0; index < serialized.length; index++) {
    hash ^= serialized.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

/** Exposed for fixtures that need to prove key-order-independent projection. */
export { canonicalStringify }

/** Compatibility helper for callers that already have full V2 documents. */
export function samePersistedDocument(a: UnderleafDocument, b: UnderleafDocument): boolean {
  return arePersistedDocumentFieldsEqual(a, b, { includeIdentity: true })
}

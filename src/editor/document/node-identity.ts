import type { DocumentContent } from "./schema"

export type DocumentNodeIdFactory = () => string

function defaultNodeIdFactory(): string {
  return crypto.randomUUID()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

export function isDocumentElement(value: unknown): value is Record<string, unknown> & { type: string; children: unknown[] } {
  return isRecord(value) && typeof value.type === "string" && Array.isArray(value.children)
}

/** Collect every element identity, including nested table/list descendants. */
export function collectDocumentNodeIds(value: unknown): Set<string> {
  const ids = new Set<string>()
  const pending: unknown[] = Array.isArray(value) ? [...value].reverse() : [value]
  while (pending.length > 0) {
    const node = pending.pop()
    if (!isRecord(node)) continue
    if (typeof node.id === "string" && node.id.length > 0) ids.add(node.id)
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index--) pending.push(node.children[index])
    }
  }
  return ids
}

/** Allocate a fresh stable ID, even when an injected factory collides. */
export function createDocumentNodeId(
  usedIds: ReadonlySet<string> = new Set(),
  factory: DocumentNodeIdFactory = defaultNodeIdFactory,
): string {
  const initial = String(factory()).trim()
  const base = initial || "node"
  if (!usedIds.has(base)) return base
  let suffix = 1
  while (usedIds.has(`${base}-${suffix}`)) suffix++
  return `${base}-${suffix}`
}

export interface EnsureDocumentNodeIdsOptions {
  reservedIds?: ReadonlySet<string>
  createId?: DocumentNodeIdFactory
}

/**
 * Clone a Plate value and repair missing/colliding element IDs in one place.
 * Text leaves and unknown malformed values are preserved for the persistence
 * schema to reject with its normal error path.
 */
export function ensureDocumentNodeIds(
  value: unknown,
  options: EnsureDocumentNodeIdsOptions = {},
): unknown {
  const usedIds = new Set(options.reservedIds ?? [])
  const createId = options.createId ?? defaultNodeIdFactory

  // Keep this walk iterative: command inputs can be untrusted editor/plugin
  // values, and a deeply nested tree must not exhaust the JS call stack before
  // CONTENT_SCHEMA applies its document depth bound.
  type Assign = (next: unknown) => void
  type Frame = { source: unknown; assign: Assign }
  let result: unknown
  const pending: Frame[] = [{ source: value, assign: (next) => { result = next } }]

  while (pending.length > 0) {
    const frame = pending.pop()
    if (!frame) continue
    const { source, assign } = frame

    if (Array.isArray(source)) {
      const next = new Array<unknown>(source.length)
      assign(next)
      for (let index = source.length - 1; index >= 0; index--) {
        pending.push({ source: source[index], assign: (child) => { next[index] = child } })
      }
      continue
    }

    if (!isDocumentElement(source)) {
      assign(source)
      continue
    }

    const next = { ...source }
    const existingId = typeof next.id === "string" ? next.id.trim() : ""
    const id = existingId && !usedIds.has(existingId)
      ? existingId
      : createDocumentNodeId(usedIds, createId)
    usedIds.add(id)
    next.id = id
    const children = new Array<unknown>(source.children.length)
    next.children = children
    assign(next)
    for (let index = source.children.length - 1; index >= 0; index--) {
      pending.push({ source: source.children[index], assign: (child) => { children[index] = child } })
    }
  }

  return result
}

export function ensureDocumentContentIds(
  value: unknown,
  options: EnsureDocumentNodeIdsOptions = {},
): DocumentContent {
  return ensureDocumentNodeIds(value, options) as DocumentContent
}

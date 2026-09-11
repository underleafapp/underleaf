import { z } from "zod"
import type { UnderleafDocument } from "./schema"

/** Shared metadata contract returned by cloud, desktop, sidebar, and save flows. */
export const DRAFT_META_SCHEMA = z.object({
  id: z.string().min(1),
  title: z.string().max(500),
  updatedAt: z.number().finite().nonnegative(),
  nodeCount: z.number().int().nonnegative(),
  version: z.number().int().nonnegative().optional(),
  starred: z.boolean().optional(),
  trashed: z.boolean().optional(),
  starredAt: z.number().finite().nonnegative().nullable().optional(),
  trashedAt: z.number().finite().nonnegative().nullable().optional(),
  isPinned: z.boolean().optional(),
  isTrashed: z.boolean().optional(),
  deletedAt: z.number().finite().nonnegative().optional(),
  previewText: z.string().max(2_000).optional(),
})

export type DraftMeta = z.infer<typeof DRAFT_META_SCHEMA>

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function toTimestamp(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value)
  if (typeof value === "string") {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

function toCount(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0
}

/** Extract text without depending on a renderer or editor runtime. */
export function extractDraftText(value: unknown, maxLength = 2_000): string {
  const pending: unknown[] = [value]
  let result = ""
  while (pending.length > 0 && result.length < maxLength) {
    const current = pending.pop()
    if (typeof current === "string") {
      result += current
      continue
    }
    const record = asRecord(current)
    if (!record) {
      if (Array.isArray(current)) {
        for (let index = current.length - 1; index >= 0; index -= 1) pending.push(current[index])
      }
      continue
    }
    if (typeof record.text === "string") {
      result += record.text
      continue
    }
    if (Array.isArray(record.children)) {
      for (let index = record.children.length - 1; index >= 0; index -= 1) pending.push(record.children[index])
    }
  }
  return result.slice(0, maxLength)
}

/** Stable, renderer-independent preview text for list/sidebar consumers. */
export function deriveDraftPreviewText(content: unknown, maxLength = 240): string {
  if (!Array.isArray(content)) return ""
  const parts = content
    .map((node) => extractDraftText(node, maxLength))
    .map((text) => text.trim())
    .filter(Boolean)
  return parts.join(" · ").slice(0, maxLength)
}

/** Parse untrusted API/local metadata into the one shared contract. */
export function mapDraftMeta(value: unknown): DraftMeta | null {
  const record = asRecord(value)
  if (!record || typeof record.id !== "string" || record.id.trim() === "") return null
  const candidate = {
    id: record.id,
    title: typeof record.title === "string" ? record.title.slice(0, 500) : "Untitled document",
    updatedAt: toTimestamp(record.updatedAt),
    nodeCount: toCount(record.nodeCount),
    ...(typeof record.version === "number" && Number.isInteger(record.version) && record.version >= 0 ? { version: record.version } : {}),
    ...(typeof record.starred === "boolean" ? { starred: record.starred } : {}),
    ...(typeof record.trashed === "boolean" ? { trashed: record.trashed } : {}),
    ...(record.starredAt === null || typeof record.starredAt === "number" ? { starredAt: record.starredAt === null ? null : toTimestamp(record.starredAt) } : {}),
    ...(record.trashedAt === null || typeof record.trashedAt === "number" ? { trashedAt: record.trashedAt === null ? null : toTimestamp(record.trashedAt) } : {}),
    ...(typeof record.isPinned === "boolean" ? { isPinned: record.isPinned } : {}),
    ...(typeof record.isTrashed === "boolean" ? { isTrashed: record.isTrashed } : {}),
    ...(typeof record.deletedAt === "number" ? { deletedAt: toTimestamp(record.deletedAt) } : {}),
    ...(typeof record.previewText === "string" ? { previewText: record.previewText.slice(0, 2_000) } : {}),
  }
  const parsed = DRAFT_META_SCHEMA.safeParse(candidate)
  return parsed.success ? parsed.data : null
}

export interface DraftMetaDocumentOptions {
  includePreviewText?: boolean
  id?: string
  version?: number
  starred?: boolean
  trashed?: boolean
  starredAt?: number | null
  trashedAt?: number | null
  isPinned?: boolean
  isTrashed?: boolean
  deletedAt?: number
}

/** Derive list/sidebar metadata from a canonical V2 document. */
export function draftMetaFromDocument(
  document: UnderleafDocument,
  options: DraftMetaDocumentOptions = {},
): DraftMeta {
  const { includePreviewText = true, ...metadata } = options
  const mapped = mapDraftMeta({
    id: metadata.id ?? document.id,
    title: document.title,
    updatedAt: document.updatedAt,
    nodeCount: document.content.length,
    ...metadata,
    ...(includePreviewText ? { previewText: deriveDraftPreviewText(document.content) } : {}),
  })
  if (!mapped) throw new Error("Cannot derive metadata for a document without an id")
  return mapped
}

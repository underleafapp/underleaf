import { z } from "zod"
import type { Value } from "platejs"

/**
 * UnderleafDocument V2 — canonical document format.
 *
 * `content` is literally the Plate editor value (`editor.children`). There is
 * no `Block[]`, no Markdown round trip, no serialization bridge. Plate owns
 * the document; Underleaf owns metadata, publishing and storage.
 *
 * Zod here validates the persistence boundary only: document shape, top-level
 * element identity (every block must carry a stable `id`), variables and
 * publishing. Plate plugins/normalization enforce editor-level invariants.
 */
export const CURRENT_DOCUMENT_VERSION = 2 as const

export const VARIABLE_SCHEMA = z.object({
  key: z.string(),
  value: z.string(),
})

export type VariableDefinition = z.infer<typeof VARIABLE_SCHEMA>

export const PUBLISHING_SCHEMA = z
  .object({
    pageNumbers: z.boolean().optional(),
    pageNumberStart: z.number().int().optional(),
    pageNumberOffset: z.number().int().optional(),
    header: z.boolean().optional(),
    footer: z.boolean().optional(),
    margin: z.enum(["compact", "normal", "wide"]).optional(),
    paperSize: z.string().optional(),
    fontFamily: z.string().optional(),
    fontSize: z.number().positive().optional(),
    lineSpacing: z.number().positive().optional(),
    justify: z.boolean().optional(),
    headingNumbering: z.enum(["1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"]).optional(),
    coverPage: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough()

export type PublishingSettings = z.infer<typeof PUBLISHING_SCHEMA>

/** Plate persistence nodes are recursively checked at the storage boundary.
 * Plugin-specific fields remain open, but malformed descendants and duplicate
 * identities must never be written as a document that cannot be reopened. */
const PLATE_NODE_SCHEMA: z.ZodType<unknown> = z.lazy(() => z.union([
  z.object({ text: z.string() }).passthrough(),
  z.object({
    id: z.string().min(1).optional(),
    type: z.string().min(1).optional(),
    children: z.array(PLATE_NODE_SCHEMA),
  }).passthrough(),
]))

export const CONTENT_ELEMENT_SCHEMA = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  children: z.array(PLATE_NODE_SCHEMA),
}).passthrough()

export const CONTENT_SCHEMA = z.array(CONTENT_ELEMENT_SCHEMA).superRefine((nodes, ctx) => {
  const ids = new Set<string>()
  const visit = (value: unknown, path: Array<string | number>) => {
    if (!value || typeof value !== "object") return
    const node = value as { id?: unknown; children?: unknown }
    if (typeof node.id === "string") {
      if (ids.has(node.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...path, "id"], message: "Duplicate block id" })
      }
      ids.add(node.id)
    }
    if (Array.isArray(node.children)) {
      node.children.forEach((child, index) => visit(child, [...path, "children", index]))
    }
  }
  nodes.forEach((node, index) => visit(node, [index]))
})

export type DocumentContent = z.infer<typeof CONTENT_SCHEMA>

export const DOCUMENT_SNAPSHOT_DATA_SCHEMA = z.object({
  content: CONTENT_SCHEMA,
  title: z.string().max(500),
  publishing: PUBLISHING_SCHEMA,
  variables: z.array(VARIABLE_SCHEMA),
})

export const UNDERLEAF_DOCUMENT_SCHEMA = z.object({
  version: z.literal(CURRENT_DOCUMENT_VERSION),
  id: z.string().min(1),
  title: z.string().max(500),
  content: CONTENT_SCHEMA,
  folderId: z.string().nullable().optional(),
  variables: z.array(VARIABLE_SCHEMA).default([]),
  publishing: PUBLISHING_SCHEMA.default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type UnderleafDocument = z.infer<typeof UNDERLEAF_DOCUMENT_SCHEMA>

/** Fresh empty Plate value for new documents. Id is assigned here so the
 * first save already satisfies the id contract before the editor mounts. */
export function createEmptyContent(): Value {
  return [{ id: crypto.randomUUID(), type: "p", children: [{ text: "" }] }]
}

export function toIsoTimestamp(): string {
  return new Date().toISOString()
}

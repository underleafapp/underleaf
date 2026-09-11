import { z } from "zod"
import type { Value } from "platejs"
import { CURRENT_DOCUMENT_SCHEMA_REVISION } from "./migration"
import {
  BARCHART_NODE_DATA_SCHEMA,
  DRAWING_NODE_DATA_SCHEMA,
  DRAWING_STROKE_SCHEMA,
  MERMAID_NODE_DATA_SCHEMA,
  findNodeSchemaIssues,
} from "./node-schemas"
import { findDuplicateNodeIds } from "./identity-validation"
import { findTreeBoundsIssue } from "./tree-validation"

/**
 * UnderleafDocument V2 — canonical document format.
 *
 * `content` is literally the Plate editor value (`editor.children`). There is
 * Plate owns the document; Underleaf owns metadata, publishing and storage.
 *
 * Zod here validates the persistence boundary only: document shape, top-level
 * element identity (every block must carry a stable `id`), variables and
 * publishing. Plate plugins/normalization enforce editor-level invariants.
 */
export const CURRENT_DOCUMENT_VERSION = 2 as const
export { CURRENT_DOCUMENT_SCHEMA_REVISION }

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
/** Canonical persisted element vocabulary. Aliases are upgraded by the
 * migration boundary before this schema is applied. */
export const CANONICAL_ELEMENT_TYPES = [
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "hr", "pagebreak",
  "code_block", "code_line", "code_syntax", "table", "tr", "td", "th", "table_row", "table_cell", "table_header_cell",
  "equation", "inline_equation", "callout", "toc", "img", "video", "audio", "file", "media_embed", "placeholder",
  "mermaid", "drawing", "barchart", "toggle", "column_group", "column", "footnoteDefinition", "footnoteReference", "footnoteInput", "footnote",
  "li", "lic", "a", "date",
] as const

export const ELEMENT_TYPE_SCHEMA = z.enum(CANONICAL_ELEMENT_TYPES)

export { BARCHART_NODE_DATA_SCHEMA, DRAWING_NODE_DATA_SCHEMA, DRAWING_STROKE_SCHEMA, MERMAID_NODE_DATA_SCHEMA }

export const PLATE_NODE_SCHEMA: z.ZodType<unknown> = z.lazy(() => z.union([
  z.object({ text: z.string() }).passthrough(),
  z.object({
    id: z.string().min(1).optional(),
    type: ELEMENT_TYPE_SCHEMA,
    children: z.array(PLATE_NODE_SCHEMA),
  }).passthrough(),
]))

/** Structural limits keep hostile JSON from exhausting the recursive Zod and
 * export walkers before document-level byte limits have a chance to run. */
export { MAX_CONTENT_DEPTH, MAX_CONTENT_NODE_COUNT } from "./tree-validation"

export const CONTENT_ELEMENT_SCHEMA = z.object({
  id: z.string().min(1),
  type: ELEMENT_TYPE_SCHEMA,
  children: z.array(PLATE_NODE_SCHEMA),
}).passthrough()

export const CONTENT_SCHEMA = z.preprocess(
  (value, ctx) => {
    const issue = findTreeBoundsIssue(value)
    if (issue) {
      // Bounds used to be reported at the content root. Preserve that
      // contract even though the extracted validator also tracks a useful
      // offending-node path for direct callers.
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: issue.message })
      return z.NEVER
    }
    return value
  },
  z.array(CONTENT_ELEMENT_SCHEMA).superRefine((nodes, ctx) => {
  for (const duplicate of findDuplicateNodeIds(nodes)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: duplicate.path, message: "Duplicate node id" })
  }
  for (const issue of findNodeSchemaIssues(nodes)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.message })
  }
  }),
)

export type DocumentContent = z.infer<typeof CONTENT_SCHEMA>

export const DOCUMENT_SNAPSHOT_DATA_SCHEMA = z.object({
  content: CONTENT_SCHEMA,
  title: z.string().max(500),
  publishing: PUBLISHING_SCHEMA,
  variables: z.array(VARIABLE_SCHEMA),
})

export const UNDERLEAF_DOCUMENT_SCHEMA = z.object({
  version: z.literal(CURRENT_DOCUMENT_VERSION),
  schemaRevision: z.literal(CURRENT_DOCUMENT_SCHEMA_REVISION),
  id: z.string().min(1),
  title: z.string().max(500),
  content: CONTENT_SCHEMA,
  variables: z.array(VARIABLE_SCHEMA).default([]),
  publishing: PUBLISHING_SCHEMA.default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type UnderleafDocument = z.infer<typeof UNDERLEAF_DOCUMENT_SCHEMA>

/** Fresh empty Plate value for new documents. Id is assigned here so the
 * first save already satisfies the id contract before the editor mounts. */
export function createEmptyContent(initialId = "initial-p"): Value {
  return [{ id: initialId, type: "p", children: [{ text: "" }] }]
}

export function toIsoTimestamp(): string {
  return new Date().toISOString()
}

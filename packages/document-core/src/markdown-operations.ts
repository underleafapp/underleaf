import { z } from "zod"

/**
 * Markdown operations are expressed in Underleaf Markdown, which is parsed by
 * `@underleaf/document-export`. document-core cannot depend on that package,
 * so the application layer expands these into the native operations below
 * before the pure engine runs; the engine itself rejects an unexpanded one.
 */
export const MARKDOWN_OPERATION_NAMES = ["insertMarkdown", "replaceWithMarkdown"] as const
export type MarkdownOperationName = (typeof MARKDOWN_OPERATION_NAMES)[number]

const NODE_ID = z.string().trim().min(1).max(256)
export const MAX_MARKDOWN_OPERATION_CHARACTERS = 1_000_000

export const MARKDOWN_OPERATION_ARGUMENT_SCHEMAS = {
  insertMarkdown: z.object({
    markdown: z.string().min(1).max(MAX_MARKDOWN_OPERATION_CHARACTERS),
    beforeId: NODE_ID.optional(),
    afterId: NODE_ID.optional(),
  }).strict().refine((args) => !(args.beforeId && args.afterId), "Choose one beforeId or afterId"),
  replaceWithMarkdown: z.object({
    nodeIds: z.array(NODE_ID).min(1).max(100).refine((ids) => new Set(ids).size === ids.length, "replaceWithMarkdown contains duplicate node IDs"),
    markdown: z.string().min(1).max(MAX_MARKDOWN_OPERATION_CHARACTERS),
  }).strict(),
} as const

export const MARKDOWN_OPERATION_KEYS: Record<MarkdownOperationName, readonly string[]> = {
  insertMarkdown: ["markdown", "beforeId", "afterId"],
  replaceWithMarkdown: ["nodeIds", "markdown"],
}

export function isMarkdownOperationName(name: string): name is MarkdownOperationName {
  return (MARKDOWN_OPERATION_NAMES as readonly string[]).includes(name)
}

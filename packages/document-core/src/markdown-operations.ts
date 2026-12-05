import { z } from "zod"

/**
 * Markdown operations are expressed in Underleaf Markdown, which is parsed by
 * `@underleaf/document-export`. document-core cannot depend on that package,
 * so the application layer expands these into the native operations below
 * before the pure engine runs; the engine itself rejects an unexpanded one.
 */
export const MARKDOWN_OPERATION_NAMES = ["insertMarkdown", "replaceWithMarkdown", "replaceText", "updatePublishing"] as const
export type MarkdownOperationName = (typeof MARKDOWN_OPERATION_NAMES)[number]

const NODE_ID = z.string().trim().min(1).max(256)
export const MAX_MARKDOWN_OPERATION_CHARACTERS = 1_000_000
/**
 * Markdown parsing is super-linear in the number of lines (about 4 s for
 * 10,000 one-word list items), so bound it. A document holds at most 10,000
 * nodes, so a longer write cannot fit anyway.
 */
export const MAX_MARKDOWN_OPERATION_LINES = 12_000

/**
 * Quote markers a line may open (`> > >`). The parser recurses once per level, so a hostile
 * write of thousands only fails after seconds of work; a document is never nested this deep.
 */
export const MAX_MARKDOWN_OPERATION_NESTING = 64

/** The most quote markers any line opens with, stopping early once past the limit. */
function quoteDepth(text: string): number {
  let deepest = 0
  for (const match of text.matchAll(/^[ \t]*>(?:[ \t]*>)*/gm)) {
    let depth = 0
    for (const char of match[0]) if (char === ">") depth += 1
    if (depth > deepest) deepest = depth
    if (deepest > MAX_MARKDOWN_OPERATION_NESTING) break
  }
  return deepest
}

const MARKDOWN_TEXT = z.string().min(1).max(MAX_MARKDOWN_OPERATION_CHARACTERS)
  .refine((text) => (text.match(/\n/g)?.length ?? 0) < MAX_MARKDOWN_OPERATION_LINES, `Markdown writes are limited to ${MAX_MARKDOWN_OPERATION_LINES} lines; split the write into several operations`)
  .refine((text) => quoteDepth(text) <= MAX_MARKDOWN_OPERATION_NESTING, `Markdown writes are limited to ${MAX_MARKDOWN_OPERATION_NESTING} nested quote levels; flatten the quotes`)

export const MARKDOWN_OPERATION_ARGUMENT_SCHEMAS = {
  insertMarkdown: z.object({
    markdown: MARKDOWN_TEXT,
    beforeId: NODE_ID.optional(),
    afterId: NODE_ID.optional(),
  }).strict().refine((args) => !(args.beforeId && args.afterId), "Choose one beforeId or afterId"),
  replaceWithMarkdown: z.object({
    nodeIds: z.array(NODE_ID).min(1).max(100).refine((ids) => new Set(ids).size === ids.length, "replaceWithMarkdown contains duplicate node IDs"),
    markdown: MARKDOWN_TEXT,
  }).strict(),
  /** Find-and-replace plain text, like an editor's Edit tool: the find must match exactly once unless all is set. */
  replaceText: z.object({
    find: z.string().min(1).max(10_000),
    replace: z.string().max(100_000),
    all: z.boolean().default(false),
    nodeId: NODE_ID.optional(),
  }).strict(),
  /** Merge some publishing fields (frontMatter merges field by field); setPublishing replaces them all. */
  updatePublishing: z.record(z.string().trim().min(1).max(64), z.unknown()).refine((value) => Object.keys(value).length > 0, "Name at least one publishing field to change"),
} as const

export const MARKDOWN_OPERATION_KEYS: Record<MarkdownOperationName, readonly string[]> = {
  insertMarkdown: ["markdown", "beforeId", "afterId"],
  replaceWithMarkdown: ["nodeIds", "markdown"],
  replaceText: ["find", "replace", "all", "nodeId"],
  updatePublishing: [],
}

export function isMarkdownOperationName(name: string): name is MarkdownOperationName {
  return (MARKDOWN_OPERATION_NAMES as readonly string[]).includes(name)
}

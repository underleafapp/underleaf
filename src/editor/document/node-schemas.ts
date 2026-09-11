import { z } from "zod"

export const DRAWING_STROKE_SCHEMA = z.object({
  id: z.number().finite(),
  pen: z.string().min(1),
  color: z.string().min(1),
  size: z.number().finite().positive(),
  opacity: z.number().finite().min(0).max(1),
  points: z.array(z.array(z.number().finite()).min(2).max(3)).min(1),
  erase: z.boolean().optional(),
}).passthrough()

export const DRAWING_NODE_DATA_SCHEMA = z.object({
  strokes: z.array(DRAWING_STROKE_SCHEMA),
  caption: z.string().optional(),
}).passthrough()

export const MERMAID_NODE_DATA_SCHEMA = z.object({
  source: z.string(),
  theme: z.enum(["default", "neutral", "forest", "dark"]).optional(),
  caption: z.string().optional(),
}).passthrough()

export const BARCHART_NODE_DATA_SCHEMA = z.object({
  title: z.string().optional(),
  labels: z.array(z.string()),
  datasets: z.array(z.object({
    label: z.string().optional(),
    data: z.array(z.number().finite()),
    color: z.string().optional(),
  }).passthrough()),
  caption: z.string().optional(),
}).passthrough()

/** Required data carried by both block and inline equation nodes. */
export const EQUATION_NODE_DATA_SCHEMA = z.object({
  texExpression: z.string(),
}).passthrough()

export const CUSTOM_NODE_DATA_SCHEMAS: Record<string, z.ZodType<unknown>> = {
  drawing: DRAWING_NODE_DATA_SCHEMA,
  mermaid: MERMAID_NODE_DATA_SCHEMA,
  barchart: BARCHART_NODE_DATA_SCHEMA,
}

/**
 * Product-owned fields that need validation beyond the generic Plate shape.
 * Keeping this map separate from the tree walk makes adding a node contract a
 * data change and gives registry parity tests one place to inspect.
 */
export const NODE_SPECIFIC_SCHEMAS: Record<string, z.ZodType<unknown>> = {
  ...CUSTOM_NODE_DATA_SCHEMAS,
  equation: EQUATION_NODE_DATA_SCHEMA,
  inline_equation: EQUATION_NODE_DATA_SCHEMA,
}

export interface NodeSchemaIssue {
  path: Array<string | number>
  message: string
}

/** Applies node-specific product schemas during the canonical tree walk. */
export function findNodeSchemaIssues(value: unknown): NodeSchemaIssue[] {
  if (!Array.isArray(value)) return []
  const pending: Array<{ node: unknown; path: Array<string | number> }> = value
    .map((node, index) => ({ node, path: [index] }))
    .reverse()
  const issues: NodeSchemaIssue[] = []
  while (pending.length > 0) {
    const current = pending.pop()!
    if (!current.node || typeof current.node !== "object") continue
    const node = current.node as { type?: unknown; children?: unknown; texExpression?: unknown }
    if ((node.type === "equation" || node.type === "inline_equation") && typeof node.texExpression !== "string") {
      // Keep the public persistence error stable while the actual field
      // contract lives in EQUATION_NODE_DATA_SCHEMA.
      issues.push({ path: [...current.path, "texExpression"], message: "Equation nodes require a string texExpression" })
    }
    const schema = typeof node.type === "string" ? NODE_SPECIFIC_SCHEMAS[node.type] : undefined
    if (schema && node.type !== "equation" && node.type !== "inline_equation") {
      const result = schema.safeParse(current.node)
      if (!result.success) {
        for (const issue of result.error.issues) {
          const issuePath = issue.path.map((part) => typeof part === "symbol" ? String(part) : part)
          issues.push({ path: [...current.path, ...issuePath], message: issue.message })
        }
      }
    }
    if (Array.isArray(node.children)) {
      for (let index = node.children.length - 1; index >= 0; index--) {
        pending.push({ node: node.children[index], path: [...current.path, "children", index] })
      }
    }
  }
  return issues
}

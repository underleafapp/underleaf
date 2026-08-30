import { z } from "zod"

const plateNodeSchema: z.ZodType<unknown> = z.lazy(() => z.union([
  z.object({ text: z.string() }).passthrough(),
  z.object({
    id: z.string().min(1).optional(),
    type: z.string().min(1),
    children: z.array(plateNodeSchema),
  }).passthrough(),
]))

export const documentContentSchema = z.array(z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  children: z.array(plateNodeSchema),
}).passthrough()).superRefine((nodes, ctx) => {
  const ids = new Set<string>()
  const visit = (value: unknown, path: Array<string | number>) => {
    if (!value || typeof value !== "object") return
    const node = value as { id?: unknown; children?: unknown }
    if (typeof node.id === "string") {
      if (ids.has(node.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...path, "id"], message: "Duplicate node id" })
      }
      ids.add(node.id)
    }
    if (Array.isArray(node.children)) node.children.forEach((child, index) => visit(child, [...path, "children", index]))
  }
  nodes.forEach((node, index) => visit(node, [index]))
})

export type DocumentContent = z.infer<typeof documentContentSchema>

export const publishingSchema = z.object({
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
}).passthrough()

export const variableSchema = z.object({ key: z.string(), value: z.string() })

export const underleafDocumentSchema = z.object({
  version: z.literal(2),
  id: z.string().min(1),
  title: z.string().max(500),
  content: documentContentSchema,
  folderId: z.string().nullable().optional(),
  variables: z.array(variableSchema).default([]),
  publishing: publishingSchema.default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const documentSnapshotDataSchema = z.object({
  content: documentContentSchema,
  title: z.string().max(500),
  publishing: publishingSchema,
  variables: z.array(variableSchema),
})

export type ServerDocument = z.infer<typeof underleafDocumentSchema>

export function validateDocument(value: unknown): { success: true; data: ServerDocument } | { success: false; message: string } {
  const result = underleafDocumentSchema.safeParse(value)
  return result.success
    ? result
    : { success: false, message: result.error.issues[0]?.message ?? "Invalid V2 document" }
}

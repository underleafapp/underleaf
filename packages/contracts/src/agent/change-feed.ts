import { z } from "zod"

export const changeFeedEntrySchema = z.object({
  cursor: z.string().min(1).max(1024), id: z.string().min(1),
  type: z.enum(["document.saved", "document.metadata_updated", "document.deleted", "history.snapshot_created", "history.snapshot_deleted", "template.saved", "template.deleted", "template.published", "template.updated", "template.unpublished"]),
  occurredAt: z.number().int().nonnegative(),
  actor: z.object({ type: z.enum(["user", "agent"]), userId: z.string(), grantId: z.string().optional(), name: z.string().optional() }),
  documentId: z.string().optional(), serverVersion: z.number().int().positive().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  operationId: z.string().max(128).optional(),
})
export type ChangeFeedEntry = z.infer<typeof changeFeedEntrySchema>
export const changeFeedPageSchema = z.object({
  changes: z.array(changeFeedEntrySchema).max(500), nextCursor: z.string().min(1).max(1024),
  hasMore: z.boolean(), resetRequired: z.boolean(),
})
export type ChangeFeedPage = z.infer<typeof changeFeedPageSchema>

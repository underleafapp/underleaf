import { z } from "zod"
import type { ImportItem } from "@underleaf/document-export/import-model"
import { IMPORT_ITEM_SCHEMA } from "@underleaf/document-export/import-model-schema"

type WithoutAsset<T> = T extends ImportItem ? Omit<T, "file" | "preview"> : never
export type ImportItemWithoutAsset = WithoutAsset<ImportItem>

export interface ImportImagePayload {
  fileName: string
  mimeType: string
  bytes: Uint8Array
  width?: number
  height?: number
}

export interface ImportWorkerItem {
  item: ImportItemWithoutAsset
  image?: ImportImagePayload
}

export interface ImportWorkerDiagnostic {
  code: string
  severity: "info" | "warning" | "error"
  message: string
  path?: readonly (string | number)[]
}

export interface ImportWorkerResult {
  title: string
  items: ImportWorkerItem[]
  /** Full Plate content is used by canonical HTML import. */
  content?: unknown[]
  diagnostics: ImportWorkerDiagnostic[]
  pageCount: number
}

const itemMetadataSchema = z.object({
  id: z.string().trim().min(1).max(256).optional(),
  source: z.enum(["pdf", "docx"]).optional(),
  y: z.number().finite().optional(),
}).strict()

const imagePayloadSchema = z.object({
  fileName: z.string().trim().min(1).max(1024),
  mimeType: z.enum(["image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp", "image/svg+xml"]),
  bytes: z.custom<Uint8Array>((value) => value instanceof Uint8Array, "Image payload bytes must be a Uint8Array"),
  width: z.number().finite().positive().optional(),
  height: z.number().finite().positive().optional(),
}).strict()

const workerItemSchema = z.object({
  item: z.unknown(),
  image: imagePayloadSchema.optional(),
}).strict().transform((payload, context) => {
  const parsedItem = IMPORT_ITEM_SCHEMA.safeParse(payload.item)
  if (!parsedItem.success) {
    context.addIssue({ code: "custom", path: ["item"], message: parsedItem.error.issues[0]?.message ?? "Invalid import item" })
    return z.NEVER
  }
  const original = payload.item as Record<string, unknown>
  const metadataInput = {
    ...(Object.hasOwn(original, "id") ? { id: original.id } : {}),
    ...(Object.hasOwn(original, "source") ? { source: original.source } : {}),
    ...(Object.hasOwn(original, "y") ? { y: original.y } : {}),
  }
  const metadata = itemMetadataSchema.safeParse(metadataInput)
  if (!metadata.success) {
    context.addIssue({ code: "custom", path: ["item"], message: metadata.error.issues[0]?.message ?? "Invalid import item metadata" })
    return z.NEVER
  }
  if (payload.image && parsedItem.data.kind !== "image") {
    context.addIssue({ code: "custom", path: ["image"], message: "Only image import items can carry image bytes" })
    return z.NEVER
  }
  return {
    item: { ...parsedItem.data, ...metadata.data } as ImportItemWithoutAsset,
    ...(payload.image ? { image: payload.image } : {}),
  }
})

export const IMPORT_WORKER_RESULT_SCHEMA = z.object({
  title: z.string().trim().min(1).max(500),
  items: z.array(workerItemSchema).max(2_000),
  content: z.array(z.unknown()).max(10_000).optional(),
  diagnostics: z.array(z.object({
    code: z.string().trim().min(1).max(128),
    severity: z.enum(["info", "warning", "error"]),
    message: z.string().max(2_000),
    path: z.array(z.union([z.string(), z.number().int().nonnegative()])).optional(),
  }).strict()).max(1_000),
  pageCount: z.number().int().positive().max(500),
}).strict()

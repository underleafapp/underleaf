import { z } from "zod"
import {
  draftIdSchema,
  sessionIdSchema,
  turnIdSchema,
  submissionIdSchema,
  uploadIdSchema,
  type DraftId,
  type SessionId,
  type TurnId,
  type SubmissionId,
  type UploadId,
} from "@underleaf/contracts/identities"

export { draftIdSchema, sessionIdSchema, turnIdSchema, submissionIdSchema, uploadIdSchema }
export type { DraftId, SessionId, TurnId, SubmissionId, UploadId }

/** Opaque cursors are bounded before they reach decoding or a database query. */
export const cursorSchema = z.string().trim().min(1).max(2048)

const MAX_LIST_LIMIT = 500
const MAX_LIST_OFFSET = 10_000

function boundedQueryInteger(defaultValue: number, min: number, max: number) {
  return z.preprocess((value) => {
    if (value === undefined || value === null || value === "") return defaultValue
    const numeric = typeof value === "number" ? value : Number(String(value).trim())
    if (!Number.isFinite(numeric)) return defaultValue
    return Math.min(Math.max(Math.floor(numeric), min), max)
  }, z.number().int().min(min).max(max))
}

/** Shared list query normalization; hostile values are safely bounded. */
export const paginationQuerySchema = z.object({
  limit: boundedQueryInteger(100, 1, MAX_LIST_LIMIT),
  offset: boundedQueryInteger(0, 0, MAX_LIST_OFFSET),
})

export const sessionListQuerySchema = paginationQuerySchema.extend({
  draftId: draftIdSchema.optional(),
})

export type PaginationQuery = z.infer<typeof paginationQuerySchema>
export type SessionListQuery = z.infer<typeof sessionListQuerySchema>

/** Convert URLSearchParams to a schema input using the first value deterministically. */
export function parseQuery<T extends z.ZodType>(
  searchParams: URLSearchParams,
  schema: T,
): { success: true; data: z.infer<T> } | { success: false; error: z.ZodError } {
  const entries: Record<string, string> = {}
  for (const [key, value] of searchParams.entries()) {
    if (!(key in entries)) entries[key] = value
  }
  const parsed = schema.safeParse(entries)
  return parsed.success
    ? { success: true, data: parsed.data }
    : { success: false, error: parsed.error }
}

/** Validate one Pages route parameter and reject array-valued wildcard params. */
export function parseRouteParam<T extends z.ZodType>(
  params: Record<string, string | string[] | undefined>,
  name: string,
  schema: T,
): z.infer<T> | null {
  const value = params[name]
  if (typeof value !== "string") return null
  const parsed = schema.safeParse(value)
  return parsed.success ? parsed.data : null
}

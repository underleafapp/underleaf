import { z } from "zod"

/**
 * JSON envelopes returned by the local editor server.  These schemas
 * deliberately live at the application boundary: callers should never have to
 * cast an untrusted response to a domain value.
 */
export const apiProblemSchema = z.object({
  error: z.string().optional(),
  code: z.string().optional(),
  details: z.unknown().optional(),
}).passthrough()

export type ApiProblem = z.infer<typeof apiProblemSchema>

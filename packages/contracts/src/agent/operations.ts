import { z } from "zod"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA, validateTargetRevisionPair } from "./targets"

export const AGENT_API_VERSION = 1 as const
export const MAX_DOCUMENT_OPERATIONS = 100
export const MAX_OPERATION_ARGUMENT_KEYS = 128
export const MAX_DOCUMENT_READ_ITEMS = 100
export const MAX_DOCUMENT_READ_BYTES = 2_000_000

export const NATIVE_OPERATION_REQUEST_SCHEMA = z.object({
  name: z.string().trim().min(1).max(80),
  args: z.record(z.string(), z.unknown()).refine((args) => Object.keys(args).length <= MAX_OPERATION_ARGUMENT_KEYS, `Operation arguments may contain at most ${MAX_OPERATION_ARGUMENT_KEYS} keys`),
}).strict()

export type NativeOperationRequest = z.infer<typeof NATIVE_OPERATION_REQUEST_SCHEMA>

export const OPERATION_ENVELOPE_SCHEMA = z.object({
  apiVersion: z.literal(AGENT_API_VERSION),
  operationId: z.string().trim().min(1).max(128),
  target: DOCUMENT_TARGET_SCHEMA,
  expectedRevision: REVISION_EXPECTATION_SCHEMA,
  operations: z.array(NATIVE_OPERATION_REQUEST_SCHEMA).min(1).max(MAX_DOCUMENT_OPERATIONS),
  /** Short note shown in version history for this change, such as "Restored version 12". */
  reason: z.string().trim().min(1).max(200).optional(),
}).strict().superRefine((envelope, ctx) => {
  const issue = validateTargetRevisionPair(envelope.target, envelope.expectedRevision, { localRevision: true })
  if (issue) ctx.addIssue({ code: "custom", path: ["expectedRevision"], message: issue })
})

export type OperationEnvelope = z.infer<typeof OPERATION_ENVELOPE_SCHEMA>

export const DOCUMENT_READ_REQUEST_SCHEMA = z.object({
  target: DOCUMENT_TARGET_SCHEMA,
  expectedRevision: z.string().trim().min(1).max(1000).optional(),
  offset: z.number().int().min(0).max(1_000_000).default(0),
  limit: z.number().int().min(1).max(MAX_DOCUMENT_READ_ITEMS).default(20),
  maxBytes: z.number().int().min(1_024).max(MAX_DOCUMENT_READ_BYTES).default(250_000),
  /** "compact" returns Underleaf Markdown (with `{#id}` on every block) instead of Plate JSON. */
  format: z.enum(["json", "compact"]).default("json"),
}).strict()

export type DocumentReadRequest = z.input<typeof DOCUMENT_READ_REQUEST_SCHEMA>

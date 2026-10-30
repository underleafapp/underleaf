import { z } from "zod"
import { AGENT_API_VERSION } from "./operations"
import { DOCUMENT_TARGET_SCHEMA } from "./targets"

export const AGENT_ERROR_CODES = [
  "INVALID_INPUT",
  "TARGET_REQUIRED",
  "TARGET_NOT_FOUND",
  "WRONG_TARGET",
  "AUTH_REQUIRED",
  "FORBIDDEN",
  "CAPABILITY_UNAVAILABLE",
  "STALE_REVISION",
  "CONFLICT",
  "BUSY",
  "ASSET_MISSING",
  "QUOTA_EXCEEDED",
  "RENDER_FAILED",
  "TIMEOUT",
  "CANCELLED",
  "COMMIT_UNKNOWN",
  "VERSION_NOT_YET_VISIBLE",
  "OPERATION_ID_REUSED",
  "DOCUMENT_INVALID",
  "STORAGE_UNAVAILABLE",
  "INTERNAL",
] as const

export const AGENT_ERROR_SCHEMA = z.object({
  code: z.enum(AGENT_ERROR_CODES),
  message: z.string().min(1).max(2000),
  retryable: z.boolean().default(false),
  recoveryAction: z.string().max(1000).optional(),
  traceId: z.string().max(256).optional(),
  jobId: z.string().max(256).optional(),
  details: z.record(z.string(), z.unknown()).optional(),
}).strict()

export type AgentErrorCode = (typeof AGENT_ERROR_CODES)[number]
export type AgentError = z.infer<typeof AGENT_ERROR_SCHEMA>

export const DIAGNOSTIC_SCHEMA = z.object({
  code: z.string().min(1).max(100),
  severity: z.enum(["info", "warning", "error"]),
  message: z.string().min(1).max(2000),
  path: z.array(z.union([z.string(), z.number().int().nonnegative()])).max(100).optional(),
}).strict()

export type Diagnostic = z.infer<typeof DIAGNOSTIC_SCHEMA>

export const CHANGE_SET_SCHEMA = z.object({
  inserted: z.array(z.string().min(1).max(256)).max(10_000),
  updated: z.array(z.string().min(1).max(256)).max(10_000),
  removed: z.array(z.string().min(1).max(256)).max(10_000),
  metadata: z.array(z.enum(["title", "publishing", "variables"])).max(3).optional(),
}).strict()

export type ChangeSet = z.infer<typeof CHANGE_SET_SCHEMA>

export const OPERATION_RESULT_SCHEMA = z.discriminatedUnion("ok", [
  z.object({
    apiVersion: z.literal(AGENT_API_VERSION),
    ok: z.literal(true),
    operationId: z.string().min(1).max(128),
    target: DOCUMENT_TARGET_SCHEMA,
    applied: z.boolean(),
    persisted: z.boolean(),
    writeKnown: z.boolean(),
    revision: z.string().min(1).max(1000),
    serverVersion: z.number().int().positive().optional(),
    fileDigest: z.string().min(1).max(256).optional(),
    webUrl: z.string().url().optional(),
    changes: CHANGE_SET_SCHEMA,
    diagnostics: z.array(DIAGNOSTIC_SCHEMA).max(1000).default([]),
  }).strict(),
  z.object({
    apiVersion: z.literal(AGENT_API_VERSION),
    ok: z.literal(false),
    operationId: z.string().min(1).max(128).optional(),
    target: DOCUMENT_TARGET_SCHEMA.optional(),
    error: AGENT_ERROR_SCHEMA,
  }).strict(),
])

export type OperationResult = z.infer<typeof OPERATION_RESULT_SCHEMA>

export const BOUNDED_DOCUMENT_READ_RESULT_SCHEMA = z.object({
  apiVersion: z.literal(AGENT_API_VERSION),
  target: DOCUMENT_TARGET_SCHEMA,
  documentId: z.string().min(1).max(500),
  revision: z.string().min(1).max(1000),
  serverVersion: z.number().int().positive().optional(),
  fileDigest: z.string().min(1).max(256).optional(),
  title: z.string().max(500),
  publishing: z.record(z.string(), z.unknown()),
  variables: z.array(z.object({ key: z.string(), value: z.string() }).strict()).max(200),
  content: z.array(z.unknown()).max(100),
  /** Present for `format: "compact"` reads: the blocks as Underleaf Markdown (`content` is then empty). */
  format: z.enum(["json", "compact"]).optional(),
  markdown: z.string().optional(),
  offset: z.number().int().nonnegative(),
  returned: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  truncated: z.boolean(),
  nextOffset: z.number().int().nonnegative().optional(),
  itemTooLarge: z.boolean().optional(),
}).strict()

export type BoundedDocumentReadResult = z.infer<typeof BOUNDED_DOCUMENT_READ_RESULT_SCHEMA>

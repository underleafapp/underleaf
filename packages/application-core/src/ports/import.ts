import { z } from "zod"
import { DIAGNOSTIC_SCHEMA } from "@underleaf/contracts/agent/results"
import { DOCUMENT_TARGET_SCHEMA } from "@underleaf/contracts/agent/targets"
import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import type { Diagnostic } from "@underleaf/contracts/agent/results"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "@underleaf/document-core/schema"
import { DOCUMENT_ASSET_SCHEMA, type DocumentAsset } from "./render"
import type { NativeDocumentState } from "@underleaf/document-core/operations"
import type { OperationContext } from "./render"

export const IMPORT_REVIEW_PAGINATION_SCHEMA = z.object({
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive().max(100),
  totalItems: z.number().int().nonnegative(),
  hasMore: z.boolean(),
}).strict()

export const IMPORT_DESTINATION_SCHEMA = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cloud"), profile: z.string().trim().min(1).max(64) }).strict(),
  z.object({ kind: z.literal("local"), path: z.string().trim().min(1).max(4096).refine((path) => !path.includes("\0")) }).strict(),
])

export const IMPORT_REVISION_DIGEST_SCHEMA = z.string().regex(/^sha256:[a-f0-9]{64}$/i)
export const IMPORT_SOURCE_DIGEST_SCHEMA = z.string().regex(/^[a-f0-9]{64}$/i)
export const IMPORT_CONVERTER_VERSION = "1" as const

export const IMPORT_REVIEW_SCHEMA = z.object({
  reviewId: z.string().trim().min(1).max(256),
  createdAt: z.string().datetime(),
  converterVersion: z.string().trim().min(1).max(128),
  sourceDigest: IMPORT_SOURCE_DIGEST_SCHEMA,
  settingsDigest: IMPORT_REVISION_DIGEST_SCHEMA,
  principalId: z.string().trim().min(1).max(256).optional(),
  expiresAt: z.string().datetime(),
  target: DOCUMENT_TARGET_SCHEMA.optional(),
  destination: IMPORT_DESTINATION_SCHEMA.optional(),
  candidate: DOCUMENT_SNAPSHOT_DATA_SCHEMA,
  assets: z.array(DOCUMENT_ASSET_SCHEMA).max(10_000),
  diagnostics: z.array(DIAGNOSTIC_SCHEMA).max(1_000),
  pagination: IMPORT_REVIEW_PAGINATION_SCHEMA.optional(),
}).strict().superRefine((review, context) => {
  if (review.target !== undefined && review.destination !== undefined) {
    context.addIssue({ code: "custom", path: ["destination"], message: "An import review cannot replace a target and create a destination at the same time." })
  }
})

export type ImportReviewPagination = z.infer<typeof IMPORT_REVIEW_PAGINATION_SCHEMA>
export type ImportDestination = z.infer<typeof IMPORT_DESTINATION_SCHEMA>

export interface ImportSource {
  fileName: string
  mimeType: string
  bytes: Uint8Array
}

export interface ImportPreviewRequest {
  source: ImportSource
  target?: DocumentTarget
  destination?: ImportDestination
  options?: Readonly<Record<string, unknown>>
}

export interface ImportReview {
  reviewId: string
  createdAt: string
  converterVersion: string
  sourceDigest: string
  settingsDigest: string
  principalId?: string
  expiresAt: string
  /** If set during preview, commit must use this same explicit destination. */
  target?: DocumentTarget
  /** New document location selected before preview; commit cannot silently change it. */
  destination?: ImportDestination
  candidate: NativeDocumentState
  assets: readonly DocumentAsset[]
  diagnostics: readonly Diagnostic[]
  /** Pagination metadata for the review page currently returned by readReview. */
  pagination?: ImportReviewPagination
}

export interface ImportCommitRequest {
  reviewId: string
  sourceDigest: string
  operationId: string
  target?: DocumentTarget
  destination?: ImportDestination
  /** Required by adapters when replacing an existing document; omitted for create. */
  expectedRevision?: RevisionExpectation
  selectedItemIds?: readonly string[]
}

export interface ImportService {
  preview(request: ImportPreviewRequest, context?: OperationContext): Promise<ImportReview>
  readReview(reviewId: string, options?: { offset?: number; limit?: number }, context?: OperationContext): Promise<ImportReview>
  commit(request: ImportCommitRequest, context?: OperationContext): Promise<{ target: DocumentTarget; revision: string; serverVersion?: number; nextSteps?: readonly string[] }>
}

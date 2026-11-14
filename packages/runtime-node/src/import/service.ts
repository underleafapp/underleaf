import { randomUUID } from "node:crypto"
import { z } from "zod"
import {
  IMPORT_CONVERTER_VERSION,
  IMPORT_DESTINATION_SCHEMA,
  IMPORT_REVIEW_SCHEMA,
  type ImportCommitRequest,
  type ImportDestination,
  type ImportReview,
  type ImportService,
} from "@underleaf/application-core/import"
import type { OperationContext, DocumentAsset } from "@underleaf/application-core/render"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA, validateTargetRevisionPair } from "@underleaf/contracts/agent/targets"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { digest } from "@underleaf/document-core/digest"
import { validateNativeDocumentState } from "@underleaf/document-core/operations"
import { checkAbort, RuntimeError } from "../errors"
import { fileDigest } from "../files/io"
import { buildImportCandidate } from "./candidate"
import { validateImportSource } from "./source"
import type { ImportWorkerResult } from "./worker-protocol"
import { runImportWorker } from "./worker-client"

const pdfOptionsSchema = z.object({ localOcr: z.boolean().default(true) }).strict()
const noOptionsSchema = z.object({}).strict()
const DEFAULT_REVIEW_TTL_MS = 24 * 60 * 60 * 1000
const MIN_REVIEW_TTL_MS = 60 * 1000
const MAX_REVIEW_TTL_MS = 7 * 24 * 60 * 60 * 1000
const DEFAULT_PAGE_SIZE = 100
const MAX_PAGE_SIZE = 100

export interface ImportReviewStore {
  put(review: ImportReview): Promise<void>
  get(reviewId: string): Promise<ImportReview | null>
  delete(reviewId: string): Promise<void>
}

export type ImportCommitResult = {
  target: DocumentTarget
  revision: string
  serverVersion?: number
  nextSteps?: readonly string[]
}

/** What to do with a freshly imported document: choose a page template, then check it against a format spec. */
export const IMPORT_NEXT_STEPS: readonly string[] = [
  "Pick a page template: 'underleaf presets apply --preset article|conference|thesis' (MCP: updatePublishing in underleaf_apply). An imported document keeps the default page settings.",
  "Then run 'underleaf check --target <target> --against generic-article' (or generic-conference-two-column, generic-thesis, or your own spec file; MCP underleaf_read document_check_against) and fix what it reports. It renders once to measure pages and overflow; add --no-render to skip that.",
  "Read the import diagnostics: equations that could not be converted, external images and unsupported Word content are listed there.",
]

export type NodeImportCommit = (
  review: ImportReview,
  request: ImportCommitRequest,
  context?: OperationContext,
) => Promise<ImportCommitResult>

export interface NodeImportServiceOptions {
  reviews: ImportReviewStore
  commit: NodeImportCommit
  /** Resolve the authenticated or local owner scope persisted with each review. */
  principalId?: (
    scope: { target?: DocumentTarget; destination?: ImportDestination },
    context?: OperationContext,
  ) => string | undefined | Promise<string | undefined>
  reviewTtlMs?: number
  workerTimeoutMs?: number
  now?: () => number
}

export interface NodeImportService extends ImportService {
  close(): Promise<void>
}

function parseTarget(value: unknown): DocumentTarget | undefined {
  if (value === undefined) return undefined
  const result = DOCUMENT_TARGET_SCHEMA.safeParse(value)
  if (!result.success) throw new RuntimeError("INVALID_INPUT", `Invalid import target: ${result.error.issues[0]?.message ?? "unknown target error"}`)
  return result.data
}

function parseDestination(value: unknown): ImportDestination | undefined {
  if (value === undefined) return undefined
  const result = IMPORT_DESTINATION_SCHEMA.safeParse(value)
  if (!result.success) throw new RuntimeError("INVALID_INPUT", `Invalid import destination: ${result.error.issues[0]?.message ?? "unknown destination error"}`)
  return result.data
}

async function resolvePrincipalId(
  options: NodeImportServiceOptions,
  scope: { target?: DocumentTarget; destination?: ImportDestination },
  context?: OperationContext,
): Promise<string | undefined> {
  const cloudScoped = scope.target?.kind === "cloud" || scope.destination?.kind === "cloud"
  if (!options.principalId) {
    if (cloudScoped) throw new RuntimeError("FORBIDDEN", "Cloud import reviews require an authenticated principal binding.")
    return undefined
  }
  const principalId = await options.principalId(scope, context)
  if (principalId !== undefined && (principalId.trim().length === 0 || principalId.length > 256)) {
    throw new RuntimeError("FORBIDDEN", "The import review owner could not be resolved safely.")
  }
  if (cloudScoped && !principalId) throw new RuntimeError("FORBIDDEN", "Sign in to the selected cloud profile before importing.")
  return principalId
}

function reviewScope(review: ImportReview): { target?: DocumentTarget; destination?: ImportDestination } {
  return {
    ...(review.target ? { target: review.target } : {}),
    ...(review.destination ? { destination: review.destination } : {}),
  }
}

function sameTarget(left: DocumentTarget, right: DocumentTarget): boolean {
  if (left.kind !== right.kind) return false
  switch (left.kind) {
    case "cloud": return right.kind === "cloud" && left.profile === right.profile && left.documentId === right.documentId
    case "local": return right.kind === "local" && left.path === right.path
  }
}

function sameDestination(left: ImportDestination, right: ImportDestination): boolean {
  return left.kind === "cloud"
    ? right.kind === "cloud" && left.profile === right.profile
    : right.kind === "local" && left.path === right.path
}

function parseOptions(format: ReturnType<typeof validateImportSource>["format"], value: Readonly<Record<string, unknown>> | undefined): { localOcr: boolean } {
  const schema = format === "pdf" ? pdfOptionsSchema : noOptionsSchema
  const parsed = schema.safeParse(value ?? {})
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const field = issue?.path.map(String).join(".")
    throw new RuntimeError("INVALID_INPUT", `Invalid ${format} import option${field ? ` “${field}”` : ""}: ${issue?.message ?? "unknown option"}.`)
  }
  return { localOcr: format === "pdf" ? parsed.data.localOcr : false }
}

function assertReview(review: ImportReview, now: number): ImportReview {
  const parsed = IMPORT_REVIEW_SCHEMA.safeParse(review)
  if (!parsed.success) {
    throw new RuntimeError("STORAGE_UNAVAILABLE", "The saved import review is damaged. Preview the source file again.")
  }
  if (Date.parse(parsed.data.expiresAt) <= now) {
    throw new RuntimeError("TARGET_NOT_FOUND", "This import review has expired. Preview the source file again.")
  }
  const state = validateNativeDocumentState(parsed.data.candidate)
  if (!state.success) throw new RuntimeError("STORAGE_UNAVAILABLE", "The saved import candidate is invalid. Preview the source file again.")
  const nodes = imageNodes(state.state.content)
  const seenAssets = new Set<string>()
  for (const asset of parsed.data.assets) {
    if (!nodes.has(asset.nodeId) || seenAssets.has(asset.nodeId) || seenAssets.has(`asset:${asset.assetId}`)) {
      throw new RuntimeError("STORAGE_UNAVAILABLE", "The import review contains an invalid asset manifest. Preview the source file again.")
    }
    seenAssets.add(asset.nodeId)
    seenAssets.add(`asset:${asset.assetId}`)
    if (fileDigest(asset.bytes) !== asset.sha256) {
      throw new RuntimeError("STORAGE_UNAVAILABLE", "An import review asset failed its integrity check. Preview the source file again.")
    }
  }
  return { ...parsed.data, candidate: state.state }
}

function imageNodes(content: readonly unknown[]): Map<string, Record<string, unknown>> {
  const nodes = new Map<string, Record<string, unknown>>()
  const pending = [...content]
  while (pending.length > 0) {
    const value = pending.pop()
    if (!value || typeof value !== "object" || Array.isArray(value)) continue
    const node = value as Record<string, unknown>
    if (node.type === "img" && typeof node.id === "string") nodes.set(node.id, node)
    if (Array.isArray(node.children)) pending.push(...node.children)
  }
  return nodes
}

function pageReview(review: ImportReview, offset: number, limit: number): ImportReview {
  const totalItems = review.candidate.content.length
  const content = review.candidate.content.slice(offset, offset + limit)
  const pageNodes = imageNodes(content)
  const assets = review.assets.filter((asset) => pageNodes.has(asset.nodeId))
  return {
    ...review,
    candidate: { ...review.candidate, content },
    assets,
    pagination: { offset, limit, totalItems, hasMore: offset + content.length < totalItems },
  }
}

function pageArguments(options?: { offset?: number; limit?: number }): { offset: number; limit: number } {
  const offset = options?.offset ?? 0
  const limit = options?.limit ?? DEFAULT_PAGE_SIZE
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new RuntimeError("INVALID_INPUT", `Import review pages require an offset ≥ 0 and a limit from 1 to ${MAX_PAGE_SIZE}.`)
  }
  return { offset, limit }
}

function selectedContent(review: ImportReview, selectedItemIds: readonly string[] | undefined): ImportReview {
  if (selectedItemIds === undefined) return review
  if (selectedItemIds.length === 0 || selectedItemIds.length > 10_000 || new Set(selectedItemIds).size !== selectedItemIds.length) {
    throw new RuntimeError("INVALID_INPUT", "Selected import item IDs must be non-empty, unique, and within the document item limit.")
  }
  const byId = new Map(review.candidate.content.map((node) => [node.id, node]))
  const content = selectedItemIds.map((id) => {
    const node = byId.get(id)
    if (!node) throw new RuntimeError("INVALID_INPUT", `Import item ${id} is not part of this review.`)
    return node
  })
  const imageIds = imageNodes(content)
  const assets = review.assets.filter((asset) => imageIds.has(asset.nodeId))
  return { ...review, candidate: { ...review.candidate, content }, assets }
}

function validateRevision(target: DocumentTarget, value: unknown): ImportCommitRequest["expectedRevision"] {
  const parsed = REVISION_EXPECTATION_SCHEMA.safeParse(value)
  if (!parsed.success) throw new RuntimeError("INVALID_INPUT", "The replacement revision expectation is invalid.")
  const error = validateTargetRevisionPair(target, parsed.data)
  if (error) throw new RuntimeError("INVALID_INPUT", error)
  return parsed.data
}

/** Runtime-neutral import review orchestration over isolated, byte-only parsers. */
export function createNodeImportService(options: NodeImportServiceOptions): NodeImportService {
  const ttl = options.reviewTtlMs ?? DEFAULT_REVIEW_TTL_MS
  const workerTimeoutMs = options.workerTimeoutMs ?? 5 * 60_000
  if (!Number.isInteger(ttl) || ttl < MIN_REVIEW_TTL_MS || ttl > MAX_REVIEW_TTL_MS) {
    throw new RuntimeError("INVALID_INPUT", "Import review lifetime must be between 1 minute and 7 days.")
  }
  const now = options.now ?? Date.now

  return {
    async preview(request, context) {
      checkAbort(context?.signal)
      const source = validateImportSource(request.source)
      const target = parseTarget(request.target)
      const destination = parseDestination(request.destination)
      if (target && destination) throw new RuntimeError("INVALID_INPUT", "An import preview must target an existing document or a new destination, not both.")
      const importOptions = parseOptions(source.format, request.options)
      const sourceDigest = fileDigest(source.bytes)
      const settingsDigest = `sha256:${await digest({
        converterVersion: IMPORT_CONVERTER_VERSION,
        format: source.format,
        options: importOptions,
        target,
        destination,
      })}`
      const createdAtMs = now()
      if (!Number.isFinite(createdAtMs)) throw new RuntimeError("INTERNAL", "The import review clock returned an invalid timestamp.")
      const principalId = await resolvePrincipalId(options, { ...(target ? { target } : {}), ...(destination ? { destination } : {}) }, context)
      let workerResult: ImportWorkerResult | undefined

      if (["pdf", "docx", "html", "image"].includes(source.format)) {
        const workerName = source.format === "pdf" ? "pdf-worker"
          : source.format === "docx" ? "docx-worker"
            : source.format === "html" ? "html-worker" : "image-worker"
        workerResult = await runImportWorker(
          workerName,
          { bytes: source.bytes, fileName: source.fileName, mimeType: source.mimeType, localOcr: importOptions.localOcr },
          context,
          workerTimeoutMs,
        )
      }
      checkAbort(context?.signal)
      const built = buildImportCandidate(source.format, source.fileName, source.bytes, workerResult)
      const review: ImportReview = {
        reviewId: randomUUID(),
        sourceDigest,
        createdAt: new Date(createdAtMs).toISOString(),
        expiresAt: new Date(createdAtMs + ttl).toISOString(),
        converterVersion: IMPORT_CONVERTER_VERSION,
        settingsDigest,
        ...(principalId ? { principalId } : {}),
        ...(target ? { target } : {}),
        ...(destination ? { destination } : {}),
        candidate: built.candidate,
        assets: built.assets,
        diagnostics: built.diagnostics,
      }
      const valid = IMPORT_REVIEW_SCHEMA.safeParse(review)
      if (!valid.success) {
        throw new RuntimeError("DOCUMENT_INVALID", `The import review failed validation: ${valid.error.issues[0]?.message ?? "unknown schema error"}`)
      }
      try {
        await options.reviews.put(review)
      } catch (error) {
        if (error instanceof RuntimeError) throw error
        throw new RuntimeError("STORAGE_UNAVAILABLE", "The import review could not be saved.", { cause: error })
      }
      context?.onProgress?.({ completed: 1, total: 1, message: "Import review is ready" })
      return pageReview(review, 0, DEFAULT_PAGE_SIZE)
    },

    async readReview(reviewId, pageOptions, context) {
      checkAbort(context?.signal)
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(reviewId)) throw new RuntimeError("INVALID_INPUT", "The import review handle is invalid.")
      const { offset, limit } = pageArguments(pageOptions)
      let saved: ImportReview | null
      try {
        saved = await options.reviews.get(reviewId)
      } catch (error) {
        if (error instanceof RuntimeError) throw error
        throw new RuntimeError("STORAGE_UNAVAILABLE", "The import review could not be read.", { cause: error })
      }
      if (!saved) throw new RuntimeError("TARGET_NOT_FOUND", "The import review was not found or has expired.")
      const review = assertReview(saved, now())
      const principalId = await resolvePrincipalId(options, reviewScope(review), context)
      if (principalId !== review.principalId) throw new RuntimeError("FORBIDDEN", "This import review belongs to a different account or local workspace.")
      return pageReview(review, offset, limit)
    },

    async commit(request, context) {
      checkAbort(context?.signal)
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(request.reviewId)) throw new RuntimeError("INVALID_INPUT", "The import review handle is invalid.")
      if (!/^[a-f0-9]{64}$/i.test(request.sourceDigest)) throw new RuntimeError("INVALID_INPUT", "The source digest is invalid.")
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(request.operationId)) throw new RuntimeError("INVALID_INPUT", "The import operation ID is invalid.")
      const requestTarget = parseTarget(request.target)
      const requestDestination = parseDestination(request.destination)
      if (requestTarget && requestDestination) throw new RuntimeError("INVALID_INPUT", "An import commit cannot replace a target and create a destination at the same time.")

      let saved: ImportReview | null
      try {
        saved = await options.reviews.get(request.reviewId)
      } catch (error) {
        if (error instanceof RuntimeError) throw error
        throw new RuntimeError("STORAGE_UNAVAILABLE", "The import review could not be read.", { cause: error })
      }
      if (!saved) throw new RuntimeError("TARGET_NOT_FOUND", "The import review was not found or has expired.")
      const review = assertReview(saved, now())
      if (request.sourceDigest.toLowerCase() !== review.sourceDigest.toLowerCase()) {
        throw new RuntimeError("STALE_REVISION", "The source file changed after this review was created. Preview it again before committing.")
      }

      if (review.target && requestDestination) throw new RuntimeError("INVALID_INPUT", "This review is bound to an existing document target.")
      if (review.destination && requestTarget) throw new RuntimeError("INVALID_INPUT", "This review is bound to a new document destination.")
      if (review.target && requestTarget && !sameTarget(review.target, requestTarget)) {
        throw new RuntimeError("WRONG_TARGET", "The commit target does not match the target selected for preview.")
      }
      if (review.destination && requestDestination && !sameDestination(review.destination, requestDestination)) {
        throw new RuntimeError("WRONG_TARGET", "The commit destination does not match the destination selected for preview.")
      }

      const target = requestTarget ?? review.target
      const destination = requestDestination ?? review.destination
      if (!target && !destination) throw new RuntimeError("TARGET_REQUIRED", "Choose an existing document target or a new destination before committing this import.")
      const principalId = await resolvePrincipalId(options, { ...(target ? { target } : {}), ...(destination ? { destination } : {}) }, context)
      if (principalId !== review.principalId) throw new RuntimeError("FORBIDDEN", "This import review belongs to a different account or local workspace.")
      if (target && !request.expectedRevision) {
        throw new RuntimeError("INVALID_INPUT", "Replacing an existing document requires the revision observed during review.")
      }
      if (destination && request.expectedRevision) {
        throw new RuntimeError("INVALID_INPUT", "A new document destination cannot include a replacement revision.")
      }

      const finalRequest: ImportCommitRequest = {
        ...request,
        ...(target ? { target, expectedRevision: validateRevision(target, request.expectedRevision) } : { destination }),
      }
      const fullReview = selectedContent(review, request.selectedItemIds)
      const integrity = IMPORT_REVIEW_SCHEMA.safeParse(fullReview)
      if (!integrity.success) throw new RuntimeError("DOCUMENT_INVALID", "The selected import content failed validation.")
      try {
        const committed = await options.commit({ ...integrity.data, candidate: fullReview.candidate, assets: fullReview.assets }, finalRequest, context)
        return { ...committed, nextSteps: IMPORT_NEXT_STEPS }
      } catch (error) {
        if (error instanceof RuntimeError) throw error
        throw new RuntimeError("INTERNAL", "The import could not be committed.", { cause: error })
      }
    },

    async close() {
      // Parsers are per-operation workers; no process-wide resource remains open.
    },
  }
}

export { type DocumentAsset }

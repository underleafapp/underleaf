import { z } from "zod"

import { ApiError, apiRequest, type ApiRequestOptions } from "./api-client"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA, UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@/contracts/document/schema"

const DRAFT_BODY_SCHEMA = z.record(z.string(), z.unknown())
const DRAFT_LIST_SCHEMA = z.object({ drafts: z.array(z.unknown()).default([]), nextCursor: z.string().nullable().optional() }).passthrough()
const SNAPSHOT_LIST_SCHEMA = z.object({ snapshots: z.array(z.unknown()).default([]) }).passthrough()
const SAVE_RECEIPT_SCHEMA = z.object({ version: z.number().int().nonnegative() }).passthrough()

export interface DraftApiRequestOptions {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

export interface DraftSaveApiOptions extends DraftApiRequestOptions {
  keepalive?: boolean
}

export interface DraftApiClient {
  load(id: string, options?: DraftApiRequestOptions): Promise<Record<string, unknown>>
  save(id: string, payload: Record<string, unknown>, options?: DraftSaveApiOptions): Promise<{ version: number }>
  list(options?: DraftApiRequestOptions & { includeTrashed?: boolean; trashedOnly?: boolean }): Promise<{ drafts: unknown[] }>
  updateMetadata(payload: { ids: string[]; starred?: boolean; trashed?: boolean }, options?: DraftApiRequestOptions): Promise<void>
  deleteMany(ids: string[], options?: DraftApiRequestOptions): Promise<void>
  loadSnapshots(draftId: string, options?: DraftApiRequestOptions): Promise<{ snapshots: unknown[] }>
  saveSnapshot(draftId: string, snapshot: Record<string, unknown>, options?: DraftApiRequestOptions): Promise<void>
}

type RequestOptions = Pick<ApiRequestOptions, "signal" | "fetchImpl" | "keepalive" | "timeoutMs">

function jsonHeaders(): HeadersInit {
  return { "Content-Type": "application/json" }
}

function malformedResponse(message: string, details?: unknown): ApiError {
  return new ApiError(message, 502, { code: "MALFORMED_RESPONSE", details })
}

function parseRecord(value: unknown, label: string): Record<string, unknown> {
  const parsed = DRAFT_BODY_SCHEMA.safeParse(value)
  if (!parsed.success) throw malformedResponse(`Malformed ${label} response`, parsed.error.issues)
  return parsed.data
}

function parseList(value: unknown, schema: typeof DRAFT_LIST_SCHEMA | typeof SNAPSHOT_LIST_SCHEMA, label: string): { drafts?: unknown[]; snapshots?: unknown[] } {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw malformedResponse(`Malformed ${label} response`, parsed.error.issues)
  return parsed.data
}

function parseSaveReceipt(value: unknown): { version: number } {
  const parsed = SAVE_RECEIPT_SCHEMA.safeParse(value)
  if (!parsed.success) throw malformedResponse("Malformed draft save response", parsed.error.issues)
  return parsed.data
}

function validateDocumentPayload(payload: Record<string, unknown>): void {
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(payload)
  if (!parsed.success) throw new ApiError("Invalid V2 document payload", 400, { code: "INVALID_DOCUMENT", details: parsed.error.issues })
}

function validateSnapshotPayload(snapshot: Record<string, unknown>): void {
  const data = snapshot.data
  const parsed = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(data)
  if (!parsed.success) throw new ApiError("Invalid document snapshot payload", 400, { code: "INVALID_SNAPSHOT", details: parsed.error.issues })
}

function abortError(): DOMException {
  return new DOMException("Draft request aborted", "AbortError")
}

export function waitForDraftRetry(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onAbort = () => {
      if (timer !== undefined) clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      reject(abortError())
    }
    timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, delayMs)
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

async function withSaveRetry<T>(request: () => Promise<T>, keepalive: boolean, signal?: AbortSignal): Promise<T> {
  let lastError: unknown
  const attempts = keepalive ? 1 : 3
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await request()
    } catch (error) {
      lastError = error
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error
      if (error instanceof ApiError && error.code === "MALFORMED_RESPONSE") throw error
      if (error instanceof ApiError && !error.retryable) throw error
      if (attempt + 1 < attempts) await waitForDraftRetry(200 * (attempt + 1), signal)
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Draft save failed")
}

export function createDraftApiClient(request: typeof apiRequest = apiRequest): DraftApiClient {
  return {
    async load(id, options = {}) {
      const body = await request<unknown>(`/api/drafts/${encodeURIComponent(id)}`, {
        headers: jsonHeaders(),
        signal: options.signal,
        fetchImpl: options.fetchImpl,
        timeoutMs: 10_000,
      })
      return parseRecord(body, "draft")
    },

    async save(id, payload, options = {}) {
      validateDocumentPayload(payload)
      const body = JSON.stringify(payload)
      return withSaveRetry(async () => {
        const result = await request<unknown>(`/api/drafts/${encodeURIComponent(id)}`, {
          method: "PUT",
          headers: jsonHeaders(),
          body,
          signal: options.signal,
          keepalive: options.keepalive,
          fetchImpl: options.fetchImpl,
          timeoutMs: 10_000,
        } satisfies RequestOptions & RequestInit)
        return parseSaveReceipt(result)
      }, options.keepalive === true, options.signal)
    },

    async list(options = {}) {
      const params = new URLSearchParams()
      if (options.includeTrashed) params.set("includeTrash", "true")
      if (options.trashedOnly) params.set("trash", "only")
      const drafts: unknown[] = []
      const cursors = new Set<string>()
      for (;;) {
        const path = params.size > 0 ? `/api/drafts?${params.toString()}` : "/api/drafts"
        const body = await request<unknown>(path, { headers: jsonHeaders(), signal: options.signal,
          fetchImpl: options.fetchImpl, timeoutMs: 10_000 })
        const parsed = DRAFT_LIST_SCHEMA.safeParse(body)
        if (!parsed.success) throw malformedResponse("Malformed draft list response", parsed.error.issues)
        drafts.push(...parsed.data.drafts)
        if (!parsed.data.nextCursor) break
        if (cursors.has(parsed.data.nextCursor)) throw malformedResponse("Repeated draft pagination cursor")
        cursors.add(parsed.data.nextCursor)
        params.set("cursor", parsed.data.nextCursor)
      }
      return { drafts }
    },

    async updateMetadata(payload, options = {}) {
      await request<unknown>("/api/drafts/metadata", {
        method: "PATCH",
        headers: jsonHeaders(),
        body: JSON.stringify(payload),
        signal: options.signal,
        fetchImpl: options.fetchImpl,
      })
    },

    async deleteMany(ids, options = {}) {
      await request<unknown>("/api/drafts", {
        method: "DELETE",
        headers: jsonHeaders(),
        body: JSON.stringify({ ids }),
        signal: options.signal,
        fetchImpl: options.fetchImpl,
      })
    },

    async loadSnapshots(draftId, options = {}) {
      const body = await request<unknown>(`/api/drafts/${encodeURIComponent(draftId)}/snapshots`, {
        headers: jsonHeaders(),
        signal: options.signal,
        fetchImpl: options.fetchImpl,
      })
      return parseList(body, SNAPSHOT_LIST_SCHEMA, "snapshot list") as { snapshots: unknown[] }
    },

    async saveSnapshot(draftId, snapshot, options = {}) {
      validateSnapshotPayload(snapshot)
      await withSaveRetry(() => request<unknown>(`/api/drafts/${encodeURIComponent(draftId)}/snapshots`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify(snapshot),
        skipBody: true,
        timeoutMs: 10_000,
        signal: options.signal,
        fetchImpl: options.fetchImpl,
      }), false, options.signal)
    },
  }
}

export const draftApiClient = createDraftApiClient()

export type DraftDocumentPayload = UnderleafDocument

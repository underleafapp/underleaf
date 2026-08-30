import { getApiUrl } from "@/lib/api-url"
import { useAuthStore } from "@/lib/auth-store"
import { logger } from "@/lib/client-logger"
import {
  DOCUMENT_SNAPSHOT_DATA_SCHEMA,
  UNDERLEAF_DOCUMENT_SCHEMA,
  type UnderleafDocument,
} from "./schema"
import { markPerformance, measurePerformance } from "@/lib/performance"

export class DocumentStorageError extends Error {
  public readonly status?: number

  constructor(message: string, public readonly cause?: unknown) {
    super(message)
    this.name = "DocumentStorageError"
    this.status = cause instanceof Response ? cause.status : undefined
  }
}

type DocumentSnapshotType = "manual_save" | "auto_save"

function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-user-id": useAuthStore.getState().effectiveUserId,
  }
}

export type LoadDocumentV2Result =
  | { ok: true; document: UnderleafDocument; cloudVersion: number }
  | { ok: false; reason: "not-found" | "legacy-format" | "invalid" }
  | { ok: false; reason: "network"; message: string }

export interface LoadDocumentV2Options {
  signal?: AbortSignal
}

export interface SaveDocumentV2Options {
  /** Last known server-side draft version; a mismatch surfaces a 409 conflict. */
  clientVersion?: number
  /** Keep-alive fetch for page-hide saves; only works on small bodies. */
  keepalive?: boolean
}

export type DocumentNodePatch =
  | { id: string; node: unknown }
  | { id: string; delete: true }

export interface PatchDocumentRequest {
  baseVersion: number
  changedNodes?: DocumentNodePatch[]
  order?: string[]
  metadata?: {
    title?: string
    folderId?: string | null
    publishing?: UnderleafDocument["publishing"]
    variables?: UnderleafDocument["variables"]
  }
  updatedAt: string
}

const MAX_DOCUMENT_BODY_BYTES = 60_000

export async function saveDocumentV2(
  document: UnderleafDocument,
  options: SaveDocumentV2Options = {},
): Promise<{ version: number }> {
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document)
  if (!parsed.success) {
    throw new DocumentStorageError("Cannot save an invalid V2 document")
  }

  const body = JSON.stringify({ ...parsed.data, clientVersion: options.clientVersion })
  markPerformance("underleaf.save-start", { payloadBytes: new TextEncoder().encode(body).byteLength })
  const saveStarted = typeof performance !== "undefined" ? performance.now() : 0

  const res = await fetch(getApiUrl(`/api/drafts/${document.id}`), {
    method: "PUT",
    headers: apiHeaders(),
    credentials: "same-origin",
    body,
    ...(options.keepalive && new Blob([body]).size <= MAX_DOCUMENT_BODY_BYTES
      ? { keepalive: true }
      : {}),
  })

  if (!res.ok) {
    if (res.status === 409) {
      throw new DocumentStorageError(
        "This document was modified by someone else. Choose how to recover your local changes.",
        res,
      )
    }
    const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
    throw new DocumentStorageError((errorBody.error as string) || `Failed to save document (${res.status})`, res)
  }

  const data = await res.json().catch(() => ({})) as { version?: number }
  const durationMs = saveStarted > 0 ? Math.round(performance.now() - saveStarted) : null
  markPerformance("underleaf.save-complete", { durationMs })
  measurePerformance("underleaf.save-duration", "underleaf.save-start", "underleaf.save-complete")
  return { version: data.version ?? 1 }
}

export async function patchDocumentV2(
  id: string,
  patch: PatchDocumentRequest,
  options: { keepalive?: boolean } = {},
): Promise<{ version: number }> {
  if (!id || !Number.isInteger(patch.baseVersion) || patch.baseVersion < 1) {
    throw new DocumentStorageError("Cannot save an invalid document patch")
  }
  const body = JSON.stringify(patch)
  const bytes = new TextEncoder().encode(body).byteLength
  markPerformance("underleaf.save-patch-start", { payloadBytes: bytes })
  const started = typeof performance !== "undefined" ? performance.now() : 0
  const res = await fetch(getApiUrl(`/api/drafts/${id}`), {
    method: "PATCH",
    headers: apiHeaders(),
    credentials: "same-origin",
    body,
    ...(options.keepalive && bytes <= MAX_DOCUMENT_BODY_BYTES ? { keepalive: true } : {}),
  })
  if (!res.ok) {
    if (res.status === 409) {
      throw new DocumentStorageError(
        "This document was modified by someone else. Choose how to recover your local changes.",
        res,
      )
    }
    const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
    throw new DocumentStorageError((errorBody.error as string) || `Failed to patch document (${res.status})`, res)
  }
  const data = await res.json().catch(() => ({})) as { version?: number }
  markPerformance("underleaf.save-patch-complete", {
    durationMs: started > 0 ? Math.round(performance.now() - started) : null,
  })
  return { version: data.version ?? patch.baseVersion + 1 }
}

export async function loadDocumentV2(
  id: string,
  options: LoadDocumentV2Options = {},
): Promise<LoadDocumentV2Result> {
  let lastError: unknown

  // Mirrors loadDraft: right after a save, a stale replica read can surface as
  // a lost document. Retry with a short backoff before giving up.
  for (let attempt = 0; attempt < 5; attempt++) {
    if (options.signal?.aborted) throw new DOMException("Document load aborted", "AbortError")
    if (attempt > 0) await new Promise((r, reject) => {
      const timer = setTimeout(r, 500 * attempt)
      options.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Document load aborted", "AbortError")) }, { once: true })
    })
    try {
      const res = await fetch(getApiUrl(`/api/drafts/${id}`), {
        headers: apiHeaders(),
        credentials: "same-origin",
        signal: options.signal,
      })

      if (res.status === 404) return { ok: false, reason: "not-found" }
      if (!res.ok) {
        const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
        if (res.status === 415 || errorBody.code === "UNSUPPORTED_LEGACY_FORMAT") return { ok: false, reason: "legacy-format" }
        lastError = new DocumentStorageError((errorBody.error as string) || `Failed to load document (${res.status})`, res)
        continue
      }

      const body = await res.json() as Record<string, unknown>

      if (body.version !== 2) return { ok: false, reason: "legacy-format" }
      if (!Array.isArray(body.content)) {
        return { ok: false, reason: "invalid" }
      }

      const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(body)
      if (!parsed.success) {
        logger.warn(`[document/storage] invalid V2 document payload for ${id}`, {
          issues: parsed.error.issues.slice(0, 5),
        })
        return { ok: false, reason: "invalid" }
      }

      return {
        ok: true,
        document: parsed.data,
        cloudVersion: typeof body._version === "number" ? body._version : 1,
      }
    } catch (err) {
      lastError = err
    }
  }

  return {
    ok: false,
    reason: "network",
    message: lastError instanceof Error ? lastError.message : "Failed to load document",
  }
}

export interface DocumentSnapshotData {
  content: UnderleafDocument["content"]
  title: string
  publishing: UnderleafDocument["publishing"]
  variables: UnderleafDocument["variables"]
}

export interface DocumentVersionSnapshot {
  id: string
  draftId: string
  timestamp: number
  title: string
  nodeCount: number
  type: DocumentSnapshotType
  parentSnapshotId?: string
  label?: string
  data: DocumentSnapshotData
}

const snapshotThrottle = new Map<string, number>()

async function saveVersionSnapshotV2(
  draftId: string,
  data: DocumentSnapshotData,
  options: { type?: DocumentSnapshotType; label?: string } = {},
): Promise<string> {
  const parsedData = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(data)
  if (!parsedData.success) {
    logger.warn(`[document/storage] refusing invalid V2 snapshot for ${draftId}`)
    return ""
  }

  const now = Date.now()
  const lastCall = snapshotThrottle.get(draftId)
  if (lastCall && now - lastCall < 2000) return ""
  snapshotThrottle.set(draftId, now)

  const snapshot: DocumentVersionSnapshot = {
    id: crypto.randomUUID(),
    draftId,
    timestamp: now,
    title: data.title,
    nodeCount: data.content.length,
    type: options.type ?? "auto_save",
    label: options.label,
    data: parsedData.data,
  }

  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots`), {
      method: "POST",
      headers: apiHeaders(),
      credentials: "same-origin",
      body: JSON.stringify(snapshot),
    })
    return res.ok ? snapshot.id : ""
  } catch (err) {
    logger.warn(`[document/storage] version snapshot failed: ${err instanceof Error ? err.message : String(err)}`)
    return ""
  }
}

export async function saveDocumentSnapshot(
  draftId: string,
  data: DocumentSnapshotData,
  options: { type?: DocumentSnapshotType; label?: string } = {},
): Promise<string> {
  return saveVersionSnapshotV2(draftId, data, options)
}

export async function loadDocumentSnapshots(draftId: string): Promise<DocumentVersionSnapshot[]> {
  try {
    const res = await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots`), {
      headers: apiHeaders(),
      credentials: "same-origin",
    })
    if (!res.ok) return []
    const data = await res.json() as { snapshots: Array<Record<string, unknown>> }
    return (data.snapshots ?? [])
      .filter((v) => {
        if (typeof v !== "object" || v === null) return false
        const candidate = v as Record<string, unknown>
        return candidate.draftId === draftId
          && typeof candidate.id === "string"
          && typeof candidate.timestamp === "number"
          && DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(candidate.data).success
      })
      .map((v) => v as unknown as DocumentVersionSnapshot)
      .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
  } catch {
    return []
  }
}

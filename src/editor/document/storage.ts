import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"
import { invoke } from "@/lib/desktop-bridge"
import { logger } from "@/lib/client-logger"
import {
  DOCUMENT_SNAPSHOT_DATA_SCHEMA,
  UNDERLEAF_DOCUMENT_SCHEMA,
  type UnderleafDocument,
} from "./schema"
import { markPerformance, measurePerformance } from "@/lib/performance"

export class DocumentStorageError extends Error {
  public readonly status?: number
  public readonly code?: string

  constructor(message: string, public readonly cause?: unknown, code?: string) {
    super(message)
    this.name = "DocumentStorageError"
    this.status = cause instanceof Response ? cause.status : undefined
    this.code = code
  }
}

type DocumentSnapshotType = "manual_save" | "auto_save"

function apiHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
  }
}

/** Mutation ids make a bounded retry safe after a transient network failure or
 * an ambiguous 5xx response. The server will replay the original version when
 * it already committed the request. */
async function fetchDocumentSave(url: string, init: RequestInit): Promise<Response> {
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, init)
      if (response.status < 500 || attempt === 2) return response
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)))
    } catch (error) {
      lastError = error
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)))
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Document save failed")
}

export type LoadDocumentV2Result =
  | { ok: true; document: UnderleafDocument; cloudVersion: number; filePath?: string }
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
  /** A stable operation id makes network retries safe and replayable. */
  mutationId?: string
}

export type DocumentNodePatch =
  | { id: string; node: unknown }
  | { id: string; delete: true }

export interface PatchDocumentRequest {
  baseVersion: number
  mutationId: string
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

/** Native desktop document identifiers are absolute paths ending in .underleaf. */
export function isLocalDocumentPath(id: string | null | undefined): id is string {
  return isDesktop() && typeof id === "string" && id.toLowerCase().endsWith(".underleaf")
}

function localDocumentName(title: string): string {
  const base = title
    .replace(/\.underleaf$/i, "")
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/g, "")
    .slice(0, 120)
  return `${base || "Untitled"}.underleaf`
}

function localPathInDirectory(directory: string, title: string): string {
  return `${directory.replace(/[\\/]+$/, "")}/${localDocumentName(title)}`
}

function parseLocalDocument(raw: string, id: string): LoadDocumentV2Result {
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return { ok: false, reason: "invalid" }
  }

  if (!body || typeof body !== "object" || (body as Record<string, unknown>).version !== 2) {
    return { ok: false, reason: "legacy-format" }
  }

  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(body)
  if (!parsed.success) {
    logger.warn(`[document/storage] invalid local V2 document payload for ${id}`, {
      issues: parsed.error.issues.slice(0, 5),
    })
    return { ok: false, reason: "invalid" }
  }

  return { ok: true, document: parsed.data, cloudVersion: 1, filePath: id }
}

export async function loadLocalDocumentV2(
  filePath: string,
  options: LoadDocumentV2Options = {},
): Promise<LoadDocumentV2Result> {
  if (options.signal?.aborted) throw new DOMException("Document load aborted", "AbortError")
  try {
    const raw = await invoke<string>("read_underleaf_file", { path: filePath })
    if (options.signal?.aborted) throw new DOMException("Document load aborted", "AbortError")
    return parseLocalDocument(raw, filePath)
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err
    const message = err instanceof Error ? err.message : String(err)
    if (/ENOENT|not found|no such file/i.test(message)) return { ok: false, reason: "not-found" }
    return { ok: false, reason: "network", message }
  }
}

export async function saveLocalDocumentV2(
  document: UnderleafDocument,
  options: { filePath?: string } = {},
): Promise<{ version: number; filePath: string }> {
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document)
  if (!parsed.success) {
    throw new DocumentStorageError("Cannot save an invalid V2 document")
  }

  let filePath = options.filePath ?? (isLocalDocumentPath(document.id) ? document.id : undefined)
  if (!filePath) {
    const directory = await invoke<string>("get_documents_dir")
    if (typeof directory !== "string" || directory.trim() === "") {
      throw new DocumentStorageError("Could not determine the desktop documents directory")
    }
    filePath = localPathInDirectory(directory, document.title)
  }

  try {
    await invoke("write_underleaf_file", {
      path: filePath,
      data: JSON.stringify(parsed.data, null, 2),
    })
  } catch (err) {
    throw new DocumentStorageError(
      `Failed to save local document: ${err instanceof Error ? err.message : String(err)}`,
      err,
    )
  }
  return { version: 1, filePath }
}

export async function deleteLocalDocumentV2(filePath: string): Promise<void> {
  try {
    await invoke("delete_file", { path: filePath })
  } catch (err) {
    throw new DocumentStorageError(
      `Failed to delete local document: ${err instanceof Error ? err.message : String(err)}`,
      err,
    )
  }
}

export async function loadLocalDocumentMetas(): Promise<import("./repository").DraftMeta[]> {
  try {
    const directory = await invoke<string>("get_documents_dir")
    const files = await invoke<string[]>("list_directory", { path: directory })
    const metas: import("./repository").DraftMeta[] = []
    for (const filePath of files) {
      const result = await loadLocalDocumentV2(filePath)
      if (!result.ok) continue
      metas.push({
        id: filePath,
        title: result.document.title,
        updatedAt: Date.parse(result.document.updatedAt) || 0,
        nodeCount: result.document.content.length,
        version: result.cloudVersion,
      })
    }
    return metas.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
  } catch (err) {
    logger.warn(`[document/storage] local document listing failed: ${err instanceof Error ? err.message : String(err)}`)
    return []
  }
}

export async function saveDocumentV2(
  document: UnderleafDocument,
  options: SaveDocumentV2Options = {},
): Promise<{ version: number; filePath?: string }> {
  if (isDesktop()) {
    const result = await saveLocalDocumentV2(
      document,
      isLocalDocumentPath(document.id) ? { filePath: document.id } : {},
    )
    return result
  }

  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document)
  if (!parsed.success) {
    throw new DocumentStorageError("Cannot save an invalid V2 document")
  }

  const mutationId = options.mutationId ?? crypto.randomUUID()
  const body = JSON.stringify({ ...parsed.data, clientVersion: options.clientVersion, mutationId })
  markPerformance("underleaf.save-start", { payloadBytes: new TextEncoder().encode(body).byteLength })
  const saveStarted = typeof performance !== "undefined" ? performance.now() : 0

  const res = await fetchDocumentSave(getApiUrl(`/api/drafts/${document.id}`), {
    method: "PUT",
    headers: apiHeaders(),
    credentials: "same-origin",
    body,
    ...(options.keepalive && new Blob([body]).size <= MAX_DOCUMENT_BODY_BYTES
      ? { keepalive: true }
      : {}),
  })

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
    const code = typeof errorBody.code === "string" ? errorBody.code : undefined
    if (res.status === 409) {
      throw new DocumentStorageError(
        "This document was modified by someone else. Choose how to recover your local changes.",
        res,
        code,
      )
    }
    throw new DocumentStorageError((errorBody.error as string) || `Failed to save document (${res.status})`, res, code)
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
  if (!id || !Number.isInteger(patch.baseVersion) || patch.baseVersion < 1 || !patch.mutationId) {
    throw new DocumentStorageError("Cannot save an invalid document patch")
  }
  const body = JSON.stringify(patch)
  const bytes = new TextEncoder().encode(body).byteLength
  markPerformance("underleaf.save-patch-start", { payloadBytes: bytes })
  const started = typeof performance !== "undefined" ? performance.now() : 0
  const res = await fetchDocumentSave(getApiUrl(`/api/drafts/${id}`), {
    method: "PATCH",
    headers: apiHeaders(),
    credentials: "same-origin",
    body,
    ...(options.keepalive && bytes <= MAX_DOCUMENT_BODY_BYTES ? { keepalive: true } : {}),
  })
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({})) as Record<string, unknown>
    const code = typeof errorBody.code === "string" ? errorBody.code : undefined
    if (res.status === 409) {
      throw new DocumentStorageError(
        "This document was modified by someone else. Choose how to recover your local changes.",
        res,
        code,
      )
    }
    throw new DocumentStorageError((errorBody.error as string) || `Failed to patch document (${res.status})`, res, code)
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
  if (isLocalDocumentPath(id)) return loadLocalDocumentV2(id, options)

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
const MAX_LOCAL_SNAPSHOTS = 50

function localSnapshotPath(filePath: string): string {
  return filePath.replace(/\.underleaf$/i, "") + ".underleaf.versions"
}

function isStoredSnapshot(value: unknown): value is DocumentVersionSnapshot {
  if (!value || typeof value !== "object") return false
  const candidate = value as Record<string, unknown>
  return typeof candidate.id === "string"
    && typeof candidate.draftId === "string"
    && typeof candidate.timestamp === "number"
    && typeof candidate.title === "string"
    && typeof candidate.nodeCount === "number"
    && (candidate.type === "manual_save" || candidate.type === "auto_save")
    && DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(candidate.data).success
}

async function readLocalSnapshots(filePath: string): Promise<DocumentVersionSnapshot[]> {
  try {
    const raw = await invoke<string>("read_underleaf_file", { path: localSnapshotPath(filePath) })
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isStoredSnapshot) : []
  } catch {
    return []
  }
}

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

  if (isLocalDocumentPath(draftId)) {
    try {
      const existing = await readLocalSnapshots(draftId)
      const snapshots = [snapshot, ...existing]
        .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
        .slice(0, MAX_LOCAL_SNAPSHOTS)
      await invoke("write_underleaf_file", {
        path: localSnapshotPath(draftId),
        data: JSON.stringify(snapshots, null, 2),
      })
      return snapshot.id
    } catch (err) {
      logger.warn(`[document/storage] local version snapshot failed: ${err instanceof Error ? err.message : String(err)}`)
      return ""
    }
  }

  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await fetch(getApiUrl(`/api/drafts/${draftId}/snapshots`), {
        method: "POST",
        headers: apiHeaders(),
        credentials: "same-origin",
        body: JSON.stringify(snapshot),
      })
      if (res.ok) return snapshot.id
      const body = await res.json().catch(() => ({})) as { code?: unknown; error?: unknown }
      // Validation and authorization failures cannot recover by retrying. A
      // transient server failure gets two bounded retries with the same
      // snapshot id, making the endpoint upsert idempotent.
      if (res.status < 500) {
        logger.warn("[document/storage] version snapshot rejected", {
          draftId,
          status: res.status,
          code: body.code,
          error: body.error,
        })
        return ""
      }
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)))
    }
    return ""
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
  if (isLocalDocumentPath(draftId)) {
    return (await readLocalSnapshots(draftId))
      .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
  }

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

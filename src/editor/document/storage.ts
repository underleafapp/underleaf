import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"
import { invoke } from "@/lib/desktop-bridge"
import { logger } from "@/lib/client-logger"
import {
  DOCUMENT_SNAPSHOT_DATA_SCHEMA,
  UNDERLEAF_DOCUMENT_SCHEMA,
  type UnderleafDocument,
} from "./schema"
import { migrateDocumentToCurrent } from "./migration"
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
  const attempts = init.keepalive ? 1 : 3
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, init)
      if (response.status < 500 || attempt + 1 >= attempts) return response
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)))
    } catch (error) {
      lastError = error
      if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)))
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
  /** Retry transient 404s while a just-committed draft becomes readable. */
  retryNotFound?: boolean
}

export interface SaveDocumentV2Options {
  /** Last known server-side draft version; a mismatch surfaces a 409 conflict. */
  clientVersion?: number
  /** Lazy version resolver evaluated when the save is dequeued. */
  getClientVersion?: () => number | undefined
  /** Keep-alive fetch for page-hide saves; only works on small bodies. */
  keepalive?: boolean
  /** A stable operation id makes network retries safe and replayable. */
  mutationId?: string
}

const MAX_DOCUMENT_BODY_BYTES = 60_000

/**
 * A draft can be mutated by more than one surface (the editor autosave,
 * rename flows, or desktop commands). Keep writes for one document ordered so
 * two PUTs never race with the same optimistic-concurrency version. This is
 * deliberately per-document: unrelated drafts must still save in parallel.
 */
const documentSaveTails = new Map<string, Promise<void>>()

function serializeDocumentSave<T>(documentId: string, operation: () => Promise<T>): Promise<T> {
  const previous = documentSaveTails.get(documentId) ?? Promise.resolve()
  const result = previous.catch(() => undefined).then(operation)
  const tail = result.then(() => undefined, () => undefined)
  documentSaveTails.set(documentId, tail)
  void tail.finally(() => {
    if (documentSaveTails.get(documentId) === tail) documentSaveTails.delete(documentId)
  })
  return result
}

// New desktop documents choose their filename from directory contents. Keep
// that selection and first write serialized per directory so two creations
// with the same title cannot both select the same path before either writes.
const localDocumentCreateTails = new Map<string, Promise<void>>()

function serializeLocalDocumentCreate<T>(directory: string, operation: () => Promise<T>): Promise<T> {
  const key = directory.toLocaleLowerCase()
  const previous = localDocumentCreateTails.get(key) ?? Promise.resolve()
  const result = previous.catch(() => undefined).then(operation)
  const tail = result.then(() => undefined, () => undefined)
  localDocumentCreateTails.set(key, tail)
  void tail.finally(() => {
    if (localDocumentCreateTails.get(key) === tail) localDocumentCreateTails.delete(key)
  })
  return result
}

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

async function nextLocalDocumentPath(directory: string, title: string): Promise<string> {
  const normalizedDirectory = directory.replace(/[\\/]+$/, "")
  const files = await invoke<unknown>("list_directory", { path: normalizedDirectory })
  const existing = new Set(
    (Array.isArray(files) ? files : [])
      .filter((file): file is string => typeof file === "string")
      .map((file) => file.toLocaleLowerCase()),
  )
  const filename = localDocumentName(title)
  const stem = filename.slice(0, -".underleaf".length)
  for (let suffix = 1; suffix <= 10_000; suffix += 1) {
    const candidate = suffix === 1
      ? `${normalizedDirectory}/${filename}`
      : `${normalizedDirectory}/${stem} (${suffix}).underleaf`
    if (!existing.has(candidate.toLocaleLowerCase())) return candidate
  }
  throw new DocumentStorageError("Could not choose an unused local document filename")
}

function parseLocalDocument(raw: string, id: string): { result: LoadDocumentV2Result; migrated: boolean; document?: UnderleafDocument } {
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return { result: { ok: false, reason: "invalid" }, migrated: false }
  }

  if (!body || typeof body !== "object" || (body as Record<string, unknown>).version !== 2) {
    return { result: { ok: false, reason: "legacy-format" }, migrated: false }
  }

  const migratedValue = migrateDocumentToCurrent(body)
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(migratedValue)
  if (!parsed.success) {
    logger.warn(`[document/storage] invalid local V2 document payload for ${id}`, {
      issues: parsed.error.issues.slice(0, 5),
    })
    return { result: { ok: false, reason: "invalid" }, migrated: false }
  }

  return {
    result: { ok: true, document: parsed.data, cloudVersion: 1, filePath: id },
    migrated: JSON.stringify(body) !== JSON.stringify(parsed.data),
    document: parsed.data,
  }
}

export async function loadLocalDocumentV2(
  filePath: string,
  options: LoadDocumentV2Options = {},
): Promise<LoadDocumentV2Result> {
  if (options.signal?.aborted) throw new DOMException("Document load aborted", "AbortError")
  try {
    const raw = await invoke<string>("read_underleaf_file", { path: filePath })
    if (options.signal?.aborted) throw new DOMException("Document load aborted", "AbortError")
    const parsed = parseLocalDocument(raw, filePath)
    if (parsed.result.ok && parsed.migrated && parsed.document) {
      // A local migration must be recoverable even if a later app version is
      // interrupted. Keep the exact original payload beside the document.
      await invoke("write_underleaf_file", {
        path: `${filePath}.schema-1.backup`,
        data: raw,
      })
      await invoke("write_underleaf_file", {
        path: filePath,
        data: JSON.stringify(parsed.document, null, 2),
      })
    }
    return parsed.result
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
  // Parse before entering the write queue. Zod returns a detached value, so a
  // later Plate edit cannot mutate a queued local-save snapshot.
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document)
  if (!parsed.success) {
    throw new DocumentStorageError("Cannot save an invalid V2 document")
  }
  const write = (targetPath: string) => serializeDocumentSave(targetPath, async () => {
    try {
      await invoke("write_underleaf_file", {
        path: targetPath,
        data: JSON.stringify(parsed.data, null, 2),
      })
    } catch (err) {
      throw new DocumentStorageError(
        `Failed to save local document: ${err instanceof Error ? err.message : String(err)}`,
        err,
      )
    }
    return { version: 1, filePath: targetPath }
  })

  const filePath = options.filePath ?? (isLocalDocumentPath(document.id) ? document.id : undefined)
  if (filePath) return write(filePath)

  const directory = await invoke<string>("get_documents_dir")
  if (typeof directory !== "string" || directory.trim() === "") {
    throw new DocumentStorageError("Could not determine the desktop documents directory")
  }
  return serializeLocalDocumentCreate(directory, async () => write(await nextLocalDocumentPath(directory, document.title)))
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
    // Bounded parallelism avoids a slow serial IPC roundtrip for every local
    // document while respecting the memory limits of desktop machines.
    const concurrency = 4
    const results: Array<LoadDocumentV2Result | undefined> = new Array(files.length)
    let cursor = 0
    await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, async () => {
      while (cursor < files.length) {
        const index = cursor++
        results[index] = await loadLocalDocumentV2(files[index])
      }
    }))
    const metas = results.flatMap((result, index): import("./repository").DraftMeta[] => {
      if (!result?.ok) return []
      return [{
        id: files[index],
        title: result.document.title,
        updatedAt: Date.parse(result.document.updatedAt) || 0,
        nodeCount: result.document.content.length,
        version: result.cloudVersion,
      }]
    })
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

  const validationStarted = typeof performance !== "undefined" ? performance.now() : 0
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(document)
  const validationMs = validationStarted > 0 ? Math.round(performance.now() - validationStarted) : null
  if (!parsed.success) {
    throw new DocumentStorageError("Cannot save an invalid V2 document")
  }

  // Capture the detached document snapshot before waiting for another write.
  // A queued network request must persist the exact idle snapshot,
  // never a live object that Plate may mutate while it waits.
  const snapshotData = parsed.data
  const mutationId = options.mutationId ?? crypto.randomUUID()

  return serializeDocumentSave(document.id, async () => {
    const serializationStarted = typeof performance !== "undefined" ? performance.now() : 0
    const effectiveClientVersion = options.getClientVersion
      ? options.getClientVersion()
      : options.clientVersion
    const body = JSON.stringify({ ...snapshotData, clientVersion: effectiveClientVersion, mutationId })
    const serializationMs = serializationStarted > 0 ? Math.round(performance.now() - serializationStarted) : null
    const payloadBytes = new TextEncoder().encode(body).byteLength
    markPerformance("underleaf.save-start", { payloadBytes, validationMs, serializationMs, nodeCount: document.content.length })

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
    if (typeof data.version !== "number") {
      throw new DocumentStorageError("Server save succeeded but response was missing valid version", res)
    }
    const durationMs = saveStarted > 0 ? Math.round(performance.now() - saveStarted) : null
    markPerformance("underleaf.save-complete", { durationMs, payloadBytes, validationMs, serializationMs, nodeCount: document.content.length })
    measurePerformance("underleaf.save-duration", "underleaf.save-start", "underleaf.save-complete")
    return { version: data.version }
  })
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

      if (res.status === 404) {
        if (options.retryNotFound && attempt < 2) {
          lastError = new DocumentStorageError("Document is not readable yet", res)
          continue
        }
        return { ok: false, reason: "not-found" }
      }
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

      const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(migrateDocumentToCurrent(body))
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
  agentSessionId?: string
  agentTurnIndex?: number
  data: DocumentSnapshotData
}

const snapshotThrottle = new Map<string, number>()
const MAX_LOCAL_SNAPSHOTS = 50
const localSnapshotTails = new Map<string, Promise<void>>()

function serializeLocalSnapshot<T>(draftId: string, operation: () => Promise<T>): Promise<T> {
  const previous = localSnapshotTails.get(draftId) ?? Promise.resolve()
  const result = previous.catch(() => undefined).then(operation)
  const tail = result.then(() => undefined, () => undefined)
  localSnapshotTails.set(draftId, tail)
  void tail.finally(() => {
    if (localSnapshotTails.get(draftId) === tail) localSnapshotTails.delete(draftId)
  })
  return result
}

function localSnapshotPath(filePath: string): string {
  return filePath.replace(/\.underleaf$/i, "") + ".underleaf.versions"
}

function decodeSnapshotEnvelope(value: unknown, draftId?: string): DocumentVersionSnapshot | null {
  if (typeof value !== "object" || value === null) return null
  const candidate = value as Record<string, unknown>

  if (typeof candidate.id !== "string" || candidate.id.length === 0) return null
  if (typeof candidate.draftId !== "string" || candidate.draftId.length === 0) return null
  if (draftId !== undefined && candidate.draftId !== draftId) return null
  if (typeof candidate.timestamp !== "number" || !Number.isFinite(candidate.timestamp)) return null
  if (typeof candidate.title !== "string") return null
  if (typeof candidate.nodeCount !== "number" || !Number.isInteger(candidate.nodeCount) || candidate.nodeCount < 0) return null
  if (candidate.type !== "manual_save" && candidate.type !== "auto_save") return null

  if (candidate.label !== undefined && candidate.label !== null && typeof candidate.label !== "string") return null
  if (candidate.agentSessionId !== undefined && candidate.agentSessionId !== null && typeof candidate.agentSessionId !== "string") return null
  if (candidate.agentTurnIndex !== undefined && candidate.agentTurnIndex !== null && typeof candidate.agentTurnIndex !== "number") return null
  if (candidate.parentSnapshotId !== undefined && candidate.parentSnapshotId !== null && typeof candidate.parentSnapshotId !== "string") return null

  const parsedData = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(candidate.data)
  if (!parsedData.success) return null

  const decoded: DocumentVersionSnapshot = {
    id: candidate.id,
    draftId: candidate.draftId,
    timestamp: candidate.timestamp,
    title: candidate.title,
    nodeCount: candidate.nodeCount,
    type: candidate.type,
    data: parsedData.data,
  }

  if (typeof candidate.label === "string") decoded.label = candidate.label
  if (typeof candidate.agentSessionId === "string") decoded.agentSessionId = candidate.agentSessionId
  if (typeof candidate.agentTurnIndex === "number") decoded.agentTurnIndex = candidate.agentTurnIndex
  if (typeof candidate.parentSnapshotId === "string") decoded.parentSnapshotId = candidate.parentSnapshotId

  return decoded
}


async function readLocalSnapshots(filePath: string): Promise<DocumentVersionSnapshot[]> {
  try {
    const raw = await invoke<string>("read_underleaf_file", { path: localSnapshotPath(filePath) })
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const results: DocumentVersionSnapshot[] = []
    for (const item of parsed) {
      const decoded = decodeSnapshotEnvelope(item, filePath)
      if (decoded) results.push(decoded)
    }
    return results
  } catch {
    return []
  }
}

export interface SaveDocumentSnapshotOptions {
  type?: DocumentSnapshotType
  label?: string
  agentSessionId?: string
  agentTurnIndex?: number
  parentSnapshotId?: string
}

async function saveVersionSnapshotV2(
  draftId: string,
  data: DocumentSnapshotData,
  options: SaveDocumentSnapshotOptions = {},
): Promise<string> {
  const parsedData = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(data)
  if (!parsedData.success) {
    logger.warn(`[document/storage] refusing invalid V2 snapshot for ${draftId}`)
    return ""
  }

  const now = Date.now()
  if (options.type !== "manual_save") {
    const lastCall = snapshotThrottle.get(draftId)
    if (lastCall && now - lastCall < 2000) return ""
    snapshotThrottle.set(draftId, now)
  }

  const snapshot: DocumentVersionSnapshot = {
    id: crypto.randomUUID(),
    draftId,
    timestamp: now,
    title: data.title,
    nodeCount: data.content.length,
    type: options.type ?? "auto_save",
    label: options.label,
    agentSessionId: options.agentSessionId,
    agentTurnIndex: options.agentTurnIndex,
    parentSnapshotId: options.parentSnapshotId,
    data: parsedData.data,
  }

  if (isLocalDocumentPath(draftId)) {
    return serializeLocalSnapshot(draftId, async () => {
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
    })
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

/**
 * Canonical snapshot storage key for a document. Desktop documents use their
 * local file path so version sidecars (*.underleaf.versions) are written beside
 * the document file. Cloud documents use their drafts UUID.
 */
export function getDocumentSnapshotKey(
  filePath: string | null | undefined,
  documentId: string | null | undefined,
): string {
  return filePath?.trim() || documentId?.trim() || ""
}

export async function saveDocumentSnapshot(
  draftId: string,
  data: DocumentSnapshotData,
  options: SaveDocumentSnapshotOptions = {},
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
    if (!res.ok) throw new DocumentStorageError(`Failed to load document snapshots (${res.status})`, res)
    const data = await res.json() as { snapshots: Array<Record<string, unknown>> }
    const validSnapshots: DocumentVersionSnapshot[] = []
    for (const raw of data.snapshots ?? []) {
      const decoded = decodeSnapshotEnvelope(raw, draftId)
      if (decoded) validSnapshots.push(decoded)
    }
    return validSnapshots.sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
  } catch (err) {
    if (err instanceof DocumentStorageError) throw err
    throw new DocumentStorageError(
      `Failed to load document snapshots: ${err instanceof Error ? err.message : String(err)}`,
      err,
    )
  }
}

import type {
  LoadDocumentV2Options,
  LoadDocumentV2Result,
  SaveDocumentV2Options,
} from "./document-storage-types"
import type { UnderleafDocument } from "./schema"
import {
  loadDocumentV2,
  saveDocumentV2,
} from "./storage"
import { samePersistedDocument } from "./document-persistence-utils"

export interface DocumentSaveResult {
  version: number
}

export interface DocumentSavePorts {
  saveCloud: (
    document: UnderleafDocument,
    options?: SaveDocumentV2Options,
  ) => Promise<DocumentSaveResult>
  load: (
    id: string,
    options?: LoadDocumentV2Options,
  ) => Promise<LoadDocumentV2Result>
}

const defaultPorts: DocumentSavePorts = {
  saveCloud: saveDocumentV2,
  load: loadDocumentV2,
}

export interface DocumentSaveAttemptOptions {
  document: UnderleafDocument
  clientVersion?: number
  getClientVersion?: () => number | undefined
  mutationId: string
  keepalive?: boolean
  signal?: AbortSignal
}

export interface RemoteConflictSnapshot {
  document: UnderleafDocument
  version: number
}

/**
 * A compare-and-swap conflict that could not be reconciled automatically.
 * Keeping the remote snapshot on the error means the React owner only has to
 * translate one failure shape into store/UI state.
 */
export class DocumentSaveConflictError extends Error {
  readonly status = 409
  readonly remoteConflict?: RemoteConflictSnapshot

  constructor(
    message: string,
    public readonly cause?: unknown,
    remoteConflict?: RemoteConflictSnapshot,
  ) {
    super(message)
    this.name = "DocumentSaveConflictError"
    this.remoteConflict = remoteConflict
  }
}

/** Accept both the canonical error and test/runtime adapters with a status. */
export function isDocumentConflictError(error: unknown): boolean {
  if (error instanceof DocumentSaveConflictError) return true
  return !!error
    && typeof error === "object"
    && (error as { status?: unknown }).status === 409
}

/**
 * Save one detached V2 document and reconcile an idempotent stale write when
 * the remote document is byte-for-byte equivalent in persisted fields.
 *
 * This is the only place that knows the conflict recovery protocol. Callers
 * provide repository ports and receive either an acknowledged save or one
 * typed conflict error carrying the best remote snapshot available.
 */
export async function saveDocumentWithConflictRecovery(
  options: DocumentSaveAttemptOptions,
  ports: DocumentSavePorts = defaultPorts,
): Promise<DocumentSaveResult & { reconciledConflict: boolean }> {
  const { document, mutationId, keepalive } = options
  const saveOptions: SaveDocumentV2Options = {
    clientVersion: options.clientVersion,
    getClientVersion: options.getClientVersion,
    mutationId,
    keepalive: keepalive === true,
    signal: options.signal,
  }

  try {
    return {
      ...(await ports.saveCloud(document, saveOptions)),
      reconciledConflict: false,
    }
  } catch (error) {
    if (!isDocumentConflictError(error)) throw error

    const remote = await ports.load(document.id, { retryNotFound: true })
    if (!remote.ok) {
      throw new DocumentSaveConflictError(
        "This document was modified by someone else. Choose how to recover your local changes.",
        error,
      )
    }

    if (!samePersistedDocument(document, remote.document)
      || (options.clientVersion !== undefined && remote.cloudVersion <= options.clientVersion)) {
      throw new DocumentSaveConflictError(
        "This document was modified by someone else. Choose how to recover your local changes.",
        error,
        { document: remote.document, version: remote.cloudVersion },
      )
    }

    // The requested persisted value is already committed. A second write is
    // unnecessary and would reuse the mutation with a different CAS version.
    return { version: remote.cloudVersion, reconciledConflict: true }
  }
}

import type { DocumentRepository } from "./document-storage-types"
import type { UnderleafDocument } from "./schema"
import { cloneTreeWithFreshIds } from "./node-utils"
import { embedOwnedDocumentAssets } from "@/lib/durable-document-assets"

export type DocumentConflictSource = "save" | "dialog" | "agent"

/** Canonical conflict state shared by autosave, recovery UI, and repositories. */
export interface DocumentConflict {
  readonly kind: "document-conflict"
  readonly documentId: string
  readonly filePath?: string
  readonly remoteFileContent?: string
  readonly local: UnderleafDocument
  readonly localRevision?: number
  readonly expectedVersion?: number
  readonly remote?: UnderleafDocument
  readonly remoteVersion?: number
  readonly source: DocumentConflictSource
  readonly detectedAt: string
  readonly message: string
}

export interface CreateDocumentConflictInput {
  local: UnderleafDocument
  filePath?: string | null
  remoteFileContent?: string
  localRevision?: number
  expectedVersion?: number
  remote?: UnderleafDocument
  remoteVersion?: number
  source?: DocumentConflictSource
  detectedAt?: string
  message?: string
}

export type DocumentConflictCommand =
  | { type: "reload" }
  | { type: "fork"; title?: string }
  | { type: "overwrite-if-current"; expectedVersion: number }

export const documentConflictCommands = {
  reload(): DocumentConflictCommand {
    return { type: "reload" }
  },
  fork(title?: string): DocumentConflictCommand {
    return title ? { type: "fork", title } : { type: "fork" }
  },
  overwriteIfCurrent(expectedVersion: number): DocumentConflictCommand {
    return { type: "overwrite-if-current", expectedVersion }
  },
} as const

export function createDocumentConflict(input: CreateDocumentConflictInput): DocumentConflict {
  if (!input.local.id) throw new Error("A document conflict requires a document id")
  return Object.freeze({
    kind: "document-conflict" as const,
    documentId: input.local.id,
    ...(input.filePath ? { filePath: input.filePath } : {}),
    ...(input.remoteFileContent !== undefined ? { remoteFileContent: input.remoteFileContent } : {}),
    local: input.local,
    ...(input.localRevision !== undefined ? { localRevision: input.localRevision } : {}),
    ...(input.expectedVersion !== undefined ? { expectedVersion: input.expectedVersion } : {}),
    ...(input.remote ? { remote: input.remote } : {}),
    ...(input.remoteVersion !== undefined ? { remoteVersion: input.remoteVersion } : {}),
    source: input.source ?? "save",
    detectedAt: input.detectedAt ?? new Date().toISOString(),
    message: input.message ?? "This document was modified by someone else.",
  })
}

export type DocumentConflictResolution =
  | { type: "reloaded"; document: UnderleafDocument; version: number; filePath?: string }
  | { type: "forked"; document: UnderleafDocument; version: number; filePath?: string }
  | { type: "overwritten"; document: UnderleafDocument; version: number; filePath?: string }

export class DocumentConflictResolutionError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message)
    this.name = "DocumentConflictResolutionError"
  }
}

/** Execute a conflict command against the canonical repository boundary. */
export async function resolveDocumentConflict(
  repository: DocumentRepository,
  conflict: DocumentConflict,
  command: DocumentConflictCommand,
): Promise<DocumentConflictResolution> {
  switch (command.type) {
    case "reload": {
      if (!conflict.filePath && conflict.remote && conflict.remoteVersion !== undefined) {
        return { type: "reloaded", document: conflict.remote, version: conflict.remoteVersion, ...(conflict.filePath ? { filePath: conflict.filePath } : {}) }
      }
      const loaded = await repository.load(conflict.filePath ?? conflict.documentId)
      if (!loaded.ok) throw new DocumentConflictResolutionError("The remote document could not be loaded")
      return { type: "reloaded", document: loaded.document, version: loaded.cloudVersion, filePath: loaded.filePath }
    }
    case "fork": {
      const id = crypto.randomUUID()
      const now = new Date().toISOString()
      const forked: UnderleafDocument = {
        ...conflict.local,
        id,
        title: (command.title ?? `${conflict.local.title} (local copy)`).slice(0, 500),
        createdAt: now,
        updatedAt: now,
        content: await embedOwnedDocumentAssets(cloneWithFreshIds(conflict.local.content)) as UnderleafDocument["content"],
      }
      const saved = await repository.save(forked)
      return { type: "forked", document: forked, version: saved.version, filePath: saved.filePath }
    }
    case "overwrite-if-current": {
      if (conflict.filePath && conflict.remoteFileContent === undefined) {
        throw new DocumentConflictResolutionError("Reload this file before choosing to overwrite it")
      }
      if (!Number.isInteger(command.expectedVersion) || command.expectedVersion < 0) {
        throw new DocumentConflictResolutionError("Overwrite requires a valid current document version")
      }
      if (conflict.remoteVersion !== undefined && command.expectedVersion !== conflict.remoteVersion) {
        throw new DocumentConflictResolutionError("The remote document changed again; reload before overwriting")
      }
      const saved = await repository.save(conflict.local, {
        clientVersion: command.expectedVersion,
        getClientVersion: () => command.expectedVersion,
        ...(conflict.filePath ? { filePath: conflict.filePath } : {}),
        ...(conflict.remoteFileContent !== undefined ? { expectedContent: conflict.remoteFileContent } : {}),
      })
      return { type: "overwritten", document: conflict.local, version: saved.version, filePath: saved.filePath }
    }
  }
}

export function cloneWithFreshIds(value: unknown): unknown {
  return cloneTreeWithFreshIds(value)
}

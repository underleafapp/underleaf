import { CloudDocumentRepository } from "./cloud-document-repository"
import type { DocumentRepository } from "./document-storage-types"
import type { DraftApiClient } from "@/lib/draft-api-client"
import type { SnapshotRepository } from "./snapshot-repository"

/**
 * The document domain depends on a repository capability. Keeping the
 * composition explicit makes document hooks and import use cases
 * straightforward to exercise with an in-memory repository.
 */
export interface DocumentRepositoryFactoryOptions {
  cloud?: {
    api?: DraftApiClient
    snapshots?: SnapshotRepository
  }
}

export function createDocumentRepository(
  options: DocumentRepositoryFactoryOptions = {},
): DocumentRepository {
  return new CloudDocumentRepository(options.cloud?.snapshots, options.cloud?.api)
}

/** A tiny injectable holder for React hooks and entry-point use cases. */
export interface DocumentRepositoryProvider {
  readonly repository: DocumentRepository
}

export function createDocumentRepositoryProvider(
  options: DocumentRepositoryFactoryOptions = {},
): DocumentRepositoryProvider {
  return Object.freeze({ repository: createDocumentRepository(options) })
}

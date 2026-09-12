import { isDesktop } from "@/lib/desktop-env"

import { CloudDocumentRepository } from "./cloud-document-repository"
import { ElectronFileDocumentRepository } from "./electron-file-document-repository"
import type { DocumentRepository } from "./document-storage-types"
import type { DraftApiClient } from "@/lib/draft-api-client"
import type { ElectronDocumentFilePort } from "./electron-file-port"
import type { ElectronDocumentPathService } from "./electron-document-path"
import type { SnapshotRepository } from "./snapshot-repository"

/**
 * The document domain depends on a repository capability, not on a runtime
 * check.  This is the one composition boundary where the web and desktop
 * adapters are selected.  Keeping it explicit also makes document hooks and
 * import use cases straightforward to exercise with an in-memory repository.
 */
export interface DocumentRepositoryFactoryOptions {
  /** Defaults to the current host only at the application composition root. */
  target?: "cloud" | "local"
  cloud?: {
    api?: DraftApiClient
    snapshots?: SnapshotRepository
  }
  local?: {
    files?: ElectronDocumentFilePort
    paths?: ElectronDocumentPathService
    snapshots?: SnapshotRepository
  }
}

export function createDocumentRepository(
  options: DocumentRepositoryFactoryOptions = {},
): DocumentRepository {
  const target = options.target ?? (isDesktop() ? "local" : "cloud")
  if (target === "local") {
    return new ElectronFileDocumentRepository(
      options.local?.files,
      options.local?.paths,
      options.local?.snapshots,
    )
  }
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


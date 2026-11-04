import {
  createDocumentRepository,
} from "./repository-factory"
import type { DocumentRepository } from "./document-storage-types"
import type { UnderleafDocument } from "./schema"
import type {
  DocumentSnapshotData,
  DocumentVersionSnapshot,
  SaveDocumentSnapshotOptions,
} from "./snapshot-repository"

export {
  DocumentStorageError,
  type DocumentRepository,
  type DraftMeta,
  type DraftMetaListOptions,
  type DraftMetadataPatch,
  type LoadDocumentV2Options,
  type LoadDocumentV2Result,
  type SaveDocumentV2Options,
} from "./document-storage-types"
export {
  createDocumentRepository,
  createDocumentRepositoryProvider,
  type DocumentRepositoryFactoryOptions,
  type DocumentRepositoryProvider,
} from "./repository-factory"
export {
  type DocumentSnapshotData,
  type DocumentVersionSnapshot,
  type SaveDocumentSnapshotOptions,
  type SnapshotRepository,
  type SnapshotRetentionPolicy,
  CloudSnapshotRepository,
  CLOUD_SNAPSHOT_RETENTION,
  decodeSnapshotEnvelope,
} from "./snapshot-repository"

import type {
  LoadDocumentV2Options,
  LoadDocumentV2Result,
  SaveDocumentV2Options,
} from "./document-storage-types"

/**
 * Application composition root. Consumers receive the resulting capability
 * instead of constructing their own repository.
 */
export const documentRepository = createDocumentRepository()

export function getDocumentRepository(): DocumentRepository {
  return documentRepository
}

export async function saveDocumentV2(
  document: UnderleafDocument,
  options: SaveDocumentV2Options = {},
): Promise<{ version: number }> {
  return getDocumentRepository().save(document, options)
}

export async function loadDocumentV2(
  id: string,
  options: LoadDocumentV2Options = {},
): Promise<LoadDocumentV2Result> {
  return getDocumentRepository().load(id, options)
}

export async function saveDocumentSnapshot(
  draftId: string,
  data: DocumentSnapshotData,
  options: SaveDocumentSnapshotOptions = {},
): Promise<string> {
  return getDocumentRepository().snapshots.save(draftId, data, options)
}

export async function loadDocumentSnapshots(draftId: string): Promise<DocumentVersionSnapshot[]> {
  return getDocumentRepository().snapshots.load(draftId)
}

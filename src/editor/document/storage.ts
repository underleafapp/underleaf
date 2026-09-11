import { isDesktop } from "@/lib/desktop-env"
import { CloudDocumentRepository } from "./cloud-document-repository"
import { ElectronFileDocumentRepository } from "./electron-file-document-repository"
import { isUnderleafDocumentPath } from "./electron-document-path"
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
  type DocumentSnapshotData,
  type DocumentVersionSnapshot,
  type SaveDocumentSnapshotOptions,
  type SnapshotRepository,
  type SnapshotRetentionPolicy,
  CloudSnapshotRepository,
  ElectronSnapshotRepository,
  CLOUD_SNAPSHOT_RETENTION,
  ELECTRON_SNAPSHOT_RETENTION,
  decodeSnapshotEnvelope,
} from "./snapshot-repository"
export {
  ElectronDocumentPathService,
  chooseDocumentPath,
  documentFilename,
  isUnderleafDocumentPath,
  migrationBackupPath,
  snapshotSidecarPath,
} from "./electron-document-path"

import type {
  LoadDocumentV2Options,
  LoadDocumentV2Result,
  SaveDocumentV2Options,
} from "./document-storage-types"

// Adapters are created once. The public functions below are compatibility
// facades for older callers; new code should select this repository once and
// use its methods directly.
const cloudDocumentRepository = new CloudDocumentRepository()
const electronDocumentRepository = new ElectronFileDocumentRepository()

export function getDocumentRepository(): DocumentRepository {
  return isDesktop() ? electronDocumentRepository : cloudDocumentRepository
}

export function isLocalDocumentPath(id: string | null | undefined): id is string {
  return isDesktop() && isUnderleafDocumentPath(id)
}

export async function loadLocalDocumentV2(
  filePath: string,
  options: LoadDocumentV2Options = {},
): Promise<LoadDocumentV2Result> {
  return electronDocumentRepository.load(filePath, options)
}

export async function saveLocalDocumentV2(
  document: UnderleafDocument,
  options: { filePath?: string } = {},
): Promise<{ version: number; filePath: string }> {
  return electronDocumentRepository.save(document, options)
}

export async function deleteLocalDocumentV2(filePath: string): Promise<void> {
  return electronDocumentRepository.deleteMany([filePath])
}

export async function loadLocalDocumentMetas(): Promise<import("./document-storage-types").DraftMeta[]> {
  return electronDocumentRepository.listMetas()
}

export async function saveDocumentV2(
  document: UnderleafDocument,
  options: SaveDocumentV2Options = {},
): Promise<{ version: number; filePath?: string }> {
  return getDocumentRepository().save(document, options)
}

export async function loadDocumentV2(
  id: string,
  options: LoadDocumentV2Options = {},
): Promise<LoadDocumentV2Result> {
  return getDocumentRepository().load(id, options)
}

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
  return getDocumentRepository().snapshots.save(draftId, data, options)
}

export async function loadDocumentSnapshots(draftId: string): Promise<DocumentVersionSnapshot[]> {
  return getDocumentRepository().snapshots.load(draftId)
}

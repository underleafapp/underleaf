export type SnapshotType =
  | "manual_save"
  | "auto_save"

export interface SnapshotData {
  blocks: StoredSnapshotBlock[]
  title: string
  selectedId: string | null
  pdfOptions: Record<string, unknown>
  variables?: Array<{ key: string; value: string }>
}

export interface StoredSnapshotBlock {
  id: string
  type: string
  data: Record<string, unknown>
  name?: string
  disabled?: boolean
  _hasImage?: boolean
}

export interface VersionSnapshot {
  id: string
  draftId: string
  timestamp: number
  title: string
  blockCount: number
  type: SnapshotType
  parentSnapshotId?: string
  label?: string
  data: SnapshotData
}

export const MAX_VERSIONS_PER_DRAFT = 100

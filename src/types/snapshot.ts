export type SnapshotType =
  | "agent_before"
  | "agent_after"
  | "agent_question"
  | "manual_save"
  | "auto_save"
  | "session_restore"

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
  agentSessionId?: string
  agentTurnIndex?: number
  parentSnapshotId?: string
  label?: string
  data: SnapshotData
}

export const MAX_VERSIONS_PER_DRAFT = 100

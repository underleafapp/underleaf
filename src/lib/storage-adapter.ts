import type { Block, BlockType } from "@/types/block"
import type { PdfOptions } from "@/lib/api"
import { isTauri } from "@/lib/is-tauri"
import { validateUnderleafFile, UNDERLEAF_FORMAT, CURRENT_FORMAT_VERSION } from "@/lib/validation"
import {
  saveDraft as idbSaveDraft,
  loadDraft as idbLoadDraft,
  deleteDraft as idbDeleteDraft,
  renameDraft as idbRenameDraft,
  duplicateDraft as idbDuplicateDraft,
  loadDraftMetas as idbLoadDraftMetas,
  saveVersionSnapshot as idbSaveVersionSnapshot,
  getVersionSnapshots as idbGetVersionSnapshots,
  setCloudVersion as idbSetCloudVersion,
  getSnapshotsByAgentSession as idbGetSnapshotsByAgentSession,
  getSnapshotChain as idbGetSnapshotChain,
  getOrphanedAgentBeforeSnapshots as idbGetOrphanedAgentBeforeSnapshots,
  deleteVersionSnapshot as idbDeleteVersionSnapshot,
  MAX_VERSIONS_PER_DRAFT,
  type DraftMeta,
  type VersionSnapshot,
  type SnapshotType,
} from "./draft-storage"

export interface BlockData {
  id: string
  type: BlockType
  name?: string
  data: Record<string, unknown>
}

export interface DraftData {
  format?: string
  version: number
  title: string
  blocks: BlockData[]
  pdfOptions: PdfOptions
  images: Record<string, string>
  agentSessionId?: string
  metadata: {
    createdAt: number
    updatedAt: number
    template?: string
  }
}

export interface UnderleafImport {
  title: string
  pdfOptions: PdfOptions
  blocks: Block[]
  template?: string
  agentSessionId?: string
}

interface UnderleafFile {
  id: string
  title: string
  pdfOptions: PdfOptions
  blocks: Block[]
  selectedId: string | null
  updatedAt: number
  template?: string
  agentSessionId?: string
}

function serializeBlocksForFile(blocks: Block[]): { blocks: BlockData[]; images: Record<string, string> } {
  const blockData: BlockData[] = []
  const images: Record<string, string> = {}

  for (const b of blocks) {
    if (b.type === "image") {
      const { file, preview, ...rest } = b.data as { file: File | null; preview: string; [key: string]: unknown }
      blockData.push({ id: b.id, type: b.type, name: b.name, data: rest as Record<string, unknown> })
    } else {
      blockData.push({ id: b.id, type: b.type, name: b.name, data: { ...b.data as Record<string, unknown> } })
    }
  }

  return { blocks: blockData, images }
}

export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result as string
      resolve(result.split(",")[1])
    }
    reader.onerror = () => reject(new Error("Failed to read file"))
    reader.readAsDataURL(file)
  })
}

function base64ToBlob(base64: string, mime: string): Blob {
  const byteChars = atob(base64)
  const bytes = new Uint8Array(byteChars.length)
  for (let i = 0; i < byteChars.length; i++) {
    bytes[i] = byteChars.charCodeAt(i)
  }
  return new Blob([bytes], { type: mime })
}

function deserializeBlocksFromData(blockData: BlockData[], images: Record<string, string>): Block[] {
  return blockData.map((b) => {
    if (b.type === "image") {
      const b64 = images[b.id]
      if (b64) {
        const mime = (b.data as { type?: string }).type || "image/png"
        const blob = base64ToBlob(b64, mime)
        const fileName = (b.data as { name?: string }).name || `image.${mime.split("/")[1] || "png"}`
        const file = new File([blob], fileName, { type: mime })
        const preview = URL.createObjectURL(file)
        return { id: b.id, type: b.type, name: b.name, data: { ...b.data, file, preview } } as unknown as Block
      }
      return { id: b.id, type: b.type, name: b.name, data: { ...b.data, file: null, preview: "" } } as unknown as Block
    }
    return { id: b.id, type: b.type, name: b.name, data: b.data } as unknown as Block
  })
}

export async function buildUnderleafDraftData(
  blocks: Block[],
  title: string,
  pdfOptions: PdfOptions,
  template?: string,
): Promise<DraftData> {
  const { blocks: serializedBlocks, images } = serializeBlocksForFile(blocks)

  for (const b of blocks) {
    if (b.type === "image") {
      const imgData = b.data as { file: File | null }
      if (imgData.file) {
        const b64 = await fileToBase64(imgData.file)
        images[b.id] = b64
      }
    }
  }

  return {
    format: UNDERLEAF_FORMAT,
    version: CURRENT_FORMAT_VERSION,
    title,
    blocks: serializedBlocks,
    pdfOptions,
    images,
    metadata: {
      createdAt: Date.now(),
      updatedAt: Date.now(),
      template,
    },
  }
}

export async function exportToUnderleafBlob(
  blocks: Block[],
  title: string,
  pdfOptions: PdfOptions,
  template?: string,
): Promise<Blob> {
  const data = await buildUnderleafDraftData(blocks, title, pdfOptions, template)
  return new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function parseUnderleafFile(json: string): UnderleafImport | { error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return { error: "Invalid JSON in .underleaf file" }
  }

  const validation = validateUnderleafFile(parsed)
  if (!validation.valid) return { error: validation.error }

  const data = validation.data
  const blocks = deserializeBlocksFromData(data.blocks, data.images)

  return {
    title: data.title,
    pdfOptions: data.pdfOptions,
    blocks,
    template: data.metadata.template,
    agentSessionId: data.agentSessionId,
  }
}

export async function importFromUnderleafFile(file: File): Promise<UnderleafImport | { error: string }> {
  const text = await file.text()
  return parseUnderleafFile(text)
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core")
  return tauriInvoke(cmd, args)
}

export function isTauriEnv(): boolean {
  return isTauri()
}

// --- Desktop File Storage ---

const desktopStorage = {
  async save(_id: string, title: string, pdfOptions: PdfOptions, blocks: Block[], _selectedId: string | null, template?: string, _agentSessionId?: string, _maxDrafts?: number): Promise<void> {
    const data = await buildUnderleafDraftData(blocks, title, pdfOptions, template)
    if (_agentSessionId) data.agentSessionId = _agentSessionId

    const currentPath = currentFilePath
    if (currentPath) {
      await invoke("write_underleaf_file", { path: currentPath, data: JSON.stringify(data, null, 2) })
    } else {
      const dir = await invoke<string>("get_documents_dir")
      const sanitized = title.replace(/[^a-zA-Z0-9_-]/g, "_")
      const path = `${dir}/${sanitized}.underleaf`
      await invoke("write_underleaf_file", { path, data: JSON.stringify(data, null, 2) })
      currentFilePath = path
    }
  },

  async load(_id: string): Promise<UnderleafFile | null> {
    try {
      const path = _id
      const raw = await invoke<string>("read_underleaf_file", { path })
      const data: DraftData = JSON.parse(raw)

      const blocks = deserializeBlocksFromData(data.blocks, data.images)

      return {
        id: path,
        title: data.title,
        pdfOptions: data.pdfOptions,
        blocks,
        selectedId: blocks[0]?.id ?? null,
        updatedAt: data.metadata.updatedAt,
        template: data.metadata.template,
        agentSessionId: data.agentSessionId,
      }
    } catch {
      return null
    }
  },

  async list(): Promise<DraftMeta[]> {
    try {
      const dir = await invoke<string>("get_documents_dir")
      const files = await invoke<string[]>("list_directory", { path: dir })
      const metas: DraftMeta[] = []
      for (const file of files) {
        try {
          const raw = await invoke<string>("read_underleaf_file", { path: file })
          const data = JSON.parse(raw) as DraftData
          metas.push({
            id: file,
            title: data.title,
            updatedAt: data.metadata.updatedAt,
            blockCount: data.blocks.length,
          })
        } catch {
          continue
        }
      }
      return metas.sort((a, b) => b.updatedAt - a.updatedAt)
    } catch {
      return []
    }
  },

  async delete(id: string): Promise<void> {
    try {
      await invoke("delete_file", { path: id })
    } catch {}
  },

  async renameDraft(_id: string, _newTitle: string): Promise<void> {
    // Not yet implemented for desktop
    throw new Error("renameDraft not available in desktop mode")
  },

  async duplicateDraft(_id: string): Promise<string> {
    // Not yet implemented for desktop
    throw new Error("duplicateDraft not available in desktop mode")
  },

  async saveVersionSnapshot(_draftId: string, _title: string, _blocks: Block[], _selectedId: string | null, _pdfOptions: PdfOptions, _variables?: Array<{ key: string; value: string }>, _options?: { type?: string; agentSessionId?: string; agentTurnIndex?: number; parentSnapshotId?: string; label?: string }): Promise<void> {
    // Desktop sidecar: store snapshots in a companion .underleaf.versions file
    const path = _draftId.replace(/\.underleaf$/, "") + ".underleaf.versions"
    try {
      const raw = await invoke<string>("read_underleaf_file", { path }).catch(() => "[]")
      const existing: VersionSnapshot[] = JSON.parse(raw)

      const serializedBlocks = _blocks.map(b => {
        if (b.type === "image") {
          const { file, preview, ...rest } = b.data as Record<string, unknown> & { file: File | null; preview: string }
          return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: rest, _hasImage: !!file }
        }
        return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: { ...b.data as Record<string, unknown> } }
      })

      const snapshot: VersionSnapshot = {
        id: crypto.randomUUID(),
        draftId: _draftId,
        timestamp: Date.now(),
        title: _title,
        blockCount: _blocks.length,
        type: (_options?.type as SnapshotType) ?? "auto_save",
        agentSessionId: _options?.agentSessionId,
        agentTurnIndex: _options?.agentTurnIndex,
        parentSnapshotId: _options?.parentSnapshotId,
        label: _options?.label,
        data: {
          blocks: serializedBlocks as any,
          title: _title,
          selectedId: _selectedId,
          pdfOptions: _pdfOptions,
          variables: _variables,
        },
      }

      existing.push(snapshot)

      // Cap at 100
      const sorted = existing.sort((a, b) => b.timestamp - a.timestamp)
      const pruned = sorted.slice(0, MAX_VERSIONS_PER_DRAFT)

      await invoke("write_underleaf_file", { path, data: JSON.stringify(pruned, null, 2) })
    } catch {
      // Fail silently for snapshots
    }
  },

  async getVersionSnapshots(_draftId: string): Promise<VersionSnapshot[]> {
    const path = _draftId.replace(/\.underleaf$/, "") + ".underleaf.versions"
    try {
      const raw = await invoke<string>("read_underleaf_file", { path })
      const all: VersionSnapshot[] = JSON.parse(raw)
      return all
        .filter(v => v.draftId === _draftId)
        .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
    } catch {
      return []
    }
  },

  async getSnapshotsByAgentSession(_sessionId: string): Promise<VersionSnapshot[]> {
    // Desktop: scan all version files for matching session
    try {
      const dir = await invoke<string>("get_documents_dir")
      const files = await invoke<string[]>("list_directory", { path: dir })
      const results: VersionSnapshot[] = []
      for (const file of files) {
        if (!file.endsWith(".underleaf.versions")) continue
        try {
          const raw = await invoke<string>("read_underleaf_file", { path: file })
          const snaps: VersionSnapshot[] = JSON.parse(raw)
          for (const s of snaps) {
            if (s.agentSessionId === _sessionId) results.push(s)
          }
        } catch { continue }
      }
      return results.sort((a, b) => (a.agentTurnIndex ?? 0) - (b.agentTurnIndex ?? 0))
    } catch {
      return []
    }
  },

  async getSnapshotChain(_draftId: string): Promise<VersionSnapshot[]> {
    const snaps = await this.getVersionSnapshots(_draftId)
    const sorted = snaps.sort((a, b) => a.timestamp - b.timestamp)
    const byParent = new Map<string, VersionSnapshot>()
    const roots: VersionSnapshot[] = []
    for (const s of sorted) {
      if (s.parentSnapshotId) {
        byParent.set(s.parentSnapshotId, s)
      } else {
        roots.push(s)
      }
    }
    if (roots.length === 0) return []
    const primaryRoot = roots.reduce((a, b) => a.timestamp < b.timestamp ? a : b)
    const chain: VersionSnapshot[] = [primaryRoot]
    let current = primaryRoot
    while (byParent.has(current.id)) {
      current = byParent.get(current.id)!
      chain.push(current)
    }
    return chain
  },

  async getOrphanedAgentBeforeSnapshots(_draftId: string): Promise<VersionSnapshot[]> {
    const snaps = await this.getVersionSnapshots(_draftId)
    const beforeSnaps = snaps.filter(v => v.type === "agent_before")
    const afterSnapIds = new Set(snaps.filter(v => v.type === "agent_after").map(v => v.parentSnapshotId))
    return beforeSnaps.filter(v => !afterSnapIds.has(v.id))
  },

  async deleteVersionSnapshot(_id: string): Promise<void> {
    // Desktop: scan all version files to find and remove
    try {
      const dir = await invoke<string>("get_documents_dir")
      const files = await invoke<string[]>("list_directory", { path: dir })
      for (const file of files) {
        if (!file.endsWith(".underleaf.versions")) continue
        try {
          const raw = await invoke<string>("read_underleaf_file", { path: file })
          const snaps: VersionSnapshot[] = JSON.parse(raw)
          const idx = snaps.findIndex(s => s.id === _id)
          if (idx !== -1) {
            snaps.splice(idx, 1)
            await invoke("write_underleaf_file", { path: file, data: JSON.stringify(snaps, null, 2) })
            return
          }
        } catch { continue }
      }
    } catch {}
  },

  async setCloudVersion(_draftId: string, _version: number): Promise<void> {
    // cloud version tracking not applicable for desktop file storage
  },
}

// --- Current file path tracking ---
let currentFilePath: string | null = null

export function getCurrentFilePath(): string | null {
  return currentFilePath
}

export function setCurrentFilePath(path: string | null) {
  currentFilePath = path
}

export async function desktopOpenFile(): Promise<string | null> {
  try {
    const path = await invoke<string | null>("open_file_dialog")
    if (path) {
      currentFilePath = path
    }
    return path
  } catch {
    return null
  }
}

export async function desktopSaveAs(title: string): Promise<string | null> {
  try {
    const defaultName = `${title.replace(/[^a-zA-Z0-9_-]/g, "_")}.underleaf`
    const path = await invoke<string | null>("save_file_dialog", { defaultName })
    if (path) {
      currentFilePath = path
    }
    return path
  } catch {
    return null
  }
}

export async function openInBrowser(url: string) {
  if (isTauriEnv()) {
    try {
      const { open } = await import("@tauri-apps/plugin-shell")
      await open(url)
    } catch {}
  } else {
    window.open(url, "_blank")
  }
}

// --- Unified API ---

const idbStorage = {
  save: idbSaveDraft,
  load: idbLoadDraft,
  delete: idbDeleteDraft,
  renameDraft: idbRenameDraft,
  duplicateDraft: idbDuplicateDraft,
  list: idbLoadDraftMetas,
  saveVersionSnapshot: idbSaveVersionSnapshot,
  getVersionSnapshots: idbGetVersionSnapshots,
  getSnapshotsByAgentSession: idbGetSnapshotsByAgentSession,
  getSnapshotChain: idbGetSnapshotChain,
  getOrphanedAgentBeforeSnapshots: idbGetOrphanedAgentBeforeSnapshots,
  deleteVersionSnapshot: idbDeleteVersionSnapshot,
  setCloudVersion: idbSetCloudVersion,
}

export type StorageBackend = typeof idbStorage

export function getStorage(): StorageBackend {
  return isTauriEnv() ? (desktopStorage as unknown as StorageBackend) : idbStorage
}

export {
  idbSaveDraft,
  idbLoadDraft,
  idbDeleteDraft,
  idbRenameDraft,
  idbDuplicateDraft,
  idbLoadDraftMetas,
  idbSaveVersionSnapshot,
  idbGetVersionSnapshots,
  idbGetSnapshotsByAgentSession,
  idbGetSnapshotChain,
  idbGetOrphanedAgentBeforeSnapshots,
  idbDeleteVersionSnapshot,
  idbSetCloudVersion,
}

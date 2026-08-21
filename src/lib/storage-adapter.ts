import type { Block, BlockType } from "@/types/block"
import type { PdfOptions } from "@/lib/api"
import { isDesktop } from "@/lib/desktop-env"
import { invoke, openExternal } from "@/lib/desktop-bridge"
import { logger } from "@/lib/client-logger"
import { validateUnderleafFile, UNDERLEAF_FORMAT, CURRENT_FORMAT_VERSION } from "@/lib/validation"
import { serializeBlock, serializeBlocks } from "@/lib/block-serialization"
import {
  saveDraft,
  loadDraft,
  deleteDraft,
  renameDraft,
  duplicateDraft,
  loadDraftMetas,
  saveVersionSnapshot,
  getVersionSnapshots,
  setCloudVersion,
  getSnapshotChain,
  deleteVersionSnapshot,
  MAX_VERSIONS_PER_DRAFT,
  type DraftMeta,
  type VersionSnapshot,
  type SnapshotType,
} from "./draft-storage"

export interface BlockData {
  id: string
  type: BlockType
  name?: string
  disabled?: boolean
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
  return { blocks: serializeBlocks(blocks), images: {} }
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
        try {
          const mime = (b.data as { type?: string }).type || "image/png"
          const blob = base64ToBlob(b64, mime)
          const fileName = (b.data as { name?: string }).name || `image.${mime.split("/")[1] || "png"}`
          const file = new File([blob], fileName, { type: mime })
          const preview = URL.createObjectURL(file)
          return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: { ...b.data, file, preview } } as unknown as Block
        } catch {
          logger.warn(`[storage-adapter] failed to decode image block ${b.id}`)
          return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: { ...b.data, file: null, preview: "" } } as unknown as Block
        }
      }
      return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: { ...b.data, file: null, preview: "" } } as unknown as Block
    }
    return { id: b.id, type: b.type, name: b.name, disabled: b.disabled, data: b.data } as unknown as Block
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
  const seenIds = new Set<string>()
  for (const b of data.blocks) {
    if (seenIds.has(b.id)) {
      return { error: `Found duplicate block id "${b.id}" in .underleaf file` }
    }
    seenIds.add(b.id)
  }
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

function desktopFileBaseName(title: string): string {
  const sanitized = title.replace(/[^a-zA-Z0-9_-]/g, "_")
  return sanitized || "Untitled"
}

/** File name for direct document writes: unlike the Save As dialog default
 * there is no "Untitled" fallback, so an empty title yields a dotfile. */
function desktopSaveFileName(title: string): string {
  return `${title.replace(/[^a-zA-Z0-9_-]/g, "_")}.underleaf`
}

/**
 * Parses a versions sidecar. Returns null only when the content is not JSON at
 * all (corrupt file) so callers can refuse to build on it; valid JSON of the
 * wrong shape recovers to an empty history.
 */
function parseVersionSnapshots(raw: string): VersionSnapshot[] | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!Array.isArray(parsed)) return []
  return parsed.filter((value): value is VersionSnapshot => {
    if (typeof value !== "object" || value === null) return false
    const candidate = value as Record<string, unknown>
    return typeof candidate.id === "string"
      && typeof candidate.timestamp === "number"
      && Number.isFinite(candidate.timestamp)
  })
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
      const path = `${dir}/${desktopSaveFileName(title)}`
      await invoke("write_underleaf_file", { path, data: JSON.stringify(data, null, 2) })
      currentFilePath = path
    }
  },

  async load(_id: string): Promise<UnderleafFile | null> {
    try {
      const path = _id
      const raw = await invoke<string>("read_underleaf_file", { path })
      const parsed: unknown = JSON.parse(raw)
      const validation = validateUnderleafFile(parsed)
      if (!validation.valid) throw new Error(validation.error)
      const data = validation.data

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
    } catch (e) {
      logger.warn(`[storage-adapter] desktop load failed: ${e instanceof Error ? e.message : String(e)}`)
      return null
    }
  },

  async list(): Promise<DraftMeta[]> {
    try {
      const dir = await invoke<string>("get_documents_dir")
      const files = await invoke<string[]>("list_directory", { path: dir })
      const metas: DraftMeta[] = []
      for (const file of files) {
        if (!file.endsWith(".underleaf")) continue
        try {
          const raw = await invoke<string>("read_underleaf_file", { path: file })
          const data = JSON.parse(raw) as DraftData
          metas.push({
            id: file,
            title: data.title,
            updatedAt: data.metadata.updatedAt,
            blockCount: data.blocks.length,
          })
        } catch (e) {
          logger.warn(`[storage-adapter] failed to parse desktop file ${file}: ${e instanceof Error ? e.message : String(e)}`)
          continue
        }
      }
      return metas.sort((a, b) => b.updatedAt - a.updatedAt)
    } catch (e) {
      logger.warn(`[storage-adapter] desktop list failed: ${e instanceof Error ? e.message : String(e)}`)
      return []
    }
  },

  async delete(id: string): Promise<void> {
    try {
      await invoke("delete_file", { path: id })
    } catch (e) {
      logger.warn(`[storage-adapter] desktop delete failed ${id}: ${e instanceof Error ? e.message : String(e)}`)
    }
  },

  async renameDraft(_id: string, _newTitle: string): Promise<void> {
    throw new Error("renameDraft not available in desktop mode")
  },

  async duplicateDraft(_id: string): Promise<string> {
    throw new Error("duplicateDraft not available in desktop mode")
  },

  // Desktop "draft id" is the on-disk path for opened files, but a client UUID
  // for newly created drafts (the real file lives at currentFilePath).
  snapshotBasePath(draftId: string): string {
    const base = currentFilePath ?? draftId
    return base.replace(/\.underleaf$/, "") + ".underleaf.versions"
  },

  async saveVersionSnapshot(_draftId: string, _title: string, _blocks: Block[], _selectedId: string | null, _pdfOptions: PdfOptions, _variables?: Array<{ key: string; value: string }>, _options?: { type?: string; parentSnapshotId?: string; label?: string }): Promise<string> {
    // An unsaved desktop draft has no on-disk path yet. Persist it first so the
    // version chain has a stable home next to the document file; otherwise the
    // snapshot path would fall back to the client UUID, which the path
    // authorizer rejects and the snapshot would be silently dropped.
    if (!currentFilePath) {
      try {
        await this.save(_draftId, _title, _pdfOptions, _blocks, _selectedId)
      } catch (e) {
        logger.warn(`[storage-adapter] desktop save before snapshot failed: ${e instanceof Error ? e.message : String(e)}`)
        return ""
      }
    }
    const path = this.snapshotBasePath(_draftId)
    try {
      const raw = await invoke<string>("read_underleaf_file", { path }).catch(() => "[]")
      const existing = parseVersionSnapshots(raw)
      if (existing === null) {
        // A returned id becomes the parent pointer of later snapshots, so it
        // must only be handed out once the snapshot is actually persisted. A
        // corrupt versions file would be overwritten with a fresh single-entry
        // file, destroying unreadable history — refuse instead.
        logger.warn(`[storage-adapter] refusing to snapshot onto a corrupt versions file: ${path}`)
        return ""
      }

      const serializedBlocks = _blocks.map(b => {
        const serialized = serializeBlock(b)
        if (b.type === "image") {
          return { ...serialized, _hasImage: !!((b.data as Record<string, unknown>).file) }
        }
        return serialized
      })

      const snapshotId = crypto.randomUUID()
      const snapshot: VersionSnapshot = {
        id: snapshotId,
        draftId: _draftId,
        timestamp: Date.now(),
        title: _title,
        blockCount: _blocks.length,
        type: (_options?.type as SnapshotType) ?? "auto_save",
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

      const sorted = existing.sort((a, b) => b.timestamp - a.timestamp)
      const pruned = sorted.slice(0, MAX_VERSIONS_PER_DRAFT)

      await invoke("write_underleaf_file", { path, data: JSON.stringify(pruned, null, 2) })
      return snapshotId
    } catch (e) {
      logger.warn(`[storage-adapter] desktop saveVersionSnapshot failed: ${e instanceof Error ? e.message : String(e)}`)
      return ""
    }
  },

  async getVersionSnapshots(_draftId: string): Promise<VersionSnapshot[]> {
    const path = this.snapshotBasePath(_draftId)
    try {
      const raw = await invoke<string>("read_underleaf_file", { path })
      const all = parseVersionSnapshots(raw)
      if (all === null) {
        logger.warn(`[storage-adapter] desktop versions file is corrupt: ${path}`)
        return []
      }
      // No draftId filter: the versions file is already per-document, and the
      // in-memory draft id may legitimately differ (e.g. a deleted file was
      // recreated from its template under the same path — old history must
      // still show up).
      return all.sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id))
    } catch (e) {
      logger.warn(`[storage-adapter] desktop getVersionSnapshots failed: ${e instanceof Error ? e.message : String(e)}`)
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
    const visited = new Set<string>([primaryRoot.id])
    let current = primaryRoot
    while (byParent.has(current.id)) {
      current = byParent.get(current.id)!
      if (visited.has(current.id)) {
        break
      }
      visited.add(current.id)
      chain.push(current)
    }
    return chain
  },

  async deleteVersionSnapshot(_snapshotId: string, _draftId?: string): Promise<void> {
    try {
      const dir = await invoke<string>("get_documents_dir")
      const files = await invoke<string[]>("list_directory", { path: dir })
      for (const file of files) {
        if (!file.endsWith(".underleaf.versions")) continue
        try {
          const raw = await invoke<string>("read_underleaf_file", { path: file })
          const snaps = parseVersionSnapshots(raw)
          if (snaps === null) continue
          const idx = snaps.findIndex(s => s.id === _snapshotId)
          if (idx !== -1) {
            snaps.splice(idx, 1)
            await invoke("write_underleaf_file", { path: file, data: JSON.stringify(snaps, null, 2) })
            return
          }
        } catch (e) { logger.warn(`[storage-adapter] desktop deleteVersionSnapshot file ${file}: ${e instanceof Error ? e.message : String(e)}`); continue }
      }
    } catch (e) {
      logger.warn(`[storage-adapter] desktop deleteVersionSnapshot failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  },

  async setCloudVersion(_draftId: string, _version: number): Promise<void> {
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
  } catch (e) {
    logger.warn(`[storage-adapter] desktop open file failed: ${e instanceof Error ? e.message : String(e)}`)
    return null
  }
}

export async function desktopSaveAs(title: string): Promise<string | null> {
  try {
    const defaultName = `${desktopFileBaseName(title)}.underleaf`
    const path = await invoke<string | null>("save_file_dialog", { defaultName })
    if (path) {
      currentFilePath = path
    }
    return path
  } catch (e) {
    logger.warn(`[storage-adapter] desktop save as failed: ${e instanceof Error ? e.message : String(e)}`)
    return null
  }
}

export async function openInBrowser(url: string) {
  try {
    await openExternal(url)
  } catch (e) {
    logger.warn(`[storage-adapter] open in browser failed: ${e instanceof Error ? e.message : String(e)}`)
  }
}

// --- Unified API ---

const webStorage = {
  save: saveDraft,
  load: loadDraft,
  delete: deleteDraft,
  renameDraft: renameDraft,
  duplicateDraft: duplicateDraft,
  list: loadDraftMetas,
  saveVersionSnapshot: saveVersionSnapshot,
  getVersionSnapshots: getVersionSnapshots,
  getSnapshotChain: getSnapshotChain,
  deleteVersionSnapshot: deleteVersionSnapshot,
  setCloudVersion: setCloudVersion,
}

export type StorageBackend = typeof webStorage

export function getStorage(): StorageBackend {
  if (isDesktop()) return desktopStorage as unknown as StorageBackend
  return webStorage
}

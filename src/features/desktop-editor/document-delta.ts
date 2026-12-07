import type { Value } from "platejs"
import { isTransientEditorNode, stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import type { BlockPatch, DocumentDeltaRequest } from "@/lib/desktop-app"

export interface DeltaSnapshotInput {
  content: Value | unknown[]
  title?: string
  publishing?: unknown
  variables?: unknown
}

/**
 * Tracks object-identity (`===`) per top-level block so keystrokes and autosaves
 * send only modified blocks across the Tauri IPC boundary rather than serializing
 * the entire document tree.
 */
export class DeltaTracker {
  private byId = new Map<string, { raw: unknown; clean: unknown }>()
  private ids: string[] = []
  private title: string | undefined
  private publishing: unknown
  private variables: unknown
  private docPath: string | undefined
  private initialized = false

  invalidate(): void {
    this.initialized = false
    this.byId.clear()
    this.ids = []
    this.title = undefined
    this.publishing = undefined
    this.variables = undefined
    this.docPath = undefined
  }

  /**
   * Computes a minimal delta relative to the previous committed snapshot (or a
   * full `reset: true` delta when uninitialized or when block ids are missing).
   * Returns `{ delta, changedCleanNodes }` where `changedCleanNodes` contains only
   * the newly sanitized blocks so callers can inspect changed image URLs in O(changed).
   */
  compute(
    doc: DeltaSnapshotInput,
    options?: { documentPath?: string; forceReset?: boolean },
  ): { delta: DocumentDeltaRequest; changedNodes: unknown[] } {
    const reset = !this.initialized || Boolean(options?.forceReset)
    const rawBlocks = doc.content as unknown[]
    const nextById = new Map<string, { raw: unknown; clean: unknown }>()
    const nextIds: string[] = []
    const updated: BlockPatch[] = []
    const changedNodes: unknown[] = []

    let canIncremental = !reset
    for (let i = 0; i < rawBlocks.length; i++) {
      const raw = rawBlocks[i]
      if (!raw || typeof raw !== "object") continue
      if (isTransientEditorNode(raw as Value[number])) continue
      const id = (raw as { id?: unknown }).id
      if (typeof id !== "string" || !id) {
        canIncremental = false
        continue
      }
      const prev = canIncremental ? this.byId.get(id) : undefined
      if (prev && prev.raw === raw) {
        nextById.set(id, prev)
        nextIds.push(id)
      } else {
        const cleaned = stripTransientEditorNodes([raw] as Value)[0]
        if (!cleaned) continue
        const patchIndex = nextIds.length
        nextById.set(id, { raw, clean: cleaned })
        nextIds.push(id)
        updated.push({ index: patchIndex, node: cleaned })
        changedNodes.push(cleaned)
      }
    }

    if (!canIncremental) {
      const cleanAll = stripTransientEditorNodes(rawBlocks as Value) as unknown[]
      nextById.clear()
      nextIds.length = 0
      const fullPatches: BlockPatch[] = []
      const fullNodes: unknown[] = []
      let synthetic = 0
      for (let i = 0; i < cleanAll.length; i++) {
        const clean = cleanAll[i]
        const raw = rawBlocks[i]
        const id = typeof (clean as { id?: unknown })?.id === "string" && (clean as { id: string }).id
          ? (clean as { id: string }).id
          : `__idx_${synthetic++}`
        nextById.set(id, { raw, clean })
        nextIds.push(id)
        fullPatches.push({ index: i, node: clean })
        fullNodes.push(clean)
      }
      const delta: DocumentDeltaRequest = {
        reset: true,
        ...(options?.documentPath !== undefined ? { documentPath: options.documentPath } : {}),
        order: nextIds,
        updated: fullPatches,
        title: doc.title ?? "",
        publishing: (doc.publishing ?? {}) as Record<string, unknown>,
        variables: (doc.variables ?? []) as unknown[],
      }
      this.commit(nextById, nextIds, doc, options?.documentPath)
      return { delta, changedNodes: fullNodes }
    }

    const sameOrder =
      nextIds.length === this.ids.length &&
      nextIds.every((id, i) => id === this.ids[i])

    const delta: DocumentDeltaRequest = {
      ...(options?.documentPath !== this.docPath ? { documentPath: options?.documentPath } : {}),
      ...(!sameOrder ? { order: nextIds } : {}),
      updated,
      ...(doc.title !== this.title ? { title: doc.title ?? "" } : {}),
      ...(doc.publishing !== this.publishing ? { publishing: (doc.publishing ?? {}) as Record<string, unknown> } : {}),
      ...(doc.variables !== this.variables ? { variables: (doc.variables ?? []) as unknown[] } : {}),
    }

    this.commit(nextById, nextIds, doc, options?.documentPath)
    return { delta, changedNodes }
  }

  private commit(
    byId: Map<string, { raw: unknown; clean: unknown }>,
    ids: string[],
    doc: DeltaSnapshotInput,
    docPath: string | undefined,
  ): void {
    this.byId = byId
    this.ids = ids
    this.title = doc.title
    this.publishing = doc.publishing
    this.variables = doc.variables
    this.docPath = docPath
    this.initialized = true
  }
}

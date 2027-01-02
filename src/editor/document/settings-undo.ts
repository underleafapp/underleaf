import type { PlateEditor } from "platejs/react"

import { useDocumentStore } from "./store"

/** Changes to the document's settings closer together than this (a slider dragged, a field typed in) are one undo step. */
const MERGE_MS = 700

let quiet = 0

/** Runs `change` without recording it as an undo step (undo and redo themselves, outside changes, loading). */
export function quietly<T>(change: () => T): T {
  quiet += 1
  try {
    return change()
  } finally {
    quiet -= 1
  }
}

type Settings = ReturnType<typeof snapshot>

function snapshot() {
  const state = useDocumentStore.getState()
  return { title: state.title, publishing: state.publishing, variables: state.variables }
}

/**
 * Makes changes to the document's settings (the Format tab, the name, variables) steps of the editor's own
 * undo history, so Cmd+Z takes them back like any edit. Each is an empty batch carrying the settings before and
 * after (`metadataUndo`, applied by `enableMetadataUndo`). Returns the unsubscribe.
 */
export function trackSettingsUndo(editor: PlateEditor): () => void {
  let previous: Settings = snapshot()
  let last: { batch: { metadataUndo: { before: Settings; after: Settings } }; at: number } | null = null
  return useDocumentStore.subscribe((state) => {
    const next = { title: state.title, publishing: state.publishing, variables: state.variables }
    if (next.title === previous.title && next.publishing === previous.publishing && next.variables === previous.variables) return
    const before = previous
    previous = next
    const history = editor.history as { undos: unknown[]; redos: unknown[] } | undefined
    if (quiet > 0 || !history) {
      last = null
      return
    }
    const now = Date.now()
    if (last && now - last.at < MERGE_MS && history.undos.at(-1) === last.batch) {
      last.batch.metadataUndo.after = next
      last.at = now
      return
    }
    const batch = { operations: [], selectionBefore: editor.selection, metadataUndo: { before, after: next } }
    history.undos.push(batch)
    if (history.undos.length > 1000) history.undos.splice(0, history.undos.length - 1000)
    history.redos.length = 0
    last = { batch, at: now }
    const candidate = editor as unknown as { onChange?: (opts: { value: unknown; operations: unknown[] }) => void }
    if (typeof candidate.onChange === 'function') {
      candidate.onChange({ value: editor.children, operations: [] })
    }
  })
}

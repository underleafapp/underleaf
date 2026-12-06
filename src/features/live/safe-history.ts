import { YjsEditor, yTextToSlateElement } from "@slate-yjs/core"
import { logger } from "@/lib/client-logger"

type HistoryEditor = YjsEditor & {
  children: unknown[]
  selection: unknown
  undo: () => void
  redo: () => void
  onChange: () => void
  tf: { deselect: () => void }
}

/**
 * Undo and redo that cannot break the editor. slate-yjs restores the caret
 * after a history step by resolving positions saved before the step; when the
 * step removed or rebuilt the nodes they point into (a block pasted, a list or
 * table undone) that lookup throws. The text itself is already restored by
 * then, so the error is dropped, the caret is cleared, and Slate is made to
 * match the room again if the two ever disagree.
 */
export function withSafeHistory<T>(editor: T): T {
  const e = editor as unknown as HistoryEditor
  for (const step of ["undo", "redo"] as const) {
    const run = e[step]
    e[step] = () => {
      try {
        run()
      } catch (error) {
        logger.warn(`[live] ${step} could not restore the caret`, { error: String(error) })
        resync(e)
      }
    }
  }
  return editor
}

function resync(e: HistoryEditor): void {
  try {
    const room = yTextToSlateElement(e.sharedRoot).children
    if (JSON.stringify(room) !== JSON.stringify(e.children)) e.children = room
  } catch (error) {
    logger.warn("[live] could not re-read the room after a history step", { error: String(error) })
  }
  try { e.tf.deselect() } catch { e.selection = null }
  e.onChange()
}

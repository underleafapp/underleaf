import type { PlateEditor } from "platejs/react"

type StackEditor = { undoManager?: { undoStack: unknown[]; redoStack: unknown[] }; history?: { undos: unknown[]; redos: unknown[] } }

/**
 * Whether undo or redo has anything to do. A file open in its room undoes
 * through the room's undo manager (which also covers the cover page, title
 * block and style); a browser draft uses Plate's own history.
 */
export function canUndoRedo(editor: PlateEditor, direction: "undo" | "redo"): boolean {
  const { undoManager, history } = editor as unknown as StackEditor
  if (undoManager) return (direction === "undo" ? undoManager.undoStack : undoManager.redoStack).length > 0
  return ((direction === "undo" ? history?.undos : history?.redos)?.length ?? 0) > 0
}

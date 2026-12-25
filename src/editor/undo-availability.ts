import type { PlateEditor } from "platejs/react"

/** Whether undo or redo has anything to do. */
export function canUndoRedo(editor: PlateEditor, direction: "undo" | "redo"): boolean {
  return ((direction === "undo" ? editor.history?.undos : editor.history?.redos)?.length ?? 0) > 0
}

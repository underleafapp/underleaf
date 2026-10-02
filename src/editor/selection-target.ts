import type { PlateEditor } from 'platejs/react'

/** Track an async edit through Slate operations, and release refs on every exit. */
export function captureEditorTarget(editor: PlateEditor) {
  const selection = editor.selection
  const validPoint = (point: NonNullable<PlateEditor['selection']>['anchor']) =>
    Array.isArray(point?.path) && point.path.length > 0 && point.path.every(index => Number.isInteger(index) && index >= 0) && Number.isInteger(point.offset) && point.offset >= 0
  const snapshot = selection && validPoint(selection.anchor) && validPoint(selection.focus) ? {
    anchor: { path: [...selection.anchor.path], offset: selection.anchor.offset },
    focus: { path: [...selection.focus.path], offset: selection.focus.offset },
  } : null
  let ref: ReturnType<PlateEditor['api']['rangeRef']> | undefined
  let resolvable = !!snapshot
  try {
    if (snapshot) ref = editor.api?.rangeRef?.(snapshot, { affinity: 'inward' })
  } catch { resolvable = false }
  const anchorId = snapshot ? editor.children[snapshot.anchor.path[0]]?.id : undefined
  const focusId = snapshot ? editor.children[snapshot.focus.path[0]]?.id : undefined
  let released = false
  return {
    hadSelection: !!snapshot,
    resolve() {
      if (released || !resolvable) return null
      try {
        if (editor.api?.isReadOnly?.()) return null
        const range = ref ? ref.current : snapshot
        if (!range) return null
        if (editor.api?.hasPath && (!editor.api.hasPath(range.anchor.path) || !editor.api.hasPath(range.focus.path))) return null
        if (anchorId && editor.children[range.anchor.path[0]]?.id !== anchorId) return null
        if (focusId && editor.children[range.focus.path[0]]?.id !== focusId) return null
        return range
      } catch { return null }
    },
    release() {
      if (released) return
      released = true
      ref?.unref()
    },
  }
}

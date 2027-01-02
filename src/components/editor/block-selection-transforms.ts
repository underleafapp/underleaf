import { BlockSelectionPlugin } from '@platejs/selection/react'
import { PathApi, type Path, type SlateEditor, type TElement } from 'platejs'
import type { PlateEditor } from 'platejs/react'

import { holdCaretUntilPainted } from '@/components/editor/hold-caret'

export function selectedEntries(editor: SlateEditor) {
  const ids = editor.getOption(BlockSelectionPlugin, 'selectedIds') as Set<string> | undefined
  if (!ids?.size) return []
  return [...editor.api.nodes<TElement>({ at: [], match: (node) => ids.has((node as TElement).id as string) })]
}

/** Restore the caret at the gap after cutting or deleting a block selection. */
export function caretAtGap(editor: PlateEditor, gap: Path): void {
  const before = gap.at(-1)! > 0 ? PathApi.previous(gap) : undefined
  const after = editor.api.node(gap) ? gap : undefined
  const hasText = (path: Path | undefined) => path !== undefined && !editor.api.isVoid(editor.api.node<TElement>(path)![0])
  const at = hasText(before) ? editor.api.end(before!)
    : hasText(after) ? editor.api.start(after!)
      : before ? editor.api.end(before) : editor.api.start(after ?? [])
  if (!at) return
  editor.tf.select(at)
  editor.meta._forceFocus = true
  try { editor.tf.focus() } finally { editor.meta._forceFocus = undefined }
  holdCaretUntilPainted(editor)
}

export function removeSelected(editor: PlateEditor): void {
  const entries = selectedEntries(editor)
  if (entries.length === 0) return
  editor.tf.withoutNormalizing(() => {
    for (const [, path] of [...entries].reverse()) editor.tf.removeNodes({ at: path })
  })
  editor.getApi(BlockSelectionPlugin).blockSelection.deselect()
  caretAtGap(editor, entries[0]![1])
}

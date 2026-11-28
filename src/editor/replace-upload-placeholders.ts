import { withHistoryMark } from '@platejs/media/react'
import type { TElement } from 'platejs'
import type { PlateEditor } from 'platejs/react'
import { collectNodeIds, uniqueNodeId } from './document/node-utils'

/** A picker selection is one undoable edit, including the current placeholder. */
export function replaceUploadPlaceholders(editor: PlateEditor, element: TElement, files: File[]): Array<{ id: string; file: File }> {
  const path = editor.api.findPath(element)
  if (!path || !files.length) return []
  const usedIds = collectNodeIds(editor.children)
  const uploads = files.map((file, index) => {
    const id = index === 0 ? String(element.id) : uniqueNodeId(usedIds)
    usedIds.add(id)
    return { id, file }
  })
  editor.tf.withNewBatch(() => withHistoryMark(editor, () => editor.tf.withoutNormalizing(() => {
    editor.tf.removeNodes({ at: path })
    editor.tf.insertNodes(uploads.map(upload => ({ id: upload.id, type: 'placeholder', mediaType: 'img', children: [{ text: '' }] })), { at: path })
  })))
  return uploads
}

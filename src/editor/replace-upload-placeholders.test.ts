import { expect, it } from 'vitest'
import { createPlateEditor } from 'platejs/react'
import { ImagePlugin, PlaceholderPlugin, updateUploadHistory } from '@platejs/media/react'
import { replaceUploadPlaceholders } from './replace-upload-placeholders'

it('B69: a multi-file picker is one undoable edit after asynchronous uploads finish out of order', () => {
  const placeholder = { id: 'picker', type: 'placeholder', mediaType: 'img', children: [{ text: '' }] }
  const editor = createPlateEditor({ plugins: [PlaceholderPlugin, ImagePlugin], value: [placeholder, { id: 'after', type: 'p', children: [{ text: 'After' }] }] })
  const files = [new File(['first'], 'first.png', { type: 'image/png' }), new File(['second'], 'second.png', { type: 'image/png' })]
  const uploads = replaceUploadPlaceholders(editor, editor.children[0], files)
  expect(uploads).toHaveLength(2)
  for (const upload of [...uploads].reverse()) {
    const node = { id: upload.id, type: 'img', url: `/${upload.file.name}`, placeholderId: upload.id, children: [{ text: '' }] }
    const entry = editor.api.node({ at: [], match: n => n.id === upload.id })!
    editor.tf.withoutSaving(() => {
      editor.tf.removeNodes({ at: entry[1] })
      editor.tf.insertNodes(node, { at: entry[1] })
      updateUploadHistory(editor, node)
    })
  }
  expect(editor.children.filter(node => node.type === 'img')).toHaveLength(2)
  editor.tf.undo()
  expect(editor.children).toEqual([placeholder, { id: 'after', type: 'p', children: [{ text: 'After' }] }])
  editor.tf.redo()
  expect(editor.children.filter(node => node.type === 'img')).toHaveLength(2)
})

import { createPlateEditor } from 'platejs/react'
import { ColumnItemPlugin, ColumnPlugin } from '@platejs/layout/react'
import { unwrapColumnGroup } from './column-transforms'

const p = (id: string, text: string) => ({ id, type: 'p', children: [{ text }] })

it('stacks a side-by-side row as ordinary blocks, dropping empty columns', () => {
  const editor = createPlateEditor({ plugins: [ColumnPlugin, ColumnItemPlugin], value: [{ id: 'g', type: 'column_group', children: [
    { id: 'l', type: 'column', width: '33.33%', children: [p('a', 'Left')] },
    { id: 'm', type: 'column', width: '33.33%', children: [p('e', '')] },
    { id: 'r', type: 'column', width: '33.33%', children: [p('b', 'Right')] },
  ] }, p('after', 'After')] })
  unwrapColumnGroup(editor, [0])
  expect(editor.children.map((node) => [node.type, node.id])).toEqual([['p', 'a'], ['p', 'b'], ['p', 'after']])
})

it('leaves one empty paragraph when every column is empty', () => {
  const editor = createPlateEditor({ plugins: [ColumnPlugin, ColumnItemPlugin], value: [{ id: 'g', type: 'column_group', children: [
    { id: 'l', type: 'column', width: '50%', children: [p('a', '')] },
    { id: 'r', type: 'column', width: '50%', children: [p('b', '')] },
  ] }] })
  unwrapColumnGroup(editor, [0])
  expect(editor.children).toHaveLength(1)
  expect(editor.children[0]!.type).toBe('p')
})

import { expect, it } from 'vitest'
import { createPlateEditor } from 'platejs/react'
import { pasteTableText } from './paste-table'

it.each([{ colspan: 2, rowspan: 2 }, { attributes: { colspan: '2', rowspan: '2' } }])('B07: rectangular paste unmerges %j, keeps other cells and undoes in one step', spans => {
  let sequence = 0
  const freshId = () => `fresh-${sequence++}`
  const p = (text: string) => ({ id: freshId(), type: 'p', children: [{ text }] })
  const cell = (text: string, extra = {}) => ({ id: freshId(), type: 'td', ...extra, children: [p(text)] })
  const table = { id: 'table', type: 'table', children: [
    { id: 'row-1', type: 'tr', children: [cell('Merged', spans), cell('Keep')] },
    { id: 'row-2', type: 'tr', children: [cell('Keep below')] },
  ] }
  const original = structuredClone(table)
  const editor = createPlateEditor({ value: [table] })
  editor.tf.select({ path: [0, 0, 0, 0, 0], offset: 0 })
  pasteTableText(editor, [['A', 'B'], ['C', 'D']], editor.children[0], [0], [0, 0, 0, 0, 0], freshId)
  const rows = editor.children[0].children as any[]
  expect(rows.map(row => row.children.map((item: any) => item.children[0].children[0].text))).toEqual([
    ['A', 'B', 'Keep'], ['C', 'D', 'Keep below'],
  ])
  expect(rows[0].children[0]).not.toHaveProperty('colspan')
  expect(rows[0].children[0]).not.toHaveProperty('rowspan')
  const ids: string[] = []
  const visit = (node: any) => { if (node.id) ids.push(node.id); node.children?.forEach(visit) }
  visit(editor.children[0])
  expect(new Set(ids).size).toBe(ids.length)
  editor.tf.undo()
  expect(editor.children).toEqual([original])
  editor.tf.redo()
  expect(editor.children[0].children).toHaveLength(2)
})

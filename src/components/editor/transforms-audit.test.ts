import { describe, expect, it, vi } from 'vitest'
import { createPlateEditor } from 'platejs/react'
import { BaseCodeBlockPlugin } from '@platejs/code-block'
import { BlockSelectionPlugin } from '@platejs/selection/react'
import { getBlockType, insertBlock, insertionAfterCurrentTopLevelBlock, moveSelectedBlocks, setBlockType } from './transforms'
const p = (id: string, text = id) => ({ id, type: 'p', children: [{ text }] })
const editorAt = (nodes = [p('a'), p('b'), p('c')]) => {
  const editor = createPlateEditor({ plugins: [BaseCodeBlockPlugin], value: nodes })
  editor.tf.select({ path: [0, 0], offset: 0 })
  return editor
}
describe('Editor block transform audit', () => {
  it('T01: recognizes non-decimal ordered list styles', () => expect(getBlockType({ ...p('p'), listStyleType: 'lower-roman' })).toBe('decimal'))
  it('T02: converts the explicit code target rather than the current caret block', () => {
    const editor = editorAt()
    setBlockType(editor, 'code_block', { at: [1] })
    expect(editor.children[0].type).toBe('p')
    expect(editor.children[1].type).toBe('code_block')
  })
  it('T03: an invalid explicit target does not modify the current selection', () => {
    const editor = editorAt()
    setBlockType(editor, 'h1', { at: [99] })
    expect(editor.children[0].type).toBe('p')
  })
  it('T04: custom insertion in a nested block anchors after its top-level container', () => {
    const editor = editorAt([{ id: 'quote', type: 'blockquote', children: [p('inner')] }, p('after')] as any)
    editor.tf.select({ path: [0, 0, 0], offset: 0 })
    expect(insertionAfterCurrentTopLevelBlock(editor)).toEqual({ afterId: 'quote' })
  })
  it('T05: changing list style preserves nesting depth', () => {
    const editor = editorAt([{ ...p('a'), indent: 3, listStyleType: 'disc' }])
    setBlockType(editor, 'decimal')
    expect(editor.children[0].indent).toBe(3)
  })
  it('T06: removing list formatting removes numbering restarts', () => {
    const editor = editorAt([{ ...p('a'), indent: 1, listStyleType: 'decimal', listStart: 5, listRestart: 5, listRestartPolite: 5 }])
    setBlockType(editor, 'p')
    for (const key of ['listStart', 'listRestart', 'listRestartPolite']) expect(editor.children[0][key]).toBeUndefined()
  })
  it('T07: single block-selection quote conversion uses the selected block', () => {
    const editor = editorAt()
    const getApi = editor.getApi.bind(editor)
    vi.spyOn(editor, 'getApi').mockImplementation((plugin: any) => plugin === BlockSelectionPlugin ? { blockSelection: { getNodes: () => [[editor.children[1], [1]]] } } as any : getApi(plugin))
    setBlockType(editor, 'blockquote')
    expect(editor.children[0].type).toBe('p')
    expect(editor.children[1].type).toBe('blockquote')
  })
  it('T08: moving an expanded text selection moves all intersected blocks', () => {
    const editor = editorAt()
    editor.tf.select({ anchor: { path: [0, 0], offset: 0 }, focus: { path: [1, 0], offset: 1 } })
    moveSelectedBlocks(editor, 'down')
    expect(editor.children.map(n => n.id)).toEqual(['c', 'a', 'b'])
  })
})

it('B08: a block selected before dragging moves using its current stable identity', () => {
  const editor = editorAt()
  const selected = editor.children[0]
  editor.tf.moveNodes({ at: [0], to: [2] })
  const api = editor.getApi.bind(editor)
  vi.spyOn(editor, 'getApi').mockImplementation((plugin: any) => plugin === BlockSelectionPlugin ? { blockSelection: { getNodes: () => [[selected, [0]]], set: vi.fn() } } as any : api(plugin))
  moveSelectedBlocks(editor, 'up')
  expect(editor.children.map(node => node.id)).toEqual(['b', 'a', 'c'])
})

it('T20: a chart typed into an empty paragraph replaces it and leaves the caret in a paragraph after it', () => {
  let next = 0
  const uuid = vi.spyOn(crypto, 'randomUUID').mockImplementation(() => `00000000-0000-4000-8000-${String(next++).padStart(12, '0')}` as ReturnType<typeof crypto.randomUUID>)
  const editor = editorAt([p('a'), p('slash', ''), p('end')])
  editor.tf.select({ path: [1, 0], offset: 0 })
  insertBlock(editor, 'barchart', { upsert: true })
  expect(editor.children.map((node) => node.type)).toEqual(['p', 'barchart', 'p', 'p'])
  expect(editor.selection?.anchor.path).toEqual([2, 0])
  insertBlock(editor, 'mermaid', { upsert: true })
  expect(editor.children.map((node) => node.type)).toEqual(['p', 'barchart', 'mermaid', 'p', 'p'])
  uuid.mockRestore()
})

it('R5-08: moving a block from the caret keeps the caret in its text, so typing goes on there', () => {
  const editor = editorAt()
  editor.tf.select({ path: [1, 0], offset: 1 })
  moveSelectedBlocks(editor, 'up')
  expect(editor.children.map((node) => node.id)).toEqual(['b', 'a', 'c'])
  expect(editor.selection?.anchor).toEqual({ path: [0, 0], offset: 1 })
  moveSelectedBlocks(editor, 'down')
  expect(editor.children.map((node) => node.id)).toEqual(['a', 'b', 'c'])
  expect(editor.selection?.anchor.path).toEqual([1, 0])
})

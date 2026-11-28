import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPlateEditor } from 'platejs/react'
vi.mock('@platejs/math', async () => {
  const { createSlatePlugin } = await import('@platejs/core')
  return { BaseEquationPlugin: createSlatePlugin({ key: 'equation' }), BaseInlineEquationPlugin: createSlatePlugin({ key: 'inline_equation' }), MathRules: { markdown: () => [] }, getEquationHtml: () => '' }
})
import { executeAiGenerateBelow, executeAiTransform, requestInlineAi } from './transforms'
import { collectNodeIds, documentNodeText } from '../document/node-utils'
const p = (id: string, text: string) => ({ id, type: 'p', children: [{ text }] })
const makeEditor = () => {
  const editor = createPlateEditor({ value: [p('original', 'abcDEFghi'), p('other', 'untouched')] })
  editor.tf.select({ anchor: { path: [0, 0], offset: 3 }, focus: { path: [0, 0], offset: 6 } })
  return editor
}
function response(result: unknown) { return new Response(JSON.stringify({ result }), { status: 200, headers: { 'Content-Type': 'application/json' } }) }
function defer() {
  let resolve!: (value: Response) => void
  const promise = new Promise<Response>(r => { resolve = r })
  vi.stubGlobal('fetch', vi.fn(() => promise))
  return resolve
}
afterEach(() => vi.unstubAllGlobals())
describe('Inline AI editor audit', () => {
  it('A01: replacing a selection does not delete the following text twice', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response('X')))
    const editor = makeEditor()
    await executeAiTransform(editor, { action: 'rewrite' })
    expect(documentNodeText(editor.children[0])).toBe('abcXghi')
    expect(editor.api.rangeRefs().size).toBe(0)
    editor.tf.undo()
    expect(documentNodeText(editor.children[0])).toBe('abcDEFghi')
  })
  it('A02: tracks the original range when preceding blocks are inserted', async () => {
    const resolve = defer()
    const editor = makeEditor()
    const work = executeAiTransform(editor, { action: 'rewrite' })
    editor.tf.insertNodes(p('new', 'keep me'), { at: [0] })
    resolve(response('X'))
    await work
    expect(documentNodeText(editor.children[0])).toBe('keep me')
    expect(documentNodeText(editor.children[1])).toBe('abcXghi')
  })
  it('A03: deleting the target cancels an in-flight rewrite', async () => {
    const resolve = defer()
    const editor = makeEditor()
    const work = executeAiTransform(editor, { action: 'rewrite' })
    editor.tf.removeNodes({ at: [0] })
    editor.tf.select({ path: [0, 0], offset: 0 })
    resolve(response('X'))
    await work
    expect(documentNodeText(editor.children)).toBe('untouched')
  })
  it('A04: generation below does not split the current paragraph', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response('Generated')))
    const editor = makeEditor()
    editor.tf.collapse({ edge: 'start' })
    await executeAiGenerateBelow(editor, 'continue')
    expect(editor.children.map(documentNodeText)).toEqual(['abcDEFghi', 'Generated', 'untouched'])
  }, 15_000)
  it('A05: generation below stays anchored when the caret moves during the request', async () => {
    const resolve = defer()
    const editor = makeEditor()
    const work = executeAiGenerateBelow(editor, 'continue')
    editor.tf.select({ path: [1, 0], offset: 9 })
    resolve(response('Generated'))
    await work
    expect(editor.children.map(documentNodeText)).toEqual(['abcDEFghi', 'Generated', 'untouched'])
  })
  it('A06: rejects a non-string server result', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ text: 'wrong shape' })))
    await expect(requestInlineAi('source', { action: 'rewrite' })).rejects.toThrow(/result/i)
  })
  it('A07: generated custom nodes cannot reuse document IDs', async () => {
    const encoded = btoa(JSON.stringify({ id: 'other', type: 'toggle', children: [p('original', 'Generated')] }))
    vi.stubGlobal('fetch', vi.fn(async () => response(`<underleaf-toggle data-underleaf="${encoded}" />`)))
    const editor = makeEditor()
    await executeAiGenerateBelow(editor, 'continue')
    const ids: string[] = []
    const visit = (node: any) => { if (node.id) ids.push(node.id); node.children?.forEach(visit) }
    editor.children.forEach(visit)
    expect(collectNodeIds(editor.children).size).toBe(ids.length)
  })
})


describe('Async AI compatibility guards', () => {
  it('releases the tracked range when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const editor = makeEditor()
    await expect(executeAiTransform(editor, { action: 'rewrite' })).rejects.toThrow('offline')
    expect(editor.api.rangeRefs().size).toBe(0)
  })
  it('does not overwrite a selection edited while the request was running', async () => {
    const resolve = defer()
    const editor = makeEditor()
    const work = executeAiTransform(editor, { action: 'rewrite' })
    editor.tf.insertText('Changed', { at: editor.selection! })
    resolve(response('X'))
    await work
    expect(documentNodeText(editor.children[0])).toBe('abcChangedghi')
    expect(editor.api.rangeRefs().size).toBe(0)
  })
  it('undoes a rich rewrite as one edit while preserving surrounding text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response('**X**')))
    const editor = makeEditor()
    await executeAiTransform(editor, { action: 'rewrite' })
    expect(documentNodeText(editor.children[0])).toBe('abcXghi')
    editor.tf.undo()
    expect(documentNodeText(editor.children[0])).toBe('abcDEFghi')
  })
})

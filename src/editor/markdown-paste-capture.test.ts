import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPlateEditor } from 'platejs/react'
import type { ClipboardEvent } from 'react'
import { captureMarkdownPaste, countHtmlElements, MAX_PASTED_HTML_ELEMENTS } from './markdown-paste-capture'

const { handle } = vi.hoisted(() => ({ handle: vi.fn() }))
vi.mock('./markdown-paste', () => ({ planPaste: handle, pasteFallback: vi.fn() }))

function editor() {
  const value = createPlateEditor({ value: [
    { id: 'first', type: 'p', children: [{ text: 'one' }] },
    { id: 'second', type: 'p', children: [{ text: 'two' }] },
  ] })
  value.tf.select({ path: [0, 0], offset: 1 })
  return value
}

function event(data = '**bold**', html = '') {
  const values = new Map([['text/plain', data], ['text/html', html]])
  return {
    target: document.createElement('div'),
    clipboardData: { files: [], types: [...values.keys()], getData: (type: string) => values.get(type) ?? '' },
    preventDefault: vi.fn(), stopPropagation: vi.fn(),
    expire: () => values.clear(),
  } as unknown as ClipboardEvent<HTMLDivElement> & { expire(): void }
}

beforeEach(() => {
  handle.mockReset().mockReturnValue(() => () => {})
  vi.stubGlobal('DataTransfer', class {
    data = new Map<string, string>()
    setData(type: string, text: string) { this.data.set(type, text) }
    getData(type: string) { return this.data.get(type) ?? '' }
  })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('lazy Markdown clipboard capture', () => {
  it('owns the event and snapshots data before loading the codec', async () => {
    const e = editor(), paste = event()
    const pending = captureMarkdownPaste(paste, e)
    expect(paste.preventDefault).toHaveBeenCalledOnce()
    expect(paste.stopPropagation).toHaveBeenCalledOnce()
    paste.expire()
    await pending
    const [captured] = handle.mock.calls[0]
    expect(captured.values.get('text/plain')).toBe('**bold**')
    expect(captured.claimPlainText).toBe(true)
    expect(e.api.rangeRefs().size).toBe(0)
  })

  it('tracks the original caret when it moves before the lazy import resolves', async () => {
    const e = editor()
    const pending = captureMarkdownPaste(event(), e)
    e.tf.select({ path: [1, 0], offset: 2 })
    await pending
    expect(handle.mock.calls[0][0].selection.anchor).toEqual({ path: [0, 0], offset: 1 })
    expect(e.selection?.anchor.path).toEqual([1, 0])
  })

  it('cancels conversion when the original block is removed during loading', async () => {
    const e = editor()
    const pending = captureMarkdownPaste(event(), e)
    e.tf.removeNodes({ at: [0] })
    await pending
    expect(handle).not.toHaveBeenCalled()
    expect(e.api.rangeRefs().size).toBe(0)
    expect(e.children[0].children).toEqual([{ text: 'two' }])
  })

  it('hands semantic HTML to native Plate insertion at the original caret', async () => {
    const e = editor(), insert = vi.spyOn(e.tf, 'insertData').mockImplementation(() => {})
    handle.mockReturnValue(null)
    const pending = captureMarkdownPaste(event('bold', '<b>bold</b>'), e)
    e.tf.select({ path: [1, 0], offset: 2 })
    await pending
    expect(insert.mock.calls[0][0].getData('text/html')).toBe('<b>bold</b>')
    expect(e.selection?.anchor).toEqual({ path: [0, 0], offset: 1 })
    expect(e.api.rangeRefs().size).toBe(0)
  })

  it('falls back to native insertion if loading or conversion fails', async () => {
    const e = editor(), insert = vi.spyOn(e.tf, 'insertData').mockImplementation(() => {})
    handle.mockImplementation(() => { throw new Error('conversion failed') })
    await captureMarkdownPaste(event('source'), e)
    expect(insert.mock.calls[0][0].getData('text/plain')).toBe('source')
    expect(e.api.rangeRefs().size).toBe(0)
  })

  it('does not replay the clipboard when a later operation fails after insertion', async () => {
    const e = editor()
    const { pasteFallback } = await import('./markdown-paste')
    const native = vi.spyOn(e.tf, 'insertData')
    handle.mockReturnValue(() => () => {
      e.tf.insertText('inserted')
      throw new Error('metadata rejected')
    })
    await captureMarkdownPaste(event('source'), e)
    expect(e.children[0].children).toEqual([{ text: 'oinsertedne' }])
    expect(pasteFallback).not.toHaveBeenCalled()
    expect(native).not.toHaveBeenCalled()
    expect(e.api.rangeRefs().size).toBe(0)
  })

  it('cancels a decoded paste when its target disappeared during decoding', async () => {
    const e = editor(), insert = vi.fn()
    handle.mockReturnValue(async () => {
      e.tf.removeNodes({ at: [0] })
      return insert
    })
    await captureMarkdownPaste(event('source'), e)
    expect(insert).not.toHaveBeenCalled()
    expect(e.api.rangeRefs().size).toBe(0)
  })

  it('leaves native fragments and input controls to their original handler', async () => {
    const e = editor(), native = event('copied', '<div data-slate-fragment="encoded">copied</div>')
    expect(await captureMarkdownPaste(native, e)).toBe(false)
    expect(native.preventDefault).not.toHaveBeenCalled()
    const input = event()
    Object.defineProperty(input, 'target', { value: document.createElement('textarea') })
    expect(await captureMarkdownPaste(input, e)).toBe(false)
    expect(handle).not.toHaveBeenCalled()
  })

  it('leaves file clipboard items to native upload handling even without a File list', async () => {
    const paste = event()
    Object.defineProperty(paste.clipboardData, 'items', { value: [{ kind: 'file' }] })
    expect(await captureMarkdownPaste(paste, editor())).toBe(false)
    expect(paste.preventDefault).not.toHaveBeenCalled()
  })

  it('does not insert if the editor becomes read-only while loading', async () => {
    const e = editor(), readonly = vi.spyOn(e.api, 'isReadOnly').mockReturnValue(false)
    const pending = captureMarkdownPaste(event(), e)
    readonly.mockReturnValue(true)
    await pending
    expect(handle).not.toHaveBeenCalled()
    expect(e.api.rangeRefs().size).toBe(0)
  })
})

describe('oversized HTML pastes', () => {
  it('counts the elements the HTML opens, and stops counting past the limit', () => {
    expect(countHtmlElements('<table><tr><td>a</td><td>b</td></tr></table> 1 < 2 <br/>')).toBe(5)
    expect(countHtmlElements('<td>x</td>'.repeat(50_000))).toBe(MAX_PASTED_HTML_ELEMENTS + 1)
  })

  it('refuses a paste with more elements than a document can hold, without inserting anything', async () => {
    const target = editor()
    const big = `<table>${'<tr><td>x</td></tr>'.repeat(MAX_PASTED_HTML_ELEMENTS)}</table>`
    const paste = event('x', big)
    expect(await captureMarkdownPaste(paste, target)).toBe(true)
    expect(paste.preventDefault).toHaveBeenCalled()
    expect(handle).not.toHaveBeenCalled()
    expect(target.children.map((node) => node.id)).toEqual(['first', 'second'])
  })
})

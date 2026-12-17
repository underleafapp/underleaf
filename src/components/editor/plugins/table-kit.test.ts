import { describe, expect, it } from 'vitest'
import { createSlateEditor } from 'platejs'
import { BaseTablePlugin } from '@platejs/table'
import { BaseLinkPlugin } from '@platejs/link'

import { wrapCellText } from './table-kit'

describe('wrapCellText', () => {
  const editor = createSlateEditor({ plugins: [BaseTablePlugin, BaseLinkPlugin] })

  it('puts the bare text and inline nodes of a pasted cell in a paragraph, once per run', () => {
    const fragment = [{
      type: 'table',
      children: [{
        type: 'tr',
        children: [
          { type: 'td', children: [{ text: 'plain' }] },
          { type: 'th', children: [{ text: 'a ' }, { type: 'a', url: 'https://x.org', children: [{ text: 'link' }] }, { type: 'p', children: [{ text: 'block' }] }, { text: 'tail' }] },
          { type: 'td', children: [{ type: 'p', children: [{ text: 'already' }] }] },
          { type: 'td', children: [] },
        ],
      }],
    }]
    const [table] = wrapCellText(editor, fragment as never) as never as [{ children: [{ children: Array<{ children: unknown[] }> }] }]
    const [plain, mixed, already, empty] = table.children[0].children
    expect(plain.children).toEqual([{ type: 'p', children: [{ text: 'plain' }] }])
    expect(mixed.children).toEqual([
      { type: 'p', children: [{ text: 'a ' }, { type: 'a', url: 'https://x.org', children: [{ text: 'link' }] }] },
      { type: 'p', children: [{ text: 'block' }] },
      { type: 'p', children: [{ text: 'tail' }] },
    ])
    expect(already.children).toEqual([{ type: 'p', children: [{ text: 'already' }] }])
    expect(empty.children).toEqual([{ type: 'p', children: [{ text: '' }] }])
  })

  it('leaves other nodes as they are', () => {
    const nodes = [{ type: 'p', children: [{ text: 'x' }] }, { text: 'y' }]
    expect(wrapCellText(editor, nodes as never)).toEqual(nodes)
  })
})

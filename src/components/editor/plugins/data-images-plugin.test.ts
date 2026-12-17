import { describe, expect, it } from 'vitest'
import type { Descendant } from 'platejs'
import { dataUrlBytes, MAX_PASTED_IMAGE_BYTES, takeDataImages } from './data-images-plugin'

describe('pasted data: pictures', () => {
  it('measures a base64 payload', () => {
    expect(dataUrlBytes('data:image/png;base64,AAAA')).toBe(3)
  })

  it('leaves out pictures over the limit and gives the rest an id to store them by', () => {
    const big = `data:image/png;base64,${'A'.repeat(Math.ceil((MAX_PASTED_IMAGE_BYTES * 4) / 3) + 8)}`
    const fragment = [
      { type: 'p', children: [{ text: 'before' }] },
      { type: 'img', url: big, children: [{ text: '' }] },
      { type: 'column_group', children: [{ type: 'column', children: [{ type: 'img', url: 'data:image/png;base64,iVBORw0K', children: [{ text: '' }] }] }] },
      { type: 'img', url: 'pic.assets/a.png', children: [{ text: '' }] },
    ] as unknown as Descendant[]
    const pending: { id: string; url: string }[] = []
    const dropped = { count: 0 }
    const kept = takeDataImages(fragment, pending, dropped)
    expect(dropped.count).toBe(1)
    expect(kept).toHaveLength(3)
    expect(pending).toHaveLength(1)
    expect(JSON.stringify(kept)).toContain(pending[0].id)
  })
})

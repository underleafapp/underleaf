import { afterEach, expect, it, vi } from 'vitest'
import { htmlFontCss } from './html-fonts'
afterEach(() => vi.unstubAllGlobals())
it('B49: packages the selected document and node fonts as offline data URLs', async () => {
  const fetcher = vi.fn(async (_path: string) => ({ ok: true, arrayBuffer: async () => new Uint8Array([1,2,3]).buffer }))
  vi.stubGlobal('fetch', fetcher)
  const css = await htmlFontCss([{ type: 'p', fontFamily: 'caveat', children: [{ text: 'Handwriting' }] }], 'inter')
  expect(css).toContain('font-family:"Inter"')
  expect(css).toContain('font-family:"Caveat"')
  expect(css).toContain('src:url(data:font/ttf;base64,AQID)')
  expect(css).toContain('font-weight:700')
  expect(fetcher.mock.calls.every(call => String(call[0]).startsWith('/fonts/catalog/'))).toBe(true)
})
it('B49: default Roman fonts are packaged and unavailable fonts fail visibly', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
  await expect(htmlFontCss()).rejects.toThrow('Latin Modern Roman font')
})

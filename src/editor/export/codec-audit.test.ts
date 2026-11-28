import { describe, expect, it, vi } from 'vitest'
import type { Value } from 'platejs'
vi.mock('@platejs/math', async () => {
  const { createSlatePlugin } = await import('@platejs/core')
  return { BaseEquationPlugin: createSlatePlugin({ key: 'equation' }), BaseInlineEquationPlugin: createSlatePlugin({ key: 'inline_equation' }), MathRules: { markdown: () => [] }, getEquationHtml: () => '' }
})
import { canonicalizeForCodec, plateValueToDocumentIr } from './document-ir'
import { markdownToPlateValue as parse, plateToMarkdown as serialize } from './markdown'
import { documentNodeText } from '../document/node-utils'
import { CONTENT_SCHEMA } from '../document/schema'

const p = (text: string) => ({ type: 'p', children: [{ text }] })
const custom = (node: unknown) => `<underleaf-toggle data-underleaf="${btoa(JSON.stringify(node))}" />`
const toggle = { id: 'toggle', type: 'toggle', children: [p('Details')] }
describe('Markdown codec audit', () => {
  it('M01: leaves encoded custom tags inside code untouched', () => {
    const tag = custom(toggle)
    expect(documentNodeText(parse('```html\n' + tag + '\n```'))).toBe(tag)
    expect(documentNodeText(parse('`' + tag + '`'))).toBe(tag)
  })
  it('M02: preserves corrupt custom payloads as literal source', () => {
    for (const payload of ['YWJj', '!not-base64!', '']) {
      const source = `<underleaf-toggle data-underleaf="${payload}" />`
      expect(documentNodeText(parse(source))).toBe(source)
    }
  })
  it('M03: restores adjacent custom blocks independently', () => {
    const result = parse(custom(toggle) + '\n' + custom(toggle))
    expect(result.map(n => n.type)).toEqual(['toggle', 'toggle'])
  })
  it('M04: validates custom descendants before admitting them to the editor', () => {
    const source = custom({ type: 'toggle', children: [{ type: 'p', children: [{ text: 42 }] }] })
    expect(CONTENT_SCHEMA.safeParse(parse(source)).success).toBe(true)
    expect(documentNodeText(parse(source))).toBe(source)
  })
  it('M05: a callout attribute cannot override its node type', () => {
    expect(parse('<callout type="img">\n\nHello\n\n</callout>')[0].type).toBe('callout')
  })
  it('M06: a normal list item following a checkbox stays a bullet', () => {
    const result = parse('- [x] done\n- ordinary')
    expect(result[1].listStyleType).toBe('disc')
    expect(result[1].checked).toBeUndefined()
  })
  it('M07: preserves GFM table column alignment on import and export', () => {
    const result = parse('| Left | Right |\n| :--- | ---: |\n| a | b |')
    const row = result[0].children[0] as any
    expect(row.children.map((cell: any) => cell.children[0].align)).toEqual(['left', 'right'])
    expect(serialize(result)).toMatch(/\| :?-+:? \| -+: \|/)
  })
  it('M08: preserves Markdown link titles', () => {
    const result = parse('[label](https://example.com "Tooltip")')
    expect(result[0].children[0]).toMatchObject({ title: 'Tooltip' })
    expect(serialize(result)).toContain('"Tooltip"')
  })
  it('M09: preserves fenced-code metadata', () => {
    const result = parse('```ts title="sample.ts"\nconst x = 1\n```')
    expect(result[0].meta).toBe('title="sample.ts"')
    expect(serialize(result)).toContain('ts title="sample.ts"')
  })
})

describe('Codec IR audit', () => {
  it('I01: preserves rich image captions', () => {
    const source = [{ id: 'image', type: 'img', url: '/a.png', caption: [{ text: 'Bold', bold: true }, { type: 'a', url: '/credit', children: [{ text: 'credit' }] }], children: [{ text: '' }] }] as Value
    expect(canonicalizeForCodec(source)[0].caption).toEqual(source[0].caption)
  })
  it('I02: preserves code-line identities', () => {
    const source = [{ id: 'code', type: 'code_block', lang: 'ts', children: [{ id: 'line', type: 'code_line', children: [{ text: 'x' }] }] }] as Value
    expect(canonicalizeForCodec(source)[0].children[0].id).toBe('line')
  })
  it('I03: preserves code-line and leaf metadata', () => {
    const source = [{ id: 'code', type: 'code_block', lang: 'ts', children: [{ id: 'line', type: 'code_line', custom: 'line-meta', children: [{ text: 'x', bold: true }] }] }] as Value
    expect(canonicalizeForCodec(source)).toEqual(source)
  })
  it('I04: does not overwrite a distinct image preview', () => {
    const source = [{ id: 'image', type: 'img', url: '/full.png', preview: 'blob:thumbnail', children: [{ text: '' }] }] as Value
    expect(canonicalizeForCodec(source)[0].preview).toBe('blob:thumbnail')
  })
  it('I05: empty code blocks contain an editable code line', () => {
    const result = canonicalizeForCodec([{ id: 'code', type: 'code_block', children: [] }] as Value)
    expect(result[0].children).toEqual([{ type: 'code_line', children: [{ text: '' }] }])
  })
  it('I06: circle, square and task lists are not ordered lists in the IR', () => {
    for (const style of ['circle', 'square', 'todo']) {
      expect(plateValueToDocumentIr([{ id: style, ...p('item'), listStyleType: style }] as Value)[0]).toMatchObject({ ordered: false })
    }
  })
  it('I07: wraps inline quote links with adjacent text', () => {
    const result = canonicalizeForCodec([{ id: 'quote', type: 'blockquote', children: [{ text: 'See ' }, { type: 'a', url: '/a', children: [{ text: 'source' }] }] }] as Value)
    expect(result[0].children).toHaveLength(1)
    expect((result[0].children[0] as any).children).toHaveLength(2)
  })
  it('I08: excludes non-finite numbers from JSON metadata', () => {
    expect(plateValueToDocumentIr([{ id: 'p', ...p('text'), score: Infinity }] as Value)[0].attributes?.score).toBeUndefined()
  })
})


describe('Codec compatibility guards', () => {
  it('normalizes plain string image captions for Markdown export', () => {
    expect(serialize([{ id: 'image', type: 'img', url: '/a.png', caption: 'Description', children: [{ text: '' }] }] as Value)).toContain('![Description](/a.png)')
  })
  it('retains bare autolinks, but emits a title when one exists', () => {
    const source = [{ id: 'p', type: 'p', children: [{ type: 'a', url: 'https://example.com', children: [{ text: 'https://example.com' }] }] }] as Value
    expect(serialize(source).trim()).toBe('https://example.com')
    source[0].children[0].title = 'Tooltip'
    expect(serialize(source)).toContain('"Tooltip"')
  })
  it('preserves excessive-depth custom payloads as source before recursive processing', () => {
    let node: unknown = p('deep')
    for (let i = 0; i < 110; i++) node = { type: 'toggle', children: [node] }
    const source = custom(node)
    expect(documentNodeText(parse(source))).toBe(source)
  })
})

import { describe, expect, it } from 'vitest'
import type { Descendant } from 'platejs'
import { relabelPastedFootnotes } from './paste-footnotes'

const ref = (identifier: string) => ({ type: 'footnoteReference', identifier, children: [{ text: '' }] })
const def = (identifier: string, text: string) => ({ type: 'footnoteDefinition', identifier, children: [{ type: 'p', children: [{ text }] }] })

describe('pasted footnotes', () => {
  const document = [{ type: 'p', children: [{ text: 'a' }, ref('1'), { text: '' }] }, def('1', 'Original')]

  it('gives a pasted copy of a note and its mark a label of their own', () => {
    const fragment = [{ type: 'p', children: [{ text: 'a' }, ref('1'), { text: '' }] }, def('1', 'Copy')] as unknown as Descendant[]
    const out = JSON.stringify(relabelPastedFootnotes(fragment, document))
    expect(out).toContain('"identifier":"2"')
    expect(out).not.toContain('"identifier":"1"')
  })

  it('leaves a mark pasted without its note pointing at the document\'s note', () => {
    const fragment = [{ type: 'p', children: [{ text: 'a' }, ref('1'), { text: '' }] }] as unknown as Descendant[]
    expect(relabelPastedFootnotes(fragment, document)).toBe(fragment)
  })
})

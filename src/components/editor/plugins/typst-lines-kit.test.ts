import type { TElement } from 'platejs'
import { describe, expect, it } from 'vitest'
import { engineLineRanges } from './typst-lines-kit'

const heading = { id: 'a', type: 'h1', children: [{ text: 'Asymptotic Complexity & Recurrences' }] } as TElement
const line = (start: number, hyphen = false) => ({ start, hyphen })
const breaks = (lines: ReturnType<typeof line>[]) => engineLineRanges(heading, [0], lines).filter((range) => range.ulBreak)

describe('engine line decorations', () => {
  it('breaks a wrapped heading where the engine did', () => {
    const found = breaks([line(0), line(26)])
    expect(found).toHaveLength(1)
    expect(found[0]!.anchor.offset).toBe(26)
  })

  it('never breaks before the first character, which would leave a heading number alone on its line', () => {
    expect(breaks([line(0), line(0)])).toEqual([])
    expect(breaks([line(0), line(0), line(26)]).map((range) => range.anchor.offset)).toEqual([26])
  })
})

import { describe, expect, it } from 'vitest'
import { draftToEntry, entryToDraft, suggestKey, summarizeEntry } from './bibliography-fields'

const draft = (overrides: Record<string, string> = {}) => ({ ...entryToDraft({}), key: 'k1', title: 'A title', ...overrides })

describe('draftToEntry', () => {
  it('builds a schema-valid entry and drops blank fields', () => {
    const result = draftToEntry(draft({ authors: 'Smith, Jane\n\n Doe, John ', year: '2020', pages: '1-10', doi: '10.1145/3290605.3300233' }), new Set())
    expect(result).toEqual({ ok: true, entry: { key: 'k1', type: 'article', title: 'A title', authors: ['Smith, Jane', 'Doe, John'], year: 2020, pages: '1-10', doi: '10.1145/3290605.3300233' } })
  })

  it('reports each problem on its own field', () => {
    const result = draftToEntry(draft({ key: 'bad key', title: '', year: '20x', doi: 'https://doi.org/10.1/x', url: 'ftp://x', pages: 'a b c', accessed: 'yesterday' }), new Set())
    expect(result.ok).toBe(false)
    expect(Object.keys(!result.ok ? result.errors : {}).sort()).toEqual(['accessed', 'doi', 'key', 'pages', 'title', 'url', 'year'])
  })

  it('requires a key and a title, and a unique key', () => {
    expect(draftToEntry(draft({ key: '', title: '' }), new Set())).toEqual({ ok: false, errors: { key: 'Required', title: 'Required' } })
    expect(draftToEntry(draft(), new Set(['k1']))).toEqual({ ok: false, errors: { key: 'Another entry already uses this key' } })
  })

  it('round-trips an existing entry', () => {
    const entry = { key: 'a', type: 'book' as const, title: 'T', authors: ['X, Y'], editors: ['Q, R'], year: 1999, month: 3, publisher: 'P' }
    expect(draftToEntry(entryToDraft(entry), new Set())).toEqual({ ok: true, entry })
  })
})

describe('helpers', () => {
  it('suggests a unique key from the first author and year', () => {
    expect(suggestKey({ authors: 'Smith, J\nB, C', year: '2020' }, new Set())).toBe('smith2020')
    expect(suggestKey({ authors: 'Smith, J', year: '2020' }, new Set(['smith2020', 'smith20202']))).toBe('smith20203')
    expect(suggestKey({}, new Set())).toBe('ref')
  })

  it('summarizes authors and year', () => {
    expect(summarizeEntry({ key: 'k', type: 'book', title: 'T', authors: ['A, a', 'B, b', 'C, c'], year: 2001 })).toEqual({ who: 'A et al.', year: '2001' })
    expect(summarizeEntry({ key: 'k', type: 'book', title: 'T' })).toEqual({ who: '', year: '' })
  })
})

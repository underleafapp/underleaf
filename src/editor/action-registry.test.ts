import { describe, expect, it } from 'vitest'

import { EDITOR_ACTIONS } from './action-registry'

describe('editor action registry', () => {
  it('keeps action ids unique', () => {
    const actions = Object.values(EDITOR_ACTIONS)
    expect(new Set(actions.map((action) => action.id)).size).toBe(actions.length)
  })

  it('provides stable user-facing copy for shared actions', () => {
    expect(EDITOR_ACTIONS.duplicateBlocks).toMatchObject({
      label: 'Duplicate',
      shortcut: '⌘D',
    })
    expect(EDITOR_ACTIONS.editBlockMarkdown.label).toBe('Edit Markdown source')
    expect(EDITOR_ACTIONS.showPdf.description).toContain('PDF')
  })
})

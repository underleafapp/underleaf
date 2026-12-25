import { describe, expect, it } from 'vitest'

import {
  DOCUMENT_ACTIONS,
  EDITOR_ACTIONS,
  EDITOR_ACTION_REGISTRY,
  EDITOR_SHORTCUTS,
} from './action-registry'

describe('editor action registry', () => {
  it('keeps action ids unique', () => {
    const actions = Object.values(EDITOR_ACTIONS)
    expect(new Set(actions.map((action) => action.id)).size).toBe(actions.length)
  })

  it('keeps strikethrough shortcut metadata canonical', () => {
    expect(EDITOR_SHORTCUTS.strikethrough).toEqual({
      keys: 'mod+shift+m',
      label: '⌘+⇧+M',
    })
  })

  it('keeps every catalog action ID unique and documents command metadata', () => {
    const actions = EDITOR_ACTION_REGISTRY
    expect(new Set(actions.map((action) => action.id)).size).toBe(actions.length)
    for (const action of Object.values(DOCUMENT_ACTIONS)) {
      expect(action.commandType).toBeDefined()
      expect(action.createCommand).toBeTypeOf('function')
    }
  })
})

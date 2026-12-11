import { describe, expect, it } from 'vitest'

import {
  DOCUMENT_ACTIONS,
  EDITOR_ACTIONS,
  EDITOR_ACTION_REGISTRY,
  EDITOR_SHORTCUTS,
  createDocumentCommand,
  findEditorAction,
  searchEditorActions,
} from './action-registry'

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
    expect(EDITOR_ACTIONS.toggleBlocksOutline.label).toBe('Toggle document outline')
  })

  it('keeps strikethrough shortcut metadata canonical', () => {
    expect(EDITOR_SHORTCUTS.strikethrough).toEqual({
      keys: 'mod+shift+m',
      label: '⌘+⇧+M',
    })
  })

  it('includes typed document commands in the searchable catalog', () => {
    const action = DOCUMENT_ACTIONS.insertNodes
    expect(findEditorAction(action.id)).toBe(action)
    expect(createDocumentCommand(action, { nodes: [{ type: 'p', children: [{ text: 'New' }] }] })).toEqual({
      type: 'insertNodes',
      nodes: [{ type: 'p', children: [{ text: 'New' }] }],
    })
    expect(searchEditorActions('delete', 'selection').map((entry) => entry.id)).toContain('editor.document.remove-nodes')
    expect(searchEditorActions('insert', 'workspace').map((entry) => entry.id)).not.toContain('editor.document.insert-nodes')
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

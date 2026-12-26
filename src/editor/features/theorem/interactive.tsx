import { defineInputRule, KEYS } from 'platejs'
import { createPlatePlugin } from 'platejs/react'

import { lazyEditorElement } from '@/components/editor/lazy-element'

// The header controls pull in numbering, so the element loads after the editor shell.
const TheoremElement = lazyEditorElement(async () => ({ default: (await import('@/components/ui/theorem-node')).TheoremElement }))

/**
 * Enter in an empty last paragraph of a theorem or proof leaves it: the
 * paragraph moves out to follow the block, as Enter on an empty list item
 * leaves the list.
 */
const theoremExitRule = defineInputRule({
  priority: 100,
  target: 'insertBreak',
  resolve: ({ editor }) => {
    if (!editor.selection || !editor.api.isCollapsed()) return
    const theorem = editor.api.above({ match: { type: 'theorem' } })
    const block = editor.api.block()
    if (!theorem || !block) return
    const [theoremNode, theoremPath] = theorem
    const [blockNode, blockPath] = block
    if (blockPath.length !== theoremPath.length + 1 || blockNode.type !== editor.getType(KEYS.p)) return
    const index = blockPath[blockPath.length - 1]
    if (theoremNode.children.length < 2 || index !== theoremNode.children.length - 1) return
    if (!editor.api.isEmpty(blockNode)) return
    return { blockPath, theoremPath }
  },
  apply: ({ editor }, { blockPath, theoremPath }) => {
    const after = [...theoremPath.slice(0, -1), theoremPath[theoremPath.length - 1] + 1]
    editor.tf.moveNodes({ at: blockPath, to: after })
    const start = editor.api.start(after)
    if (start) editor.tf.select(start)
    return true
  },
})

export const TheoremPlugin = createPlatePlugin({
  key: 'theorem',
  node: { isElement: true },
  inputRules: [theoremExitRule],
})
  // Backspace in an empty theorem or proof leaves an empty paragraph, as in a callout or quote; it removed the
  // block at once, and a second press ate into the paragraph above.
  .overrideEditor(({ editor, tf: { deleteBackward } }) => ({
    transforms: {
      deleteBackward(unit) {
        const theorem = editor.selection && editor.api.isCollapsed() ? editor.api.above({ match: { type: 'theorem' } }) : undefined
        if (theorem && theorem[0].children.length === 1 && editor.api.string(theorem[1]) === '' && editor.api.isEmpty(editor.api.block()?.[0] as never)) {
          editor.tf.unwrapNodes({ at: theorem[1], match: (_node, path) => path.length === theorem[1].length })
          return
        }
        deleteBackward(unit)
      },
    },
  }))
  .withComponent(TheoremElement)

export const TheoremKit = [TheoremPlugin]

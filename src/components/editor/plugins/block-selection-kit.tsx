import { BlockSelectionPlugin } from '@platejs/selection/react'
import { KEYS, type Point, type SlateEditor, type TElement } from 'platejs'
import { useEffect } from 'react'
import { createPlatePlugin, useEditorRef } from 'platejs/react'

import { BlockMenu } from '@/components/ui/block-menu'

/**
 * Plate owns block selection state and keyboard/clipboard behavior. Underleaf
 * only supplies the product action menu rendered from Plate's menu state.
 */
export const UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE = 'data-underleaf-editor-scroll'

export function editorScrollSelector(editorUid: string): string {
  return `[${UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE}="${editorUid}"]`
}

const FIGURE_TYPES = new Set<string>([KEYS.img, 'mermaid', 'drawing', 'barchart', 'plot', 'terminal', KEYS.toc, 'bibliography'])

// These nodes are structural/internals. Selecting them creates an invalid
// block action target and conflicts with their own table/code interactions.
const UNSELECTABLE_TYPES = new Set<string>([KEYS.column, KEYS.codeLine, KEYS.td])

function isSelectableBlock(element: TElement): boolean {
  return !UNSELECTABLE_TYPES.has(element.type)
}

/**
 * Keys pressed while blocks are selected go to Plate's hidden input. Two of
 * them would otherwise leave the page: Tab moves focus on to the header's
 * buttons (so a later Enter presses one), and the Escape that clears the
 * selection left focus in that hidden input, where typing went nowhere.
 * Escape now puts the caret back at the end of the block that was selected.
 */
function keepKeysInPage(editor: SlateEditor, event: KeyboardEvent): void {
  if (event.key === 'Tab') {
    event.preventDefault()
    return
  }
  if (event.key !== 'Escape') return
  const ids = editor.getOption(BlockSelectionPlugin, 'selectedIds') as Set<string> | undefined
  const first = ids?.values().next().value
  const entry = first === undefined ? undefined : editor.api.node<TElement>({ at: [], block: true, match: (node) => (node as TElement).id === first })
  requestAnimationFrame(() => {
    if (editor.getOption(BlockSelectionPlugin, 'isSelectingSome')) return
    const at = entry && editor.api.node(entry[1]) ? entry[1] : undefined
    editor.meta._forceFocus = true
    try {
      if (at) editor.tf.focus({ at, edge: 'end' })
      else editor.tf.focus({ edge: 'end' })
    } finally {
      editor.meta._forceFocus = undefined
    }
  })
}

/**
 * Plate's hidden input for selected blocks is focused by Plate itself; as a Tab stop it was the last one in the
 * window, where Tab and Shift+Tab both stayed. It is taken out of the Tab order and named for screen readers.
 */
function ShadowInputOutOfTabOrder() {
  useEffect(() => {
    const tame = () => {
      for (const input of document.querySelectorAll<HTMLInputElement>('input.slate-shadow-input:not([tabindex="-1"])')) {
        input.tabIndex = -1
        input.setAttribute('aria-label', 'Selected blocks')
      }
    }
    tame()
    // Plate adds the input to the body once the editor has mounted.
    const observer = new MutationObserver(tame)
    observer.observe(document.body, { childList: true })
    return () => observer.disconnect()
  }, [])
  return null
}

/**
 * The page keeps Tab for indenting and table cells, so Tab alone never leaves the text. As in code editors
 * (CodeMirror, Monaco), Escape and then Tab does: the Tab right after an Escape in the page is left to the browser,
 * which moves focus on to the next control (Shift+Tab to the one before). F6 moves between the window's parts too.
 */
function EscapeThenTabLeaves() {
  useEffect(() => {
    let armed = false
    const inPage = (target: EventTarget | null) => target instanceof Element && target.closest('[data-slate-editor], input.slate-shadow-input') !== null
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && armed && !event.metaKey && !event.ctrlKey && !event.altKey && inPage(event.target)) {
        armed = false
        // The page's own handlers never see this Tab, so nothing indents and the browser moves focus.
        event.stopPropagation()
        return
      }
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return
      armed = event.key === 'Escape' && inPage(event.target)
    }
    const disarm = () => { armed = false }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', disarm, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', disarm, true)
    }
  }, [])
  return null
}

/**
 * Undo or a removed block can take focus with it, leaving it on the page's
 * body, where typing and Tab went nowhere (Tab then walked into the header).
 * A key pressed with nothing focused goes back to the page, at its last caret.
 */
function BodyKeysToPage() {
  const editor = useEditorRef()
  useEffect(() => {
    // A click outside the page (the window's title, the desk) means the person left the text: keys typed then
    // are not theirs to put in at the old caret, and Cmd+A then typing must not replace the document.
    let leftByClick = false
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null
      leftByClick = !target?.closest?.('[data-slate-editor]')
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.activeElement !== document.body && document.activeElement !== null) return
      if (leftByClick) return
      if (event.defaultPrevented || ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return
      if (editor.api.isReadOnly() || document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      if (editor.getOption(BlockSelectionPlugin, 'isSelectingSome')) return
      if (event.key === 'Tab') event.preventDefault()
      editor.meta._forceFocus = true
      try {
        if (editor.selection) editor.tf.focus()
        else editor.tf.focus({ edge: 'end' })
      } finally {
        editor.meta._forceFocus = undefined
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [editor])
  return null
}

/**
 * Copying or cutting selected blocks selects each block in turn; for an empty last block Plate asks for a
 * range that ends at the point after it, which doesn't exist, and Slate threw "Cannot remove the focus
 * selection property". A range with no end is taken as the point where it starts.
 */
const WholeRangesOnly = createPlatePlugin({ key: 'underleaf-whole-ranges' }).overrideEditor(({ tf: { select } }) => ({
  transforms: {
    select(target, options) {
      const range = target as { anchor?: Point; focus?: Point } | undefined
      if (range && typeof range === 'object' && 'anchor' in range && range.anchor && !range.focus) {
        return select({ anchor: range.anchor, focus: range.anchor }, options)
      }
      return select(target, options)
    },
  },
}))

export const BlockSelectionKit = [
  WholeRangesOnly,
  BlockSelectionPlugin.configure(({ editor }) => ({
    options: {
      enableContextMenu: true,
      onKeyDownSelecting: keepKeysInPage,
      isSelectable: isSelectableBlock,
      areaOptions: (() => {
        const scrollSelector = editorScrollSelector(editor.meta.uid ?? 'underleaf-editor')
        return {
          boundaries: scrollSelector,
          container: scrollSelector,
          selectables: `${scrollSelector} .slate-selectable`,
        }
      })(),
    },
  })),
  // A click on a figure (a chart, graph, diagram or drawing has no caret of
  // its own) puts the selection in it, so the Format tab shows its settings.
  // Clicks on the figure's own fields and buttons keep their behaviour.
  createPlatePlugin({
    key: 'underleaf-select-figure',
    handlers: {
      onMouseDown: ({ editor, event }) => {
        if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey) return
        const target = event.target as HTMLElement | null
        if (!target || target.closest('input, textarea, select, button, a, [role="button"], [contenteditable="true"]')) return
        const element = target.closest<HTMLElement>('[data-slate-node="element"][data-slate-void="true"]')
        if (!element) return
        const node = editor.api.toSlateNode(element) as TElement | undefined
        if (!node || !FIGURE_TYPES.has(node.type)) return
        const path = editor.api.findPath(node)
        const start = path && editor.api.start(path)
        if (start) editor.tf.select(start)
      },
    },
  }),
  createPlatePlugin({
    key: 'underleaf-block-menu',
    render: {
      afterEditable: () => (
        <>
          <BlockMenu />
          <BodyKeysToPage />
          <ShadowInputOutOfTabOrder />
          <EscapeThenTabLeaves />
        </>
      ),
    },
  }),
]

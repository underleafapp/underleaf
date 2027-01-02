import { LinkPlugin } from '@platejs/link/react'
import { BlockSelectionPlugin } from '@platejs/selection/react'
import { KEYS, PathApi, RangeApi, type Path, type Point, type SlateEditor, type TElement, type TRange } from 'platejs'
import { useEffect } from 'react'
import { createPlatePlugin, useEditorRef, type PlateEditor } from 'platejs/react'

import { holdCaretUntilPainted } from '@/components/editor/hold-caret'
import { BlockMenu } from '@/components/ui/block-menu'

/**
 * Plate owns block selection state and keyboard/clipboard behavior. Underleaf
 * only supplies the product action menu rendered from Plate's menu state.
 */
export const UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE = 'data-underleaf-editor-scroll'

export function editorScrollSelector(editorUid: string): string {
  return `[${UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE}="${editorUid}"]`
}

// These nodes are structural/internals. Selecting them creates an invalid
// block action target and conflicts with their own table/code interactions.
const UNSELECTABLE_TYPES = new Set<string>([KEYS.column, KEYS.codeLine, KEYS.td])

function isSelectableBlock(element: TElement): boolean {
  return !UNSELECTABLE_TYPES.has(element.type)
}

function selectedEntries(editor: SlateEditor) {
  const ids = editor.getOption(BlockSelectionPlugin, 'selectedIds') as Set<string> | undefined
  if (!ids?.size) return []
  return [...editor.api.nodes<TElement>({ at: [], match: (node) => ids.has((node as TElement).id as string) })]
}

/**
 * After selected blocks are removed the caret goes where they were: the end of the block before, or the start of the
 * one after when the one before has no text of its own. Plate left the focus on the window's body (the next keys went
 * to the top of the document), or selected the block before, which the next key replaced.
 */
function caretAtGap(editor: PlateEditor, gap: Path): void {
  const before = gap.at(-1)! > 0 ? PathApi.previous(gap) : undefined
  const after = editor.api.node(gap) ? gap : undefined
  const hasText = (path: Path | undefined) => path !== undefined && !editor.api.isVoid(editor.api.node<TElement>(path)![0])
  const at = hasText(before) ? editor.api.end(before!)
    : hasText(after) ? editor.api.start(after!)
      : before ? editor.api.end(before) : editor.api.start(after ?? [])
  if (!at) return
  editor.tf.select(at)
  editor.meta._forceFocus = true
  try { editor.tf.focus() } finally { editor.meta._forceFocus = undefined }
  holdCaretUntilPainted(editor)
}

function removeSelected(editor: PlateEditor): void {
  const entries = selectedEntries(editor)
  if (entries.length === 0) return
  editor.tf.withoutNormalizing(() => {
    for (const [, path] of [...entries].reverse()) editor.tf.removeNodes({ at: path })
  })
  editor.getApi(BlockSelectionPlugin).blockSelection.deselect()
  caretAtGap(editor, entries[0]![1])
}

/**
 * Cutting selected blocks puts the caret where they were, and pasting straight away puts them back there as blocks of
 * their own, not into the middle of a neighbour's line.
 */
function CutKeepsItsPlace() {
  const editor = useEditorRef()
  useEffect(() => {
    let cutting: Path | undefined
    let gap: { at: Path; children: unknown; selection: TRange } | undefined
    const fromSelection = (event: Event) => event.target instanceof Element && event.target.matches('input.slate-shadow-input')
    const beforeCut = (event: Event) => { cutting = fromSelection(event) ? selectedEntries(editor)[0]?.[1] : undefined }
    const afterCut = () => {
      const at = cutting
      cutting = undefined
      if (!at || editor.getOption(BlockSelectionPlugin, 'isSelectingSome')) return
      caretAtGap(editor, at)
      if (editor.selection) gap = { at, children: editor.children, selection: editor.selection }
    }
    const beforePaste = () => {
      const place = gap
      gap = undefined
      if (!place || editor.children !== place.children || !editor.selection || !RangeApi.equals(editor.selection, place.selection)) return
      editor.tf.insertNodes(editor.api.create.block({ id: crypto.randomUUID() }), { at: place.at, select: true })
    }
    document.addEventListener('cut', beforeCut, true)
    document.addEventListener('cut', afterCut)
    document.addEventListener('paste', beforePaste, true)
    return () => {
      document.removeEventListener('cut', beforeCut, true)
      document.removeEventListener('cut', afterCut)
      document.removeEventListener('paste', beforePaste, true)
    }
  }, [editor])
  return null
}

/**
 * Escape with the link's box open closes the box and leaves the caret in the link; selecting the whole paragraph
 * instead meant the next key replaced it.
 */
const EscapeClosesLinkFirst = createPlatePlugin({ key: 'underleaf-escape-link' }).overrideEditor(({ editor, tf: { escape } }) => ({
  transforms: {
    escape() {
      if (editor.getOption(LinkPlugin, 'mode') === 'edit' && editor.getOption(LinkPlugin, 'isOpen', editor.id)) {
        editor.getApi(LinkPlugin).floatingLink.hide()
        return true
      }
      return escape()
    },
  },
}))

/**
 * Keys pressed while blocks are selected go to Plate's hidden input. Two of
 * them would otherwise leave the page: Tab moves focus on to the header's
 * buttons (so a later Enter presses one), and the Escape that clears the
 * selection left focus in that hidden input, where typing went nowhere.
 * Escape now puts the caret back at the end of the block that was selected.
 */
function keepKeysInPage(editor: SlateEditor, event: KeyboardEvent): void {
  if ((event.key === 'Backspace' || event.key === 'Delete') && !event.metaKey && !event.ctrlKey && !editor.api.isReadOnly()) {
    event.preventDefault()
    removeSelected(editor as PlateEditor)
    return
  }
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
  EscapeClosesLinkFirst,
  // A figure has no caret for the browser to place. Select the clicked
  // block, keeping the figure's fields and buttons independently usable.
  createPlatePlugin({
    key: 'underleaf-select-block-surface',
    handlers: {
      onMouseDownCapture: ({ editor, event }) => {
        if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || editor.api.isReadOnly()) return
        const target = event.target
        if (!(target instanceof Element)) return
        const element = target.closest<HTMLElement>('[data-slate-node="element"][data-slate-void]')
        if (!element || !event.currentTarget.contains(element)) return
        const control = target.closest('input, textarea, select, button, a, [role="button"], [data-underleaf-ui], [contenteditable="true"], [contenteditable="plaintext-only"]')
        if (control && element.contains(control)) return
        const node = editor.api.toSlateNode(element) as TElement | undefined
        if (!node || editor.api.isInline(node)) return
        const path = editor.api.findPath(node)
        const start = path && editor.api.start(path)
        if (!start) return
        event.preventDefault()
        editor.tf.focus({ at: start })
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
          <CutKeepsItsPlace />
          <ShadowInputOutOfTabOrder />
          <EscapeThenTabLeaves />
        </>
      ),
    },
  }),
]

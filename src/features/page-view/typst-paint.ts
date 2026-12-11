import { useEffect } from "react"
import { useEditorSelector, type PlateEditor } from "platejs/react"

/**
 * When Typst draws the pages (`useTypstPages`), the editor's own content
 * stays on top of them as the editing layer: it keeps the caret, selection,
 * typing, spellcheck and every control, but draws nothing a page already
 * shows. Two kinds of block draw themselves:
 *
 * - `data-caret`: the block the caret is in, so typing shows at once;
 * - `data-stale`: a block that changed since Typst laid it out, until its answer arrives.
 *
 * They get the paper behind them, covering Typst's older drawing of the same
 * block. Controls (`data-underleaf-ui`) are never hidden. The cover and the
 * title block (`data-typst-ghost`) are hidden the same way unless being edited.
 */
const HIDDEN = [
  ".ul-sheet[data-typst-painted] [data-slate-editor] > :not([data-stale], [data-caret])",
  ".ul-sheet[data-typst-painted] [data-typst-ghost]:not(:focus-within)",
]
const inside = (selector: string) => `${selector} *:not([data-underleaf-ui], [data-underleaf-ui] *)`
// List markers, checkboxes and quote bars are often drawn by pseudo-elements.
const pseudo = (selector: string) => ["::before", "::after", "::marker"].flatMap((part) => [`${selector}${part}`, `${inside(selector)}${part}`])

const FOOTNOTE_NODE = ':is(.slate-footnoteDefinition, [data-slate-type="footnoteDefinition"])'
const FOOTNOTE = `:is(${FOOTNOTE_NODE}, :has(${FOOTNOTE_NODE}))`

export const TYPST_PAINT_CSS = `
${[...HIDDEN, ...HIDDEN.map(inside), ...HIDDEN.flatMap(pseudo)].join(",\n")} {
  color: transparent !important;
  -webkit-text-fill-color: transparent !important;
  text-decoration-color: transparent !important;
  text-shadow: none !important;
  background-color: transparent !important;
  background-image: none !important;
  border-color: transparent !important;
  box-shadow: none !important;
  outline-color: transparent !important;
  caret-color: var(--ul-ink, currentColor);
}
${HIDDEN.flatMap((selector) => ["img", "svg", "canvas", "video", "iframe"].map((tag) => `${selector} ${tag}:not([data-underleaf-ui] ${tag})`)).join(",\n")} {
  opacity: 0 !important;
}
.ul-sheet[data-typst-painted] [data-slate-editor] > :is([data-stale], [data-caret]) {
  background-color: var(--ul-bg);
}
/* Typst prints a footnote's text at the foot of the page, not where the definition sits in the document:
   the definition leaves the flow, and shows as a card where it is only while the caret is in it. */
.ul-sheet[data-typst-painted] [data-slate-editor] > ${FOOTNOTE} {
  position: absolute !important;
  left: 0;
  right: 0;
  z-index: 5;
  margin: 0 !important;
}
.ul-sheet[data-typst-painted] [data-slate-editor] > ${FOOTNOTE}:not([data-caret]) {
  visibility: hidden;
}
.ul-sheet[data-typst-painted] [data-slate-editor] > ${FOOTNOTE}[data-caret] {
  box-shadow: var(--elevation-2, 0 4px 16px rgb(0 0 0 / 0.15));
  border-radius: 8px;
  padding: 6px 10px;
}
/* Debugging the editing layer: localStorage "underleaf-typst-debug" = "1" shows the editor's own text in red over Typst's page. */
html body .ul-sheet.ul-sheet.ul-sheet[data-typst-painted][data-typst-debug] [data-slate-editor] *:not([data-underleaf-ui], [data-underleaf-ui] *):not(#ul-never) {
  color: rgb(230 0 0 / 0.55) !important;
  -webkit-text-fill-color: rgb(230 0 0 / 0.55) !important;
}
`

/**
 * Whether Typst draws the editor's pages. Off by default until the block being
 * edited is drawn by Typst too: the browser's own drawing of that block does not
 * match Typst's (tables, code blocks, sizes). localStorage "underleaf-typst-paint" = "1" turns it on.
 */
export function typstPaintEnabled(): boolean {
  try {
    return globalThis.localStorage?.getItem("underleaf-typst-paint") === "1"
  } catch {
    return false
  }
}

/** Whether the editing layer's own text is shown in red over Typst's pages (localStorage "underleaf-typst-debug"). */
export function typstPaintDebug(): boolean {
  try {
    return globalThis.localStorage?.getItem("underleaf-typst-debug") === "1"
  } catch {
    return false
  }
}

/** Marks the top-level block that holds the caret (`data-caret`), the one block the browser draws while you type. */
export function useCaretBlockMark(editor: PlateEditor, enabled: boolean): void {
  const index = useEditorSelector((current) => (current.selection ? current.selection.focus.path[0] : undefined), [])
  const node = useEditorSelector((current) => (index === undefined ? undefined : current.children[index]), [index])

  useEffect(() => {
    if (!enabled || !node) return
    let element: HTMLElement | undefined
    try {
      element = editor.api.toDOMNode(node) ?? undefined
    } catch {
      return
    }
    // The page view measures the outer wrapper of a block; mark the child of the editable root.
    while (element && element.parentElement && !element.parentElement.hasAttribute("data-slate-editor")) element = element.parentElement
    if (!element) return
    element.setAttribute("data-caret", "")
    const marked = element
    return () => marked.removeAttribute("data-caret")
  }, [editor, enabled, node])
}

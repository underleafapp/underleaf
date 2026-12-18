import { NodeApi, type TElement } from "platejs"
import type { PlateEditor } from "platejs/react"
import { matchRange, type FindMatch } from "./find-matches"

/**
 * Find's matches drawn with the CSS Custom Highlight API: the browser paints the ranges, and no block
 * is rendered again. Drawing them as Slate decorations re-rendered every block of the document for each
 * letter typed in the bar (~200 ms in a long document). Where the API is missing, the find plugin
 * decorates instead (`find-kit.tsx`).
 */
export const FIND_HIGHLIGHTS =
  typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight === "function" && typeof CSS.supports === "function" && CSS.supports("selector(::highlight(ul-find))")

const MATCH = "ul-find"
const CURRENT = "ul-find-current"
let painted = ""

/**
 * The page's accent, written into the highlight rules: a `::highlight()` can't read the page's custom
 * properties everywhere. Rewritten only when the accent changes, since a new rule restyles the page.
 */
function paintColors(editorElement: Element): void {
  const brand = getComputedStyle(editorElement).getPropertyValue("--brand").trim() || "currentColor"
  if (brand === painted) return
  painted = brand
  let style = document.getElementById("ul-find-highlight-style")
  if (!style) {
    style = document.createElement("style")
    style.id = "ul-find-highlight-style"
    document.head.appendChild(style)
  }
  style.textContent = `::highlight(${MATCH}) { background-color: color-mix(in oklab, ${brand} 20%, transparent); } ::highlight(${CURRENT}) { background-color: color-mix(in oklab, ${brand} 50%, transparent); }`
}

/** The DOM range of each match, by its position in the list, as last drawn. */
let drawn: Array<Range | undefined> = []

/**
 * Draws every match. Done once per query and text change: stepping to the next match only moves the
 * current one (`markCurrentFind`), since turning 22,000 matches into DOM ranges takes a while.
 */
export function paintFindHighlights(editor: PlateEditor, matches: FindMatch[]): void {
  clearFindHighlights()
  if (matches.length === 0) return
  const root = editor.api.toDOMNode(editor)
  if (root) paintColors(root)
  drawn = matches.map((match) => {
    const block = NodeApi.get<TElement>(editor, match.path)
    const range = block && matchRange(block, match)
    if (!range) return undefined
    try {
      return editor.api.toDOMRange(range) ?? undefined
    } catch {
      return undefined
    }
  })
  CSS.highlights.set(MATCH, new Highlight(...drawn.filter((range): range is Range => range !== undefined)))
}

/** Draws the match at `index` stronger, over the others, and returns its range (to scroll to). */
export function markCurrentFind(index: number): Range | null {
  if (!FIND_HIGHLIGHTS) return null
  const range = drawn[index]
  if (!range) {
    CSS.highlights.delete(CURRENT)
    return null
  }
  const highlight = new Highlight(range)
  highlight.priority = 1
  CSS.highlights.set(CURRENT, highlight)
  return range
}

export function clearFindHighlights(): void {
  if (!FIND_HIGHLIGHTS) return
  drawn = []
  CSS.highlights.delete(MATCH)
  CSS.highlights.delete(CURRENT)
}

/** The current match's range, as last drawn. */
export function currentFindRange(): Range | null {
  const highlight = FIND_HIGHLIGHTS ? CSS.highlights.get(CURRENT) : undefined
  const first = highlight ? [...highlight][0] : undefined
  return first instanceof Range ? first : null
}

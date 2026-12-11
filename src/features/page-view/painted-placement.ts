import { useEffect, type RefObject } from "react"
import type { PlateEditor } from "platejs/react"
import { engineLayoutStore } from "@/features/typst/typst-layout"
import type { EngineBlock } from "@/features/typst/protocol"
import { innerElement } from "./block-geometry"
import type { SheetGeometry } from "./sheet-css"

/**
 * Where Typst draws the pages, the editing layer is placed over its drawing:
 * every top-level block is moved (with the CSS `translate` property, which
 * leaves the flow alone) so its first line sits on the line Typst drew. The
 * DOM paginator (`usePageLayout`) opens no space then; Typst decided the pages.
 *
 * A block that changed since Typst laid it out keeps the offset it had, so the
 * paragraph being typed in stays where its drawing is until the next answer.
 */

const PT = 96 / 72

interface Offset { x: number; y: number }
const ZERO: Offset = { x: 0, y: 0 }

/** The first character's box: its vertical centre (Typst reports a line's top and bottom as ascender and descender) and its left edge. */
function firstGlyph(inner: HTMLElement): { center: number; left: number } | undefined {
  const walker = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.textContent && node.textContent.trim() && !(node.parentElement?.closest("[data-underleaf-ui], [contenteditable=false]")) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
  })
  const text = walker.nextNode()
  if (!text || !text.textContent) return undefined
  const start = text.textContent.search(/\S/)
  const range = document.createRange()
  range.setStart(text, start)
  range.setEnd(text, start + 1)
  const rect = range.getBoundingClientRect()
  if (rect.height === 0) return undefined
  return { center: (rect.top + rect.bottom) / 2, left: rect.left }
}

function target(block: EngineBlock, geometry: SheetGeometry): { x?: number; y: number; centered: boolean } {
  const line = block.lines[0]
  if (line) return { x: line.left === undefined ? undefined : line.left * PT, y: (line.page - 1) * geometry.periodPx + ((line.top + line.bottom) / 2) * PT, centered: true }
  return { y: (block.page - 1) * geometry.periodPx + block.top * PT, centered: false }
}

export function usePaintedPlacement({ editor, sheetRef, geometry, zoom, enabled }: { editor: PlateEditor; sheetRef: RefObject<HTMLElement | null>; geometry: SheetGeometry; zoom: number; enabled: boolean }): void {
  useEffect(() => {
    const sheet = sheetRef.current
    if (!enabled || !sheet) return
    const offsets = new WeakMap<HTMLElement, Offset>()
    const moved = new Set<HTMLElement>()
    let frame = 0
    let disposed = false

    const pass = () => {
      frame = 0
      if (disposed) return
      const root = sheet.querySelector<HTMLElement>("[data-slate-editor]")
      if (!root) return
      const layout = engineLayoutStore(editor).getState()
      const nodes = new Map<string, unknown>()
      for (const node of editor.children) if (typeof node.id === "string") nodes.set(node.id, node)
      const sheetRect = sheet.getBoundingClientRect()
      const sheetTop = sheetRect.top / zoom
      const sheetLeft = sheetRect.left / zoom
      const outers = Array.from(root.children).filter((child): child is HTMLElement => child instanceof HTMLElement && !child.hasAttribute("data-slate-placeholder"))

      // Reads first, for every block, then the writes: no layout is forced between them.
      const writes: Array<[HTMLElement, Offset]> = []
      const stale: Array<[HTMLElement, boolean]> = []
      // New offsets by element, so a text element inside a moved block (a table cell's paragraph) is placed relative to it.
      const planned = new Map<HTMLElement, Offset>()
      const place = (element: HTMLElement, inner: HTMLElement, block: EngineBlock, parent: { current: Offset; next: Offset }) => {
        const current = offsets.get(element) ?? ZERO
        const goal = target(block, geometry)
        const glyph = goal.centered ? firstGlyph(inner) : undefined
        // Where the element would be with none of this view's offsets.
        const naturalY = (glyph?.center ?? inner.getBoundingClientRect().top) / zoom - sheetTop - current.y - parent.current.y
        const naturalX = glyph ? glyph.left / zoom - sheetLeft - current.x - parent.current.x : undefined
        const offset = {
          x: goal.x !== undefined && naturalX !== undefined ? Math.round((goal.x - naturalX - parent.next.x) * 4) / 4 : 0,
          y: Math.round((goal.y - naturalY - parent.next.y) * 4) / 4,
        }
        planned.set(element, offset)
        if (Math.abs(offset.x - current.x) >= 0.25 || Math.abs(offset.y - current.y) >= 0.25) writes.push([element, offset])
        return { current: { x: parent.current.x + current.x, y: parent.current.y + current.y }, next: { x: parent.next.x + offset.x, y: parent.next.y + offset.y } }
      }
      for (const outer of outers) {
        const inner = innerElement(outer)
        const id = inner.dataset.blockId ?? outer.dataset.blockId
        // A block Typst has not laid out as it is now draws itself (`typst-paint.ts`).
        const isFresh = id !== undefined && layout.map !== undefined && layout.nodes.get(id) === nodes.get(id)
        if (outer.hasAttribute("data-stale") === isFresh) stale.push([outer, !isFresh])
        if (!isFresh || id === undefined) continue
        const block = layout.byId.get(id)
        const base = block ? place(outer, inner, block, { current: ZERO, next: ZERO }) : { current: offsets.get(outer) ?? ZERO, next: offsets.get(outer) ?? ZERO }
        // Text elements inside it (cells, callout paragraphs, column text) that Typst reports lines for.
        const nested = Array.from(outer.querySelectorAll<HTMLElement>("[data-block-id]")).filter((element) => element !== inner && element !== outer && element.dataset.blockId && layout.byId.get(element.dataset.blockId)?.lines.length)
        if (nested.length === 0) continue
        const frames = new Map<HTMLElement, { current: Offset; next: Offset }>()
        for (const element of nested) {
          let parent = base
          for (let up = element.parentElement; up && up !== outer; up = up.parentElement) {
            const known = frames.get(up)
            if (known) { parent = known; break }
          }
          frames.set(element, place(element, element, layout.byId.get(element.dataset.blockId!)!, parent))
        }
      }
      for (const [outer, value] of stale) outer.toggleAttribute("data-stale", value)
      for (const [element, offset] of writes) {
        offsets.set(element, offset)
        moved.add(element)
        element.style.translate = offset.x === 0 && offset.y === 0 ? "" : `${offset.x}px ${offset.y}px`
      }
      for (const element of moved) if (!element.isConnected) moved.delete(element)
    }
    const schedule = () => {
      if (!frame && !disposed) frame = requestAnimationFrame(pass)
    }

    const stop = engineLayoutStore(editor).subscribe(schedule)
    const mutations = new MutationObserver(schedule)
    const root = sheet.querySelector("[data-slate-editor]")
    if (root) mutations.observe(root, { childList: true, subtree: true, characterData: true })
    const resizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule)
    resizes?.observe(sheet)
    schedule()
    void document.fonts?.ready.then(schedule)

    return () => {
      disposed = true
      stop()
      mutations.disconnect()
      resizes?.disconnect()
      if (frame) cancelAnimationFrame(frame)
      for (const element of moved) element.style.translate = ""
      for (const outer of Array.from(sheet.querySelector("[data-slate-editor]")?.children ?? [])) {
        if (outer instanceof HTMLElement) outer.removeAttribute("data-stale")
      }
    }
  }, [editor, sheetRef, geometry, zoom, enabled])
}

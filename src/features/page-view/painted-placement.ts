import { useEffect, type RefObject } from "react"
import type { PlateEditor } from "platejs/react"
import { engineLayoutStore, type EngineLayout } from "@/features/typst/typst-layout"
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

/** The first character's line box, centred on what Typst reports as the line's top and bottom (ascender and descender). */
function firstLineCenter(inner: HTMLElement): number | undefined {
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
  return (rect.top + rect.bottom) / 2
}

function target(block: EngineBlock, geometry: SheetGeometry): { y: number; centered: boolean } {
  const line = block.lines[0]
  if (line) return { y: (line.page - 1) * geometry.periodPx + ((line.top + line.bottom) / 2) * PT, centered: true }
  return { y: (block.page - 1) * geometry.periodPx + block.top * PT, centered: false }
}

function fresh(layout: EngineLayout, id: string, node: unknown): EngineBlock | undefined {
  if (!layout.map || layout.nodes.get(id) !== node) return undefined
  return layout.byId.get(id)
}

export function usePaintedPlacement({ editor, sheetRef, geometry, zoom, enabled }: { editor: PlateEditor; sheetRef: RefObject<HTMLElement | null>; geometry: SheetGeometry; zoom: number; enabled: boolean }): void {
  useEffect(() => {
    const sheet = sheetRef.current
    if (!enabled || !sheet) return
    const offsets = new WeakMap<HTMLElement, number>()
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
      const sheetTop = sheet.getBoundingClientRect().top / zoom
      const outers = Array.from(root.children).filter((child): child is HTMLElement => child instanceof HTMLElement && !child.hasAttribute("data-slate-placeholder"))

      // Reads first, for every block, then the writes: no layout is forced between them.
      const writes: Array<[HTMLElement, number]> = []
      const stale: Array<[HTMLElement, boolean]> = []
      for (const outer of outers) {
        const inner = innerElement(outer)
        const id = inner.dataset.blockId ?? outer.dataset.blockId
        const current = offsets.get(outer) ?? 0
        // A block Typst has not laid out as it is now draws itself (`typst-paint.ts`).
        const isFresh = id !== undefined && layout.map !== undefined && layout.nodes.get(id) === nodes.get(id)
        if (outer.hasAttribute("data-stale") === isFresh) stale.push([outer, !isFresh])
        const block = id === undefined ? undefined : fresh(layout, id, nodes.get(id))
        if (!block) continue
        const goal = target(block, geometry)
        const center = goal.centered ? firstLineCenter(inner) : undefined
        const natural = (center ?? inner.getBoundingClientRect().top) / zoom - sheetTop - current
        const offset = Math.round((goal.y - natural) * 4) / 4
        if (Math.abs(offset - current) >= 0.25) writes.push([outer, offset])
      }
      for (const [outer, value] of stale) outer.toggleAttribute("data-stale", value)
      for (const [outer, offset] of writes) {
        offsets.set(outer, offset)
        outer.style.translate = offset === 0 ? "" : `0 ${offset}px`
      }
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
      for (const outer of Array.from(sheet.querySelector("[data-slate-editor]")?.children ?? [])) {
        if (!(outer instanceof HTMLElement)) continue
        outer.style.translate = ""
        outer.removeAttribute("data-stale")
      }
    }
  }, [editor, sheetRef, geometry, zoom, enabled])
}

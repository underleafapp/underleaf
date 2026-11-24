import { useEffect, useState, type RefObject } from "react"
import type { PlateEditor } from "platejs/react"
import { paginate, type BlockKind, type BlockSplit, type MeasuredBlock } from "./pagination"
import type { SheetGeometry } from "./sheet-css"

/**
 * Lays the editor's blocks out on pages: measures the top-level blocks,
 * runs the pure paginator and opens the space it asks for.
 *
 * The space is written straight to the DOM (a top margin on the block, a
 * shaped float inside a split paragraph, a height on a page break), never to
 * the document: nothing here reaches the Plate value, undo history or saves.
 * React does not manage these style properties, so they survive re-renders;
 * a remounted block simply gets them again on the next pass.
 */

interface Applied {
  before: number
  splits: BlockSplit[]
  fill: number
  /** The block's own gap to the previous one, measured while nothing was opened above it. */
  naturalGap: number
  /** The block's own top margin, read before this pass set one on it. */
  ownMarginTop: number
}

const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"])
const MAX_PASSES = 4

function blockKind(type: unknown): BlockKind {
  if (type === "pagebreak") return "break"
  if (type === "p") return "text"
  if (typeof type === "string" && HEADINGS.has(type)) return "heading"
  return "keep"
}

function sameSplits(a: readonly BlockSplit[], b: readonly BlockSplit[]): boolean {
  return a.length === b.length && a.every((split, index) => Math.abs(split.offset - b[index]!.offset) < 0.5 && Math.abs(split.size - b[index]!.size) < 0.5)
}

/**
 * The block's own top margin. Space is opened as a top margin on the outer
 * element, so when a block has no drag wrapper (a page break) the outer
 * element is the block itself and its computed margin is the opened space:
 * reading it back would feed each pass's space into the next.
 */
function ownMarginTop(outer: HTMLElement, inner: HTMLElement, state: Applied | undefined): number {
  if (outer === inner && outer.style.marginTop) return state?.ownMarginTop ?? 0
  return Number.parseFloat(getComputedStyle(inner).marginTop) || 0
}

/** The element that carries the block's own box and margins (inside the drag wrapper while editing). */
function innerElement(outer: HTMLElement): HTMLElement {
  if (outer.matches('[data-slate-node="element"]')) return outer
  return outer.querySelector<HTMLElement>('[data-slate-node="element"]') ?? outer
}

/** Bottom edges of the block's lines, from its top, with any opened gaps taken back out. */
function readLineBottoms(inner: HTMLElement, zoom: number, height: number, applied: readonly BlockSplit[]): number[] | undefined {
  const range = document.createRange()
  range.selectNodeContents(inner)
  const blockTop = inner.getBoundingClientRect().top
  const rects = Array.from(range.getClientRects())
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) => ({ top: (rect.top - blockTop) / zoom, bottom: (rect.bottom - blockTop) / zoom }))
    .sort((a, b) => a.top - b.top)
  if (rects.length === 0) return undefined
  const lines: Array<{ top: number; bottom: number }> = []
  for (const rect of rects) {
    const last = lines[lines.length - 1]
    const overlap = last ? Math.min(last.bottom, rect.bottom) - Math.max(last.top, rect.top) : 0
    if (last && overlap > 0.5 * Math.min(last.bottom - last.top, rect.bottom - rect.top)) {
      last.top = Math.min(last.top, rect.top)
      last.bottom = Math.max(last.bottom, rect.bottom)
    } else lines.push({ ...rect })
  }
  // Take out the gaps a previous pass opened, so the lines read as one unbroken paragraph.
  let shift = 0
  let next = 0
  for (const line of lines) {
    while (next < applied.length && (line.top + line.bottom) / 2 - shift > applied[next]!.offset) {
      shift += applied[next]!.size
      next += 1
    }
    line.top -= shift
    line.bottom -= shift
  }
  // A line box ends halfway between its glyphs and the next line's.
  return lines.map((line, index) => (index === lines.length - 1 ? height : (line.bottom + lines[index + 1]!.top) / 2))
}

function splitShape(splits: readonly BlockSplit[]): { height: number; shape: string } {
  const points: string[] = []
  let shift = 0
  let bottom = 0
  for (const split of splits) {
    // One pixel in, so the line that ends at the boundary is left alone.
    const top = split.offset + shift + 1
    bottom = split.offset + shift + split.size
    points.push(`0 ${top}px`, `100% ${top}px`, `100% ${bottom}px`, `0 ${bottom}px`)
    shift += split.size
  }
  return { height: bottom, shape: `polygon(${points.join(", ")})` }
}

export interface PageLayoutOptions {
  editor: PlateEditor
  /** The `.ul-sheet` element: its top edge is the top of the first page. */
  sheetRef: RefObject<HTMLElement | null>
  geometry: SheetGeometry
  /** CSS zoom applied to the sheet (measured rectangles come back scaled). */
  zoom: number
  /** Every h1 opens a new page. */
  chapterBreaks: boolean
  /** Changes whenever something outside the blocks moves them (cover, title block, stylesheet). */
  revision: string
}

export function usePageLayout({ editor, sheetRef, geometry, zoom, chapterBreaks, revision }: PageLayoutOptions): number {
  const [pageCount, setPageCount] = useState(1)

  useEffect(() => {
    const sheet = sheetRef.current
    if (!sheet || typeof ResizeObserver === "undefined") return
    const applied = new WeakMap<HTMLElement, Applied>()
    let frame = 0
    let disposed = false
    let observedRoot: HTMLElement | null = null

    const pass = (): boolean => {
      const root = sheet.querySelector<HTMLElement>('[data-slate-editor]')
      if (!root) return false
      const origin = sheet.getBoundingClientRect().top / zoom + geometry.marginPx
      const types = new Map<string, unknown>()
      for (const node of editor.children) if (typeof node.id === "string") types.set(node.id, node.type)

      const outers = Array.from(root.children).filter((child): child is HTMLElement => child instanceof HTMLElement && !child.hasAttribute("data-slate-placeholder"))
      const inners = new Map<string, HTMLElement>()
      const outerOf = new Map<string, HTMLElement>()
      const ownMargins = new Map<string, number>()
      const blocks: MeasuredBlock[] = []
      let previousBottom = origin
      let previousForced = false
      outers.forEach((outer, index) => {
        const inner = innerElement(outer)
        const id = inner.dataset.blockId ?? outer.dataset.blockId ?? `#${index}`
        const kind = blockKind(types.get(id))
        const state = applied.get(outer)
        const rect = inner.getBoundingClientRect()
        const top = rect.top / zoom
        const bottom = rect.bottom / zoom
        const opened = (state?.splits.reduce((sum, split) => sum + split.size, 0) ?? 0) + (state?.fill ?? 0)
        const breakBefore = chapterBreaks && types.get(id) === "h1"
        const measuredGap = top - previousBottom
        const gapBefore = state && state.before > 0 ? state.naturalGap : measuredGap
        const marginTop = ownMarginTop(outer, inner, state)
        ownMargins.set(id, marginTop)
        blocks.push({
          id,
          kind,
          height: Math.max(0, bottom - top - opened),
          gapBefore,
          breakBefore,
          // A forced break keeps the block's top margin, as it does in print.
          topMargin: previousForced || breakBefore ? marginTop : 0,
        })
        inners.set(id, inner)
        outerOf.set(id, outer)
        previousBottom = bottom
        previousForced = kind === "break"
      })

      const heights = new Map(blocks.map((block) => [block.id, block.height]))
      const lineCache = new Map<string, readonly number[] | undefined>()
      const layout = paginate(blocks, { contentHeight: geometry.contentHeightPx, jump: geometry.jumpPx }, (id) => {
        if (!lineCache.has(id)) {
          const inner = inners.get(id)
          const outer = outerOf.get(id)
          lineCache.set(id, inner && outer ? readLineBottoms(inner, zoom, heights.get(id) ?? 0, applied.get(outer)?.splits ?? []) : undefined)
        }
        return lineCache.get(id)
      })

      let changed = false
      let cursor = 0
      for (const block of blocks) {
        const placement = layout.placements.get(block.id)
        const outer = outerOf.get(block.id)
        const inner = inners.get(block.id)
        if (!placement || !outer || !inner) continue
        const previous = applied.get(outer)
        // The margin collapses with the block's own, so it is the whole distance from the previous block.
        const marginTop = placement.before > 0 ? placement.top - cursor : 0
        if (Math.abs((previous?.before ?? 0) - marginTop) >= 0.5) {
          outer.style.marginTop = marginTop > 0 ? `${marginTop}px` : ""
          changed = true
        }
        if (!sameSplits(previous?.splits ?? [], placement.splits)) {
          if (placement.splits.length > 0) {
            const { height, shape } = splitShape(placement.splits)
            inner.setAttribute("data-pv-split", "")
            inner.style.setProperty("--pv-float-height", `${height}px`)
            inner.style.setProperty("--pv-float-shape", shape)
          } else {
            inner.removeAttribute("data-pv-split")
            inner.style.removeProperty("--pv-float-height")
            inner.style.removeProperty("--pv-float-shape")
          }
          changed = true
        }
        if (Math.abs((previous?.fill ?? 0) - placement.fill) >= 0.5) {
          inner.style.height = placement.fill > 0 ? `${placement.fill}px` : ""
          changed = true
        }
        applied.set(outer, {
          before: marginTop,
          splits: placement.splits,
          fill: placement.fill,
          naturalGap: previous && previous.before > 0 ? previous.naturalGap : block.gapBefore,
          ownMarginTop: ownMargins.get(block.id) ?? 0,
        })
        cursor = placement.top + block.height + placement.splits.reduce((sum, split) => sum + split.size, 0) + placement.fill
      }
      setPageCount((current) => (current === layout.pageCount ? current : layout.pageCount))

      if (observedRoot !== root) {
        observedRoot = root
        mutations.disconnect()
        mutations.observe(root, { childList: true })
      }
      resizes.disconnect()
      resizes.observe(sheet)
      for (const outer of outers) resizes.observe(outer)
      return changed
    }

    const run = () => {
      frame = 0
      if (disposed) return
      // Opening space moves later blocks; a few passes settle it.
      for (let count = 0; count < MAX_PASSES && pass(); count += 1);
    }
    const schedule = () => {
      if (!frame && !disposed) frame = requestAnimationFrame(run)
    }
    const resizes = new ResizeObserver(schedule)
    const mutations = new MutationObserver(schedule)
    schedule()
    void document.fonts?.ready.then(schedule)

    return () => {
      disposed = true
      if (frame) cancelAnimationFrame(frame)
      resizes.disconnect()
      mutations.disconnect()
      // Leave the DOM as the next effect expects to find it: nothing opened.
      const root = sheet.querySelector<HTMLElement>('[data-slate-editor]')
      for (const outer of Array.from(root?.children ?? [])) {
        if (!(outer instanceof HTMLElement)) continue
        outer.style.marginTop = ""
        const inner = innerElement(outer)
        if (inner.hasAttribute("data-pv-split")) {
          inner.removeAttribute("data-pv-split")
          inner.style.removeProperty("--pv-float-height")
          inner.style.removeProperty("--pv-float-shape")
        }
        if (inner.dataset.slateType === "pagebreak" || inner.classList.contains("slate-pagebreak")) inner.style.height = ""
      }
    }
  }, [editor, sheetRef, geometry, zoom, chapterBreaks, revision])

  return pageCount
}

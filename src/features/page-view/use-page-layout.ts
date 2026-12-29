import { useEffect, useState, type RefObject } from "react"
import type { PlateEditor } from "platejs/react"
import { setBlockPages } from "./block-pages-store"
import { blockKind } from "./block-kind"
import { paginate, type BlockKind, type BlockSplit, type MeasuredBlock } from "./pagination"
import type { SheetGeometry } from "./sheet-css"
import { gapMask, maskCodeBox, unmaskCodeBox } from "./code-box-mask"
import {
  applyRowGaps,
  clearRowGaps,
  collectRowGapSnapshot,
  headerRowHeight,
  innerElement,
  ownMarginTop,
  readLineBottoms,
  readRowBottoms,
  splitShape,
  wrapperOf,
  type RowGapSnapshot,
} from "./block-geometry"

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
  /** `before` is a margin this view wrote (it may be zero or negative). */
  set?: boolean
  splits: BlockSplit[]
  fill: number
  /** Cached unsplit border-box height (in unzoomed CSS px). */
  height: number
  /** The block's own gap to the previous one, measured while nothing was opened above it. */
  naturalGap: number
  /** The block's own top margin, read before this pass set one on it. */
  ownMarginTop: number
  /** The Slate node these measurements were made for: an unchanged node needs no new reads. */
  node: unknown
  /** The node before it: sibling selectors can change a block's margin. */
  prev: unknown
  /** Line (or row) bottoms read for the block at this width and height. */
  lines?: { width: number; height: number; bottoms: readonly number[] | undefined }
}

/** Sent on window to have the pages measured again from scratch. */
export const RELAYOUT_EVENT = "underleaf:relayout"

const MAX_PASSES = 4
/** How many frames in a row the layout may go on moving before it waits for the next change. */
const MAX_UNSETTLED_FRAMES = 30
/** Kinds measured and split by rows rather than lines. */
const isRowKind = (kind: BlockKind) => kind === "keep" || kind === "rows"

function sameSplits(a: readonly BlockSplit[], b: readonly BlockSplit[]): boolean {
  return a.length === b.length && a.every((split, index) => Math.abs(split.offset - b[index]!.offset) < 0.5 && Math.abs(split.size - b[index]!.size) < 0.5)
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
  /** False in the continuous view: no pages, the blocks stay where they fall. */
  enabled?: boolean
}

export function usePageLayout({ editor, sheetRef, geometry, zoom, chapterBreaks, revision, enabled = true }: PageLayoutOptions): number {
  const [pageCount, setPageCount] = useState(1)

  useEffect(() => {
    const sheet = sheetRef.current
    if (!enabled) {
      // The previous effect's cleanup already took the opened space away; nothing is on a page now.
      setPageCount(1)
      setBlockPages(editor, new Map())
      return
    }
    if (!sheet || typeof ResizeObserver === "undefined") return
    let applied = new WeakMap<HTMLElement, Applied>()
    let frame = 0
    let disposed = false
    let observedRoot: HTMLElement | null = null
    let lastSheetWidth = -1
    let forceMeasureAll = true
    const observed = new Set<Element>()
    const dirtyElements = new Set<Element>()
    // Each block's height when the layout last settled. A resize report that matches it is our own write (or the
    // report a fresh observe() makes at once) and is dropped; anything else (a diagram or chart that finished drawing,
    // an image that loaded, a block that grew in the same frame as a pass) lays the pages out again. Dropping the
    // first report outright lost a block that grew between a pass and that report, and the pages stayed stale.
    const settledHeights = new WeakMap<Element, number>()

    const pass = (): boolean => {
      const root = sheet.querySelector<HTMLElement>('[data-slate-editor]')
      if (!root) return false
      const sheetWidth = sheet.clientWidth
      const widthChanged = lastSheetWidth < 0 || Math.abs(sheetWidth - lastSheetWidth) >= 0.5
      if (widthChanged) forceMeasureAll = true
      lastSheetWidth = sheetWidth

      const types = new Map<string, unknown>()
      const kinds = new Map<string, BlockKind>()
      const nodes = new Map<string, unknown>()
      for (const node of editor.children) {
        if (typeof node.id !== "string") continue
        types.set(node.id, node.type)
        kinds.set(node.id, blockKind(node))
        nodes.set(node.id, node)
      }

      const outers = Array.from(root.children).filter((child): child is HTMLElement => child instanceof HTMLElement && !child.hasAttribute("data-slate-placeholder"))
      const inners: HTMLElement[] = outers.map((outer) => innerElement(outer))
      const innersById = new Map<string, HTMLElement>()
      const outerOf = new Map<string, HTMLElement>()
      const ownMargins = new Map<string, number>()
      const prevOf = new Map<string, unknown>()
      const blocks: MeasuredBlock[] = []

      // Phase 1: Pure DOM reads (skipping unchanged blocks when geometry and neighbor nodes match).
      let origin: number | undefined
      let previousBottom = 0
      let previousId: string | undefined
      let prevHeightWasZero = false

      for (let index = 0; index < outers.length; index += 1) {
        const outer = outers[index]!
        const inner = inners[index]!
        const id = inner.dataset.blockId ?? outer.dataset.blockId ?? `#${index}`
        const kind = kinds.get(id) ?? "keep"
        const state = applied.get(outer)
        const node = nodes.get(id)
        const prev = previousId === undefined ? undefined : nodes.get(previousId)
        previousId = id

        const isDirty = forceMeasureAll
          || !state
          || node === undefined
          || state.node !== node
          || state.prev !== prev
          || dirtyElements.has(outer)
          || prevHeightWasZero

        let height: number
        let naturalGap: number
        let marginTop: number

        if (!isDirty) {
          height = state.height
          naturalGap = state.naturalGap
          marginTop = state.ownMarginTop
          previousBottom = Number.NaN
        } else {
          if (Number.isNaN(previousBottom)) {
            previousBottom = index > 0
              ? inners[index - 1]!.getBoundingClientRect().bottom / zoom
              : (origin ?? (origin = sheet.getBoundingClientRect().top / zoom + geometry.marginPx))
          } else if (index === 0) {
            origin ??= sheet.getBoundingClientRect().top / zoom + geometry.marginPx
            previousBottom = origin
          }
          const rect = inner.getBoundingClientRect()
          const top = rect.top / zoom
          const bottom = rect.bottom / zoom
          const opened = (state?.splits.reduce((sum, split) => sum + split.size, 0) ?? 0) + (state?.fill ?? 0)
          height = Math.max(0, bottom - top - opened)
          const measuredGap = top - previousBottom
          naturalGap = state && state.set ? state.naturalGap : measuredGap
          marginTop = state && node !== undefined && state.node === node && state.prev === prev && !widthChanged
            ? state.ownMarginTop
            : ownMarginTop(outer, inner, state?.ownMarginTop)
          previousBottom = bottom
        }

        prevHeightWasZero = height === 0
        ownMargins.set(id, marginTop)
        prevOf.set(id, prev)
        innersById.set(id, inner)
        outerOf.set(id, outer)
        blocks.push({
          id,
          kind,
          height,
          gapBefore: naturalGap,
          breakBefore: chapterBreaks && types.get(id) === "h1",
          // A block that starts a page keeps its top margin there, as it does in print.
          topMargin: marginTop,
          ...(isRowKind(kind) && types.get(id) === "table" ? { repeat: headerRowHeight(inner, zoom) } : {}),
        })
      }

      forceMeasureAll = false
      dirtyElements.clear()

      // Phase 2: Pure pagination (line/row bottoms are still read before any Phase 3 DOM writes).
      const heights = new Map(blocks.map((block) => [block.id, block.height]))
      const lineCache = new Map<string, readonly number[] | undefined>()
      const freshLines = new Map<string, NonNullable<Applied["lines"]>>()
      const layout = paginate(blocks, { contentHeight: geometry.contentHeightPx, jump: geometry.jumpPx }, (id) => {
        if (!lineCache.has(id)) {
          const inner = innersById.get(id)
          const outer = outerOf.get(id)
          const read = isRowKind(kinds.get(id) ?? "keep") ? readRowBottoms : readLineBottoms
          const height = heights.get(id) ?? 0
          const state = outer ? applied.get(outer) : undefined
          const width = state && !widthChanged && state.node === nodes.get(id)
            ? state.lines?.width ?? (inner?.offsetWidth ?? 0)
            : (inner?.offsetWidth ?? 0)
          const node = nodes.get(id)
          // Lines only move when the block's text, width, or height does.
          if (state?.lines && state.node === node && state.lines.width === width && Math.abs(state.lines.height - height) < 0.01) {
            lineCache.set(id, state.lines.bottoms)
          } else {
            const bottoms = inner && outer ? read(inner, zoom, height, state?.splits ?? []) : undefined
            lineCache.set(id, bottoms)
            freshLines.set(id, { width, height, bottoms })
          }
        }
        return lineCache.get(id)
      })

      // Pre-write reads for blocks whose splits changed (avoids read-after-write inside the write loop).
      const preReadRows = new Map<string, RowGapSnapshot>()
      const preReadWrapperDeltas = new Map<string, number>()
      for (const block of blocks) {
        const placement = layout.placements.get(block.id)
        const outer = outerOf.get(block.id)
        const inner = innersById.get(block.id)
        if (!placement || !outer || !inner) continue
        const previous = applied.get(outer)
        if (!sameSplits(previous?.splits ?? [], placement.splits) && placement.splits.length > 0) {
          if (isRowKind(block.kind)) {
            preReadRows.set(block.id, collectRowGapSnapshot(inner, zoom, previous?.splits ?? []))
          }
          const wrapper = wrapperOf(inner)
          if (wrapper) {
            preReadWrapperDeltas.set(block.id, (inner.getBoundingClientRect().top - wrapper.getBoundingClientRect().top) / zoom)
          }
        }
      }

      // Phase 3: Pure DOM writes (zero layout reads from here on).
      let shouldRepass = false
      let cursor = 0
      for (const block of blocks) {
        const placement = layout.placements.get(block.id)
        const outer = outerOf.get(block.id)
        const inner = innersById.get(block.id)
        if (!placement || !outer || !inner) continue
        const previous = applied.get(outer)
        // The distance from the block above. Margins collapse: a larger one wins, so a longer distance is set outright; a
        // shorter one (the screen ran ahead of the PDF) is a negative margin, which takes that much off the natural gap.
        // Without a wrapper the block's own margin is what we would replace, so there it only ever opens space.
        const distance = placement.top - cursor
        const set = placement.before > 0
        const marginTop = !set ? 0 : distance
        if (Math.abs((previous?.before ?? 0) - marginTop) >= 0.5 || (set && previous?.set !== true) || (!set && previous?.set === true)) {
          outer.style.marginTop = set ? `${marginTop}px` : ""
          if (outer === inner) shouldRepass = true
        }
        if (!sameSplits(previous?.splits ?? [], placement.splits)) {
          const rowSplit = isRowKind(block.kind)
          if (placement.splits.length > 0) {
            if (rowSplit) {
              const snapshot = preReadRows.get(block.id)!
              applyRowGaps(inner, placement.splits, snapshot, block.repeat ?? 0)
              maskCodeBox(inner, placement.splits, zoom, snapshot.codeBoxDelta)
            } else {
              const { height, shape } = splitShape(placement.splits)
              // A gap that opens at the very first line needs no shape: a plain spacer (WebKit sets text beside a full-width shaped float instead of below it).
              const top = placement.splits.length === 1 && placement.splits[0]!.offset <= 1
              inner.setAttribute("data-pv-split", top ? "top" : "")
              inner.style.setProperty("--pv-float-height", `${height}px`)
              inner.style.setProperty("--pv-float-shape", shape)
            }
            const wrapper = wrapperOf(inner)
            if (wrapper) {
              wrapper.style.setProperty("--pv-gap-mask", gapMask(placement.splits, preReadWrapperDeltas.get(block.id) ?? 0))
            }
          } else {
            if (rowSplit) {
              clearRowGaps(inner)
              unmaskCodeBox(inner)
            }
            inner.removeAttribute("data-pv-split")
            inner.style.removeProperty("--pv-float-height")
            inner.style.removeProperty("--pv-float-shape")
            wrapperOf(inner)?.style.removeProperty("--pv-gap-mask")
          }
          shouldRepass = true
        }
        if (Math.abs((previous?.fill ?? 0) - placement.fill) >= 0.5) {
          inner.style.height = placement.fill > 0 ? `${placement.fill}px` : ""
        }
        applied.set(outer, {
          before: marginTop,
          set,
          splits: placement.splits,
          fill: placement.fill,
          height: block.height,
          naturalGap: block.gapBefore,
          ownMarginTop: ownMargins.get(block.id) ?? 0,
          node: nodes.get(block.id),
          prev: prevOf.get(block.id),
          lines: freshLines.get(block.id) ?? (previous?.node === nodes.get(block.id) ? previous?.lines : undefined),
        })
        cursor = placement.top + block.height + placement.splits.reduce((sum, split) => sum + split.size, 0) + placement.fill
      }
      setPageCount((current) => (current === layout.pageCount ? current : layout.pageCount))
      const pages = new Map<string, number>()
      for (const [id, placement] of layout.placements) if (!id.startsWith("#")) pages.set(id, placement.page + 1)
      setBlockPages(editor, pages)

      if (observedRoot !== root) {
        observedRoot = root
        mutations.disconnect()
        mutations.observe(root, { childList: true })
      }
      // Observe only what is new: a fresh observe() reports at once, which would start another pass, forever.
      const present = new Set<Element>(outers)
      for (const element of observed) {
        if (!present.has(element)) {
          resizes.unobserve(element)
          observed.delete(element)
        }
      }
      for (const outer of outers) {
        if (!observed.has(outer)) {
          resizes.observe(outer)
          observed.add(outer)
        }
      }
      return shouldRepass
    }

    /** Frames in a row that ended with the layout still moving. */
    let unsettledFrames = 0
    const run = () => {
      frame = 0
      if (disposed) return
      // A block that grew since the layout settled but whose resize report is still to come (reports follow the frame's
      // callbacks) must be measured now: the heights kept below would make that report look like our own write.
      for (const element of observed) {
        const settled = settledHeights.get(element)
        if (settled !== undefined && Math.abs((element as HTMLElement).offsetHeight - settled) >= 1) dirtyElements.add(element)
      }
      // Opening splits can reflow lines within a block; a few passes settle it.
      let moving = true
      for (let count = 0; count < MAX_PASSES && moving; count += 1) moving = pass()
      for (const element of observed) settledHeights.set(element, (element as HTMLElement).offsetHeight)
      // Still moving after those passes: go on next frame instead of leaving the pages half laid out (the PDF of a
      // long document with many figures printed such a state, a chart over the top of a page). Bounded, in case a
      // layout ever swings between two states.
      unsettledFrames = moving ? unsettledFrames + 1 : 0
      if (moving && unsettledFrames < MAX_UNSETTLED_FRAMES) schedule()
    }
    const schedule = () => {
      if (!frame && !disposed) frame = requestAnimationFrame(run)
    }
    const resizes = new ResizeObserver((entries) => {
      let relevant = false
      for (const entry of entries) {
        if (entry.target === sheet) {
          if (lastSheetWidth < 0 || Math.abs(entry.contentRect.width - lastSheetWidth) >= 0.5) {
            forceMeasureAll = true
            relevant = true
          }
          continue
        }
        const settled = settledHeights.get(entry.target)
        const height = entry.borderBoxSize?.[0]?.blockSize ?? (entry.target as HTMLElement).offsetHeight
        if (settled !== undefined && Math.abs(height - settled) < 1) continue
        dirtyElements.add(entry.target)
        relevant = true
      }
      if (relevant) schedule()
    })
    resizes.observe(sheet)
    const mutations = new MutationObserver(() => schedule())
    schedule()
    void document.fonts?.ready.then(() => {
      if (disposed) return
      forceMeasureAll = true
      schedule()
    })
    // The print window asks for one more full measure before it prints (lib/print-ready.ts).
    // A fresh one starts over from the blocks' natural places, as a change of zoom does: a layout built up pass by pass
    // while a slow machine was still drawing could keep a gap measured before a block grew, and the PDF then put a block
    // on another page than the editor.
    const remeasure = (event: Event) => {
      if (event instanceof CustomEvent && (event.detail as { fresh?: boolean } | null)?.fresh) {
        clearOpened(sheet)
        applied = new WeakMap()
      }
      forceMeasureAll = true
      // At once, not on the next frame: the print window must not see the blocks between clearing and placing them.
      if (frame) cancelAnimationFrame(frame)
      run()
    }
    window.addEventListener(RELAYOUT_EVENT, remeasure)

    return () => {
      disposed = true
      window.removeEventListener(RELAYOUT_EVENT, remeasure)
      if (frame) cancelAnimationFrame(frame)
      resizes.disconnect()
      mutations.disconnect()
      // Leave the DOM as the next effect expects to find it: nothing opened.
      clearOpened(sheet)
    }
  }, [editor, sheetRef, geometry, zoom, chapterBreaks, revision, enabled])

  return pageCount
}

/** Takes away every space the layout opened in the blocks, leaving them where they would be with no pages. */
function clearOpened(sheet: HTMLElement): void {
  const root = sheet.querySelector<HTMLElement>('[data-slate-editor]')
  for (const outer of Array.from(root?.children ?? [])) {
    if (!(outer instanceof HTMLElement)) continue
    outer.style.marginTop = ""
    const inner = innerElement(outer)
    clearRowGaps(inner)
    unmaskCodeBox(inner)
    if (inner.hasAttribute("data-pv-split")) {
      inner.removeAttribute("data-pv-split")
      inner.style.removeProperty("--pv-float-height")
      inner.style.removeProperty("--pv-float-shape")
      wrapperOf(inner)?.style.removeProperty("--pv-gap-mask")
    }
    if (inner.dataset.slateType === "pagebreak" || inner.classList.contains("slate-pagebreak")) inner.style.height = ""
  }
}

import { useEffect, useState, type RefObject } from "react"
import type { PlateEditor } from "platejs/react"
import { setBlockPages } from "./block-pages-store"
import { blockKind } from "./block-kind"
import { paginate, type BlockKind, type BlockSplit, type MeasuredBlock, type PageHint } from "./pagination"
import { engineLayoutStore, type EngineLayout } from "@/features/typst/typst-layout"
import type { EngineBlock } from "@/features/typst/protocol"
import type { SheetGeometry } from "./sheet-css"
import { collectWordSpacing, commitWordSpacing, resetWordSpacing, type WordSpacingWrite } from "./word-spacing"
import { gapMask, maskCodeBox, unmaskCodeBox } from "./code-box-mask"
import {
  applyRowGaps,
  clearRowGaps,
  collectRowGapSnapshot,
  innerElement,
  ownMarginTop,
  readLineBottoms,
  readRowBottoms,
  splitShape,
  engineLineGaps,
  applyLineGaps,
  clearLineGaps,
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
  /** Engine entry applied when these measurements were taken (TypstLines can affect wrapping). */
  engineBlock?: EngineBlock
  /** Line (or row) bottoms read for the block at this width and height. */
  lines?: { width: number; height: number; bottoms: readonly number[] | undefined }
}

/** Kinds measured and split by rows rather than lines. */
const MAX_PASSES = 4
const isRowKind = (kind: BlockKind) => kind === "keep" || kind === "rows"

function sameSplits(a: readonly BlockSplit[], b: readonly BlockSplit[]): boolean {
  return a.length === b.length && a.every((split, index) => Math.abs(split.offset - b[index]!.offset) < 0.5 && Math.abs(split.size - b[index]!.size) < 0.5)
}

function sameEngineLineBreaks(a: EngineBlock | undefined, b: EngineBlock | undefined): boolean {
  if (a === b) return true
  const la = a?.lines ?? []
  const lb = b?.lines ?? []
  if (la.length !== lb.length) return false
  // TypstLinesPlugin only injects breaks/hyphens from `start` and `hyphen`; shifted page numbers don't change DOM wrapping.
  if (la.length < 2 && lb.length < 2) return true
  return la.every((line, index) => line.start === lb[index]!.start && line.hyphen === lb[index]!.hyphen)
}

/**
 * The engine's page for each block, for the blocks before the first one that
 * changed since the engine laid them out: past an edit the engine's pages are
 * a keystroke old, so the page view decides there until the next answer.
 */
export function engineHints(children: readonly object[], layout: EngineLayout, marginPx: number): Map<string, PageHint> {
  const hints = new Map<string, PageHint>()
  if (!layout.map) return hints
  for (let index = 0; index < children.length; index += 1) {
    const node = children[index]!
    const id = (node as { id?: unknown }).id
    if (typeof id !== "string" || layout.order[index] !== id || layout.nodes.get(id) !== node) break
    const block = layout.byId.get(id)
    // Blocks Typst prints elsewhere (a footnote's text goes to the foot of its page) have no place of their own.
    if (!block) continue
    const breaks: number[] = []
    block.lines.forEach((line, lineIndex) => {
      if (lineIndex > 0 && line.page !== block.lines[lineIndex - 1]!.page) breaks.push(lineIndex)
    })
    hints.set(id, { page: block.page - 1, top: (block.top * 96) / 72 - marginPx, ...(block.lines.length > 0 ? { lineCount: block.lines.length, breaks } : {}) })
  }
  return hints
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
  /** Typst draws the pages: every block it laid out goes where its drawing is. */
  painted?: boolean
}

export function usePageLayout({ editor, sheetRef, geometry, zoom, chapterBreaks, revision, painted = false }: PageLayoutOptions): number {
  const [pageCount, setPageCount] = useState(1)

  useEffect(() => {
    const sheet = sheetRef.current
    // Where Typst draws the pages it has decided them; the editing layer is placed by `usePaintedPlacement`.
    if (!sheet || painted || typeof ResizeObserver === "undefined") return
    const applied = new WeakMap<HTMLElement, Applied>()
    resetWordSpacing()
    let frame = 0
    let disposed = false
    let observedRoot: HTMLElement | null = null
    let lastSheetWidth = -1
    let forceMeasureAll = true
    const observed = new Set<Element>()
    const dirtyElements = new Set<Element>()
    const ignoreNextResize = new Set<Element>()

    const pass = (): boolean => {
      const root = sheet.querySelector<HTMLElement>('[data-slate-editor]')
      if (!root) return false
      const sheetWidth = sheet.clientWidth
      const widthChanged = lastSheetWidth < 0 || Math.abs(sheetWidth - lastSheetWidth) >= 0.5
      if (widthChanged) forceMeasureAll = true
      lastSheetWidth = sheetWidth

      const engineLayout = engineLayoutStore(editor).getState()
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
      const engineBlocks = new Map<string, EngineBlock | undefined>()
      const blocks: MeasuredBlock[] = []

      // Phase 1: Pure DOM reads (skipping unchanged blocks when geometry and neighbor nodes match).
      let origin: number | undefined
      let previousBottom = 0
      let previousId: string | undefined
      let prevHeightWasZero = false
      const spacingWrites: WordSpacingWrite[] = []

      for (let index = 0; index < outers.length; index += 1) {
        const outer = outers[index]!
        const inner = inners[index]!
        const id = inner.dataset.blockId ?? outer.dataset.blockId ?? `#${index}`
        const kind = kinds.get(id) ?? "keep"
        const state = applied.get(outer)
        const node = nodes.get(id)
        const prev = previousId === undefined ? undefined : nodes.get(previousId)
        previousId = id
        const engineBlock = node !== undefined && typeof id === "string" && engineLayout.nodes.get(id) === node
          ? engineLayout.byId.get(id)
          : undefined
        engineBlocks.set(id, engineBlock)

        const isDirty = forceMeasureAll
          || !state
          || node === undefined
          || state.node !== node
          || state.prev !== prev
          || !sameEngineLineBreaks(state.engineBlock, engineBlock)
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
          if (state?.node !== node || !sameEngineLineBreaks(state?.engineBlock, engineBlock) || widthChanged || dirtyElements.has(outer)) {
            const write = collectWordSpacing(inner, zoom, node)
            if (write) spacingWrites.push(write)
          }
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
        })
      }

      forceMeasureAll = false
      dirtyElements.clear()

      // Phase 2: Pure pagination (line/row bottoms are still read before any Phase 3 DOM writes).
      const hints = engineHints(editor.children, engineLayout, geometry.marginPx)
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
          const width = state && !widthChanged && state.node === nodes.get(id) && sameEngineLineBreaks(state.engineBlock, engineBlocks.get(id))
            ? state.lines?.width ?? (inner?.offsetWidth ?? 0)
            : (inner?.offsetWidth ?? 0)
          const node = nodes.get(id)
          // Lines only move when the block's text, engine breaks, width, or height does.
          if (state?.lines && state.node === node && sameEngineLineBreaks(state.engineBlock, engineBlocks.get(id)) && state.lines.width === width && Math.abs(state.lines.height - height) < 0.01) {
            lineCache.set(id, state.lines.bottoms)
          } else {
            const bottoms = inner && outer ? read(inner, zoom, height, state?.splits ?? []) : undefined
            lineCache.set(id, bottoms)
            freshLines.set(id, { width, height, bottoms })
          }
        }
        return lineCache.get(id)
      }, 0, (id) => hints.get(id))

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
      for (const write of spacingWrites) commitWordSpacing(write)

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
        const shorter = distance < block.gapBefore - 0.5
        const set = placement.anchored ? Math.abs(placement.before) >= 0.5 && !(shorter && outer === inner) : placement.before > 0
        const marginTop = !set ? 0 : shorter && placement.anchored ? distance - block.gapBefore : distance
        if (Math.abs((previous?.before ?? 0) - marginTop) >= 0.5 || (set && previous?.set !== true) || (!set && previous?.set === true)) {
          outer.style.marginTop = set ? `${marginTop}px` : ""
          if (outer === inner) shouldRepass = true
        }
        if (!sameSplits(previous?.splits ?? [], placement.splits)) {
          const rowSplit = isRowKind(block.kind)
          if (placement.splits.length > 0) {
            if (rowSplit) {
              const snapshot = preReadRows.get(block.id)!
              applyRowGaps(inner, placement.splits, snapshot)
              maskCodeBox(inner, placement.splits, zoom, snapshot.codeBoxDelta)
            } else {
              const { height, shape } = splitShape(placement.splits)
              // A gap that opens at the very first line needs no shape: a plain spacer (WebKit sets text beside a full-width shaped float instead of below it).
              const top = placement.splits.length === 1 && placement.splits[0]!.offset <= 1
              // The engine's lines never wrap (nowrap), and WebKit sets such a line beside a float rather than below it: open the gap at the line's own break.
              const lineGaps = top ? undefined : engineLineGaps(inner, lineCache.get(block.id) ?? applied.get(outer)?.lines?.bottoms, placement.splits)
              if (lineGaps) applyLineGaps(inner, lineGaps)
              else clearLineGaps(inner)
              inner.setAttribute("data-pv-split", top ? "top" : lineGaps ? "lines" : "")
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
            clearLineGaps(inner)
            inner.removeAttribute("data-pv-split")
            inner.style.removeProperty("--pv-float-height")
            inner.style.removeProperty("--pv-float-shape")
            wrapperOf(inner)?.style.removeProperty("--pv-gap-mask")
          }
          ignoreNextResize.add(outer)
          shouldRepass = true
        }
        if (Math.abs((previous?.fill ?? 0) - placement.fill) >= 0.5) {
          inner.style.height = placement.fill > 0 ? `${placement.fill}px` : ""
          ignoreNextResize.add(outer)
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
          engineBlock: engineBlocks.get(block.id),
          lines: freshLines.get(block.id) ?? (previous?.node === nodes.get(block.id) && sameEngineLineBreaks(previous?.engineBlock, engineBlocks.get(block.id)) ? previous?.lines : undefined),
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
          ignoreNextResize.delete(element)
        }
      }
      for (const outer of outers) {
        if (!observed.has(outer)) {
          ignoreNextResize.add(outer)
          resizes.observe(outer)
          observed.add(outer)
        }
      }
      return shouldRepass
    }

    const run = () => {
      frame = 0
      if (disposed) return
      // Opening splits can reflow lines within a block; a few passes settle it.
      for (let count = 0; count < MAX_PASSES && pass(); count += 1);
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
        if (ignoreNextResize.delete(entry.target)) continue
        dirtyElements.add(entry.target)
        relevant = true
      }
      if (relevant) schedule()
    })
    resizes.observe(sheet)
    const mutations = new MutationObserver(() => schedule())
    const stopEngine = engineLayoutStore(editor).subscribe(() => schedule())
    schedule()
    void document.fonts?.ready.then(() => {
      forceMeasureAll = true
      schedule()
    })

    return () => {
      disposed = true
      stopEngine()
      if (frame) cancelAnimationFrame(frame)
      resizes.disconnect()
      mutations.disconnect()
      // Leave the DOM as the next effect expects to find it: nothing opened.
      const root = sheet.querySelector<HTMLElement>('[data-slate-editor]')
      for (const outer of Array.from(root?.children ?? [])) {
        if (!(outer instanceof HTMLElement)) continue
        outer.style.marginTop = ""
        const inner = innerElement(outer)
        clearRowGaps(inner)
        unmaskCodeBox(inner)
        if (inner.hasAttribute("data-pv-split")) {
          clearLineGaps(inner)
          inner.removeAttribute("data-pv-split")
          inner.style.removeProperty("--pv-float-height")
          inner.style.removeProperty("--pv-float-shape")
          wrapperOf(inner)?.style.removeProperty("--pv-gap-mask")
        }
        if (inner.dataset.slateType === "pagebreak" || inner.classList.contains("slate-pagebreak")) inner.style.height = ""
      }
    }
  }, [editor, sheetRef, geometry, zoom, chapterBreaks, revision, painted])

  return pageCount
}

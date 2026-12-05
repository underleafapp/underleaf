import { useEffect, useState, type RefObject } from "react"
import type { PlateEditor } from "platejs/react"
import { setBlockPages } from "./block-pages-store"
import { blockKind } from "./block-kind"
import { paginate, type BlockKind, type BlockSplit, type MeasuredBlock, type PageHint } from "./pagination"
import { engineLayoutStore, type EngineLayout } from "@/features/typst/typst-layout"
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
  /** The Slate node these measurements were made for: an unchanged node needs no new reads. */
  node: unknown
  /** The node before it: sibling selectors can change a block's margin. */
  prev: unknown
  /** Line (or row) bottoms read for the block at this width and height. */
  lines?: { width: number; height: number; bottoms: readonly number[] | undefined }
}

/** Kinds measured and split by rows rather than lines. */
const MAX_PASSES = 4
const isRowKind = (kind: BlockKind) => kind === "keep" || kind === "rows"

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
  return collapsedMarginTop(inner)
}

/**
 * The top margin a block shows, with the margins of its first descendants that
 * collapse through it (a figure inside its block element), as CSS combines them:
 * the largest positive plus the most negative.
 */
function collapsedMarginTop(element: HTMLElement): number {
  let largest = 0
  let smallest = 0
  let node: Element | null = element
  while (node instanceof HTMLElement) {
    const style = getComputedStyle(node)
    const margin = Number.parseFloat(style.marginTop) || 0
    largest = Math.max(largest, margin)
    smallest = Math.min(smallest, margin)
    // Padding, a border or a new formatting context keeps the children's margins inside.
    if (style.display !== "block" || style.overflow !== "visible" || (Number.parseFloat(style.paddingTop) || 0) > 0 || (Number.parseFloat(style.borderTopWidth) || 0) > 0) break
    node = firstInFlowChild(node)
  }
  return largest + smallest
}

function firstInFlowChild(element: HTMLElement): Element | null {
  for (const child of Array.from(element.children)) {
    const style = getComputedStyle(child)
    if (style.display === "none" || style.position === "absolute" || style.position === "fixed") continue
    return child
  }
  return null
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

/** The rows a tall table, code block or table of contents may split between: table rows, code lines, or entries. */
function rowsOf(inner: HTMLElement): HTMLElement[] {
  const table = inner.querySelector("table")
  if (table) return Array.from(table.rows)
  const lines = inner.querySelectorAll<HTMLElement>(".slate-code_line")
  if (lines.length > 0) return Array.from(lines)
  const entries = inner.querySelectorAll<HTMLElement>(".ul-toc-entry")
  if (entries.length > 0) return Array.from(entries)
  // Record blocks: the innermost parts print keeps whole (a resume entry, a timeline milestone, an invoice line).
  const kept = Array.from(inner.querySelectorAll<HTMLElement>('[style*="break-inside: avoid"]'))
  return kept.filter((element) => !kept.some((other) => other !== element && element.contains(other)))
}

/** Row boundaries of a table or code block, from its top, with any opened gaps taken back out. */
function readRowBottoms(inner: HTMLElement, zoom: number, height: number, applied: readonly BlockSplit[]): number[] | undefined {
  const rows = rowsOf(inner)
  if (rows.length === 0) return undefined
  const blockTop = inner.getBoundingClientRect().top
  let shift = 0
  let next = 0
  const tops = rows.map((row) => {
    const top = (row.getBoundingClientRect().top - blockTop) / zoom
    // A row that carries an opened gap starts that much lower.
    while (next < applied.length && top - shift - applied[next]!.size >= applied[next]!.offset - 0.5) {
      shift += applied[next]!.size
      next += 1
    }
    return top - shift
  })
  return tops.map((_, index) => (index === tops.length - 1 ? height : tops[index + 1]!))
}

const ROW_GAP = "data-pv-row-gap"

/** Remove the space opened between rows (row gaps are a margin on a code line, or padding on a table row's cells). */
function clearRowGaps(inner: HTMLElement): void {
  for (const element of Array.from(inner.querySelectorAll<HTMLElement>(`[${ROW_GAP}]`))) {
    if (element.dataset.pvBase !== undefined) element.style.paddingTop = element.dataset.pvBase
    else element.style.marginTop = element.dataset.pvBaseMargin ?? ""
    delete element.dataset.pvBaseMargin
    element.removeAttribute(ROW_GAP)
    delete element.dataset.pvBase
  }
}

/** Open each split's space above the first row that starts at or below it. */
function applyRowGaps(inner: HTMLElement, splits: readonly BlockSplit[], zoom: number): void {
  clearRowGaps(inner)
  const blockTop = inner.getBoundingClientRect().top
  const rows = rowsOf(inner).map((row) => ({ row, top: (row.getBoundingClientRect().top - blockTop) / zoom }))
  for (const split of splits) {
    const target = rows.find((candidate) => candidate.top >= split.offset - 0.5)?.row
    if (!target) continue
    if (target instanceof HTMLTableRowElement) {
      for (const cell of Array.from(target.cells)) {
        cell.dataset.pvBase = cell.style.paddingTop
        cell.style.paddingTop = `calc(${getComputedStyle(cell).paddingTop} + ${split.size}px)`
        cell.setAttribute(ROW_GAP, "")
      }
    } else {
      // Keep the row's own margin (a record block's entries carry one inline) under the gap.
      target.dataset.pvBaseMargin = target.style.marginTop
      target.style.marginTop = `calc(${getComputedStyle(target).marginTop} + ${split.size}px)`
      target.setAttribute(ROW_GAP, "")
    }
  }
}

/**
 * A mask for the block's drag wrapper that hides the gaps opened inside it, so
 * what is drawn over the whole block (the selection tint) stays on the paper
 * and leaves the space between pages, with its footer and header, alone.
 */
function gapMask(splits: readonly BlockSplit[], innerTop: number): string {
  const stops: string[] = []
  let shift = 0
  for (const split of splits) {
    const top = innerTop + split.offset + shift
    const bottom = top + split.size
    stops.push(`#000 ${top}px`, `transparent ${top}px`, `transparent ${bottom}px`, `#000 ${bottom}px`)
    shift += split.size
  }
  return `linear-gradient(to bottom, #000 0, ${stops.join(", ")})`
}

/** The drag wrapper between the block's outer element and its own element, while editing. */
function wrapperOf(inner: HTMLElement): HTMLElement | null {
  const wrapper = inner.parentElement?.closest<HTMLElement>(".slate-blockWrapper")
  return wrapper && wrapper.contains(inner) ? wrapper : null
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

/**
 * The engine's page for each block, for the blocks before the first one that
 * changed since the engine laid them out: past an edit the engine's pages are
 * a keystroke old, so the page view decides there until the next answer.
 */
export function engineHints(children: readonly object[], layout: EngineLayout): Map<string, PageHint> {
  const hints = new Map<string, PageHint>()
  if (!layout.map) return hints
  for (let index = 0; index < children.length; index += 1) {
    const node = children[index]!
    const id = (node as { id?: unknown }).id
    if (typeof id !== "string" || layout.order[index] !== id || layout.nodes.get(id) !== node) break
    const block = layout.byId.get(id)
    if (!block) break
    const breaks: number[] = []
    block.lines.forEach((line, lineIndex) => {
      if (lineIndex > 0 && line.page !== block.lines[lineIndex - 1]!.page) breaks.push(lineIndex)
    })
    hints.set(id, { page: block.page - 1, ...(block.lines.length > 0 ? { lineCount: block.lines.length, breaks } : {}) })
  }
  return hints
}

/**
 * Justified lines that the engine broke (typst-lines-kit.tsx) end at the
 * right edge as they do in the PDF: each line gets the word spacing that
 * stretches it there. A line before a forced break is not stretched by the
 * browser, so this does what `text-align: justify` would.
 */
/** Bumped whenever the stylesheet, zoom or geometry restarts the page pass: spacing worked out under the old look is stale. */
let spacingGeneration = 0
const spacingState = new WeakMap<HTMLElement, { node: unknown; signature: string }>()

function applyWordSpacing(inner: HTMLElement, zoom: number, node: unknown): void {
  const leaves = Array.from(inner.querySelectorAll<HTMLElement>("[data-ul-line]"))
  // The spacing depends on the block, its width and the lines the engine broke: when none changed, the values set last time still hold.
  const signature = `${spacingGeneration}|${inner.offsetWidth}|${zoom}|${leaves.map((leaf) => `${leaf.dataset.ulLine}:${leaf.textContent}`).join("\u0001")}`
  const known = spacingState.get(inner)
  if (known && known.node === node && known.signature === signature) return
  spacingState.set(inner, { node, signature })
  if (leaves.length === 0 || getComputedStyle(inner).textAlign !== "justify") {
    for (const name of Array.from(inner.style)) if (name.startsWith("--ul-ws-")) inner.style.removeProperty(name)
    return
  }
  const lines = new Map<number, HTMLElement[]>()
  for (const leaf of leaves) {
    // A leaf inside another line leaf (marks nest) belongs to the outer one.
    if (leaf.parentElement?.closest("[data-ul-line]") && inner.contains(leaf.parentElement.closest("[data-ul-line]"))) continue
    const line = Number(leaf.dataset.ulLine)
    lines.set(line, [...(lines.get(line) ?? []), leaf])
  }
  const last = Math.max(...lines.keys())
  const box = inner.getBoundingClientRect()
  const style = getComputedStyle(inner)
  const right = box.right - ((Number.parseFloat(style.paddingRight) || 0) + (Number.parseFloat(style.borderRightWidth) || 0)) * zoom
  for (const [line, parts] of lines) {
    if (line === last) continue
    const texts: Text[] = []
    for (const part of parts) {
      const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!(node.parentElement?.closest("[data-slate-zero-width]"))) texts.push(node as Text)
      }
    }
    const text = texts.map((node) => node.data).join("")
    if (text.endsWith("\n")) continue
    const trimmed = text.replace(/\s+$/, "")
    const spaces = trimmed.split(" ").length - 1
    if (spaces === 0 || texts.length === 0) continue
    let remaining = trimmed.length
    let endNode = texts[0]!
    let endOffset = 0
    for (const node of texts) {
      endNode = node
      if (remaining <= node.data.length) { endOffset = remaining; break }
      remaining -= node.data.length
      endOffset = node.data.length
    }
    const range = document.createRange()
    range.setStart(texts[0]!, 0)
    range.setEnd(endNode, endOffset)
    const lineRight = range.getBoundingClientRect().right
    const name = `--ul-ws-${line}`
    const current = Number.parseFloat(inner.style.getPropertyValue(name)) || 0
    const next = current + (right - lineRight) / zoom / spaces
    if (Math.abs(next - current) > 0.05) inner.style.setProperty(name, `${next.toFixed(3)}px`)
  }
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
    spacingGeneration += 1
    let frame = 0
    let disposed = false
    let observedRoot: HTMLElement | null = null
    const observed = new Set<Element>()

    const pass = (): boolean => {
      const root = sheet.querySelector<HTMLElement>('[data-slate-editor]')
      if (!root) return false
      const origin = sheet.getBoundingClientRect().top / zoom + geometry.marginPx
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
      const inners = new Map<string, HTMLElement>()
      const outerOf = new Map<string, HTMLElement>()
      const ownMargins = new Map<string, number>()
      const prevOf = new Map<string, unknown>()
      const blocks: MeasuredBlock[] = []
      let previousBottom = origin
      let previousId: string | undefined
      outers.forEach((outer, index) => {
        const inner = innerElement(outer)
        const id = inner.dataset.blockId ?? outer.dataset.blockId ?? `#${index}`
        const kind = kinds.get(id) ?? "keep"
        const state = applied.get(outer)
        applyWordSpacing(inner, zoom, nodes.get(id))
        const rect = inner.getBoundingClientRect()
        const top = rect.top / zoom
        const bottom = rect.bottom / zoom
        const opened = (state?.splits.reduce((sum, split) => sum + split.size, 0) ?? 0) + (state?.fill ?? 0)
        const breakBefore = chapterBreaks && types.get(id) === "h1"
        const measuredGap = top - previousBottom
        const gapBefore = state && state.before > 0 ? state.naturalGap : measuredGap
        // Computed styles are read once per node: an unchanged block keeps its margin until the stylesheet changes (which restarts this effect).
        const node = nodes.get(id)
        const prev = previousId === undefined ? undefined : nodes.get(previousId)
        previousId = id
        const cached = state && node !== undefined && state.node === node && state.prev === prev
        const marginTop = cached ? state.ownMarginTop : ownMarginTop(outer, inner, state)
        ownMargins.set(id, marginTop)
        prevOf.set(id, prev)
        blocks.push({
          id,
          kind,
          height: Math.max(0, bottom - top - opened),
          gapBefore,
          breakBefore,
          // A block that starts a page keeps its top margin there, as it does in print.
          topMargin: marginTop,
        })
        inners.set(id, inner)
        outerOf.set(id, outer)
        previousBottom = bottom
      })

      const hints = engineHints(editor.children, engineLayoutStore(editor).getState())
      const heights = new Map(blocks.map((block) => [block.id, block.height]))
      const lineCache = new Map<string, readonly number[] | undefined>()
      const freshLines = new Map<string, NonNullable<Applied["lines"]>>()
      const layout = paginate(blocks, { contentHeight: geometry.contentHeightPx, jump: geometry.jumpPx }, (id) => {
        if (!lineCache.has(id)) {
          const inner = inners.get(id)
          const outer = outerOf.get(id)
          const read = isRowKind(kinds.get(id) ?? "keep") ? readRowBottoms : readLineBottoms
          const height = heights.get(id) ?? 0
          const state = outer ? applied.get(outer) : undefined
          const width = inner?.offsetWidth ?? 0
          const node = nodes.get(id)
          // Lines only move when the block's text, width or height does.
          if (state?.lines && state.node === node && state.lines.width === width && Math.abs(state.lines.height - height) < 0.01) lineCache.set(id, state.lines.bottoms)
          else {
            const bottoms = inner && outer ? read(inner, zoom, height, state?.splits ?? []) : undefined
            lineCache.set(id, bottoms)
            freshLines.set(id, { width, height, bottoms })
          }
        }
        return lineCache.get(id)
      }, 0, (id) => hints.get(id))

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
          const rowSplit = isRowKind(block.kind)
          if (placement.splits.length > 0) {
            if (rowSplit) applyRowGaps(inner, placement.splits, zoom)
            else {
              const { height, shape } = splitShape(placement.splits)
              inner.setAttribute("data-pv-split", "")
              inner.style.setProperty("--pv-float-height", `${height}px`)
              inner.style.setProperty("--pv-float-shape", shape)
            }
            const wrapper = wrapperOf(inner)
            if (wrapper) wrapper.style.setProperty("--pv-gap-mask", gapMask(placement.splits, (inner.getBoundingClientRect().top - wrapper.getBoundingClientRect().top) / zoom))
          } else {
            if (rowSplit) clearRowGaps(inner)
            inner.removeAttribute("data-pv-split")
            inner.style.removeProperty("--pv-float-height")
            inner.style.removeProperty("--pv-float-shape")
            wrapperOf(inner)?.style.removeProperty("--pv-gap-mask")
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
    resizes.observe(sheet)
    const mutations = new MutationObserver(schedule)
    const stopEngine = engineLayoutStore(editor).subscribe(schedule)
    schedule()
    void document.fonts?.ready.then(schedule)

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
        if (inner.hasAttribute("data-pv-split")) {
          inner.removeAttribute("data-pv-split")
          inner.style.removeProperty("--pv-float-height")
          inner.style.removeProperty("--pv-float-shape")
          wrapperOf(inner)?.style.removeProperty("--pv-gap-mask")
        }
        if (inner.dataset.slateType === "pagebreak" || inner.classList.contains("slate-pagebreak")) inner.style.height = ""
      }
    }
  }, [editor, sheetRef, geometry, zoom, chapterBreaks, revision])

  return pageCount
}

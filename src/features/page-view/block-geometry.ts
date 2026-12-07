import type { BlockSplit } from "./pagination"

/**
 * Pure DOM box/row/line measurement and split-writing helpers used by `usePageLayout`.
 * Every read (`collectRowGapSnapshot`, `readLineBottoms`, `readRowBottoms`, `ownMarginTop`)
 * is isolated from Phase 3 DOM mutations (`applyRowGaps`, `clearRowGaps`) so layout passes
 * never trigger synchronous read-after-write reflow.
 */

export interface RowGapSnapshot {
  rows: HTMLElement[]
  tops: number[]
  baseStyles: string[]
  codeBoxDelta?: number
}

const ROW_GAP = "data-pv-row-gap"

export function innerElement(outer: HTMLElement): HTMLElement {
  if (outer.matches('[data-slate-node="element"]')) return outer
  return outer.querySelector<HTMLElement>('[data-slate-node="element"]') ?? outer
}

function firstInFlowChild(element: HTMLElement): Element | null {
  for (const child of Array.from(element.children)) {
    const style = getComputedStyle(child)
    if (style.display === "none" || style.position === "absolute" || style.position === "fixed") continue
    return child
  }
  return null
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

/**
 * The block's own top margin. When outer === inner (a page break with no drag wrapper),
 * the opened space lives on `outer.style.marginTop`, so reuse the cached base margin.
 */
export function ownMarginTop(outer: HTMLElement, inner: HTMLElement, cachedOwnMargin: number | undefined): number {
  if (outer === inner && outer.style.marginTop) return cachedOwnMargin ?? 0
  return collapsedMarginTop(inner)
}

/** Bottom edges of the block's lines, from its top, with any opened gaps taken back out. */
export function readLineBottoms(inner: HTMLElement, zoom: number, height: number, applied: readonly BlockSplit[]): number[] | undefined {
  const range = document.createRange()
  range.selectNodeContents(inner)
  const blockTop = inner.getBoundingClientRect().top
  const rects = Array.from(range.getClientRects())
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) => ({ top: (rect.top - blockTop) / zoom, bottom: (rect.bottom - blockTop) / zoom }))
    .sort((a, b) => a.top - b.top)
  // A gap opened at an engine line break (applyLineGaps) shows as its leaf's box, as tall as the gap: not a line.
  const lineRects = applied.length > 0 && inner.dataset.pvGapLines ? rects.filter((rect) => !applied.some((split) => Math.abs(rect.bottom - rect.top - split.size) < 0.75)) : rects
  if (lineRects.length === 0) return undefined
  const lines: Array<{ top: number; bottom: number }> = []
  for (const rect of lineRects) {
    const last = lines[lines.length - 1]
    const overlap = last ? Math.min(last.bottom, rect.bottom) - Math.max(last.top, rect.top) : 0
    if (last && overlap > 0.5 * Math.min(last.bottom - last.top, rect.bottom - rect.top)) {
      last.top = Math.min(last.top, rect.top)
      last.bottom = Math.max(last.bottom, rect.bottom)
    } else lines.push({ ...rect })
  }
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
  return lines.map((line, index) => (index === lines.length - 1 ? height : (line.bottom + lines[index + 1]!.top) / 2))
}

/** The rows a tall table, code block or table of contents may split between. */
function rowsOf(inner: HTMLElement): HTMLElement[] {
  const table = inner.querySelector("table")
  if (table) return Array.from(table.rows)
  const lines = inner.querySelectorAll<HTMLElement>(".slate-code_line")
  if (lines.length > 0) return Array.from(lines)
  const entries = inner.querySelectorAll<HTMLElement>(".ul-toc-entry")
  if (entries.length > 0) return Array.from(entries)
  const kept = Array.from(inner.querySelectorAll<HTMLElement>('[style*="break-inside: avoid"]'))
  return kept.filter((element) => !kept.some((other) => other !== element && element.contains(other)))
}

/** Un-gapped row tops relative to `inner`'s top edge. */
function measureRowTops(inner: HTMLElement, rows: readonly HTMLElement[], zoom: number, applied: readonly BlockSplit[]): number[] {
  const blockTop = inner.getBoundingClientRect().top
  let shift = 0
  let next = 0
  return rows.map((row) => {
    const top = (row.getBoundingClientRect().top - blockTop) / zoom
    while (next < applied.length && top - shift - applied[next]!.size >= applied[next]!.offset - 0.5) {
      shift += applied[next]!.size
      next += 1
    }
    return top - shift
  })
}

/** Row boundaries of a table or code block, from its top, with any opened gaps taken back out. */
export function readRowBottoms(inner: HTMLElement, zoom: number, height: number, applied: readonly BlockSplit[]): number[] | undefined {
  const rows = rowsOf(inner)
  if (rows.length === 0) return undefined
  const tops = measureRowTops(inner, rows, zoom, applied)
  return tops.map((_, index) => (index === tops.length - 1 ? height : tops[index + 1]!))
}

/** Pre-reads row positions and base CSS spacing during the read phase so Phase 3 writes never force layout. */
export function collectRowGapSnapshot(inner: HTMLElement, zoom: number, applied: readonly BlockSplit[]): RowGapSnapshot {
  const rows = rowsOf(inner)
  const tops = rows.length > 0 ? measureRowTops(inner, rows, zoom, applied) : []
  const baseStyles = rows.map((row) => {
    if (row instanceof HTMLTableRowElement) {
      const cell = row.cells[0]
      if (!cell) return "0px"
      return cell.dataset.pvBaseStyle ?? getComputedStyle(cell).paddingTop
    }
    return row.dataset.pvBaseStyle ?? getComputedStyle(row).marginTop
  })
  const box = inner.querySelector<HTMLElement>("pre")
  const codeBoxDelta = box && inner.querySelector(".slate-code_line")
    ? (inner.getBoundingClientRect().top - box.getBoundingClientRect().top) / zoom
    : undefined
  return { rows, tops, baseStyles, codeBoxDelta }
}

/** Remove the space opened between rows. */
export function clearRowGaps(inner: HTMLElement): void {
  for (const element of Array.from(inner.querySelectorAll<HTMLElement>(`[${ROW_GAP}]`))) {
    if (element.dataset.pvBase !== undefined) element.style.paddingTop = element.dataset.pvBase
    else element.style.marginTop = element.dataset.pvBaseMargin ?? ""
    delete element.dataset.pvBaseMargin
    delete element.dataset.pvBaseStyle
    element.removeAttribute(ROW_GAP)
    delete element.dataset.pvBase
  }
}

/** Open each split's space above the first row that starts at or below it using pre-measured geometry. */
export function applyRowGaps(inner: HTMLElement, splits: readonly BlockSplit[], snapshot: RowGapSnapshot): void {
  clearRowGaps(inner)
  for (const split of splits) {
    const idx = snapshot.tops.findIndex((top) => top >= split.offset - 0.5)
    if (idx < 0) continue
    const target = snapshot.rows[idx]
    const baseStyle = snapshot.baseStyles[idx] ?? "0px"
    if (!target) continue
    if (target instanceof HTMLTableRowElement) {
      for (const cell of Array.from(target.cells)) {
        cell.dataset.pvBase = cell.style.paddingTop
        cell.dataset.pvBaseStyle = baseStyle
        cell.style.paddingTop = `calc(${baseStyle} + ${split.size}px)`
        cell.setAttribute(ROW_GAP, "")
      }
    } else {
      target.dataset.pvBaseMargin = target.style.marginTop
      target.dataset.pvBaseStyle = baseStyle
      target.style.marginTop = `calc(${baseStyle} + ${split.size}px)`
      target.setAttribute(ROW_GAP, "")
    }
  }
}

/** The drag wrapper between the block's outer element and its own element, while editing. */
export function wrapperOf(inner: HTMLElement): HTMLElement | null {
  const wrapper = inner.parentElement?.closest<HTMLElement>(".slate-blockWrapper")
  return wrapper && wrapper.contains(inner) ? wrapper : null
}

export function splitShape(splits: readonly BlockSplit[]): { height: number; shape: string } {
  const points: string[] = []
  let shift = 0
  let bottom = 0
  for (const split of splits) {
    const top = split.offset + shift + 1
    bottom = split.offset + shift + split.size
    points.push(`0 ${top}px`, `100% ${top}px`, `100% ${bottom}px`, `0 ${bottom}px`)
    shift += split.size
  }
  return { height: bottom, shape: `polygon(${points.join(", ")})` }
}

/**
 * The gaps of a paragraph whose lines the engine broke (typst-lines-kit.tsx),
 * opened at its own line breaks: each split's offset is the bottom of one of
 * the screen's lines, and the line after it starts with a break leaf.
 * Undefined when the screen's lines and the engine's breaks disagree.
 */
export function engineLineGaps(inner: HTMLElement, lines: readonly number[] | undefined, splits: readonly BlockSplit[]): Array<{ line: string; size: number }> | undefined {
  if (!lines || splits.length === 0) return undefined
  const breaks = Array.from(inner.querySelectorAll<HTMLElement>(".ul-line-break[data-ul-break]"))
  if (breaks.length === 0 || breaks.length + 1 !== lines.length) return undefined
  const gaps: Array<{ line: string; size: number }> = []
  for (const split of splits) {
    const index = lines.findIndex((bottom) => Math.abs(bottom - split.offset) < 0.5)
    const leaf = index >= 0 ? breaks[index] : undefined
    const line = leaf?.dataset.ulBreak
    if (!line) return undefined
    gaps.push({ line, size: split.size })
  }
  return gaps
}

/** Open each gap above its line (`--pv-gap-line-N`, read by the line's break leaf). */
export function applyLineGaps(inner: HTMLElement, gaps: ReadonlyArray<{ line: string; size: number }>): void {
  clearLineGaps(inner)
  for (const gap of gaps) {
    inner.style.setProperty(`--pv-gap-line-${gap.line}`, `${gap.size}px`)
    inner.style.setProperty(`--pv-break-line-${gap.line}`, "block")
  }
  inner.dataset.pvGapLines = gaps.map((gap) => gap.line).join(" ")
}

/** Remove the gaps opened at line breaks. */
export function clearLineGaps(inner: HTMLElement): void {
  const lines = inner.dataset.pvGapLines
  if (lines === undefined) return
  for (const line of lines.split(" ").filter(Boolean)) {
    inner.style.removeProperty(`--pv-gap-line-${line}`)
    inner.style.removeProperty(`--pv-break-line-${line}`)
  }
  delete inner.dataset.pvGapLines
}

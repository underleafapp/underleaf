/**
 * Page layout for the editor's page view, as pure arithmetic.
 *
 * The editor stays one continuous editable. Pages are fixed slots stacked
 * down the canvas (sheet, desk gap, sheet, ...) and this pass decides how
 * much space to open before a block, or between two lines of a paragraph, so
 * that nothing sits in a page margin or in the gap between sheets. It follows
 * the print stylesheet's rules: headings stay with what follows, figures and
 * tables are not split unless taller than a page (then they split between
 * rows), paragraphs split between lines with two lines kept on each side.
 *
 * All lengths are CSS pixels. Vertical positions are measured from the top of
 * the first page's text area.
 */

export interface PageMetrics {
  /** Height of the text area of one page (paper height minus both margins). */
  contentHeight: number
  /** Distance from the bottom of one page's text area to the top of the next: bottom margin, desk gap, top margin. */
  jump: number
}

export type BlockKind =
  /** Moves to the next page whole when it does not fit. */
  | "keep"
  /** Flows across pages between its rows (code lines, table rows past print's keep limit, contents entries). */
  | "rows"
  /** A paragraph: may split between lines. */
  | "text"
  /** A heading: never last on a page. */
  | "heading"
  /** An explicit page break: fills the rest of its page. */
  | "break"

export interface MeasuredBlock {
  id: string
  kind: BlockKind
  /** Height of the block's border box, without any space this pass opened earlier. */
  height: number
  /** Space above the block that belongs to the flow (collapsed margins), without any opened space. */
  gapBefore: number
  /** Starts a new page (chapter breaks). */
  breakBefore?: boolean
  /** The block's own top margin, which it keeps at the top of a page as print keeps it there. */
  topMargin?: number
  /** A table's header row height: the row is drawn again at the top of each page the table runs on to. */
  repeat?: number
}

/** Bottom edges of a paragraph's lines, from the block's top, in order. */
export type LineReader = (id: string) => readonly number[] | undefined

export interface BlockSplit {
  /** Where the gap opens, from the block's top (a line boundary). */
  offset: number
  /** Height of the gap. */
  size: number
}

export interface BlockPlacement {
  /** Space opened above the block, on top of its own margins. */
  before: number
  /** Gaps opened between lines. */
  splits: BlockSplit[]
  /** For a page break: the height that fills the rest of the page. */
  fill: number
  /** Page the block starts on, from 0. */
  page: number
  /** Top of the block after placement. */
  top: number
}

export interface PageLayout {
  placements: Map<string, BlockPlacement>
  pageCount: number
}

const EPSILON = 0.5
const ORPHANS = 2
const WIDOWS = 2

/** The PDF is these same pages printed by Chromium, so this layout is the PDF's. */
export function paginate(blocks: readonly MeasuredBlock[], metrics: PageMetrics, readLines?: LineReader, startOffset = 0): PageLayout {
  const { contentHeight, jump } = metrics
  const period = contentHeight + jump
  const placements = new Map<string, BlockPlacement>()
  if (!(contentHeight > 0) || !(period > 0)) return { placements, pageCount: 1 }

  const pageOf = (y: number) => Math.max(0, Math.floor((y + EPSILON) / period))
  const pageTop = (page: number) => page * period
  const pageLimit = (page: number) => page * period + contentHeight

  /** Bottom of the previous block. */
  let cursor = startOffset
  /** The next block must open a new page (after a page break). */
  let forced = false
  let lastBottom = startOffset

  /** The room a block needs on the page it starts on before it may stay there. */
  const minimumNeed = (block: MeasuredBlock): number => {
    if (block.kind === "text") {
      const lines = readLines?.(block.id)
      if (lines && lines.length >= ORPHANS + WIDOWS) return lines[ORPHANS - 1]!
    }
    return Math.min(block.height, contentHeight)
  }

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!
    const natural = cursor + block.gapBefore
    let page = pageOf(natural)
    let top = natural
    let before = 0
    const splits: BlockSplit[] = []
    let fill = 0
    let extra = 0

    // Print (Paged.js) lays a block that moves to a new page out afresh there, own top margin included.
    const moveToNextPage = () => {
      // A block already at the top of a page has nowhere better to go.
      const target = pageOf(cursor - EPSILON * 2) + 1
      const start = pageTop(target) + (block.topMargin ?? 0)
      if (start <= natural + EPSILON) return
      page = target
      top = start
      before = top - natural
    }

    if (forced || (block.breakBefore && index > 0 && cursor > pageTop(pageOf(cursor - EPSILON * 2)) + EPSILON)) {
      moveToNextPage()
      forced = false
    } else if (natural > pageLimit(page) + EPSILON) {
      // The flow carried it into a margin or the gap between sheets.
      moveToNextPage()
    }

    if (block.kind === "break") {
      fill = Math.max(0, pageLimit(page) - top)
      forced = true
    } else {
      let need = block.height
      // A heading stays with what follows it.
      const next = blocks[index + 1]
      if (block.kind === "heading") {
        if (next && next.kind !== "break") {
          // Headings one after another (a chapter, then its first section) go on together with the first lines after them.
          need = block.height
          let after = index + 1
          while (blocks[after]?.kind === "heading" && blocks[after + 1] && blocks[after + 1]!.kind !== "break") {
            need += blocks[after]!.gapBefore + blocks[after]!.height
            after += 1
          }
          const following = blocks[after]
          if (following && following.kind !== "break") need += following.gapBefore + minimumNeed(following)
          need = Math.max(block.height, Math.min(need, contentHeight))
        }
      }
      const fits = top + need <= pageLimit(page) + EPSILON
      const atPageTop = top <= pageTop(page) + (block.topMargin ?? 0) + EPSILON
      // A table or code block taller than a page splits between its rows, as print splits it.
      const tallKeep = block.kind === "keep" && block.height > contentHeight + EPSILON
      if (!fits && (block.kind === "text" || block.kind === "rows" || tallKeep)) {
        const lines = readLines?.(block.id)
        const plan = () => (lines ? splitLines(lines, top, page, pageLimit, pageTop, block.kind === "text" ? ORPHANS : 1, block.kind === "text" ? WIDOWS : 1, block.kind === "rows" || tallKeep ? block.repeat ?? 0 : 0) : undefined)
        let planned = plan()
        if (!planned && !atPageTop && (block.height <= contentHeight || tallKeep || block.kind === "rows")) {
          moveToNextPage()
          // Its first lines had no room at the foot of that page; one taller than a page still splits on the next.
          if (top + block.height > pageLimit(page) + EPSILON) planned = plan()
        }
        if (planned) {
          splits.push(...planned)
          extra = planned.reduce((sum, split) => sum + split.size, 0)
        }
      } else if (!fits && !atPageTop && need <= contentHeight + EPSILON) {
        moveToNextPage()
      } else if (!fits && !atPageTop && block.kind !== "heading") {
        // Taller than a page: start it on a fresh page and let it run on.
        moveToNextPage()
      }
    }

    placements.set(block.id, { before, splits, fill, page, top })
    cursor = top + block.height + extra + fill
    lastBottom = cursor
  }

  // A page break at the very end opens no page of its own: print leaves no blank sheet after it.
  const pageCount = pageOf(Math.max(0, lastBottom - EPSILON * 2)) + 1
  return { placements, pageCount }
}

/** Where a paragraph breaks across pages, or undefined when it has to move whole. */
function splitLines(
  lines: readonly number[],
  top: number,
  startPage: number,
  pageLimit: (page: number) => number,
  pageTop: (page: number) => number,
  orphans = ORPHANS,
  widows = WIDOWS,
  /** Room kept at the top of each later page for a repeated header row. */
  repeat = 0,
): BlockSplit[] | undefined {
  const count = lines.length
  if (count < orphans + widows) return undefined
  const splits: BlockSplit[] = []
  let page = startPage
  /** Space opened so far inside the block. */
  let shift = 0
  /** First line of the current page's part. */
  let first = 0
  while (first < count) {
    const limit = pageLimit(page)
    let fit = first
    while (fit < count && top + shift + lines[fit]! <= limit + EPSILON) fit += 1
    if (fit >= count) break
    // Keep two lines on each side of the break.
    if (count - fit < widows) fit = count - widows
    if (fit - first < (first === 0 ? orphans : 1)) {
      if (first === 0) return undefined
      // A later page cannot take even one line: stop splitting and let it run.
      break
    }
    const offset = lines[fit - 1]!
    const size = pageTop(page + 1) + repeat - (top + shift + offset)
    if (!(size > 0)) break
    splits.push({ offset, size })
    shift += size
    first = fit
    page += 1
  }
  return splits.length > 0 ? splits : undefined
}

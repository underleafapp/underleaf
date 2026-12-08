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
}

/** Bottom edges of a paragraph's lines, from the block's top, in order. */
export type LineReader = (id: string) => readonly number[] | undefined

/** Where the layout engine (Typst, the PDF's own layout) put a block. */
export interface PageHint {
  /** Page the block starts on, from 0. */
  page: number
  /** Where the engine put the block's top on that page, from the top of the text area, in screen px. */
  top?: number
  /** For a text block: how many lines it has, and the lines that start a new page (from 0). */
  lineCount?: number
  breaks?: readonly number[]
}

export type HintReader = (id: string) => PageHint | undefined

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
  /** Placed where the engine put it (`before` may then be negative: the screen's flow ran ahead of the PDF's). */
  anchored?: boolean
}

export interface PageLayout {
  placements: Map<string, BlockPlacement>
  pageCount: number
}

const EPSILON = 0.5
const ORPHANS = 2
const WIDOWS = 2
/** How far a paragraph the engine kept whole on a page may run past it on screen before the screen decides. */
const OVERFLOW_SLACK = 8

/**
 * With `hints`, a block the engine has placed starts on the engine's page and
 * a paragraph breaks between pages where the engine broke it, so the page
 * view matches the PDF exactly; the rules above only decide for blocks the
 * engine has not laid out yet (being typed), or when the screen's lines
 * disagree with the engine's.
 */
export function paginate(blocks: readonly MeasuredBlock[], metrics: PageMetrics, readLines?: LineReader, startOffset = 0, hints?: HintReader): PageLayout {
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

    const hint = hints?.(block.id)
    if (hint && hint.page > page) {
      const start = pageTop(hint.page) + (block.topMargin ?? 0)
      if (start > natural + EPSILON) {
        page = hint.page
        top = start
        before = top - natural
      }
      forced = false
    } else if (forced || (block.breakBefore && index > 0 && cursor > pageTop(pageOf(cursor - EPSILON * 2)) + EPSILON)) {
      moveToNextPage()
      forced = false
    } else if (natural > pageLimit(page) + EPSILON && !(hint?.top !== undefined && hint.page === page)) {
      // The flow carried it into a margin or the gap between sheets.
      moveToNextPage()
    }

    // The engine's own position: the screen's blocks and spacings differ from the PDF's by a few pixels each, and left
    // to flow they drift off the PDF's pages (a figure that fits by a hair in the PDF moves a page on the screen).
    // The block goes where the PDF has it, but never up into the block above.
    let anchored = false
    if (hint?.top !== undefined && hint.page === page && block.kind !== "break") {
      top = Math.max(pageTop(page) + hint.top, cursor)
      before = top - natural
      anchored = true
    }

    const hasEngineBreaks = Boolean(hint?.breaks && hint.breaks.length > 0)
    const engineSplits = hint && block.kind === "text"
      ? (hasEngineBreaks
          ? hintedSplits(hint, readLines?.(block.id), top, page, pageTop)
          // The engine kept it whole on this page, but the screen's lines run taller (inline math, say) and it would
          // reach into the bottom margin and the page number: the screen's own rules split or move it.
          : top + block.height > pageLimit(page) + OVERFLOW_SLACK ? undefined : [])
      : undefined
    if (block.kind === "break") {
      fill = Math.max(0, pageLimit(page) - top)
      forced = true
    } else if (engineSplits) {
      splits.push(...engineSplits)
      extra = engineSplits.reduce((sum, split) => sum + split.size, 0)
    } else {
      let need = block.height
      // The engine already kept this heading with what follows it, unless the screen's taller lines would push that
      // paragraph (which the engine kept on this page) off it: then the heading goes along.
      const next = blocks[index + 1]
      const nextHint = next ? hints?.(next.id) : undefined
      const nextMovesOff = Boolean(hint && next?.kind === "text" && nextHint && nextHint.page === hint.page && !(nextHint.breaks && nextHint.breaks.length > 0))
      if (block.kind === "heading" && (!hint || nextMovesOff)) {
        if (next && next.kind !== "break" && top + block.height + next.gapBefore + next.height > pageLimit(page) + EPSILON) {
          need = block.height + next.gapBefore + minimumNeed(next)
        }
      }
      const fits = top + need <= pageLimit(page) + EPSILON
      const atPageTop = top <= pageTop(page) + (block.topMargin ?? 0) + EPSILON
      // A table or code block taller than a page splits between its rows, as print splits it.
      const tallKeep = block.kind === "keep" && block.height > contentHeight + EPSILON
      if (!fits && (block.kind === "text" || block.kind === "rows" || tallKeep)) {
        const lines = readLines?.(block.id)
        const planned = lines ? splitLines(lines, top, page, pageLimit, pageTop, block.kind === "text" ? ORPHANS : 1, block.kind === "text" ? WIDOWS : 1) : undefined
        if (planned) {
          splits.push(...planned)
          extra = planned.reduce((sum, split) => sum + split.size, 0)
        } else if (!atPageTop && !(anchored && block.kind !== "text") && (block.height <= contentHeight || tallKeep || block.kind === "rows")) {
          moveToNextPage()
        }
      } else if (anchored) {
        // The engine fits it here: a few pixels past the limit are the screen's, not a reason to move it.
      } else if (!fits && !atPageTop && need <= contentHeight + EPSILON) {
        moveToNextPage()
      } else if (!fits && !atPageTop && block.kind !== "heading") {
        // Taller than a page: start it on a fresh page and let it run on.
        moveToNextPage()
      }
    }

    placements.set(block.id, { before, splits, fill, page, top, ...(anchored ? { anchored } : {}) })
    cursor = top + block.height + extra + fill
    lastBottom = cursor
  }

  // A page break at the very end opens no page of its own: print leaves no blank sheet after it.
  const pageCount = pageOf(Math.max(0, lastBottom - EPSILON * 2)) + 1
  return { placements, pageCount }
}

/**
 * The engine's page breaks inside a paragraph, as gaps after the screen's
 * lines; undefined when the screen has a different number of lines (its line
 * breaks have not caught up yet) or a line would end up past a page.
 */
function hintedSplits(hint: PageHint, lines: readonly number[] | undefined, top: number, startPage: number, pageTop: (page: number) => number): BlockSplit[] | undefined {
  if (!lines || hint.lineCount !== lines.length) return undefined
  const splits: BlockSplit[] = []
  let shift = 0
  let page = startPage
  for (const index of hint.breaks ?? []) {
    if (index <= 0 || index >= lines.length) return undefined
    const offset = lines[index - 1]!
    const size = pageTop(page + 1) - (top + shift + offset)
    if (!(size > 0)) return undefined
    splits.push({ offset, size })
    shift += size
    page += 1
  }
  return splits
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
    const size = pageTop(page + 1) - (top + shift + offset)
    if (!(size > 0)) break
    splits.push({ offset, size })
    shift += size
    first = fit
    page += 1
  }
  return splits.length > 0 ? splits : undefined
}

/**
 * Shortens a paragraph taller than a page in each page's print copy (src/lib/print-ready.ts): the text a page after
 * the page goes. Without it every page's copy lays out the whole paragraph: a 900,000 character paragraph over 240
 * pages never finished printing. Where each page's first line starts in the text is found once, on the laid-out
 * original, before anything is copied.
 */

/** Where one page's first line of a tall paragraph starts: its offset in the paragraph's text and its top. */
export interface LineStart {
  offset: number
  /** The line's top, from the sheet's top. */
  top: number
}

/** A paragraph taller than a page: where its first line on each page starts, by page index. */
export interface TallBlock {
  starts: Map<number, LineStart>
}

/** At most this many characters are stepped back to find the start of a line. */
const LINE_STEPS = 400

function textNodes(root: Node): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text)
  return nodes
}

/** The text of a block, as nodes and where each begins in the whole. */
class BlockText {
  readonly nodes: Text[]
  readonly begins: number[]
  readonly length: number
  constructor(root: Node) {
    this.nodes = textNodes(root)
    this.begins = []
    let total = 0
    for (const node of this.nodes) {
      this.begins.push(total)
      total += node.data.length
    }
    this.length = total
  }

  /** The node holding character `offset` and the offset inside it. */
  at(offset: number): { node: Text; offset: number } {
    let lo = 0
    let hi = this.nodes.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.begins[mid]! <= offset) lo = mid
      else hi = mid - 1
    }
    return { node: this.nodes[lo]!, offset: offset - this.begins[lo]! }
  }

  /** The box of character `offset`, or null when it draws nothing. */
  rect(offset: number): DOMRect | null {
    const { node, offset: inside } = this.at(offset)
    if (inside >= node.data.length) return null
    const range = document.createRange()
    range.setStart(node, inside)
    range.setEnd(node, inside + 1)
    const rect = range.getClientRects()[0]
    return rect && rect.height > 0 ? rect : null
  }

  /** The top of character `offset`, or of the next one that draws. */
  top(offset: number): number | null {
    for (let at = offset; at < Math.min(this.length, offset + 8); at += 1) {
      const rect = this.rect(at)
      if (rect) return rect.top
    }
    return null
  }
}

/** The first character, from `from`, whose line starts at or below `y` (page coordinates), stepped back to its line's start. */
function lineStartBelow(text: BlockText, y: number): number | null {
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const top = text.top(mid)
    if (top === null || top >= y) hi = mid
    else lo = mid + 1
  }
  if (lo >= text.length) return null
  const top = text.top(lo)
  if (top === null) return null
  // Characters of mixed size on one line have different tops: step back to the first one on this line.
  let start = lo
  for (let steps = 0; start > 0 && steps < LINE_STEPS; steps += 1) {
    const before = text.rect(start - 1)
    if (before && before.bottom <= top + 1) break
    start -= 1
  }
  return start
}

/**
 * Finds, on the laid-out sheet, each paragraph taller than a page and where each page's first line of it starts.
 * Only paragraphs the page layout split with a shaped float qualify (`data-pv-split`, see use-page-layout.ts), with no
 * masked background around them.
 */
export function findTallBlocks(sheet: HTMLElement, elements: readonly Element[], blocks: readonly { top: number; bottom: number }[], pageCount: number, heightPx: number): Map<number, TallBlock> {
  const tall = new Map<number, TallBlock>()
  const origin = sheet.getBoundingClientRect().top
  elements.forEach((element, at) => {
    const block = blocks[at]!
    if (block.bottom - block.top <= heightPx) return
    const split = splitOf(element)
    if (!split || split.querySelector("[data-pv-split]") || element.querySelector("[style*='--pv-gap-mask']")) return
    const text = new BlockText(split)
    if (text.length === 0) return
    const starts = new Map<number, LineStart>()
    const firstPage = Math.max(1, Math.ceil(block.top / heightPx))
    for (let page = firstPage; page < pageCount && page * heightPx < block.bottom; page += 1) {
      const offset = lineStartBelow(text, origin + page * heightPx)
      if (offset === null || offset === 0) continue
      const top = text.top(offset)
      if (top !== null) starts.set(page, { offset, top: top - origin })
    }
    if (starts.size > 0) tall.set(at, { starts })
  })
  return tall
}

/** The element of a block whose text the page layout split (`data-pv-split`). */
function splitOf(element: Element): HTMLElement | null {
  return (element.matches("[data-pv-split]") ? element : element.querySelector("[data-pv-split]")) as HTMLElement | null
}

/**
 * Cuts the copy of a tall paragraph after the line that starts `to`, a page after the last line its page shows. Text
 * further on cannot move a line above it, so the page prints exactly as with the whole paragraph. The text before the
 * page stays: print breaks lines a little differently from the screen, so a copy that began at the screen's first
 * line of the page would repeat or drop a line where two pages meet.
 */
export function cutAfter(copy: Element, to: LineStart | undefined): void {
  const split = splitOf(copy)
  if (!split || !to) return
  const text = new BlockText(split)
  if (to.offset >= text.length) return
  const end = text.at(to.offset)
  const range = document.createRange()
  range.setStart(end.node, end.offset)
  range.setEndAfter(split.lastChild!)
  range.deleteContents()
}

/** Where a tall block's first line on page `index` starts, if one does. */
export function lineStartOn(tall: TallBlock | undefined, index: number): LineStart | undefined {
  return tall?.starts.get(index)
}

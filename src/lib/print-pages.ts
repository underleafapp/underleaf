import { cutAfter, findTallBlocks, lineStartOn } from "./print-trim"

/**
 * Cuts the laid-out sheet into one clipped box per page, each holding the
 * sheet shifted up to that page. Chromium then prints each box on a
 * page of its own and never re-flows anything: if the sheet were printed as
 * it is, Chromium would fragment it and drop the space the page view opens
 * at the top of a page (margins at a page break are truncated).
 *
 * Only the first page holds the whole sheet. Every other page is built from an empty copy of the sheet (no blocks,
 * no paper) with its own sheet of paper and copies of only the blocks it shows: copying the whole sheet for every
 * page grew with the square of the length, and a 500-page document took the print window past 3.5 GB and crashed it.
 */
export interface PrintPosition { blockId: string | null; page: number; top: number; height: number }

export function measurePages(sheet: HTMLElement, pageCount: number, widthPx: number, heightPx: number) {
  const parent = sheet.parentElement
  const editor = sheet.querySelector("[data-slate-editor]")
  if (!parent || !editor) return null
  // Where each block lies, before the sheet moves: each later page's copy holds only its own blocks.
  const origin = sheet.getBoundingClientRect().top
  const elements = Array.from(editor.children)
  const blocks = elements.map((block) => {
    const rect = block.getBoundingClientRect()
    return { top: rect.top - origin, bottom: rect.bottom - origin }
  })
  const positions: PrintPosition[] = blocks.map(({ top, bottom }, index) => {
    const element = elements[index]!
    const blockId = (element.matches("[data-block-id]") ? element : element.querySelector("[data-block-id]"))?.getAttribute("data-block-id") ?? null
    const y = Math.max(0, top)
    return { blockId, page: 1 + Math.floor(y / heightPx), top: Math.round(y % heightPx), height: Math.round(bottom - top) }
  })
  const sheets = Array.from(sheet.querySelectorAll<HTMLElement>("[data-page-sheet]"))
  // Paragraphs taller than a page, measured now, while the sheet is laid out once and nothing else is on the page.
  const tall = findTallBlocks(sheet, elements, blocks, pageCount, heightPx)
  // A block crossing a boundary belongs to both pages. Leave one pixel
  // either side for fractional layout coordinates.
  let first = 0
  const ranges = Array.from({ length: pageCount }, (_, index) => {
    const top = index * heightPx - 1
    const bottom = (index + 1) * heightPx + 1
    while (first < blocks.length && blocks[first]!.bottom < top) first++
    let end = first
    while (end < blocks.length && blocks[end]!.top <= bottom && blocks[end]!.bottom >= top) end++
    return { first, end }
  })
  return { sheet, parent, editor, pageCount, widthPx, heightPx, blocks, elements, positions, sheets, tall, ranges }
}

type PageLayout = NonNullable<ReturnType<typeof measurePages>>

/** Consume the snapshot once. No layout reads of the original sheet after this point. */
export function buildPages(layout: PageLayout): void {
  const { sheet, parent, editor, pageCount, widthPx, heightPx, blocks, elements, sheets, tall } = layout
  const host = document.createElement("div")
  host.className = "ul-print-pages"
  const template = pageTemplate(sheet, editor, sheets[0]?.parentElement ?? null)
  parent.insertBefore(host, sheet)
  for (let index = 0; index < pageCount; index += 1) {
    const page = document.createElement("div")
    page.className = "ul-print-page"
    page.style.width = `${widthPx}px`
    page.style.height = `${heightPx}px`
    // The first page keeps the original, so the first copy of anything with an id (an SVG marker) is a shown one.
    const content = index === 0 ? sheet : (template.cloneNode(true) as HTMLElement)
    content.style.position = "absolute"
    content.style.left = "0"
    content.style.top = `${-index * heightPx}px`
    page.appendChild(content)
    host.appendChild(page)
    if (index > 0) fillPage(content, layout, index)
  }
  // The first page's own copy is cut last, once every page has been copied from it.
  for (const [at, block] of tall) {
    if (blocks[at]!.top < heightPx) cutAfter(elements[at]!, lineStartOn(block, 2))
  }
}

/** A copy of the sheet with no blocks and no sheets of paper: what each later page starts from. */
function pageTemplate(sheet: HTMLElement, editor: Element, paper: Element | null): HTMLElement {
  editor.setAttribute("data-print-blocks", "")
  paper?.setAttribute("data-print-paper", "")
  const blocks = Array.from(editor.childNodes)
  const sheets = paper ? Array.from(paper.childNodes) : []
  editor.replaceChildren()
  paper?.replaceChildren()
  const template = sheet.cloneNode(true) as HTMLElement
  editor.replaceChildren(...blocks)
  paper?.replaceChildren(...sheets)
  editor.removeAttribute("data-print-blocks")
  paper?.removeAttribute("data-print-paper")
  return template
}

/**
 * The page whose first line a tall paragraph's copy for page `index` is cut at. Printing breaks lines a little
 * differently from the layout the line starts were measured on, and the difference adds up over the pages: a
 * paragraph 80 pages long had drifted more than a page by page 45, and a cut one page on lost its text. Text after
 * the cut can't move the page's lines, so the cut leaves room in proportion to the distance from the paragraph's top.
 */
function cutPage(index: number, sheetCount: number): number {
  return Math.min(sheetCount, index + 2 + Math.ceil(index * 0.1))
}

/**
 * Puts in one page's empty copy its own sheet of paper and only the blocks that page shows: the blocks above it are
 * one empty spacer of their height, the blocks below it another (a copy whose content ended at its page's last block
 * lost that block in the PDF: Chromium printed the clipped box short of it). If the page's own blocks would not sit
 * exactly where they did, the copy gets every block.
 */
function fillPage(content: HTMLElement, layout: PageLayout, index: number): void {
  const { blocks, elements: originals, tall, sheets } = layout
  const paper = sheets[index]
  const { first, end } = layout.ranges[index]!
  const editor = content.querySelector("[data-print-blocks]")
  content.querySelectorAll("[data-print-blocks], [data-print-paper]").forEach((element) => {
    if (element.hasAttribute("data-print-paper") && paper) element.appendChild(paper.cloneNode(true))
    element.removeAttribute("data-print-blocks")
    element.removeAttribute("data-print-paper")
  })
  if (!editor || blocks.length === 0) return
  const everything = () => editor.replaceChildren(...originals.map((original) => original.cloneNode(true)))
  if (first === end) {
    everything()
    return
  }
  const last = end - 1
  const copies = originals.slice(first, end).map((original) => original.cloneNode(true) as HTMLElement)
  // A paragraph taller than a page loses its text from a page below this one on (see print-trim.ts), so the copy
  // never lays out the rest of it.
  if (tall.has(last)) cutAfter(copies[copies.length - 1]!, lineStartOn(tall.get(last), cutPage(index, sheets.length)))
  const spacer = document.createElement("div")
  spacer.setAttribute("aria-hidden", "true")
  spacer.style.height = `${first === 0 ? 0 : blocks[first]!.top - blocks[0]!.top}px`
  const tail = document.createElement("div")
  tail.setAttribute("aria-hidden", "true")
  tail.style.height = `${Math.max(0, blocks[blocks.length - 1]!.bottom - blocks[last]!.bottom)}px`
  editor.replaceChildren(...(first > 0 ? [spacer] : []), ...copies, ...(last < blocks.length - 1 ? [tail] : []))
  const origin = () => content.getBoundingClientRect().top
  const offset = (at: number) => copies[at - first]!.getBoundingClientRect().top - origin() - blocks[at]!.top
  if (first > 0) {
    // Margins collapse differently against a spacer than against the blocks it stands for: correct by what moved.
    for (let tries = 0; tries < 2; tries += 1) {
      const moved = offset(first)
      if (Math.abs(moved) <= 0.25) break
      spacer.style.height = `${Math.max(0, parseFloat(spacer.style.height) - moved)}px`
    }
  }
  if (Math.abs(offset(first)) <= 0.5 && Math.abs(offset(last)) <= 0.5) return
  everything()
}

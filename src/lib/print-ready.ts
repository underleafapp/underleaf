/**
 * What the app's print window waits for before it prints (apps/desktop/src/print.ts):
 * loaded only in print mode, so the editor doesn't carry it.
 */

import { RELAYOUT_EVENT } from "@/features/page-view/layout-scheduler"
import { cutAfter, findTallBlocks, lineStartOn, type TallBlock } from "./print-trim"
import { measureQuality, type QualityInput } from "./print-quality"

/** How long the pages must stay still before they count as laid out. */
const QUIET_MS = 400
const LONGEST_MS = 20_000
/** At most this many full measures before printing. */
const MAX_REMEASURES = 4

/**
 * Resolves once the document's fonts and images have loaded and the pages
 * have stopped changing: what the app waits for before it prints.
 */
/** Something the page could not draw as written (a diagram that would not render, an image that would not load). */
export interface PrintProblem {
  blockId: string | null
  message: string
}

/** What the laid-out page shows in place of something it could not draw: `data-print-problem` marks it. */
function printProblems(root: HTMLElement): PrintProblem[] {
  const seen = new Set<string>()
  const problems: PrintProblem[] = []
  for (const element of root.querySelectorAll<HTMLElement>("[data-print-problem]")) {
    const blockId = element.closest("[data-block-id]")?.getAttribute("data-block-id") ?? null
    const message = element.getAttribute("data-print-problem") ?? ""
    const key = `${blockId}\u0000${message}`
    if (!message || seen.has(key)) continue
    seen.add(key)
    problems.push({ blockId, message })
  }
  return problems.slice(0, 50)
}

export function whenPrintReady(sheet: () => HTMLElement | null, pageSize: () => QualityInput & { content?: Parameters<typeof measureQuality>[2] }): Promise<{ pageCount: number; widthPx: number; heightPx: number; positions: PrintPosition[]; problems: PrintProblem[]; quality?: ReturnType<typeof measureQuality> }> {
  return new Promise((resolve, reject) => {
    const started = performance.now()
    let last = performance.now()
    /** Changes seen so far: counted, since two changes can fall in the same tick of the clock. */
    let changes = 0
    const observer = new MutationObserver(() => {
      last = performance.now()
      changes += 1
    })
    const check = async () => {
      const root = sheet()
      if (!root) {
        setTimeout(() => void check(), 50)
        return
      }
      observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
      await document.fonts.ready
      // Code gets its colors once the grammars have loaded: the page must not print before that.
      if (root.querySelector("pre")) await import("./lowlight").catch(() => undefined)
      const images = Array.from(root.querySelectorAll("img")).filter((img) => !img.complete)
      await Promise.all(images.map((img) => new Promise((done) => { img.addEventListener("load", done, { once: true }); img.addEventListener("error", done, { once: true }) })))
      /** Full measures asked for so far, and the changes seen when the last one was asked for. */
      let remeasures = 0
      let changesAtRemeasure = 0
      const settle = () => {
        const now = performance.now()
        const size = pageSize()
        // The pages are laid out once the content fits in them: a slow machine can pause longer than
        // the quiet time between loading the document and placing its blocks on pages.
        // Measured to the last block's bottom edge: the sheet's scroll height also counts the space under the last
        // block (its margin, the editor's bottom padding), which can reach a few pixels past the last page when the
        // text ends right at its foot, and then the pages never counted as laid out and printed after 20 seconds.
        const fits = contentBottom(root) <= size.pageCount * size.heightPx + 2
        const still = now - last >= QUIET_MS
        const quiet = still && fits
        // Quiet is not enough: a figure that finished drawing between two passes could leave a block placed by its
        // old height. Measure everything once more (features/page-view/use-page-layout.ts listens), and print only
        // once a full measure changes nothing. Pages that stay still without holding the content are measured again too,
        // instead of waiting out the 20 seconds.
        if (still && remeasures < MAX_REMEASURES && (remeasures === 0 || changes !== changesAtRemeasure || !fits)) {
          remeasures += 1
          // The first starts over from scratch (features/page-view/use-page-layout.ts), as the editor does on a change of zoom.
          window.dispatchEvent(new CustomEvent(RELAYOUT_EVENT, { detail: { fresh: remeasures === 1 } }))
          // The full measure is synchronous. A mutation restarts the quiet period via the
          // observer before the next tick. An unchanged, fitting sheet is already quiet.
          if (!fits) last = performance.now()
          changesAtRemeasure = changes
          setTimeout(settle, 100)
          return
        }
        if (quiet || now - started > LONGEST_MS) {
          observer.disconnect()
          const problems = printProblems(root)
          dropZeroWidthMarks(root)
          let quality
          try {
            if (size.content && !quiet) throw new Error("Pagination did not settle. Retry the quality check.")
            quality = size.content ? measureQuality(root, size, size.content) : undefined
          } catch (error) {
            reject(error)
            return
          }
          const positions = splitIntoPages(root, size.pageCount, size.widthPx, size.heightPx)
          // Two frames, so the pages are painted before the picture and the print.
          const { pageCount, widthPx, heightPx } = size
          requestAnimationFrame(() => requestAnimationFrame(() => resolve({ pageCount, widthPx, heightPx, problems, positions, quality })))
          return
        }
        setTimeout(settle, 100)
      }
      settle()
    }
    void check()
  })
}

/**
 * The editor keeps U+FEFF in empty lines and beside inline elements so the caret has somewhere to stand; printed,
 * they ended up in the PDF's text (copying or searching it found them). They take no room, so nothing moves.
 */
function dropZeroWidthMarks(root: HTMLElement): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const marked: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if ((node as Text).data.includes("\uFEFF")) marked.push(node as Text)
  }
  for (const node of marked) node.data = node.data.replaceAll("\uFEFF", "")
}

/** How far below the sheet's top its last block ends. */
function contentBottom(sheet: HTMLElement): number {
  const blocks = sheet.querySelector("[data-slate-editor]")?.children
  const last = blocks?.[blocks.length - 1]
  if (!last) return sheet.scrollHeight
  return last.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top
}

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
interface PrintPosition { blockId: string | null; page: number; top: number; height: number }

function splitIntoPages(sheet: HTMLElement, pageCount: number, widthPx: number, heightPx: number): PrintPosition[] {
  const host = document.createElement("div")
  host.className = "ul-print-pages"
  const parent = sheet.parentElement
  const editor = sheet.querySelector("[data-slate-editor]")
  if (!parent || !editor) return []
  // Where each block lies, before the sheet moves: each later page's copy holds only its own blocks.
  const origin = sheet.getBoundingClientRect().top
  const elements = Array.from(editor.children)
  const blocks = elements.map((block) => {
    const rect = block.getBoundingClientRect()
    return { top: rect.top - origin, bottom: rect.bottom - origin }
  })
  const positions = blocks.map(({ top, bottom }, index) => {
    const element = elements[index]!
    const blockId = (element.matches("[data-block-id]") ? element : element.querySelector("[data-block-id]"))?.getAttribute("data-block-id") ?? null
    const y = Math.max(0, top)
    return { blockId, page: 1 + Math.floor(y / heightPx), top: Math.round(y % heightPx), height: Math.round(bottom - top) }
  })
  const sheets = Array.from(sheet.querySelectorAll<HTMLElement>("[data-page-sheet]"))
  // Paragraphs taller than a page, measured now, while the sheet is laid out once and nothing else is on the page.
  const tall = findTallBlocks(sheet, elements, blocks, pageCount, heightPx)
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
    if (index > 0) fillPage(content, sheets[index], blocks, elements, tall, sheets.length, index, heightPx)
  }
  // The first page's own copy is cut last, once every page has been copied from it.
  for (const [at, block] of tall) {
    if (blocks[at]!.top < heightPx) cutAfter(elements[at]!, lineStartOn(block, 2))
  }
  return positions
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
function fillPage(content: HTMLElement, paper: HTMLElement | undefined, blocks: readonly { top: number; bottom: number }[], originals: readonly Element[], tall: ReadonlyMap<number, TallBlock>, sheetCount: number, index: number, heightPx: number): void {
  const editor = content.querySelector("[data-print-blocks]")
  content.querySelectorAll("[data-print-blocks], [data-print-paper]").forEach((element) => {
    if (element.hasAttribute("data-print-paper") && paper) element.appendChild(paper.cloneNode(true))
    element.removeAttribute("data-print-blocks")
    element.removeAttribute("data-print-paper")
  })
  if (!editor || blocks.length === 0) return
  const top = index * heightPx - 1
  const bottom = (index + 1) * heightPx + 1
  const shown = (at: number) => blocks[at]!.bottom >= top && blocks[at]!.top <= bottom
  const first = blocks.findIndex((_, at) => shown(at))
  const everything = () => editor.replaceChildren(...originals.map((original) => original.cloneNode(true)))
  if (first < 0) {
    everything()
    return
  }
  let last = first
  while (last + 1 < blocks.length && shown(last + 1)) last += 1
  const copies = originals.slice(first, last + 1).map((original) => original.cloneNode(true) as HTMLElement)
  // A paragraph taller than a page loses its text from a page below this one on (see print-trim.ts), so the copy
  // never lays out the rest of it.
  if (tall.has(last)) cutAfter(copies[copies.length - 1]!, lineStartOn(tall.get(last), cutPage(index, sheetCount)))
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

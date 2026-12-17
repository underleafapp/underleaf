/**
 * What the app's print window waits for before it prints (apps/desktop/src/print.ts):
 * loaded only in print mode, so the editor doesn't carry it.
 */

import { cutAfter, findTallBlocks, lineStartOn, type TallBlock } from "./print-trim"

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

export function whenPrintReady(sheet: () => HTMLElement | null, pageSize: () => { widthPx: number; heightPx: number; pageCount: number }): Promise<{ pageCount: number; widthPx: number; heightPx: number; problems: PrintProblem[] }> {
  return new Promise((resolve) => {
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
          window.dispatchEvent(new CustomEvent("underleaf:relayout", { detail: { fresh: remeasures === 1 } }))
          // The page lays itself out at once; what that changed is reported after this, so it counts as a change.
          last = performance.now()
          changesAtRemeasure = changes
          setTimeout(settle, 100)
          return
        }
        if (quiet || now - started > LONGEST_MS) {
          observer.disconnect()
          const problems = printProblems(root)
          splitIntoPages(root, size.pageCount, size.widthPx, size.heightPx)
          // Two frames, so the pages are painted before the picture and the print.
          requestAnimationFrame(() => requestAnimationFrame(() => resolve({ ...size, problems })))
          return
        }
        setTimeout(settle, 100)
      }
      settle()
    }
    void check()
  })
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
 * whole sheet shifted up to that page. Chromium then prints each box on a
 * page of its own and never re-flows anything: if the sheet were printed as
 * it is, Chromium would fragment it and drop the space the page view opens
 * at the top of a page (margins at a page break are truncated).
 */
function splitIntoPages(sheet: HTMLElement, pageCount: number, widthPx: number, heightPx: number): void {
  const host = document.createElement("div")
  host.className = "ul-print-pages"
  const parent = sheet.parentElement
  if (!parent) return
  // Where each block lies, before the sheet moves: each later page's copy keeps only its own blocks (see lighten).
  const origin = sheet.getBoundingClientRect().top
  const elements = Array.from(sheet.querySelector("[data-slate-editor]")?.children ?? [])
  const blocks = elements.map((block) => {
    const rect = block.getBoundingClientRect()
    return { top: rect.top - origin, bottom: rect.bottom - origin }
  })
  const sheets = Array.from(sheet.querySelectorAll("[data-page-sheet]"))
  // Paragraphs taller than a page, measured now, while the sheet is laid out once and nothing else is on the page.
  const tall = findTallBlocks(sheet, elements, blocks, pageCount, heightPx)
  parent.insertBefore(host, sheet)
  for (let index = 0; index < pageCount; index += 1) {
    const page = document.createElement("div")
    page.className = "ul-print-page"
    page.style.width = `${widthPx}px`
    page.style.height = `${heightPx}px`
    // The first page keeps the original, so the first copy of anything with an id (an SVG marker) is a shown one.
    const content = index === 0 ? sheet : (sheet.cloneNode(true) as HTMLElement)
    content.style.position = "absolute"
    content.style.left = "0"
    content.style.top = `${-index * heightPx}px`
    page.appendChild(content)
    host.appendChild(page)
    // The first page keeps everything: an SVG on a later page may use a marker or gradient by an id that resolves to
    // its first copy, there.
    if (index === 0) continue
    lighten(content, blocks, elements, tall, sheets.length, index, heightPx)
  }
  // The first page's own copy is cut last, once every page has been copied from it whole.
  for (const [at, block] of tall) {
    if (blocks[at]!.top < heightPx) cutAfter(elements[at]!, lineStartOn(block, 2))
  }
}

/**
 * Leaves, in one page's copy, only the blocks that page shows: the blocks above it become one empty spacer of their
 * height and the blocks below it go. Chromium then lays out and prints a page's worth of blocks per page instead of
 * the whole document again for every page (a 17-page document with diagrams took 15 seconds to print). If the page's
 * own blocks would not sit exactly where they did, the copy is left whole.
 */
/**
 * The page whose first line a tall paragraph's copy for page `index` is cut at. Printing breaks lines a little
 * differently from the layout the line starts were measured on, and the difference adds up over the pages: a
 * paragraph 80 pages long had drifted more than a page by page 45, and a cut one page on lost its text. Text after
 * the cut can't move the page's lines, so the cut leaves room in proportion to the distance from the paragraph's top.
 */
function cutPage(index: number, sheetCount: number): number {
  return Math.min(sheetCount, index + 2 + Math.ceil(index * 0.1))
}

function lighten(content: HTMLElement, blocks: readonly { top: number; bottom: number }[], originals: readonly Element[], tall: ReadonlyMap<number, TallBlock>, sheetCount: number, index: number, heightPx: number): void {
  const top = index * heightPx - 1
  const bottom = (index + 1) * heightPx + 1
  const editor = content.querySelector("[data-slate-editor]")
  const copies = Array.from(editor?.children ?? []) as HTMLElement[]
  if (!editor || copies.length !== blocks.length || copies.length === 0) return
  const shown = (at: number) => blocks[at]!.bottom >= top && blocks[at]!.top <= bottom
  const first = copies.findIndex((_, at) => shown(at))
  if (first < 0) return
  let last = first
  while (last + 1 < copies.length && shown(last + 1)) last += 1
  content.querySelectorAll<HTMLElement>("[data-page-sheet]").forEach((other, at) => {
    if (at !== index && at < sheetCount) other.style.visibility = "hidden"
  })
  // A paragraph taller than a page loses its text from a page below this one on (see print-trim.ts), before anything
  // is measured, so the copy never lays out the rest of it.
  const cut = tall.has(last)
  if (cut) cutAfter(copies[last]!, lineStartOn(tall.get(last), cutPage(index, sheetCount)))
  if (first === 0 && last === copies.length - 1) return
  const origin = () => content.getBoundingClientRect().top
  const offset = (at: number) => copies[at]!.getBoundingClientRect().top - origin() - blocks[at]!.top
  const before = copies.slice(0, first)
  const after = copies.slice(last + 1)
  const spacer = document.createElement("div")
  spacer.setAttribute("aria-hidden", "true")
  spacer.style.height = `${first === 0 ? 0 : blocks[first]!.top - blocks[0]!.top}px`
  // The blocks below the page give way to an empty spacer of their height rather than going: a copy whose content
  // ended at its page's last block lost that block in the PDF (Chromium printed the clipped box short of it).
  const tail = document.createElement("div")
  tail.setAttribute("aria-hidden", "true")
  if (after.length > 0) {
    tail.style.height = `${Math.max(0, blocks[blocks.length - 1]!.bottom - blocks[last]!.bottom)}px`
    editor.insertBefore(tail, after[0]!)
  }
  for (const block of after) block.remove()
  if (first > 0) {
    editor.insertBefore(spacer, copies[0]!)
    for (const block of before) block.remove()
    // Margins collapse differently against a spacer than against the blocks it stands for: correct by what moved.
    for (let tries = 0; tries < 2; tries += 1) {
      const moved = offset(first)
      if (Math.abs(moved) <= 0.25) break
      spacer.style.height = `${Math.max(0, parseFloat(spacer.style.height) - moved)}px`
    }
  }
  if (Math.abs(offset(first)) <= 0.5 && Math.abs(offset(last)) <= 0.5) return
  // Not exact: put the copy back as it was, with fresh copies of any block that was cut.
  spacer.remove()
  tail.remove()
  editor.replaceChildren(...copies.map((copy, at) => (cut && at === last ? originals[at]!.cloneNode(true) : copy)))
}

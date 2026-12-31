/**
 * What the app's print window waits for before it prints (apps/desktop/src/print.ts):
 * loaded only in print mode, so the editor doesn't carry it.
 */

import { RELAYOUT_EVENT } from "@/features/page-view/layout-scheduler"
import { measurePages, buildPages } from "./print-pages"
import { measureQuality, type QualityInput } from "./print-quality"

/** How long the pages must stay still before they count as laid out. */
const QUIET_MS = 400
const LONGEST_MS = 20_000
/** At most this many full measures before printing. */
const MAX_REMEASURES = 4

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

type PrintSize = QualityInput & { content?: Parameters<typeof measureQuality>[2] }
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function loadAssets(root: HTMLElement) {
  await document.fonts.ready
  if (root.querySelector("pre")) await import("./lowlight").catch(() => undefined)
  await Promise.all(Array.from(root.querySelectorAll("img"), (image) => {
    if (image.complete) return Promise.resolve()
    return new Promise<void>((resolve) => {
      const done = () => {
        image.removeEventListener("load", done)
        image.removeEventListener("error", done)
        resolve()
      }
      image.addEventListener("load", done)
      image.addEventListener("error", done)
    })
  }))
}

/** Require one full measure with no further mutations. Fonts, images and late
 * figures can change page breaks after the initial pagination pass. */
async function settle(root: HTMLElement, pageSize: () => PrintSize) {
  const started = performance.now()
  let last = started
  let changed = true
  let passes = 0
  const observer = new MutationObserver(() => { last = performance.now(); changed = true })
  observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
  try {
    await loadAssets(root)
    for (;;) {
      const now = performance.now()
      const size = pageSize()
      const fits = contentBottom(root) <= size.pageCount * size.heightPx + 2
      const pending = root.querySelector("[data-plot-pending], [data-csl-pending]")
      if (now - last >= QUIET_MS && !pending) {
        if (passes < MAX_REMEASURES && (changed || !fits)) {
          changed = false
          window.dispatchEvent(new CustomEvent(RELAYOUT_EVENT, { detail: { fresh: passes === 0 } }))
          passes++
          if (!fits) last = performance.now()
          await delay(100)
          continue
        }
        if (fits) return size
      }
      if (now - started > LONGEST_MS) {
        if (pending) throw new Error("A graph or citation style did not finish loading. Retry the export.")
        if (size.content) throw new Error("Pagination did not settle. Retry the quality check.")
        return size
      }
      await delay(100)
    }
  } finally {
    observer.disconnect()
  }
}

export async function whenPrintReady(sheet: () => HTMLElement | null, pageSize: () => PrintSize) {
  let root = sheet()
  while (!root) {
    await delay(50)
    root = sheet()
  }
  const size = await settle(root, pageSize)
  const { pageCount, widthPx, heightPx } = size
  const problems = printProblems(root)
  dropZeroWidthMarks(root)
  const quality = size.content ? measureQuality(root, size, size.content) : undefined
  const layout = measurePages(root, pageCount, widthPx, heightPx)
  if (layout) buildPages(layout)
  // Allow the new page boxes to paint before Chromium captures them.
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  return { pageCount, widthPx, heightPx, problems, positions: layout?.positions ?? [], quality }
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

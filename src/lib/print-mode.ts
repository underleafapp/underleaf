import { desktopApp } from "@/lib/desktop-app"

/**
 * The hidden window the app prints a PDF from (apps/desktop/src/print.ts)
 * shows the same editor in print mode: read-only, at full size, sheets
 * touching with no desk between them and no controls, so that Chromium,
 * printing at the paper's size with no margins, puts each sheet on one page.
 */
/**
 * The website's editor prints the same way: Export opens `/write?print=1` in
 * a hidden frame, which lays the draft out and opens the browser's print
 * window (src/features/browser-editor/browser-print.ts).
 */
export const BROWSER_PRINT = typeof window !== "undefined" && !desktopApp()
  && window.location.pathname === "/write" && new URLSearchParams(window.location.search).get("print") === "1"

export const PRINT_MODE = typeof window !== "undefined" && (desktopApp()?.print === true || BROWSER_PRINT)

if (BROWSER_PRINT) document.documentElement.classList.add("ul-print")

/** How long the pages must stay still before they count as laid out. */
const QUIET_MS = 400
const LONGEST_MS = 20_000

/**
 * Resolves once the document's fonts and images have loaded and the pages
 * have stopped changing: what the app waits for before it prints.
 */
export function whenPrintReady(sheet: () => HTMLElement | null, pageSize: () => { widthPx: number; heightPx: number; pageCount: number }): Promise<{ pageCount: number; widthPx: number; heightPx: number }> {
  return new Promise((resolve) => {
    const started = performance.now()
    let last = performance.now()
    const observer = new MutationObserver(() => { last = performance.now() })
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
      const settle = () => {
        const now = performance.now()
        const size = pageSize()
        // The pages are laid out once the content fits in them: a slow machine can pause longer than
        // the quiet time between loading the document and placing its blocks on pages.
        const fits = root.scrollHeight <= size.pageCount * size.heightPx + 2
        if ((now - last >= QUIET_MS && fits) || now - started > LONGEST_MS) {
          observer.disconnect()
          splitIntoPages(root, size.pageCount, size.widthPx, size.heightPx)
          // Two frames, so the pages are painted before the picture and the print.
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(size)))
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
  }
}

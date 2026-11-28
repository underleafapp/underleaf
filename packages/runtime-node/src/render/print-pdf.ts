import type { Browser, Page } from "playwright"
import type { OperationContext, RenderResult } from "@underleaf/application-core/render"
import { RuntimeError, checkAbort } from "../errors"
import { paginate } from "./paginate"

/**
 * Print HTML → PDF in headless Chromium. The page is laid out once at the
 * text column width to measure overflow (the layout diagnostics agents read),
 * then paginated and printed with the stylesheet's own `@page` size.
 */

export interface PrintPdfRequest {
  html: string
  /** Width of the text column in CSS pixels, for overflow probes. */
  contentWidthPx: number
  timeoutMs: number
}

export interface PrintPdfResult {
  bytes: Uint8Array
  pageCount: number
  diagnostics: RenderResult["diagnostics"][number][]
}

interface OverflowProbe {
  blockId: string
  kind: string
  overflowPx: number
}

export function countPdfPages(bytes: Uint8Array): number {
  // Chromium writes plain page objects (no object streams), so a scan is exact.
  const text = Buffer.from(bytes).toString("latin1")
  return (text.match(/\/Type\s*\/Page(?![a-z])/g) ?? []).length
}

async function measureOverflow(page: Page, contentWidthPx: number): Promise<OverflowProbe[]> {
  return page.evaluate((width) => {
    const main = document.querySelector<HTMLElement>(".ul-body")
    if (!main) return []
    const previous = main.style.width
    main.style.width = `${width}px`
    const limit = main.getBoundingClientRect().right + 1
    const probes: { blockId: string; kind: string; overflowPx: number }[] = []
    // Top-level blocks: the outermost element carrying a block ID (the static renderer wraps them).
    const blocks = Array.from(main.querySelectorAll<HTMLElement>("[data-block-id]")).filter((element) => !element.parentElement?.closest("[data-block-id]"))
    for (const block of blocks) {
      let widest = block.getBoundingClientRect().right
      for (const child of Array.from(block.querySelectorAll<HTMLElement>("table, pre, img, figure, .katex-html, .ul-equation-body > *"))) {
        widest = Math.max(widest, child.getBoundingClientRect().right, child.getBoundingClientRect().left + child.scrollWidth)
      }
      if (widest > limit) {
        const kind = block.querySelector("table") ? "table" : block.querySelector("pre") ? "code" : block.querySelector("math") ? "equation" : block.querySelector("img") ? "figure" : "block"
        probes.push({ blockId: block.dataset.blockId ?? "", kind, overflowPx: Math.round(widest - limit) })
      }
    }
    main.style.width = previous
    return probes
  }, contentWidthPx)
}

function probeDiagnostic(probe: OverflowProbe): RenderResult["diagnostics"][number] {
  const what = probe.kind === "table" ? "This table is wider than the text column" : probe.kind === "code" ? "A line in this code block is wider than the text column" : probe.kind === "equation" ? "This equation is wider than the text column" : "This block is wider than the text column"
  return {
    code: `layout-overflow-${probe.kind}`,
    severity: "warning",
    message: `${what} by about ${Math.max(1, Math.round(probe.overflowPx * 0.2646))} mm; it will be clipped or run into the margin. Shorten it, or narrow its columns.`,
    ...(probe.blockId ? { path: [probe.blockId] } : {}),
  }
}

/** Lay the print HTML out in a fresh context, paginate it, then hand the paged DOM to `output`. */
async function withPaginatedPage<T>(
  browser: Browser,
  request: PrintPdfRequest,
  options: { deviceScaleFactor?: number },
  context: OperationContext | undefined,
  output: (page: Page, probes: OverflowProbe[]) => Promise<T>,
): Promise<T> {
  checkAbort(context?.signal)
  const browserContext = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: Math.ceil(request.contentWidthPx) + 32, height: 1200 },
    ...(options.deviceScaleFactor ? { deviceScaleFactor: options.deviceScaleFactor } : {}),
  })
  const abort = (): void => { void browserContext.close().catch(() => undefined) }
  context?.signal?.addEventListener("abort", abort, { once: true })
  try {
    // Everything the page needs is inline; nothing may reach the network or disk.
    await browserContext.route("**/*", (route) => route.abort())
    const page = await browserContext.newPage()
    page.setDefaultTimeout(request.timeoutMs)
    await page.setContent(request.html, { waitUntil: "load", timeout: request.timeoutMs })
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const probes = await measureOverflow(page, request.contentWidthPx)
    await page.emulateMedia({ media: "print" })
    await paginate(page, { html: request.html })
    checkAbort(context?.signal)
    return await output(page, probes)
  } catch (error) {
    if (context?.signal?.aborted) throw new RuntimeError("CANCELLED", "Rendering was cancelled.", { cause: context.signal.reason })
    if (error instanceof RuntimeError) throw error
    throw new RuntimeError("RENDER_FAILED", `Chromium could not print this document: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  } finally {
    context?.signal?.removeEventListener("abort", abort)
    await browserContext.close().catch(() => undefined)
  }
}

export async function renderPrintPdf(browser: Browser, request: PrintPdfRequest, context?: OperationContext): Promise<PrintPdfResult> {
  return withPaginatedPage(browser, request, {}, context, async (page, probes) => {
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true })
    const bytes = new Uint8Array(pdf)
    return { bytes, pageCount: countPdfPages(bytes), diagnostics: probes.map(probeDiagnostic) }
  })
}

export const DEFAULT_PNG_PPI = 144
const MIN_PPI = 36
const MAX_PPI = 600
const MAX_PAGE_PIXELS = 40_000_000
const MAX_TOTAL_PIXELS = 200_000_000
const MAX_RENDERED_BYTES = 256 * 1024 * 1024

export interface PngPage {
  pageNumber: number
  bytes: Uint8Array
  width: number
  height: number
}

export interface PrintPngResult {
  pages: PngPage[]
  pageCount: number
  diagnostics: RenderResult["diagnostics"][number][]
}

function assertPpi(ppi: number | undefined): number {
  const value = ppi ?? DEFAULT_PNG_PPI
  if (!Number.isInteger(value) || value < MIN_PPI || value > MAX_PPI) {
    throw new RuntimeError("INVALID_INPUT", `PNG resolution must be an integer from ${MIN_PPI} to ${MAX_PPI} PPI.`)
  }
  return value
}

export function selectedPages(requested: readonly number[] | undefined, pageCount: number): number[] {
  if (!requested) return Array.from({ length: pageCount }, (_, index) => index + 1)
  const seen = new Set<number>()
  for (const page of requested) {
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      throw new RuntimeError("INVALID_INPUT", `Requested PNG page ${String(page)} is outside the available range 1–${pageCount}.`)
    }
    if (seen.has(page)) throw new RuntimeError("INVALID_INPUT", `PNG page ${page} was requested more than once.`)
    seen.add(page)
  }
  if (seen.size === 0) throw new RuntimeError("INVALID_INPUT", "PNG rendering requires at least one selected page.")
  return [...seen].sort((left, right) => left - right)
}

/**
 * Print HTML → PNG pages, screenshotting the paginated pages in the same
 * Chromium that prints the PDF. No PDF round trip, so the pages match the
 * PDF exactly (SVG masks and blend modes included) and need no PDF rasterizer.
 */
export async function renderPrintPngs(
  browser: Browser,
  request: PrintPdfRequest & { pageSizeMm: readonly [width: number, height: number]; pages?: readonly number[]; ppi?: number },
  context?: OperationContext,
): Promise<PrintPngResult> {
  const ppi = assertPpi(request.ppi)
  // CSS pixels are 96 per inch, so this scale gives `ppi` device pixels per inch.
  const scale = ppi / 96
  return withPaginatedPage(browser, request, { deviceScaleFactor: scale }, context, async (page, probes) => {
    const sheets = page.locator(".pagedjs_page")
    const pageCount = await sheets.count()
    if (pageCount === 0) throw new RuntimeError("RENDER_FAILED", "The paginator produced no pages.")
    // In print media a .pagedjs_page box stretches to the viewport, so clip each page to its @page size.
    const widthPx = (request.pageSizeMm[0] * 96) / 25.4
    const heightPx = (request.pageSizeMm[1] * 96) / 25.4
    await page.setViewportSize({ width: Math.ceil(widthPx) + 32, height: Math.ceil(heightPx) })
    const wanted = selectedPages(request.pages, pageCount)
    const width = Math.max(1, Math.round(widthPx * scale))
    const height = Math.max(1, Math.round(heightPx * scale))
    if (width * height > MAX_PAGE_PIXELS || width * height * wanted.length > MAX_TOTAL_PIXELS) {
      throw new RuntimeError("INVALID_INPUT", "The requested PNG pages exceed the safe pixel limit. Select fewer pages or a lower PPI.")
    }
    const pages: PngPage[] = []
    let totalBytes = 0
    for (const pageNumber of wanted) {
      checkAbort(context?.signal)
      const origin = await sheets.nth(pageNumber - 1).evaluate((element) => {
        const rect = element.getBoundingClientRect()
        return { x: rect.left + window.scrollX, y: rect.top + window.scrollY }
      })
      const bytes = new Uint8Array(await page.screenshot({
        type: "png",
        fullPage: true,
        clip: { x: origin.x, y: origin.y, width: widthPx, height: heightPx },
        animations: "disabled",
        caret: "hide",
      }))
      totalBytes += bytes.byteLength
      if (totalBytes > MAX_RENDERED_BYTES) {
        throw new RuntimeError("INVALID_INPUT", "The requested PNG output exceeds 256 MiB. Select fewer pages or a lower PPI.")
      }
      // Report the PNG's own size (Chromium rounds the clip to whole device pixels).
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      pages.push({ pageNumber, bytes, width: view.getUint32(16), height: view.getUint32(20) })
      context?.onProgress?.({ completed: pages.length, total: wanted.length, message: `Rendered page ${pageNumber}` })
    }
    return { pages, pageCount, diagnostics: probes.map(probeDiagnostic) }
  })
}

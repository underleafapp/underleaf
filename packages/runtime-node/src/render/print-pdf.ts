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

export async function renderPrintPdf(browser: Browser, request: PrintPdfRequest, context?: OperationContext): Promise<PrintPdfResult> {
  checkAbort(context?.signal)
  const browserContext = await browser.newContext({ serviceWorkers: "block", viewport: { width: Math.ceil(request.contentWidthPx) + 32, height: 1200 } })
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
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true })
    const bytes = new Uint8Array(pdf)
    return { bytes, pageCount: countPdfPages(bytes), diagnostics: probes.map(probeDiagnostic) }
  } catch (error) {
    if (context?.signal?.aborted) throw new RuntimeError("CANCELLED", "Rendering was cancelled.", { cause: context.signal.reason })
    if (error instanceof RuntimeError) throw error
    throw new RuntimeError("RENDER_FAILED", `Chromium could not print this document: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  } finally {
    context?.signal?.removeEventListener("abort", abort)
    await browserContext.close().catch(() => undefined)
  }
}

import { createRequire } from "node:module"
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { Page } from "playwright"
import { RuntimeError } from "../errors"
import { readEmbedded, standaloneFile } from "../standalone"

/**
 * Paged.js pagination for the HTML print engine.
 *
 * Chromium's own print layout has no `float: footnote` and no
 * `target-counter()`, so footnotes at the foot of their page and "see page
 * 4" need a paginator that lays pages out in the DOM. Paged.js does that,
 * then `page.pdf({ preferCSSPageSize: true })` prints one PDF page per
 * `.pagedjs_page`.
 *
 * Numbers are never left to CSS counters: renderers write heading, figure,
 * footnote and citation numbers as text. Only page numbers depend on layout,
 * and those go in slots: `<span data-page-of="block-abc">0</span>` shows the
 * page on which the element with `id="block-abc"` starts. Layout runs again
 * with the numbers filled in until no slot changes (two passes in practice;
 * a TOC that grows by a digit can push content and need a third).
 */

export interface PaginateOptions {
  /** Upper bound on layout passes; the last pass is kept even if unstable. */
  maxPasses?: number
  /** Text shown in a slot whose target is missing from the document. */
  missing?: string
}

export interface PaginateResult {
  /** Number of pages laid out. */
  pages: number
  /** 1-based page on which each element with an `id` starts. */
  pageOf: Record<string, number>
  /** Layout passes that ran. */
  passes: number
  /** False when slots were still changing after `maxPasses`. */
  stable: boolean
}

const require = createRequire(import.meta.url)
let bundlePromise: Promise<string> | undefined

/** `pagedjs` exports no `dist/` subpaths, so locate the bundle from the package entry (`lib/index.cjs`). */
export function pagedBundlePath(): string {
  return path.join(path.dirname(require.resolve("pagedjs")), "..", "dist", "paged.min.js")
}

/** The pinned Paged.js browser bundle (embedded in the standalone binary). */
export function pagedBundle(): Promise<string> {
  if (!bundlePromise) {
    bundlePromise = (async () => {
      const embedded = standaloneFile("pagedBundle")
      return embedded ? (await readEmbedded(embedded)).toString("utf8") : readFile(pagedBundlePath(), "utf8")
    })().catch((error: unknown) => {
      bundlePromise = undefined
      throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The pinned Paged.js bundle is unavailable.", { cause: error })
    })
  }
  return bundlePromise
}

interface PassResult {
  pages: number
  pageOf: Record<string, number>
  /** Text each slot showed during this pass, keyed by target id. */
  shown: Record<string, string>
}

/**
 * Lay the print HTML already loaded on `page` out into pages, filling
 * page-number slots, and leave the paginated DOM in place for `page.pdf()`.
 * Each extra pass reloads the original HTML, so pass `html` when it is at
 * hand (otherwise the page's current markup is used).
 */
export async function paginate(page: Page, options: PaginateOptions & { html?: string } = {}): Promise<PaginateResult> {
  const maxPasses = Math.max(1, Math.min(options.maxPasses ?? 4, 8))
  const missing = options.missing ?? "??"
  const bundle = await pagedBundle()
  const html = options.html ?? await page.content()
  let fill: Record<string, string> | undefined
  let result: PassResult | undefined
  for (let pass = 1; pass <= maxPasses; pass += 1) {
    if (pass > 1) await page.setContent(html, { waitUntil: "load" })
    await page.addScriptTag({ content: bundle })
    result = await page.evaluate(runPass, { fill: fill ?? null, missing })
    const next: Record<string, string> = {}
    for (const id of Object.keys(result.shown)) next[id] = result.pageOf[id] === undefined ? missing : String(result.pageOf[id])
    const changed = Object.keys(next).some((id) => next[id] !== result!.shown[id])
    if (!changed) return { pages: result.pages, pageOf: result.pageOf, passes: pass, stable: true }
    fill = next
  }
  return { pages: result!.pages, pageOf: result!.pageOf, passes: maxPasses, stable: false }
}

/** Runs in the browser: fill slots, paginate, report where every id landed. */
async function runPass(input: { fill: Record<string, string> | null; missing: string }): Promise<PassResult> {
  const slots = Array.from(document.querySelectorAll<HTMLElement>("[data-page-of]"))
  const shown: Record<string, string> = {}
  for (const slot of slots) {
    const id = slot.dataset.pageOf ?? ""
    if (input.fill) slot.textContent = input.fill[id] ?? input.missing
    shown[id] = slot.textContent ?? ""
  }
  await document.fonts.ready
  interface PagedApi {
    Previewer: new () => { preview(): Promise<{ total: number }> }
  }
  // paged.js exposes `Paged`, the minified build `PagedModule`.
  const scope = window as unknown as { Paged?: PagedApi; PagedModule?: PagedApi }
  const paged = scope.Paged ?? scope.PagedModule
  if (!paged) throw new Error("Paged.js did not load")
  // Paged.js leaves a call (an <a>) where each note was and copies only the
  // note's classes onto it, so `attr(data-n)` cannot reach the call. Give
  // each note a class with its number and a rule that prints it.
  const rules: string[] = []
  document.querySelectorAll<HTMLElement>(".ul-footnote[data-n]").forEach((note) => {
    const n = note.dataset.n ?? ""
    if (!/^\d{1,6}$/.test(n)) return
    note.classList.add(`ul-fn-${n}`)
    rules.push(`.ul-fn-${n}::footnote-call { content: "${n}"; }`)
  })
  if (rules.length > 0) {
    const style = document.createElement("style")
    style.textContent = rules.join("\n")
    document.head.append(style)
  }
  const flow = await new paged.Previewer().preview()
  const pageOf: Record<string, number> = {}
  document.querySelectorAll(".pagedjs_page").forEach((pageElement, index) => {
    pageElement.querySelectorAll("[id]").forEach((element) => {
      // A split element keeps its id on every fragment; the first page wins.
      if (element.id && !(element.id in pageOf)) pageOf[element.id] = index + 1
    })
  })
  return { pages: flow.total, pageOf, shown }
}

import { createRequire } from "node:module"
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { Page } from "playwright"
import { paginateLoop, runPaginationPass, type PaginateOptions, type PaginateResult } from "@underleaf/document-export/print/paginate-pass"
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
 * The passes themselves live in document-export `print/paginate-pass.ts`,
 * shared with the editor's print preview.
 */

export type { PaginateOptions, PaginateResult } from "@underleaf/document-export/print/paginate-pass"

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

/**
 * Lay the print HTML already loaded on `page` out into pages, filling
 * page-number slots, and leave the paginated DOM in place for `page.pdf()`.
 * Each extra pass reloads the original HTML, so pass `html` when it is at
 * hand (otherwise the page's current markup is used).
 */
export async function paginate(page: Page, options: PaginateOptions & { html?: string } = {}): Promise<PaginateResult> {
  const bundle = await pagedBundle()
  const html = options.html ?? await page.content()
  const inject = () => page.addScriptTag({ content: bundle }).then(() => undefined)
  await inject()
  return paginateLoop(
    async () => {
      await page.setContent(html, { waitUntil: "load" })
      await inject()
    },
    (input) => page.evaluate(runPaginationPass, input),
    options,
  )
}

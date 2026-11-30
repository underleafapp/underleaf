/**
 * Paged.js pagination shared by the PDF renderer (Playwright, runtime-node
 * `paginate`) and the editor's print preview (an iframe, `paginateFrame`).
 *
 * Numbers are never left to CSS counters: renderers write heading, figure,
 * footnote and citation numbers as text. Only page numbers depend on layout,
 * and those go in slots: `<span data-page-of="block-abc">0</span>` shows the
 * page number of the page on which the element with `id="block-abc"`
 * starts. Layout runs again with the numbers filled in until no slot
 * changes (two passes in practice).
 *
 * Page numbers: the shown number is
 * `physical - start + 1 + offset`, and pages before `start` show none. The
 * print stylesheet declares both on `:root` as `--ul-page-number-start`
 * (physical page that shows the first number) and `--ul-page-counter-start`
 * (`offset - start + 1`, the counter value before page 1).
 */

export interface PaginationPassInput {
  /** Text for each slot, keyed by target id; null on the first pass. */
  fill: Record<string, string> | null
  /** Text for a slot whose target is missing from the document. */
  missing: string
}

export interface PaginationPassResult {
  pages: number
  /** 1-based physical page on which each element with an `id` starts. */
  pageOf: Record<string, number>
  /** Page number each element's page shows ("" before numbering starts). */
  labelOf: Record<string, string>
  /** Text each slot showed during this pass, keyed by target id. */
  shown: Record<string, string>
}

export interface PaginateOptions {
  /** Upper bound on layout passes; the last pass is kept even if unstable. */
  maxPasses?: number
  /** Text shown in a slot whose target is missing from the document. */
  missing?: string
}

export interface PaginateResult {
  pages: number
  pageOf: Record<string, number>
  labelOf: Record<string, string>
  passes: number
  /** False when slots were still changing after `maxPasses`. */
  stable: boolean
}

/**
 * One layout pass in a window that has the HTML loaded and Paged.js
 * injected. Self-contained (no outer references) so Playwright can
 * serialize it into `page.evaluate`.
 */
export async function runPaginationPass(input: PaginationPassInput, target?: Window): Promise<PaginationPassResult> {
  const win = target ?? window
  const doc = win.document
  const slots = Array.from(doc.querySelectorAll<HTMLElement>("[data-page-of]"))
  const shown: Record<string, string> = {}
  for (const slot of slots) {
    const id = slot.dataset.pageOf ?? ""
    if (input.fill) slot.textContent = input.fill[id] ?? input.missing
    shown[id] = slot.textContent ?? ""
  }
  await doc.fonts.ready
  interface PagedApi { Previewer: new () => { preview(): Promise<{ total: number }> } }
  // paged.js exposes `Paged`, the minified build `PagedModule`.
  const scope = win as unknown as { Paged?: PagedApi; PagedModule?: PagedApi }
  const paged = scope.Paged ?? scope.PagedModule
  if (!paged) throw new Error("Paged.js did not load")

  const rootStyle = win.getComputedStyle(doc.documentElement)
  const readInt = (name: string, fallback: number) => {
    const value = Number.parseInt(rootStyle.getPropertyValue(name).trim(), 10)
    return Number.isSafeInteger(value) ? value : fallback
  }
  const numberStart = Math.max(1, readInt("--ul-page-number-start", 1))
  const counterStart = readInt("--ul-page-counter-start", 0)

  // Paged.js leaves a call (an <a>) where each note was and copies only the
  // note's classes onto it, so `attr(data-n)` cannot reach the call. Give
  // each note a class with its number and a rule that prints it.
  const rules: string[] = []
  doc.querySelectorAll<HTMLElement>(".ul-footnote[data-n]").forEach((note) => {
    const n = note.dataset.n ?? ""
    if (!/^\d{1,6}$/.test(n)) return
    note.classList.add(`ul-fn-${n}`)
    rules.push(`.ul-fn-${n}::footnote-call { content: "${n}"; }`)
  })
  if (rules.length > 0) {
    const style = doc.createElement("style")
    style.textContent = rules.join("\n")
    doc.head.append(style)
  }

  // Paged.js treats every element with a `style` attribute and no inline
  // `display` as hidden, and hidden elements cannot force a page break. Most
  // blocks carry inline styles, so clear the flag on everything the
  // stylesheet does not actually hide; otherwise page breaks are ignored.
  const handlers = paged as unknown as {
    Handler?: new (...args: unknown[]) => object
    registerHandlers?: (...handlers: unknown[]) => void
  }
  if (handlers.Handler && handlers.registerHandlers) {
    handlers.registerHandlers(class extends handlers.Handler {
      // The `filter` hook runs right after Paged.js sets the flag and before it resolves breaks.
      filter(parsed: ParentNode) {
        parsed.querySelectorAll<HTMLElement>("[style][data-undisplayed]").forEach((element) => {
          if (element.style.display !== "none" && !element.matches("details, video, audio, iframe")) delete element.dataset.undisplayed
        })
      }
    })
  }

  const flow = await new paged.Previewer().preview()

  // Paged.js resets the page counter to 0 on `.pagedjs_pages` after every
  // stylesheet; this more specific rule restores the document's start. It
  // only changes margin-box text, never layout.
  if (counterStart !== 0) {
    const style = doc.createElement("style")
    style.textContent = `html body .pagedjs_pages { counter-reset: page ${counterStart} pages var(--pagedjs-page-count); }`
    doc.head.append(style)
  }

  const pageOf: Record<string, number> = {}
  const labelOf: Record<string, string> = {}
  doc.querySelectorAll(".pagedjs_page").forEach((pageElement, index) => {
    const physical = index + 1
    const label = physical >= numberStart ? String(physical + counterStart) : ""
    pageElement.querySelectorAll("[id]").forEach((element) => {
      // A split element keeps its id on every fragment; the first page wins.
      if (element.id && !(element.id in pageOf)) {
        pageOf[element.id] = physical
        labelOf[element.id] = label
      }
    })
  })
  return { pages: flow.total, pageOf, labelOf, shown }
}

/**
 * Runs passes until every slot shows its final page number. `load` resets
 * the document to the original HTML with Paged.js injected (it is not
 * called before the first pass, whose document is already loaded); `pass`
 * runs `runPaginationPass` in it.
 */
export async function paginateLoop(
  load: () => Promise<void>,
  pass: (input: PaginationPassInput) => Promise<PaginationPassResult>,
  options: PaginateOptions = {},
): Promise<PaginateResult> {
  const maxPasses = Math.max(1, Math.min(options.maxPasses ?? 4, 8))
  const missing = options.missing ?? "??"
  let fill: Record<string, string> | null = null
  let result: PaginationPassResult | undefined
  for (let index = 1; index <= maxPasses; index += 1) {
    if (index > 1) await load()
    result = await pass({ fill, missing })
    const next: Record<string, string> = {}
    for (const id of Object.keys(result.shown)) next[id] = result.labelOf[id] ?? missing
    const changed = Object.keys(next).some((id) => next[id] !== result!.shown[id])
    if (!changed) return { pages: result.pages, pageOf: result.pageOf, labelOf: result.labelOf, passes: index, stable: true }
    fill = next
  }
  return { pages: result!.pages, pageOf: result!.pageOf, labelOf: result!.labelOf, passes: maxPasses, stable: false }
}

/**
 * Paginates `html` inside an iframe (the editor's print preview), leaving
 * the paged result in the frame. `bundle` is the Paged.js script source.
 */
export async function paginateFrame(frame: HTMLIFrameElement, html: string, bundle: string, options: PaginateOptions & { nonce?: string } = {}): Promise<PaginateResult> {
  const load = async () => {
    await new Promise<void>((resolve, reject) => {
      const done = () => { frame.removeEventListener("load", done); resolve() }
      frame.addEventListener("load", done)
      frame.addEventListener("error", () => reject(new Error("The print preview frame failed to load")), { once: true })
      frame.srcdoc = html
    })
    const doc = frame.contentDocument
    if (!doc) throw new Error("The print preview frame has no document")
    const script = doc.createElement("script")
    // The print HTML may allow only scripts with its nonce (`renderPrintHtml` `scriptNonce`).
    if (options.nonce) script.setAttribute("nonce", options.nonce)
    script.textContent = bundle
    doc.head.append(script)
  }
  await load()
  return paginateLoop(load, (input) => runPaginationPass(input, frame.contentWindow ?? undefined), options)
}

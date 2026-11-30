import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { Browser } from "playwright"
import { renderPrintHtml } from "@underleaf/document-export/print"
import { paginateLoop, runPaginationPass } from "@underleaf/document-export/print/paginate-pass"
import { paginate, pagedBundle } from "./paginate"

/**
 * Real Chromium + Paged.js: footnotes float to the foot of their page with
 * their own numbers, and page-number slots converge on the pages where
 * their targets start. Set CHROMIUM_PATH when Playwright's browser is absent.
 */

const lorem = "Measurement noise dominates the early epochs, while later epochs are limited by the optimizer's step size. ".repeat(6)

function documentHtml(): string {
  let body = `<nav><a href="#s3">Section 3</a> <span class="ul-page" data-page-of="s3">0</span></nav>`
  let n = 0
  for (let section = 1; section <= 4; section += 1) {
    body += `<h2 id="s${section}">Section ${section}</h2>`
    for (let paragraph = 0; paragraph < 4; paragraph += 1) {
      n += 1
      body += `<p>${lorem}Claim<span class="ul-footnote" data-n="${n}" id="fn-${n}">Note ${n}.</span> after. See page <span data-page-of="s4">0</span>. ${lorem}</p>`
    }
  }
  return `<!doctype html><html><head><style>
@page { size: A5; margin: 15mm; }
:root { --ul-page-number-start: 2; --ul-page-counter-start: 9; }
body { font: 10pt/1.4 serif; }
.ul-footnote { float: footnote; font-size: 8pt; }
.ul-footnote::footnote-marker { content: attr(data-n) ". "; }
</style></head><body>${body}</body></html>`
}

let browser: Browser | undefined

beforeAll(async () => {
  const { chromium } = await import("playwright")
  try {
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  } catch {
    browser = undefined
  }
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

describe("paginate", () => {
  it("places numbered footnotes on their page and fills page slots", async (context) => {
    if (!browser) return context.skip()
    const page = await browser.newPage()
    const html = documentHtml()
    await page.setContent(html)
    const result = await paginate(page, { html })
    expect(result.stable).toBe(true)
    expect(result.pages).toBeGreaterThan(4)

    const facts = await page.evaluate(() => {
      const pages = Array.from(document.querySelectorAll(".pagedjs_page"))
      const pageOfId = (id: string) => pages.findIndex((element) => element.querySelector(`#${id}`)) + 1
      const callCss = (n: string) => {
        const call = document.querySelector(`.ul-fn-${n}[data-footnote-call]`)
        return call ? getComputedStyle(call, "::after").content : ""
      }
      const notePage = (n: string) => pages.findIndex((element) => element.querySelector(`.pagedjs_footnote_area [data-n="${n}"]`)) + 1
      const callPage = (n: string) => pages.findIndex((element) => element.querySelector(`.ul-fn-${n}[data-footnote-call]`)) + 1
      return {
        slots: Array.from(document.querySelectorAll<HTMLElement>("[data-page-of]")).map((slot) => ({ id: slot.dataset.pageOf, text: slot.textContent })),
        s3: pageOfId("s3"),
        s4: pageOfId("s4"),
        calls: ["1", "7", "16"].map((n) => ({ n, content: callCss(n), callPage: callPage(n), notePage: notePage(n) })),
      }
    })
    expect(result.pageOf.s3).toBe(facts.s3)
    // Shown number = physical page + --ul-page-counter-start.
    for (const slot of facts.slots) expect(slot.text).toBe(String((slot.id === "s3" ? facts.s3 : facts.s4) + 9))
    expect(result.labelOf.s3).toBe(String(facts.s3 + 9))
    for (const call of facts.calls) {
      expect(call.content).toBe(`"${call.n}"`)
      expect(call.notePage).toBeGreaterThan(0)
      expect(call.notePage).toBe(call.callPage)
    }
    await page.close()
  })

  it("fills the table of contents with the pages its headings print on, under the editor's script policy", async (context) => {
    if (!browser) return context.skip()
    const text = (value: string) => ({ text: value })
    const block = (id: string, type: string, value = "") => ({ id, type, children: [text(value)] })
    const content = [
      block("toc", "toc"),
      block("one", "h1", "One"),
      block("p1", "p", "Body."),
      block("b1", "pagebreak"),
      block("two", "h1", "Two"),
      block("b2", "pagebreak"),
      block("three", "h2", "Three"),
    ]
    const nonce = "testnonce123"
    const { html } = await renderPrintHtml({ title: "Contents", content, publishing: { headingNumbering: "1.1" } }, { scriptNonce: nonce })
    expect(html).toContain(`script-src 'nonce-${nonce}'`)
    const bundle = await pagedBundle()
    const page = await browser.newPage()
    // What the editor's print frame does (paginateFrame): load the page, then add Paged.js with the nonce.
    const load = async () => {
      await page.setContent(html, { waitUntil: "load" })
      await page.evaluate(({ source, nonce }) => {
        const script = document.createElement("script")
        script.setAttribute("nonce", nonce)
        script.textContent = source
        document.head.append(script)
      }, { source: bundle, nonce })
    }
    await load()
    const result = await paginateLoop(load, (input) => page.evaluate(runPaginationPass, input))
    expect(result.stable).toBe(true)
    const toc = await page.evaluate(() => Array.from(document.querySelectorAll(".ul-toc-entry")).map((entry) => ({
      number: entry.querySelector(".ul-toc-number")?.textContent,
      title: entry.querySelector(".ul-toc-text")?.textContent,
      page: entry.querySelector("[data-page-of]")?.textContent,
    })))
    expect(toc).toEqual([
      { number: "1", title: "One", page: "1" },
      { number: "2", title: "Two", page: "2" },
      { number: "2.1", title: "Three", page: "3" },
    ])
    // Only the nonce'd bundle runs: a script without the nonce is refused.
    const ran = await page.evaluate(() => {
      const script = document.createElement("script")
      script.textContent = "window.__ran = 1"
      document.head.append(script)
      return (window as { __ran?: number }).__ran
    })
    expect(ran).toBeUndefined()
    await page.close()
  })
})

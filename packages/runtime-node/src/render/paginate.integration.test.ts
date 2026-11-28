import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { Browser } from "playwright"
import { paginate } from "./paginate"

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
})

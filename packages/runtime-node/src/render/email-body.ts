import type { Browser } from "playwright"
import { FOOTNOTES_TO_ENDNOTES_JS } from "@underleaf/document-export/publish"

/**
 * Mail clients show neither inline SVG nor KaTeX markup. Load the document in
 * Chromium, turn charts, diagrams and equations into PNG images (kept at their
 * on-screen size, 2x sharp), footnotes into endnotes, and return the body HTML.
 */
export async function prepareEmailBody(browser: Browser, html: string, fontCss: string): Promise<string> {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 600, height: 900 }, deviceScaleFactor: 2 })
  try {
    await context.route("**/*", (route) => route.abort())
    const page = await context.newPage()
    await page.setContent(html, { waitUntil: "load" })
    await page.addStyleTag({ content: fontCss })
    await page.addStyleTag({ content: "html{font-size:16px!important}.ul-body{width:536px!important;columns:auto!important}" })
    await page.addScriptTag({ content: FOOTNOTES_TO_ENDNOTES_JS })
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    // Pick what to rasterize: outermost SVGs, and equations (display ones whole, inline ones one by one).
    const count = await page.evaluate(() => {
      let n = 0
      const mark = (element: Element) => { element.setAttribute("data-ul-raster", String(n)); n += 1 }
      document.querySelectorAll<SVGElement>(".ul-body svg").forEach((svg) => { if (!svg.parentElement?.closest("svg") && !svg.closest(".katex")) mark(svg) })
      document.querySelectorAll(".ul-body .katex-display").forEach((display) => mark(display))
      document.querySelectorAll(".ul-body .katex").forEach((math) => { if (!math.closest(".katex-display")) mark(math) })
      return n
    })
    const images: { index: number; src: string; width: number; height: number; alt: string }[] = []
    for (let index = 0; index < count; index += 1) {
      const locator = page.locator(`[data-ul-raster="${index}"]`)
      const box = await locator.boundingBox()
      if (!box || box.width < 1 || box.height < 1) continue
      const label = await locator.evaluate((element) => (element.closest("[aria-label]")?.getAttribute("aria-label") ?? element.querySelector("annotation")?.textContent ?? "").slice(0, 200))
      const png = await locator.screenshot({ omitBackground: true, type: "png" })
      images.push({ index, src: `data:image/png;base64,${png.toString("base64")}`, width: Math.round(box.width), height: Math.round(box.height), alt: label })
    }
    return await page.evaluate(({ images: replacements }) => {
      for (const image of replacements) {
        const target = document.querySelector(`[data-ul-raster="${image.index}"]`)
        if (!target) continue
        const inline = target.classList.contains("katex") && !target.closest(".katex-display")
        const img = document.createElement("img")
        img.src = image.src
        img.alt = image.alt
        img.width = image.width
        img.height = image.height
        img.setAttribute("style", inline ? `display:inline;vertical-align:middle;width:${image.width}px;height:${image.height}px;margin:0` : `display:block;margin:12px auto;max-width:100%;height:auto;border:0`)
        // Keep the equation number / caption beside it by swapping only the rendered part.
        target.replaceWith(img)
      }
      const main = document.querySelector<HTMLElement>(".ul-body")!
      // Flex rows do not survive mail clients: an equation and its number become a two-cell table.
      main.querySelectorAll<HTMLElement>(".ul-equation").forEach((equation) => {
        const body = equation.querySelector(".ul-equation-body")
        const number = equation.querySelector(".ul-equation-number")
        const table = document.createElement("table")
        table.setAttribute("role", "presentation")
        table.setAttribute("width", "100%")
        table.setAttribute("style", "width:100%;border-collapse:collapse;margin:8px 0;")
        const row = table.insertRow()
        const left = row.insertCell()
        left.setAttribute("style", "text-align:center;padding:0;border:0;")
        if (body) left.innerHTML = body.innerHTML
        if (number) {
          const right = row.insertCell()
          right.setAttribute("style", "text-align:right;vertical-align:middle;width:48px;padding:0;border:0;")
          right.textContent = number.textContent
        }
        equation.replaceWith(table)
      })
      ;(window as unknown as { ulEndnotes: (root: Element, host: Element) => void }).ulEndnotes(main, main)
      main.querySelectorAll("link, style, script").forEach((node) => node.remove())
      return main.innerHTML
    }, { images })
  } finally {
    await context.close().catch(() => undefined)
  }
}

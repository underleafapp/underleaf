import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import type { Page } from "@playwright/test"
import type { DocumentSpec } from "./app"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

/** The long "Anatomy of the Human Heart" guide an agent wrote: headings, key figures, a drawing, charts, columns,
 *  a table, a callout, two diagrams and a timeline over several pages. */
export function heartDocument(filler = 0): DocumentSpec {
  const doc = JSON.parse(readFileSync(path.join(root, "e2e/fixtures/heart.json"), "utf8")) as DocumentSpec
  if (filler > 0) {
    // Lines before the timeline move everything after it down, so the figures meet the page ends at other places.
    const at = doc.content.findIndex((node) => node.type === "entry" && node.kind === "timeline")
    const lines = Array.from({ length: filler }, (_, index) => ({ type: "p", children: [{ text: `A line that moves the rest down (${index + 1}).` }] }))
    doc.content = [...doc.content.slice(0, at), ...lines, ...doc.content.slice(at)]
  }
  return doc
}

/**
 * What a person would see wrong with the pages: a line of text or a figure outside every page (on the desk), a
 * figure cut by the gap between two pages, or a block that starts past the last page. Read from the screen.
 */
export async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const sheetElements = [...document.querySelectorAll<HTMLElement>("[data-page-sheet]")]
    const sheets = sheetElements.map((sheet) => sheet.getBoundingClientRect())
    // The text area of each page: the sheet less its margins (scaled by the page zoom), where every line belongs.
    const areas = sheetElements.map((sheet, index) => {
      const rect = sheets[index]!
      const scale = rect.height / (parseFloat(sheet.style.height) || rect.height)
      const margin = Number(sheet.dataset.margin ?? 0) * scale
      return { top: rect.top + margin, bottom: rect.bottom - margin, left: rect.left, right: rect.right }
    })
    const editor = document.querySelector('[data-slate-editor="true"][aria-label="Document editor"]')
    if (!editor || sheets.length === 0) return ["no pages"]
    const problems: string[] = []
    const inside = (top: number, bottom: number) => sheets.some((sheet) => top >= sheet.top - 1 && bottom <= sheet.bottom + 1)
    const label = (element: Element) => {
      const block = element.closest("[data-block-id]") as HTMLElement | null
      let top = block
      while (top?.parentElement?.closest("[data-block-id]")) top = top.parentElement.closest("[data-block-id]") as HTMLElement
      return `${top?.dataset.slateType ?? top?.className.split(" ")[0] ?? "?"} ${top?.dataset.blockId ?? ""}`.trim()
    }
    // Every line of text lies on a page.
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text
      if (!text.data.trim() || text.parentElement?.closest("[data-underleaf-ui], [data-slate-placeholder], [aria-hidden='true'], .katex-mathml, .sr-only")) continue
      const range = document.createRange()
      range.selectNodeContents(text)
      for (const rect of range.getClientRects()) {
        if (rect.height < 2 || rect.width < 1) continue
        const middle = rect.top + rect.height / 2
        const center = rect.left + Math.min(rect.width, 8) / 2
        if (!sheets.some((sheet) => middle >= sheet.top && middle <= sheet.bottom && center >= sheet.left && center <= sheet.right)) {
          problems.push(`text "${text.data.trim().slice(0, 40)}" (${label(text.parentElement!)}) is off the pages`)
          break
        }
        // A line in a page's top or bottom margin is in the gap between pages in print.
        if (!areas.some((area) => middle >= area.top - 2 && middle <= area.bottom + 2 && center >= area.left && center <= area.right)) {
          problems.push(`text "${text.data.trim().slice(0, 40)}" (${label(text.parentElement!)}) is in a page margin`)
          break
        }
      }
    }
    // Every figure lies on one page, whole.
    for (const figure of editor.querySelectorAll("svg, canvas, img")) {
      const rect = figure.getBoundingClientRect()
      if (rect.height < 40 || rect.width < 40 || figure.closest("[data-underleaf-ui]")) continue
      if (figure.parentElement?.closest("svg")) continue
      if (!inside(rect.top, rect.bottom)) problems.push(`a ${figure.tagName.toLowerCase()} in ${label(figure)} (${Math.round(rect.top)} to ${Math.round(rect.bottom)}) is not on one page`)
    }
    return [...new Set(problems)].slice(0, 12)
  })
}

/** Clicks the zoom buttons until the zoom reads `percent` (or as near as the steps go). */
export async function zoomTo(page: Page, percent: number): Promise<number> {
  const read = async () => Number((await page.getByRole("button", { name: /^Zoom \d+%/ }).first().textContent())?.replace(/\D/g, "") ?? 100)
  for (let tries = 0; tries < 20; tries++) {
    const now = await read()
    if (now === percent) return now
    const button = page.getByRole("button", { name: now < percent ? "Zoom in" : "Zoom out" })
    if (!(await button.isEnabled())) return now
    await button.click()
    await page.waitForTimeout(120)
    const next = await read()
    if ((now < percent && next > percent) || (now > percent && next < percent)) return next
  }
  return read()
}

/** Opens or closes the side panel (it stays as it was left from one document to the next). */
export async function setPanel(page: Page, open: boolean): Promise<void> {
  const toggle = page.getByRole("button", { name: "Side panel" })
  if (((await toggle.getAttribute("data-open")) === "true") !== open) await toggle.click()
  await page.waitForTimeout(450)
}

/** The side panel closed and the page fitted to the window, as a new window shows it. */
export async function resetView(page: Page): Promise<void> {
  await setPanel(page, false)
  const zoom = page.getByRole("button", { name: /^Zoom \d+%/ }).first()
  if (await zoom.isVisible()) await zoom.click()
  await page.waitForTimeout(200)
}

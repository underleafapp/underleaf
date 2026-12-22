import { test, expect, p, h, textOf } from "../support/app"
import { setPanel } from "../support/layout"
import type { Page } from "@playwright/test"

/** Pictures of what a test looked at, for a person to go through (E2E_SHOTS names a folder). */
const look = async (page: Page, name: string) => {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` })
}
const cell = (text: string, type = "td") => ({ type, children: [p(text)] })
const row = (cells: string[], type = "td") => ({ type: "tr", children: cells.map((text) => cell(text, type)) })
const caretBox = (page: Page) => page.evaluate(() => {
  const range = getSelection()!.getRangeAt(0)
  const box = range.getClientRects()[0] ?? (range.startContainer as HTMLElement).getBoundingClientRect()
  return { top: box.top, bottom: box.bottom }
})
const dockTop = async (page: Page) => (await page.getByRole("toolbar", { name: "Editing toolbar" }).boundingBox())!.y

test("the caret never goes behind the bottom toolbar", async ({ app, page }) => {
  await app.open(Array.from({ length: 60 }, (_, n) => p(`Line ${n + 1} of the text`)))
  await app.editor.getByText("Line 3 of the text", { exact: true }).click()
  for (let press = 0; press < 40; press++) {
    await page.keyboard.press("ArrowDown")
    await page.waitForTimeout(20)
    const caret = await caretBox(page)
    expect(caret.bottom).toBeLessThan((await dockTop(page)) - 20)
  }
  await look(page, "01-caret")
  // A click on a line beside the toolbar, then typing: the line comes out from under it.
  const dock = await dockTop(page)
  const at = (await app.editor.boundingBox())!
  await page.mouse.click(at.x + 110, dock + 12)
  await page.keyboard.type("typed")
  await expect.poll(async () => (await caretBox(page)).bottom).toBeLessThan((await dockTop(page)) - 20)
  // New lines at the bottom do too.
  for (let line = 0; line < 4; line++) await page.keyboard.press("Enter")
  await expect.poll(async () => (await caretBox(page)).bottom).toBeLessThan((await dockTop(page)) - 20)
})

test("text size starts from the size on the page, in points", async ({ app, page }) => {
  await app.open([h(1, "Biology notes"), p("Body text here")])
  await app.editor.getByText("Biology").dblclick()
  await look(page, "03-selection")
  await page.getByRole("button", { name: "More options", exact: true }).click()
  const size = page.getByRole("textbox", { name: "Font size in points" })
  await expect(size).toHaveValue("17 pt")
  await look(page, "02-size-menu")
  await page.getByRole("button", { name: "Increase font size" }).click()
  await expect(size).toHaveValue("18 pt")
  const word = async () => (await app.saved()).content[0]!.children!.find((leaf) => (leaf as { fontSize?: string }).fontSize) as { fontSize?: string } | undefined
  expect((await word())?.fontSize).toBe("18pt")
  await size.click()
  await page.keyboard.type("20")
  await page.keyboard.press("Enter")
  await expect.poll(async () => (await word())?.fontSize).toBe("20pt")
  await page.getByRole("button", { name: "Reset" }).click()
  await expect(size).toHaveValue("17 pt")
  expect(await word()).toBeUndefined()
})

test("table handles say what they do, and words stay whole", async ({ app, page }) => {
  await app.open([p("Before"), {
    type: "table", colSizes: [40, 40, 400, 120],
    children: [row(["Valve", "Type", "Location", "Into"], "th"), row(["Pulmonary", "Atrioventricular", "Right atrium to right ventricle", "Left"]), row(["Mitral", "Semilunar", "Left atrium", "Aorta"])],
  }, p("After")])
  const tall = await app.editor.getByText("Atrioventricular").evaluate((el) => el.getClientRects().length)
  expect(tall).toBe(1)
  await app.editor.getByText("Semilunar").click()
  await look(page, "04-table")
  await page.getByRole("button", { name: "Column options" }).click()
  await look(page, "04-column-menu")
  await page.getByRole("menuitem", { name: "Add column after" }).click()
  const columns = async () => (await app.saved()).content[1]!.children!.map((r) => (r as { children: unknown[] }).children.length)
  expect(await columns()).toEqual([5, 5, 5])
  await app.editor.getByText("Mitral").click()
  await page.getByRole("button", { name: /^Row options/ }).nth(2).click()
  await look(page, "04-row-menu")
  await page.getByRole("menuitem", { name: "Delete row", exact: true }).click()
  expect(await columns()).toEqual([5, 5])
  await app.editor.getByText("Location").click()
  await page.getByRole("button", { name: "Column options" }).click()
  await page.getByRole("menuitem", { name: "Align" }).click()
  await page.getByRole("menuitemcheckbox", { name: "Right" }).click()
  const saved = await app.saved()
  expect(saved.content[1]!.children!.map((r) => ((r as { children: { align?: string }[] }).children.find((c) => /Location|Right atrium/.test(textOf(c))))?.align)).toEqual(["right", "right"])
  await app.editor.getByText("Valve").click()
  await page.getByRole("button", { name: /^Row options/ }).first().click()
  await page.getByRole("menuitemcheckbox", { name: "Header row" }).click()
  expect((await app.saved()).content[1]!.children!.flatMap((r) => (r as { children: { type: string }[] }).children.map((c) => c.type))).not.toContain("th")
})

test("chart data is a sheet that takes cells from a spreadsheet", async ({ app, page }) => {
  await app.open([p("Before"), { type: "barchart", chartType: "bar", labels: ["Right atrium", "Right ventricle"], datasets: [{ label: "mmHg", data: [6, 25] }] }])
  await app.editor.getByRole("img").first().hover()
  await page.getByRole("button", { name: "Edit chart data" }).click()
  await look(page, "06-chart")
  await page.getByRole("textbox", { name: "New category" }).fill("Aorta")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("textbox", { name: "mmHg, Aorta" })).toBeFocused()
  await page.keyboard.type("120")
  const chart = async () => { const { labels, datasets } = (await app.saved()).content[1] as unknown as { labels: string[]; datasets: { label: string; data: number[] }[] }; return { labels, datasets: datasets.map(({ label, data }) => ({ label, data })) } }
  expect(await chart()).toEqual({ labels: ["Right atrium", "Right ventricle", "Aorta"], datasets: [{ label: "mmHg", data: [6, 25, 120] }] })
  await page.getByRole("textbox", { name: "Category 1" }).evaluate((input) => {
    const data = new DataTransfer()
    data.setData("text/plain", "\t2025\t2026\nQ1\t1,200\t3\nQ2\t4\t5\n")
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  })
  expect(await chart()).toEqual({ labels: ["Q1", "Q2", "Aorta"], datasets: [{ label: "2025", data: [1200, 4, 120] }, { label: "2026", data: [3, 5, 0] }] })
})


const paragraph = (n: number) => p(`Paragraph ${n}. The quick study shows that a longer look at the same data changes what we think happened, and by how much. A second sentence makes it wrap onto a few lines at every width.`)

test("opening the side panel keeps the line you are on where it was", async ({ app, page }) => {
  await app.open([h(1, "Field report"), ...Array.from({ length: 40 }, (_, n) => paragraph(n + 1))])
  await setPanel(page, false)
  const top = (text: string) => app.editor.getByText(text).first().evaluate((el) => el.getBoundingClientRect().top)
  const title = await top("Field report")
  const lines = () => app.editor.getByText("Paragraph 2.").first().evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getClientRects().length })
  const wrapped = await lines()
  await look(page, "11-closed")
  await setPanel(page, true)
  expect(Math.abs((await top("Field report")) - title)).toBeLessThan(2)
  // The margins gave way, so the lines break where they did.
  expect(await lines()).toBe(wrapped)
  await look(page, "11-open")
  await setPanel(page, false)
  // Far down, with the caret in a line: that line stays, whatever wrapped above it.
  await page.setViewportSize({ width: 1100, height: 800 }).catch(() => undefined)
  await app.editor.getByText("Paragraph 30.").scrollIntoViewIfNeeded()
  await app.editor.getByText("Paragraph 30.").click()
  const before = await caretBox(page)
  await setPanel(page, true)
  expect(Math.abs((await caretBox(page)).top - before.top)).toBeLessThan(2)
  await setPanel(page, false)
  expect(Math.abs((await caretBox(page)).top - before.top)).toBeLessThan(2)
})

test("zoom stays in reach, and enlarges the continuous view's text without changing the document", async ({ app, page }) => {
  await app.open(Array.from({ length: 30 }, (_, n) => paragraph(n + 1)))
  await setPanel(page, true)
  const zoom = page.getByRole("button", { name: /^Zoom \d+%/ })
  await expect(zoom).toHaveText("100%")
  const saved = JSON.stringify((await app.saved()).content)
  const height = () => app.editor.getByText("Paragraph 1.").first().evaluate((el) => { const r = document.createRange(); r.setStart(el.firstChild ?? el, 0); r.setEnd(el.firstChild ?? el, 1); return r.getBoundingClientRect().height })
  const small = await height()
  await zoom.click()
  await look(page, "12-zoom-menu")
  await page.getByRole("menuitemradio", { name: "150%" }).click()
  await expect(zoom).toHaveText("150%")
  expect((await height()) / small).toBeCloseTo(1.5, 1)
  await look(page, "12-zoomed")
  // Wrapped again to the room there is, not wider than it.
  const canvas = await page.locator("[data-underleaf-editor-scroll], [data-editor-scroll]").first().evaluate((el) => el.scrollWidth - el.clientWidth).catch(() => 0)
  expect(canvas).toBeLessThanOrEqual(1)
  await page.keyboard.press("ControlOrMeta+0")
  await expect(zoom).toHaveText("100%")
  expect(JSON.stringify((await app.saved()).content)).toBe(saved)
  await setPanel(page, false)
})

test("Format, the word count and Export", async ({ app, page }) => {
  await app.open([h(1, "Field report"), { type: "callout", variant: "tip", children: [p("Check the second reading.")] }, ...Array.from({ length: 30 }, (_, n) => paragraph(n + 1))])
  await setPanel(page, true)
  await page.getByRole("tab", { name: "Format" }).click()
  await app.editor.getByText("Check the second reading.").click()
  await expect(page.getByRole("button", { name: "Callout", exact: true })).toBeVisible()
  await look(page, "13-format")
  await setPanel(page, false)
  await app.editor.getByText("Check the second reading.").dblclick()
  await expect(page.getByRole("button", { name: /Show document statistics/ })).toHaveText(/^1 of [\d,]+ words$/)
  await look(page, "14-words")
  await page.getByRole("button", { name: "Export", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Export" })
  await expect(dialog.getByText(/^Page 1 of \d+$/)).toBeVisible({ timeout: 30_000 })
  await look(page, "16-export")
  await dialog.getByRole("button", { name: "Next page" }).click()
  await expect(dialog.getByRole("img", { name: "Page 2" })).toBeVisible()
  await page.waitForTimeout(300)
  await look(page, "16-export-page-2")
  await dialog.getByRole("radio", { name: "Word (.docx)" }).click()
  await look(page, "16-export-word")
  await dialog.getByRole("button", { name: "Cancel" }).click()
})

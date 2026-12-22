import { test, expect, p, h, textOf } from "../support/app"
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


import { test, expect, p } from "../support/app"

test("a column added by TSV paste can be resized with older stored widths", async ({ app }) => {
  await app.open([{ type: "table", colSizes: [100, 150], children: [{ type: "tr", children: [
    { type: "td", children: [p("A")] }, { type: "td", children: [p("B")] },
  ] }] }, p("after")])
  const first = app.editor.locator("[data-table-cell-id]").first()
  await first.click()
  await first.evaluate(cell => {
    const data = new DataTransfer()
    data.setData("text/plain", "X\tY\tZ")
    cell.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  })
  const third = app.editor.locator("[data-table-cell-id]").nth(2)
  await expect(third).toContainText("Z")
  const handle = app.editor.locator("[data-table-cell-id]").nth(1).locator(".cursor-col-resize")
  await handle.dispatchEvent("pointerdown", { pointerId: 7, clientX: 100 })
  await handle.dispatchEvent("pointerup", { pointerId: 7, clientX: 140 })
  await app.idle()
  const widths = (await app.saved()).content[0].colSizes as number[]
  expect(widths).toHaveLength(3)
  expect(widths.every(width => Number.isFinite(width) && width > 0)).toBe(true)
})

test("cancel leaves automatic widths alone; releasing commits both column widths together", async ({ app }) => {
  await app.open([{ type: "table", children: [{ type: "tr", children: [
    { type: "td", children: [p("A")] }, { type: "td", children: [p("B")] },
  ] }] }, p("after")])
  const handle = app.editor.locator("td .cursor-col-resize").first()
  const drag = async (end: string) => {
    await handle.dispatchEvent("pointerdown", { pointerId: 7, clientX: 100 })
    await handle.dispatchEvent("pointermove", { pointerId: 7, clientX: 140 })
    await handle.dispatchEvent(end, { pointerId: 7, clientX: 140 })
    await app.idle()
  }
  await drag("pointercancel")
  expect((await app.saved()).content[0].colSizes).toBeUndefined()
  await drag("pointerup")
  const widths = (await app.saved()).content[0].colSizes as number[]
  expect(widths).toHaveLength(2)
  expect(widths[0]).toBeGreaterThan(widths[1])
})

test("the divider stays with the pointer on a zoomed page", async ({ app, page }) => {
  await app.openPages([{ type: "table", colSizes: [100, 200, 100], children: [{ type: "tr", children: [
    { type: "td", children: [p("A")] },
    { type: "td", children: [p("Longer cell with words that should wrap instead of moving the other dividers.")] },
    { type: "td", children: [p("C")] },
  ] }] }, p("after")])
  const sheet = page.locator(".ul-sheet")
  await sheet.evaluate(element => { element.style.transform = "scale(0.6)" })
  const first = app.editor.locator("[data-table-cell-id]").first()
  const divider = first.locator(".cursor-col-resize").first()
  const { x, y, width, height } = (await divider.boundingBox())!
  const start = x + width / 2
  await page.mouse.move(start, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(start + 30, y + height / 2, { steps: 4 })
  await expect.poll(async () => Math.abs((await first.boundingBox())!.x + (await first.boundingBox())!.width - start - 30)).toBeLessThan(2)
  await page.mouse.up()
  await expect.poll(async () => Math.abs((await first.boundingBox())!.x + (await first.boundingBox())!.width - start - 30)).toBeLessThan(2)

  const rowGrip = first.locator(".cursor-row-resize")
  const row = (await first.boundingBox())!
  const rowStart = row.y + row.height
  await page.mouse.move(row.x + row.width / 2, rowStart)
  await expect(rowGrip).toBeVisible()
  await page.mouse.down()
  await page.mouse.move(row.x + row.width / 2, rowStart + 24, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs((await first.boundingBox())!.height - row.height - 24)).toBeLessThan(2)
})

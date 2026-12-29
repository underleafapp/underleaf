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
  const handle = third.locator(".cursor-col-resize").first()
  await handle.dispatchEvent("pointerdown", { pointerId: 7, clientX: 100 })
  await handle.dispatchEvent("pointerup", { pointerId: 7, clientX: 140 })
  await app.idle()
  const widths = (await app.saved()).content[0].colSizes as number[]
  expect(widths).toHaveLength(3)
  expect(widths.every(width => Number.isFinite(width) && width > 0)).toBe(true)
})

test("cancel leaves automatic widths alone; releasing commits both column widths together", async ({ app, page }) => {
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

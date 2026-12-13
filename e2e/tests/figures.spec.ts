import { test, expect } from "../support/app"
import { heartDocument, resetView, zoomTo } from "../support/layout"

test.afterEach(async ({ page }) => resetView(page))

/** Drags a figure's edge handle sideways by `dx` and returns the drawing's size before and after. */
async function dragHandle(page: import("@playwright/test").Page, figure: import("@playwright/test").Locator, side: "left" | "right", dx: number) {
  // The drawing itself, not an icon: the largest picture in the figure.
  const drawing = figure.locator(".ul-diagram-drawing > svg").first()
  await figure.scrollIntoViewIfNeeded()
  const before = (await drawing.boundingBox())!
  const box = (await figure.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const handle = figure.getByRole("slider", { name: `Resize media ${side}` })
  await expect(handle).toBeAttached()
  const grip = (await handle.boundingBox())!
  const x = grip.x + grip.width / 2
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 1; step <= 10; step++) await page.mouse.move(x + (dx * step) / 10, y)
  await page.mouse.up()
  await page.waitForTimeout(300)
  return { before, after: (await drawing.boundingBox())! }
}

for (const [id, zoom] of [["fig-conduction", 100], ["fig-flow", 100], ["fig-flow", 150]] as const) {
  test(`a diagram resizes from its edge handles, larger and back smaller (${id} at ${zoom}%)`, async ({ app, page }) => {
    await app.open(heartDocument())
    await zoomTo(page, zoom)
    const figure = page.locator(`[data-block-id="${id}"]`).first()
    const larger = await dragHandle(page, figure, "right", 100)
    expect(larger.after.width, "wider after dragging the right edge out").toBeGreaterThan(larger.before.width + 40)
    expect(larger.after.height, "and taller, keeping its shape").toBeGreaterThan(larger.before.height + 10)
    // The edge follows the pointer: dragged 100 screen pixels out on one side of a centered figure, it grows by about twice that.
    expect(Math.abs(larger.after.width - larger.before.width - 200)).toBeLessThan(30)
    const saved = (await app.saved()).content.find((node) => node.id === id) as { width?: unknown }
    expect(saved.width, "the new width is saved").toBeTruthy()
    const smaller = await dragHandle(page, figure, "right", -50)
    expect(smaller.after.width, "narrower after dragging it back in").toBeLessThan(smaller.before.width - 40)
  })
}

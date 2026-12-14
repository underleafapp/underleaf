import { test, expect, p } from "../support/app"

/** The side panel docks on the side chosen in Settings (or onboarding); the outline takes the other side. */
for (const side of ["right", "left"] as const) {
  test(`the side panel opens on the ${side} and the outline sits opposite`, async ({ app, page }) => {
    await app.open([{ type: "h1", children: [{ text: "Title" }] }, p("Body")])
    await page.evaluate((chosen) => localStorage.setItem("underleaf-sidebar-side", chosen), side)
    await page.reload()
    await page.locator('[data-slate-editor="true"][aria-label="Document editor"]').waitFor()
    const width = await page.evaluate(() => window.innerWidth)
    const toggle = page.getByRole("button", { name: "Side panel" })
    const before = await toggle.boundingBox()
    await toggle.click()
    const panel = page.getByRole("complementary", { name: "Document panel" })
    await expect(panel).toBeVisible()
    await page.waitForTimeout(450)
    const box = (await panel.boundingBox())!
    if (side === "right") expect(Math.round(box.x + box.width)).toBe(width)
    else expect(Math.round(box.x)).toBe(0)
    // The window's buttons do not move when the panel opens, and the toggle is a plain button either way.
    expect(await toggle.boundingBox()).toEqual(before)
    await page.mouse.move(width / 2, 400)
    await page.waitForTimeout(200)
    expect(await toggle.evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgba(0, 0, 0, 0)")
    const outline = await page.getByRole("complementary", { name: "Document outline" }).boundingBox()
    if (outline) {
      if (side === "right") expect(outline.x).toBeLessThan(width / 2)
      else expect(outline.x).toBeGreaterThan(width / 2)
    }
    // The page sits between the outline and the panel, clear of both.
    const sheet = (await page.locator(".ul-sheet").boundingBox())!
    if (side === "right") expect(sheet.x + sheet.width).toBeLessThanOrEqual(box.x)
    else expect(sheet.x).toBeGreaterThanOrEqual(box.x + box.width)
    await toggle.click()
    await page.waitForTimeout(450)
    await expect(panel).not.toBeInViewport()
  })
}

/** The side panel's edge drags like a split view's divider; the width is clamped and remembered. */
for (const side of ["right", "left"] as const) {
  test(`the side panel resizes from its ${side === "right" ? "left" : "right"} edge and keeps the width`, async ({ app, page }) => {
    await app.open([{ type: "h1", children: [{ text: "Title" }] }, p("Body")])
    await page.evaluate((chosen) => { localStorage.setItem("underleaf-sidebar-side", chosen); localStorage.removeItem("underleaf-sidebar-width") }, side)
    await page.reload()
    await page.locator('[data-slate-editor="true"][aria-label="Document editor"]').waitFor()
    const panel = page.getByRole("complementary", { name: "Document panel" })
    if (!(await panel.isVisible())) await page.getByRole("button", { name: "Side panel" }).click()
    await expect(panel).toBeVisible()
    await page.waitForTimeout(450)
    try {
      expect(Math.round((await panel.boundingBox())!.width)).toBe(380)
      const handle = page.getByRole("separator", { name: "Resize side panel" })
      const drag = async (dx: number) => {
        const h = (await handle.boundingBox())!
        const x = h.x + h.width / 2, y = h.y + h.height / 2
        await page.mouse.move(x, y)
        await page.mouse.down()
        for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y)
        await page.mouse.up()
      }
      const toward = side === "right" ? -1 : 1
      await drag(100 * toward)
      expect(Math.round((await panel.boundingBox())!.width)).toBe(480)
      // The page stays clear of the wider panel.
      const box = (await panel.boundingBox())!
      const sheet = (await page.locator(".ul-sheet").boundingBox())!
      if (side === "right") expect(sheet.x + sheet.width).toBeLessThanOrEqual(box.x + 1)
      else expect(sheet.x).toBeGreaterThanOrEqual(box.x + box.width - 1)
      // Clamped at both ends.
      await drag(600 * toward)
      expect(Math.round((await panel.boundingBox())!.width)).toBe(600)
      await drag(-800 * toward)
      expect(Math.round((await panel.boundingBox())!.width)).toBe(300)
      await drag(120 * toward)
      expect(Math.round((await panel.boundingBox())!.width)).toBe(420)
      // Remembered after a reload.
      await page.reload()
      await page.locator('[data-slate-editor="true"][aria-label="Document editor"]').waitFor()
      if (!(await panel.isVisible())) await page.getByRole("button", { name: "Side panel" }).click()
      await page.waitForTimeout(450)
      expect(Math.round((await panel.boundingBox())!.width)).toBe(420)
      // Double-click puts the standard width back.
      await handle.dblclick()
      await page.waitForTimeout(450)
      expect(Math.round((await panel.boundingBox())!.width)).toBe(380)
    } finally {
      await page.evaluate(() => { localStorage.removeItem("underleaf-sidebar-width"); localStorage.removeItem("underleaf-sidebar-side") })
    }
  })
}

/** An open panel at rest leaves the page alone: nothing redraws by script every frame (Chipi breathes in CSS). */
test("the open side panel at rest does not keep changing the page", async ({ app, page }) => {
  await app.open([{ type: "h1", children: [{ text: "Title" }] }, p("Body")])
  const panel = page.getByRole("complementary", { name: "Document panel" })
  if (!(await panel.isVisible())) await page.getByRole("button", { name: "Side panel" }).click()
  await expect(panel).toBeVisible()
  await page.getByRole("tab", { name: "Agent" }).click()
  await page.waitForTimeout(1500)
  const mutations = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let count = 0
        const observer = new MutationObserver((records) => { count += records.length })
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
        setTimeout(() => { observer.disconnect(); resolve(count) }, 2000)
      }),
  )
  // A blink is a handful of changes; a per-frame loop is over a hundred in two seconds.
  expect(mutations).toBeLessThan(40)
  await page.getByRole("button", { name: "Side panel" }).click()
})

/** History and download stay in the window's right-hand corner whichever side the panel docks on; search goes with the panel's toggle. */
for (const side of ["right", "left"] as const) {
  test(`history and download stay on the right, search sits by the toggle, with the panel on the ${side}`, async ({ app, page }) => {
    await app.open([{ type: "h1", children: [{ text: "Title" }] }, p("Body")])
    await page.evaluate((chosen) => localStorage.setItem("underleaf-sidebar-side", chosen), side)
    await page.reload()
    await page.locator('[data-slate-editor="true"][aria-label="Document editor"]').waitFor()
    try {
      const width = await page.evaluate(() => window.innerWidth)
      const toggle = page.getByRole("button", { name: "Side panel" })
      const names = ["Version history", "Download"]
      const check = async (when: string) => {
        for (const name of names) {
          const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!
          expect(box.x, `${name} on the right ${when}`).toBeGreaterThan(width - 200)
        }
        const t = (await toggle.boundingBox())!
        const search = (await page.getByRole("button", { name: "Command palette", exact: true }).boundingBox())!
        expect(Math.abs(search.x + search.width - t.x), `search beside the toggle ${when}`).toBeLessThan(12)
        if (side === "right") expect(t.x, `the toggle on the right ${when}`).toBeGreaterThan(width - 80)
        else expect(t.x, `the toggle on the left ${when}`).toBeLessThan(200)
      }
      const panel = page.getByRole("complementary", { name: "Document panel" })
      if (await panel.isVisible()) { await toggle.click(); await page.waitForTimeout(450) }
      await check("with the panel closed")
      await toggle.click()
      await expect(panel).toBeVisible()
      await page.waitForTimeout(450)
      await check("with the panel open")
      await toggle.click()
      await page.waitForTimeout(450)
    } finally {
      await page.evaluate(() => localStorage.removeItem("underleaf-sidebar-side"))
    }
  })
}

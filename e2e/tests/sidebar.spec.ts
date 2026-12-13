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
    // The window's buttons do not move when the panel opens.
    expect(await toggle.boundingBox()).toEqual(before)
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

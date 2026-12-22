import { test, expect, p } from "../support/app"
import { resetView, setPanel, zoomTo } from "../support/layout"

/** The side panel docks on the side chosen in Settings (or onboarding); the outline takes the other side. */
for (const side of ["right", "left"] as const) {
  test(`the side panel opens on the ${side} and the outline sits opposite`, async ({ app, page }) => {
    await app.open([{ type: "h1", children: [{ text: "Title" }] }, p("Body")])
    await page.evaluate((chosen) => localStorage.setItem("underleaf-sidebar-side", chosen), side)
    await page.reload()
    await page.locator('[data-slate-editor="true"][aria-label="Document editor"]').waitFor()
    const width = await page.evaluate(() => window.innerWidth)
    const toggle = page.getByRole("button", { name: "Sidebar" })
    await setPanel(page, false)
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
    if (!(await panel.isVisible())) await page.getByRole("button", { name: "Sidebar" }).click()
    await expect(panel).toBeVisible()
    await page.waitForTimeout(450)
    try {
      expect(Math.round((await panel.boundingBox())!.width)).toBe(380)
      const handle = page.getByRole("separator", { name: "Resize sidebar" })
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
      if (!(await panel.isVisible())) await page.getByRole("button", { name: "Sidebar" }).click()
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
  if (!(await panel.isVisible())) await page.getByRole("button", { name: "Sidebar" }).click()
  await expect(panel).toBeVisible()
  await page.getByRole("tab", { name: "Chipi" }).click()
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
  await page.getByRole("button", { name: "Sidebar" }).click()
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
      const toggle = page.getByRole("button", { name: "Sidebar" })
      const names = ["Export"]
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

/** Switching the panel's tabs: the selected pill slides to the tab, and a tab once opened is kept, so coming back is instant. */
test("panel tabs slide their selection and keep what was opened", async ({ app, page }) => {
  await app.open([{ type: "h1", children: [{ text: "Title" }] }, p("Body")])
  const panel = page.getByRole("complementary", { name: "Document panel" })
  if (!(await panel.isVisible())) await page.getByRole("button", { name: "Sidebar" }).click()
  await expect(panel).toBeVisible()
  const indicator = panel.locator("[data-panel-tab-indicator]")
  for (const name of ["Chipi", "Format", "Chipi", "Format"]) {
    const tab = panel.getByRole("tab", { name, exact: true })
    await tab.click()
    await expect(tab).toHaveAttribute("aria-selected", "true")
    // While it moves, the pill is between tabs; it settles on the chosen one.
    await expect.poll(async () => {
      const [a, b] = [(await indicator.boundingBox())!, (await tab.boundingBox())!]
      return Math.abs(a.x - b.x) < 1.5 && Math.abs(a.width - b.width) < 1.5
    }).toBe(true)
  }
  expect(await indicator.evaluate((el) => getComputedStyle(el).transitionProperty)).toContain("left")
  // The Chipi tab was built once and is still there, hidden, while Format shows.
  const panels = panel.locator('[role="tabpanel"]')
  expect(await panels.evaluateAll((all) => all.filter((el) => el.childElementCount > 0).length)).toBeGreaterThanOrEqual(2)
  await expect(panel.getByRole("tabpanel")).toHaveCount(1)
})

/**
 * A zoomed page runs on under the side panel, as in Preview, but the panel's veil blurs and dims it: in dark
 * mode the page under the panel must read as a dark sidebar with a hint of the page, never as a white sheet on top.
 */
test("a page under the side panel is blurred and dimmed, not shown on top", async ({ app, page }) => {
  await app.openPages([{ type: "h1", children: [{ text: "Title" }] }, p("Body ".repeat(80))])
  await page.evaluate(() => { document.documentElement.classList.add("dark", "window-material") })
  try {
    await setPanel(page, false)
    await zoomTo(page, 300)
    await setPanel(page, true)
    await page.waitForTimeout(400)
    const panel = (await page.getByRole("complementary", { name: "Document panel" }).boundingBox())!
    const sheet = (await page.locator(".ul-sheet").first().boundingBox())!
    // The page does go under the panel.
    expect(sheet.x + sheet.width).toBeGreaterThan(panel.x + 60)
    // A light veil, the desk's color at 70% over a saturated blur, so the window's material stays lively.
    const [filter, fill, strip] = await page.getByRole("complementary", { name: "Document panel" }).evaluate((el) => {
      const probe = document.createElement("div")
      probe.className = "bg-desk/70"
      document.body.append(probe)
      const want = getComputedStyle(probe).backgroundColor
      probe.remove()
      return [getComputedStyle(el).backdropFilter, getComputedStyle(el).backgroundColor, want]
    })
    expect(filter).toContain("blur")
    expect(filter).toContain("saturate")
    expect(fill).toBe(strip)
    // The brightest spot of the panel over the page stays dark (its own text and controls hidden for the measure).
    await page.addStyleTag({ content: '[aria-label="Document panel"] > * { visibility: hidden !important }' })
    const shot = await page.screenshot({ clip: { x: panel.x + 8, y: panel.y + panel.height / 2, width: Math.min(sheet.x + sheet.width, panel.x + panel.width) - panel.x - 16, height: 80 } })
    const brightest = await page.evaluate(async (data) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = new OffscreenCanvas(image.width, image.height)
      const context = canvas.getContext("2d")!
      context.drawImage(image, 0, 0)
      const pixels = context.getImageData(0, 0, image.width, image.height).data
      let max = 0
      for (let i = 0; i < pixels.length; i += 4) max = Math.max(max, 0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!)
      return max
    }, shot.toString("base64"))
    expect(brightest).toBeLessThan(130)
  } finally {
    await page.evaluate(() => { document.querySelectorAll("style").forEach((tag) => { if (tag.textContent?.includes("visibility: hidden !important")) tag.remove() }); document.documentElement.classList.remove("window-material"); document.documentElement.classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches) })
    await resetView(page)
  }
})

test("Format shows the clicked block over the document, and the word count sits in the corner", async ({ app, page }) => {
  await app.open([p("One two"), { type: "code_block", children: [{ type: "code_line", children: [{ text: "example" }] }] }, p("Three")])
  await app.editor.getByText("One two").click()
  const panel = page.getByRole("complementary", { name: "Document panel" })
  if (!(await panel.isVisible())) await page.getByRole("button", { name: "Sidebar" }).click()
  await panel.getByRole("tab", { name: "Format" }).click()
  await expect(panel.getByRole("tab")).toHaveText(["Chipi", "Format", "History"])
  await app.editor.getByText("example", { exact: true }).click()
  const code = panel.getByRole("button", { name: "Code", exact: true })
  await expect(code).toBeVisible()
  await expect(panel.getByRole("tab")).toHaveText(["Chipi", "Format", "History"])
  await app.editor.getByText("Three").click()
  await expect(code).toBeHidden()
  await expect(panel.getByRole("tab", { name: "Format" })).toHaveAttribute("aria-selected", "true")
  const count = page.getByRole("button", { name: /Show document statistics/ })
  await expect(count).toHaveText("3 words")
  await app.editor.getByText("One two").dblclick({ position: { x: 6, y: 8 } })
  await expect(count).toHaveText("1 of 3 words")
  await count.click()
  await expect(page.getByText("Reading time", { exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
})

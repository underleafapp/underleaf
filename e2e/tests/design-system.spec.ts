import { test, expect, h, p } from "../support/app"

test("the inspector, Agent, and Find share usable controls", async ({ app, page }, testInfo) => {
  await app.open({ title: "Field notes", content: [h(1, "The shape of a river"), p("A bend begins where the current meets softer ground."), h(2, "Observations"), p("On the outside bank, the current is fastest.")] }, "field-notes.underleaf", "continuous")
  const dock = page.getByRole("toolbar", { name: "Editing toolbar" })
  await expect(dock).toBeVisible()
  const bottomGap = () => dock.evaluate(el => window.innerHeight - el.getBoundingClientRect().bottom)
  expect(await bottomGap()).toBeCloseTo(16, 0)
  const panel = page.getByRole("complementary", { name: "Document panel" })
  if (!(await panel.isVisible())) await page.getByRole("button", { name: "Sidebar" }).click()
  await page.getByRole("tab", { name: "Document", exact: true }).click()
  const bar = await panel.locator(":scope > [data-app-drag]").boundingBox()
  const tabs = await panel.getByRole("tablist").boundingBox()
  expect(tabs!.y - (bar!.y + bar!.height)).toBeCloseTo(12, 0)
  const size = panel.getByRole("button", { name: "Increase font size" })
  await expect(size).toBeVisible()
  await expect(page.getByRole("complementary", { name: "Document outline" })).toBeVisible()
  await expect(page.locator("[data-outline-veil]")).toHaveCount(0)
  await page.mouse.move(400, 200)
  await expect.poll(() => page.locator(".ul-sheet").evaluate(sheet => {
    const canvas = sheet.closest("main")!.parentElement!
    return canvas.scrollWidth - canvas.clientWidth
  })).toBe(0)
  await page.screenshot({ path: testInfo.outputPath("inspector.png"), animations: "disabled", scale: "css" })
  expect(await bottomGap()).toBeCloseTo(16, 0)
  await size.click()
  const spacing = panel.getByRole("radiogroup", { name: "Line spacing" })
  await spacing.getByRole("radio", { name: "Normal" }).click()
  await page.keyboard.press("ArrowRight")
  await expect(spacing.getByRole("radio", { name: "Relaxed" })).toHaveAttribute("aria-checked", "true")
  await page.getByRole("tab", { name: "Agent", exact: true }).click()
  await expect(panel.getByRole("textbox", { name: /^Message / })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath("agent.png"), animations: "disabled", scale: "css" })
  await app.editor.click()
  await page.keyboard.press("ControlOrMeta+f")
  await page.getByRole("textbox", { name: "Find", exact: true }).fill("current")
  await expect(page.getByRole("button", { name: "Next match" })).toBeEnabled()
  const find = await page.getByRole("search").boundingBox()
  const sidebar = await panel.boundingBox()
  expect(find!.x + find!.width).toBeLessThanOrEqual(sidebar!.x)
  await page.getByRole("button", { name: "Close find" }).click()
  await expect(app.editor).toBeFocused()
  await page.getByRole("button", { name: "Sidebar" }).click()
})

test("continuous view and the title bar follow the workspace together", async ({ app, page }, testInfo) => {
  await app.open([p("Field notes")], "theme.underleaf", "continuous")
  const canvas = page.locator("[data-continuous-backdrop]")
  const header = page.locator("header").filter({ has: page.getByRole("button", { name: /Document name/ }) })
  const initial = await page.evaluate(() => document.documentElement.classList.contains("dark"))
  const colors = new Set<string>()
  try {
    for (const dark of [false, true]) {
      await page.evaluate(value => document.documentElement.classList.toggle("dark", value), dark)
      await expect.poll(async () => canvas.evaluate(el => {
        const ctx = new OffscreenCanvas(1, 1).getContext("2d")!
        function brightness(node: Element) {
          ctx.fillStyle = getComputedStyle(node).backgroundColor
          ctx.fillRect(0, 0, 1, 1)
          return ctx.getImageData(0, 0, 1, 1).data[0]!
        }
        const writing = brightness(el)
        const title = brightness(document.querySelector("header[data-app-drag]")!)
        return writing < 128 ? "dark" : writing > title ? "light" : "inverted"
      })).toBe(dark ? "dark" : "light")
      colors.add(await header.evaluate(el => getComputedStyle(el).backgroundColor))
      await page.screenshot({ path: testInfo.outputPath(dark ? "dark.png" : "light.png"), animations: "disabled", scale: "css" })
    }
    expect(colors.size).toBe(2)
  } finally {
    await page.evaluate(value => document.documentElement.classList.toggle("dark", value), initial)
  }
})

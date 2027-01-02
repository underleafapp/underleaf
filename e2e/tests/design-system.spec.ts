import { test, expect, h, p } from "../support/app"

test("the dock clears zoom and Ask Chipi supports keyboard dismissal", async ({ app, electron, page }) => {
  await app.open([p("Short document")], "compact.underleaf", "continuous")
  const dock = page.getByRole("toolbar", { name: "Editing toolbar" })
  const desktop = await electron.app.browserWindow(page)
  const original = await desktop.evaluate(win => ({ bounds: win.getBounds(), minimum: win.getMinimumSize() }))
  try {
    const panel = page.getByRole("complementary", { name: "Document panel" })
    if (await panel.isVisible()) await page.getByRole("button", { name: "Sidebar" }).click()
    await desktop.evaluate(win => win.setMinimumSize(300, 400))
    for (const width of [320, 420, 600, 960]) {
      await desktop.evaluate((win, width) => win.setContentSize(width, 660), width)
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
      const zoom = page.getByRole("group", { name: "Zoom", exact: true })
      await expect(zoom).toHaveCount(width < 420 ? 0 : 1)
      await expect.poll(async () => {
        const bar = await dock.boundingBox()
        const buttons = width < 420 ? null : await zoom.boundingBox()
        return !!bar && bar.x >= 11 && bar.x + bar.width <= (buttons?.x ?? width)
      }).toBe(true)
      expect(await dock.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    await dock.getByRole("button", { name: "Ask Chipi" }).click()
    const prompt = page.getByRole("form", { name: "Ask Chipi" })
    await expect(prompt.getByRole("textbox")).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(prompt).toHaveCount(0)
  } finally {
    await desktop.evaluate((win, { bounds, minimum }) => {
      win.setMinimumSize(minimum[0], minimum[1])
      win.setBounds(bounds)
    }, original)
  }
})

test("primary actions and menu highlights meet AA across themes and system accents", async ({ app, page }) => {
  await app.open([p("Contrast")], "contrast.underleaf", "continuous")
  const failures = await page.evaluate(() => {
    const root = document.documentElement
    const saved = [root.className, root.dataset.accent, root.style.getPropertyValue("--os-accent")] as const
    const fixture = document.createElement("div")
    fixture.innerHTML = `<button class="bg-brand-solid text-brand-ink">Action</button>
      <div class="native-menu"><div class="native-menu-row" data-highlighted>Item</div></div>`
    document.body.append(fixture)
    const button = fixture.querySelector("button")!
    const row = fixture.querySelector<HTMLElement>(".native-menu-row")!
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
    const luminance = (color: string) => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      const pixel = ctx.getImageData(0, 0, 1, 1).data
      if (pixel[3] !== 255) throw new Error(`Expected opaque color, got ${color}`)
      return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
        const channel = pixel[i] / 255
        return sum + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
      }, 0)
    }
    const failures: string[] = []
    try {
      root.classList.remove("os-win")
      for (const dark of [true, false]) {
        root.classList.toggle("dark", dark)
        const system = Array.from({ length: 36 }, (_, i) => `hsl(${i * 10} 100% 50%)`)
        for (const accent of ["orange", "red", "pink", "purple", "blue", "teal", "green", "graphite", "#fff", "#000", "#ff0", "#0ff", ...system]) {
          root.dataset.accent = /^[#]|^hsl/.test(accent) ? "system" : accent
          root.style.setProperty("--os-accent", accent)
          for (const state of ["solid", "hover", "pressed", "menu"]) {
            button.style.backgroundColor = state === "solid" ? "" : `var(--brand-${state})`
            const style = getComputedStyle(state === "menu" ? row : button)
            const a = luminance(style.color), b = luminance(style.backgroundColor)
            const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
            if (ratio < 4.5) failures.push(`${dark}/${accent}/${state}: ${ratio}`)
          }
        }
      }
    } finally {
      fixture.remove()
      root.className = saved[0]
      if (saved[1] === undefined) delete root.dataset.accent
      else root.dataset.accent = saved[1]
      root.style.setProperty("--os-accent", saved[2])
    }
    return failures
  })
  expect(failures).toEqual([])
})

test("the inspector, Agent, and Find share usable controls", async ({ app, page }, testInfo) => {
  await app.open({ title: "Field notes", content: [h(1, "The shape of a river"), p("A bend begins where the current meets softer ground."), h(2, "Observations"), p("On the outside bank, the current is fastest.")] }, "field-notes.underleaf", "continuous")
  const dock = page.getByRole("toolbar", { name: "Editing toolbar" })
  await expect(dock).toBeVisible()
  const bottomGap = () => dock.evaluate(el => window.innerHeight - el.getBoundingClientRect().bottom)
  expect(await bottomGap()).toBeCloseTo(16, 0)
  const panel = page.getByRole("complementary", { name: "Document panel" })
  if (!(await panel.isVisible())) await page.getByRole("button", { name: "Sidebar" }).click()
  await page.getByRole("tab", { name: "Format", exact: true }).click()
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
  await page.getByRole("tab", { name: "Chipi", exact: true }).click()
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
  const header = page.locator("header").filter({ has: page.getByRole("button", { name: /Document name/ }) })
  const fade = page.locator(".editor-title-fade")
  await expect(header).toHaveCSS("border-bottom-width", "0px")
  await expect(header).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  // The title bar layers a soft edge blur under a stronger masked tint so scrolled content fades smoothly.
  const layers = await fade.evaluate(el => [getComputedStyle(el, "::before"), getComputedStyle(el, "::after")]
    .map(style => ({ filter: style.backdropFilter, mask: style.maskImage })))
  expect(layers[0]!.filter).toBe("blur(4px)")
  expect(layers[0]!.mask).toContain("linear-gradient")
  expect(layers[1]!.filter).toBe("blur(14px)")
  expect(layers[1]!.mask).toContain("linear-gradient")
  const initial = await page.evaluate(() => document.documentElement.classList.contains("dark"))
  try {
    for (const dark of [false, true]) {
      await page.evaluate(value => document.documentElement.classList.toggle("dark", value), dark)
      const box = (await header.boundingBox())!
      const shot = await page.screenshot({ path: testInfo.outputPath(dark ? "dark.png" : "light.png"), animations: "disabled", scale: "css" })
      const [title, writing] = await page.evaluate(async ({ png, x, top, bottom }) => {
        const image = new Image()
        image.src = `data:image/png;base64,${png}`
        await image.decode()
        const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d")!
        ctx.drawImage(image, 0, 0)
        return [top, bottom].map(y => ctx.getImageData(x, y, 1, 1).data[0]!)
      }, { png: shot.toString("base64"), x: Math.round(box.x + box.width / 3), top: Math.round(box.y + 12), bottom: Math.round(box.y + box.height + 22) })
      expect(writing < 128).toBe(dark)
      expect(Math.abs(title - writing)).toBeLessThanOrEqual(1)
    }
  } finally {
    await page.evaluate(value => document.documentElement.classList.toggle("dark", value), initial)
  }
})

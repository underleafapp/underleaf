import { readFileSync } from "node:fs"
import path from "node:path"
import { test, expect, p } from "../support/app"

/** The Open screen, as someone who has been through the welcome sees it. */
async function openScreen(page: import("@playwright/test").Page): Promise<void> {
  await page.evaluate(() => localStorage.setItem("underleaf-welcome", JSON.stringify({ state: { done: true }, version: 0 })))
  await page.goto("underleaf://localhost/")
}

const settings = (section: string) => `underleaf://localhost/settings?section=${section}`

test("the accent chosen in Settings colors the app and the slash menu's highlight", async ({ app, page }) => {
  await page.goto(settings("general"))
  const accents = page.getByRole("radiogroup", { name: "Accent color" })
  await expect(accents.getByRole("radio")).toHaveCount(9)
  // The app follows the system's accent until the person picks one.
  await expect(accents.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true")
  expect(await page.evaluate(() => document.documentElement.dataset.accent)).toBe("system")
  await accents.getByRole("radio", { name: "Blue" }).click()
  await expect(accents.getByRole("radio", { name: "Blue" })).toHaveAttribute("aria-checked", "true")
  expect(await page.evaluate(() => document.documentElement.dataset.accent)).toBe("blue")

  // The editor (another page, as another window would be) starts in the chosen accent, and its menus use it.
  await app.open([p("")])
  expect(await page.evaluate(() => document.documentElement.dataset.accent)).toBe("blue")
  await app.clickEndOf((await app.saved()).content[0].id)
  await page.keyboard.type("/")
  const row = page.locator(".native-menu [data-highlighted]").first()
  await expect(row).toBeVisible()
  const [highlight, expected] = await row.evaluate((element) => {
    const probe = document.createElement("div")
    probe.style.backgroundColor = "color-mix(in oklch, var(--brand) 86%, black)"
    document.body.append(probe)
    const want = getComputedStyle(probe).backgroundColor
    probe.remove()
    return [getComputedStyle(element).backgroundColor, want]
  })
  expect(highlight).toBe(expected)
  await page.keyboard.press("Escape")
  await page.evaluate(() => localStorage.removeItem("underleaf-accent"))
})

test("the dark app icon is kept and shown on the Open screen", async ({ electron, page }) => {
  await page.goto(settings("general"))
  const icons = page.getByRole("radiogroup", { name: "App icon" })
  await expect(icons.getByRole("radio", { name: "Light" })).toHaveAttribute("aria-checked", "true")
  await icons.getByRole("radio", { name: "Dark" }).click()
  await expect(icons.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true")
  const userData = await electron.app.evaluate(({ app }) => app.getPath("userData"))
  await expect.poll(() => { try { return JSON.parse(readFileSync(path.join(userData, "app-prefs.json"), "utf8")).icon } catch { return null } }).toBe("dark")
  await openScreen(page)
  await expect(page.locator('img[src="/underleaf-app-icon-dark-512.png"]')).toBeVisible()
  // Both icons ship beside the main process.
  const found = await electron.app.evaluate(({ nativeImage, app }) => ["icon.png", "icon-dark.png"].map((name) => !nativeImage.createFromPath(`${app.getAppPath()}/build/${name}`).isEmpty()))
  expect(found).toEqual([true, true])
  await page.goto(settings("general"))
  await page.getByRole("radiogroup", { name: "App icon" }).getByRole("radio", { name: "Light" }).click()
})

test("checking for updates answers in Settings, with no alert", async ({ electron, page }) => {
  await electron.app.evaluate(({ dialog }) => {
    const shown: string[] = []
    ;(globalThis as { __alerts?: string[] }).__alerts = shown
    dialog.showMessageBox = (async (...args: unknown[]) => { shown.push(JSON.stringify(args.at(-1))); return { response: 0, checkboxChecked: false } }) as typeof dialog.showMessageBox
  })
  await page.goto(settings("about"))
  await page.getByRole("button", { name: "Check for Updates" }).click()
  await expect(page.getByText("Updates are only for the installed app.")).toBeVisible()
  expect(await electron.app.evaluate(() => (globalThis as { __alerts?: string[] }).__alerts ?? [])).toEqual([])
  // No Update button while nothing is waiting.
  await openScreen(page)
  await expect(page.getByRole("button", { name: "Restart to Update" })).toHaveCount(0)
})

test("AI agents lists each assistant once, with its models folded under it", async ({ page }) => {
  await page.goto(settings("agents"))
  const list = page.getByRole("list", { name: "AI assistants" })
  for (const name of ["Claude", "Codex", "Antigravity", "OpenCode"]) await expect(list.getByRole("listitem", { name })).toHaveCount(1)
  const claude = list.getByRole("listitem", { name: "Claude" })
  await expect(claude.getByRole("switch", { name: "Use Claude" })).toBeVisible()
  // The stand-in claude is installed: no Install button.
  await expect(claude.getByText(/^Installed/)).toBeVisible()
  await expect(claude.getByRole("button", { name: /Install|Sign In/ })).toHaveCount(0)
  const models = claude.getByRole("button", { name: /Models/ })
  await expect(models).toHaveAttribute("aria-expanded", "false")
  await expect(claude.getByRole("list", { name: "Claude models" })).toHaveCount(0)
  await models.click()
  const shown = claude.getByRole("list", { name: "Claude models" })
  await expect(shown).toBeVisible()
  const first = shown.getByRole("switch").first()
  await first.click()
  await expect(models).toContainText(/of \d+ in the picker/)
  await first.click()
  await expect(models).toContainText(/All \d+ in the picker/)
  // Turning an assistant off folds its models away.
  await claude.getByRole("switch", { name: "Use Claude" }).click()
  await expect(claude.getByRole("button", { name: /Models/ })).toHaveCount(0)
  await claude.getByRole("switch", { name: "Use Claude" }).click()
})

test("a card's paper lifts on hover without showing its edge", async ({ page }) => {
  await openScreen(page)
  await page.getByRole("button", { name: "Templates" }).click()
  const card = page.locator("li.group").filter({ has: page.locator("button[aria-pressed]") }).first()
  await expect(card).toBeVisible()
  const frame = card.locator("button > span").first()
  const paper = frame.locator("> span").first()
  await card.hover()
  await page.waitForTimeout(350)
  const [f, s] = [(await frame.boundingBox())!, (await paper.boundingBox())!]
  expect(s.y).toBeLessThan(f.y + 20)
  expect(s.y + s.height).toBeGreaterThan(f.y + f.height)
})

test("the Settings window is tall enough to show all of General without scrolling", async ({ electron, page }, testInfo) => {
  await page.evaluate(() => (window as unknown as { __UNDERLEAF_APP__: { openSettings: (section: string) => Promise<void> } }).__UNDERLEAF_APP__.openSettings("general"))
  const window = await electron.app.waitForEvent("window", { predicate: (candidate) => candidate.url().includes("/settings") })
  await expect(window.getByRole("radiogroup", { name: "Accent color" })).toBeVisible()
  const overflow = await window.evaluate(() => {
    const scrollers = [...document.querySelectorAll("*")].filter((element) => {
      const style = getComputedStyle(element)
      return /(auto|scroll)/.test(style.overflowY) && element.clientHeight > 100
    })
    return scrollers.map((element) => element.scrollHeight - element.clientHeight)
  })
  expect(Math.max(0, ...overflow)).toBeLessThanOrEqual(1)
  await window.screenshot({ path: testInfo.outputPath("settings.png"), scale: "css", animations: "disabled" })
  const tabs = window.getByRole("tablist", { name: "Settings sections" })
  for (const label of ["Documents", "Account", "AI", "Help", "About", "General"]) {
    await tabs.getByRole("tab", { name: label, exact: true }).click()
    await expect(window.getByRole("tabpanel", { name: label, exact: true })).toBeVisible()
    if (label === "AI") {
      await window.getByRole("button", { name: /Underleaf in other apps/ }).click()
      await expect(window.getByRole("button", { name: "Copy prompt" })).toBeInViewport()
      await expect(window.getByRole("button", { name: "Copy Argument 2" })).toBeInViewport()
      await window.screenshot({ path: testInfo.outputPath("mcp.png"), scale: "css", animations: "disabled" })
    }
  }
  await window.close()
})

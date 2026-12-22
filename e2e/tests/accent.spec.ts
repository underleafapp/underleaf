import type { Page } from "@playwright/test"
import { test, expect, p, h } from "../support/app"

/**
 * Every colored thing the app draws (not the document's own page, which has its own accent) follows the accent chosen
 * in Settings: with green picked, no orange may be left anywhere in the app's chrome.
 */

interface Leftover { where: string; property: string; value: string }

/** Elements outside the printed page whose color, fill, edge, ring or shadow reads as orange. */
async function orangeLeftovers(page: Page, label: string): Promise<Leftover[]> {
  return page.evaluate((label) => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const context = canvas.getContext("2d", { willReadFrequently: true })!
    const cache = new Map<string, boolean>()
    // Orange and amber: hue 15° to 60°, clearly saturated, not nearly transparent.
    const isOrange = (color: string): boolean => {
      const known = cache.get(color)
      if (known !== undefined) return known
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = "#000"
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
      const max = Math.max(r, g, b), min = Math.min(r, g, b)
      let orange = false
      if (a > 60 && max - min > 60 && max > 120) {
        const d = max - min
        let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
        hue = (hue * 60 + 360) % 360
        orange = hue >= 15 && hue <= 50
      }
      cache.set(color, orange)
      return orange
    }
    const colorsIn = (value: string): string[] => value.match(/(?:rgba?|oklch|oklab|lab|lch|color|hsla?)\([^()]*(?:\([^()]*\)[^()]*)*\)|#[0-9a-f]{3,8}\b/gi) ?? []
    const describe = (element: Element): string => {
      const parts: string[] = []
      for (let node: Element | null = element; node && parts.length < 4; node = node.parentElement) {
        const name = node.getAttribute("aria-label") ?? node.getAttribute("data-slot") ?? node.getAttribute("data-tour")
        const classes = typeof node.className === "string" ? node.className.split(/\s+/).slice(0, 4).join(".") : ""
        parts.push(`${node.tagName.toLowerCase()}${name ? `[${name}]` : ""}${classes ? `.${classes}` : ""}`)
      }
      return parts.join(" < ")
    }
    const found: { where: string; property: string; value: string }[] = []
    const properties = ["color", "background-color", "background-image", "border-top-color", "border-bottom-color", "border-left-color", "border-right-color", "outline-color", "box-shadow", "fill", "stroke", "caret-color", "text-decoration-color"] as const
    for (const element of document.querySelectorAll("body *")) {
      // The accent swatches (Settings and the document's own accent) show every color on purpose.
      if (element.closest('[aria-label="Accent color"]')) continue
      // Under the letter and the marker is the color they last gave text, which is yellow for the marker.
      if (element.closest('[aria-label="Text color"], [aria-label="Highlight color"]') && element.matches('[class*="--swatch"]')) continue
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) continue
      const style = getComputedStyle(element)
      if (style.visibility === "hidden" || style.display === "none") continue
      for (const property of properties) {
        const value = style.getPropertyValue(property)
        if (!value || value === "none") continue
        if (property.startsWith("border") && style.getPropertyValue(property.replace("color", "width")) === "0px") continue
        if (property === "outline-color" && style.outlineStyle === "none") continue
        if (property === "caret-color" && !(element as HTMLElement).isContentEditable && !["INPUT", "TEXTAREA"].includes(element.tagName)) continue
        if (colorsIn(value).some(isOrange)) found.push({ where: `${label}: ${describe(element)}`, property, value })
      }
      // What hover, focus, selection and the caret will use, even where nothing shows it right now.
      for (const property of ["--brand", "--ring", "--fill-selected", "--menu-highlight"]) {
        const value = style.getPropertyValue(property).trim()
        if (value && colorsIn(value).some(isOrange)) found.push({ where: `${label}: ${describe(element)}`, property, value })
      }
      if ((element as HTMLElement).isContentEditable) {
        const selection = getComputedStyle(element, "::selection")
        for (const property of ["background-color", "color"] as const) {
          const value = selection.getPropertyValue(property)
          if (colorsIn(value).some(isOrange)) found.push({ where: `${label}: ${describe(element)}`, property: `::selection ${property}`, value })
        }
      }
    }
    return found
  }, label)
}

test("with an accent picked in Settings, nothing in the app stays orange", async ({ app, page }) => {
  test.setTimeout(120_000)
  await page.evaluate(() => {
    localStorage.setItem("underleaf-accent", "green")
    localStorage.setItem("underleaf-welcome", JSON.stringify({ state: { done: true }, version: 0 }))
  })
  const leftovers: Leftover[] = []
  const scan = async (label: string) => leftovers.push(...(await orangeLeftovers(page, label)))

  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => localStorage.setItem("theme", theme), theme)
    await page.goto("underleaf://localhost/")
    await expect(page.getByRole("button", { name: /new document/i }).first()).toBeVisible()
    await scan(`${theme} open screen`)
    for (const section of ["general", "documents", "agents", "help", "about"]) {
      await page.goto(`underleaf://localhost/settings?section=${section}`)
      await page.waitForTimeout(300)
      await scan(`${theme} settings ${section}`)
    }

    await app.open([h(1, "Accent"), p("Some text to select."), p("More.")])
    await app.clickEndOf((await app.saved()).content[1].id)
    await page.keyboard.press("Shift+Home")
    await scan(`${theme} editor with a selection`)
    await page.keyboard.press("End")
    await page.keyboard.press("Enter")
    await page.keyboard.type("/")
    await expect(page.locator(".native-menu").first()).toBeVisible()
    await scan(`${theme} slash menu`)
    await page.keyboard.press("Escape")

    await page.getByRole("button", { name: "Sidebar" }).click()
    for (const tab of ["Chipi", "Format", "History"]) {
      const button = page.getByRole("tab", { name: tab })
      if ((await button.count()) === 0) continue
      await button.click()
      await page.waitForTimeout(350)
      await scan(`${theme} panel ${tab}`)
    }
    await page.keyboard.press("ControlOrMeta+k")
    await page.waitForTimeout(300)
    await scan(`${theme} command palette`)
    await page.keyboard.press("Escape")
  }
  await page.evaluate(() => { localStorage.removeItem("underleaf-accent"); localStorage.removeItem("theme") })

  const seen = new Set<string>()
  const unique = leftovers.filter((item) => { const key = `${item.where.replace(/^\w+ [^:]+: /, "")} ${item.property}`; if (seen.has(key)) return false; seen.add(key); return true })
  expect(unique, unique.slice(0, 30).map((item) => `${item.where} ${item.property}: ${item.value}`).join("\n")).toEqual([])
})

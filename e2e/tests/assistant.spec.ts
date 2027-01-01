import { readFileSync, writeFileSync } from "node:fs"
import { test, expect, p, h, textOf } from "../support/app"
import { look } from "../support/look"
import { setPanel } from "../support/layout"
import type { Page } from "@playwright/test"

const STUDY = "The quick study shows that a longer look at the same data changes what we think happened."
const bar = (page: Page) => page.getByRole("toolbar", { name: "Review changes" })
// macOS Home/End scroll the document. Cmd+Left/Right move to the line boundaries.
const lineStart = process.platform === "darwin" ? "Meta+ArrowLeft" : "Home"
const lineEnd = process.platform === "darwin" ? "Meta+ArrowRight" : "End"

test("a quick edit from the selection is marked on the page, and can be undone or kept", async ({ app, page }) => {
  await app.open([h(1, "Results"), p(STUDY), p("After")])
  const line = app.editor.getByText(STUDY)
  await line.click({ position: { x: 60, y: 8 } })
  await page.keyboard.press(lineStart)
  await page.keyboard.press(`Shift+${lineEnd}`)
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toMatch(/^The quick study/)
  await page.getByRole("button", { name: "Bold" }).waitFor()
  await page.getByRole("button", { name: "Ask Chipi" }).last().click()
  const box = page.getByRole("form", { name: "Ask Chipi" })
  await expect(box.getByRole("textbox")).toBeFocused()
  await look(page, "07-box")
  await box.getByRole("button", { name: "More" }).click()
  await look(page, "07-box-more")
  await box.getByRole("button", { name: "Improve" }).click()
  await expect(bar(page)).toContainText("1 change", { timeout: 15_000 })
  await expect(page.locator(".ul-added").first()).toBeVisible()
  await look(page, "08-one-change")
  await bar(page).getByRole("button", { name: "Undo", exact: true }).click()
  await expect(bar(page)).toHaveCount(0)
  await expect.poll(async () => textOf((await app.saved()).content[1]!)).toBe(STUDY)
  // The request is in the conversation like any other.
  await setPanel(page, true)
  const panel = page.getByRole("complementary", { name: "Document panel" })
  await panel.getByRole("tab", { name: "Chipi" }).click()
  await expect(panel.getByText("Improve", { exact: true })).toBeVisible()
  await expect(panel.getByText("Undone", { exact: true })).toBeVisible()
  const conversation = panel.getByLabel("Conversation")
  await conversation.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(panel.locator('[data-slot="message-scroller"]')).not.toHaveAttribute("data-more-below")
  await expect(conversation).toHaveCSS("mask-image", "none")
})

test("an agent's edits are reviewed in one bar, in place of the toolbar", async ({ app, page }) => {
  await app.open([h(1, "Results"), p(STUDY), p("Second line with a word to change."), p("Third line stays the same, mostly.")])
  await page.getByRole("button", { name: "Ask Chipi" }).last().click()
  const box = page.getByRole("form", { name: "Ask Chipi" })
  await look(page, "07-dock-box")
  await box.getByRole("textbox").fill('replace "a longer look at the same data changes what we think happened" with "looking longer changes the result" and replace "a word" with "two words" and replace ", mostly" with ""')
  await box.getByRole("textbox").press("Enter")
  await expect(bar(page)).toContainText("Change 1 of 3", { timeout: 20_000 })
  await expect(page.getByRole("toolbar", { name: "Editing toolbar" })).toHaveCount(0)
  await expect(app.editor.locator("[data-removed-before]").first()).toHaveAttribute("data-removed-before", "a longer look at the same data changes what we think happened")
  await look(page, "08-review")
  await bar(page).getByRole("button", { name: "Next change" }).click()
  await bar(page).getByRole("button", { name: "Undo", exact: true }).click()
  await expect(bar(page)).toContainText("of 2")
  await bar(page).getByRole("button", { name: "Review later" }).click()
  await page.getByRole("button", { name: "Review 2 Changes" }).click()
  await bar(page).getByRole("button", { name: "Keep All" }).click()
  await expect(bar(page)).toHaveCount(0)
  await expect(page.locator(".ul-added, [data-removed-before], [data-removed-after]")).toHaveCount(0)
  await expect.poll(async () => (await app.saved()).content.map(textOf)).toEqual([
    "Results", "The quick study shows that looking longer changes the result.", "Second line with a word to change.", "Third line stays the same.",
  ])
})

test("a comment is written beside the words, and stays there", async ({ app, page }) => {
  await app.open([p("Before"), p("The atria are thin walled receiving chambers."), p("After")])
  await app.editor.getByText("The atria").dblclick({ position: { x: 40, y: 8 } })
  await page.getByRole("button", { name: "More options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Comment" }).click()
  const box = page.getByRole("group", { name: "New comment" })
  const text = box.getByRole("textbox", { name: "Comment" })
  await expect(text).toBeFocused()
  await page.waitForTimeout(150)
  await expect(text).toBeFocused()
  await page.keyboard.type("Is this right? Check the source.")
  await look(page, "09-writing")
  const words = (await app.editor.getByText("The atria").boundingBox())!
  expect(Math.abs((await box.boundingBox())!.y - words.y)).toBeLessThan(40)
  await box.getByRole("button", { name: "Comment", exact: true }).click()
  const card = page.getByRole("button", { name: /^Comment by You: Is this right/ })
  await expect(card).toBeVisible()
  await expect(box).toHaveCount(0)
  await look(page, "09-card")
  await page.getByRole("button", { name: "Comments (1 open)" }).click()
  const list = page.getByRole("dialog").filter({ hasText: "Comments" })
  await expect(list.getByText("Check the source")).toBeVisible()
  await look(page, "09-list")
  await list.getByRole("button", { name: "Resolve", exact: true }).click()
  await expect(card).toHaveCount(0)
})

test("the comment shortcut opens the box, and Escape puts it away", async ({ app, page }) => {
  await app.open([p("Passage")])
  await app.editor.getByText("Passage").dblclick()
  await page.keyboard.press("ControlOrMeta+Alt+m")
  const box = page.getByRole("group", { name: "New comment" })
  await expect(box.getByRole("textbox")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(box).toHaveCount(0)
})

test("the comment shortcut takes words selected a moment before", async ({ app, page }) => {
  await app.open([p("Passage")])
  await app.editor.getByText("Passage").click()
  // The selection and the key in one task, before the editor has heard of the selection.
  await app.editor.getByText("Passage").evaluate((element) => {
    window.getSelection()!.selectAllChildren(element)
    const init = { key: "m", code: "KeyM", ctrlKey: true, altKey: true, bubbles: true, cancelable: true }
    element.dispatchEvent(new KeyboardEvent("keydown", init))
  })
  await expect(page.getByRole("group", { name: "New comment" }).getByRole("textbox")).toBeFocused()
})

test("a saved version opens on the page with its changes marked", async ({ app, page }) => {
  await app.open([h(1, "Results"), p("The quick study shows that a longer look changes what we think."), p("Last line.")])
  await app.editor.getByText("Last line.").click()
  await page.keyboard.press(lineEnd)
  await page.keyboard.press("Enter")
  await page.keyboard.type("A new line about results.")
  await app.saved()
  await setPanel(page, true)
  const panel = page.getByRole("complementary", { name: "Document panel" })
  await panel.getByRole("tab", { name: "History" }).click()
  await expect(panel.getByRole("button", { name: /^Now/ })).toHaveAttribute("aria-pressed", "true")
  const versions = panel.getByRole("navigation", { name: "Saved versions" }).getByRole("button")
  await versions.last().click()
  const top = page.getByRole("toolbar", { name: "Saved version" })
  await expect(top).toContainText("1 change")
  await expect.poll(() => page.locator("[data-editor-view=version] [data-block-id]").last().evaluate((el) => getComputedStyle(el, "::after").content)).toContain("A new line about results.")
  await page.waitForTimeout(400)
  await look(page, "10-version")
  await page.keyboard.press("Escape")
  await expect(top).toHaveCount(0)
  await versions.last().click()
  await top.getByRole("button", { name: "Restore" }).click()
  await expect(top).toHaveCount(0)
  await expect.poll(async () => (await app.saved()).content.map(textOf)).toEqual(["Results", "The quick study shows that a longer look changes what we think.", "Last line."])
})

test("a saved version keeps its own look over the document's", async ({ app, page }) => {
  await app.open([h(1, "Results"), p("One line.")])
  const size = (view: string) => page.locator(`[data-editor-view=${view}]`).getByText("One line.").evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  const before = await size("live")
  await setPanel(page, true)
  const panel = page.getByRole("complementary", { name: "Document panel" })
  await panel.getByRole("tab", { name: "Format" }).click()
  const larger = panel.getByRole("button", { name: "Increase font size" })
  await larger.click()
  await expect.poll(() => size("live")).toBeGreaterThan(before + 1)
  await app.saved()
  await panel.getByRole("tab", { name: "History" }).click()
  await panel.getByRole("navigation", { name: "Saved versions" }).getByRole("button").last().click()
  await expect(page.getByRole("toolbar", { name: "Saved version" })).toContainText("different settings")
  expect(await size("version")).toBeCloseTo(before, 1)
  expect(await size("live")).toBeGreaterThan(before + 1)
})

test("closing a window stops the agent writing to its document", async ({ app, page, electron }) => {
  await app.open([p("Home.")], "home.underleaf")
  const file = app.path.replace("home.underleaf", "closed.underleaf")
  writeFileSync(file, readFileSync(app.path, "utf8"))
  const blocks = () => (JSON.parse(readFileSync(file, "utf8")) as { content: unknown[] }).content.length
  const opening = electron.app.waitForEvent("window")
  await page.evaluate((url) => (window as unknown as { __UNDERLEAF_APP__: { openEditor(url: string): Promise<void> } }).__UNDERLEAF_APP__.openEditor(url), `underleaf://localhost/live/${encodeURIComponent(`file:${file}`)}`)
  const other = await opening
  await other.getByRole("button", { name: "Ask Chipi" }).last().click()
  const box = other.getByRole("form", { name: "Ask Chipi" }).getByRole("textbox")
  await box.fill("write the guide")
  await box.press("Enter")
  // The first of the three parts is in the file: the run is under way.
  await expect.poll(blocks, { timeout: 30_000 }).toBeGreaterThan(1)
  await other.close()
  await page.waitForTimeout(500)
  const atClose = blocks()
  await page.waitForTimeout(4000)
  expect(blocks()).toBe(atClose)
})

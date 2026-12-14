import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test, expect, p } from "../support/app"
import { heartDocument, layoutProblems, resetView, setPanel, zoomTo } from "../support/layout"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const cli = process.env.UNDERLEAF_E2E_CLI ?? path.join(root, "target/debug/underleaf")

/** Waits for the pages to settle, then expects nothing off a page or cut by a page gap. */
async function expectClean(page: import("@playwright/test").Page, where: string) {
  let problems: string[] = []
  // Diagrams and charts draw a moment after they appear; give the pages a little while to follow.
  for (let tries = 0; tries < 20; tries++) {
    await page.waitForTimeout(150)
    problems = await layoutProblems(page)
    if (problems.length === 0) return
  }
  expect(problems, `the pages ${where}`).toEqual([])
}

// The panel and the zoom carry over from one document to the next: start and leave each test as a new window is.
test.afterEach(async ({ page }) => resetView(page))

test.describe("long, rich documents", () => {
  test.describe.configure({ timeout: 120_000 })

  // The same guide with 0 to 9 extra lines before the timeline puts every figure against a page end somewhere.
  for (const filler of [0, 3, 6, 9]) {
    test(`an agent's long guide lies on its pages at every zoom (shifted by ${filler} lines)`, async ({ app, page }) => {
      await app.open(heartDocument(filler))
      await setPanel(page, false)
      await expect(page.locator("[data-page-sheet]")).not.toHaveCount(1)
      for (const percent of [100, 50, 67, 125, 200]) {
        const zoom = await zoomTo(page, percent)
        await expectClean(page, `at ${zoom}%`)
      }
      // And fitted to the window with the side panel open, which narrows the room beside it.
      await page.getByRole("button", { name: /^Zoom \d+%/ }).first().click()
      await setPanel(page, true)
      await expectClean(page, "with the side panel open")
    })
  }

  test("an agent writing the document while it is open leaves no block off the pages", async ({ app, page }) => {
    await app.open([p("Start")])
    const doc = heartDocument()
    const markdown = readFileSync(path.join(root, "e2e/fixtures/heart.md"), "utf8").split(/\n(?=# )/)
    const target = { kind: "local", path: app.path }
    for (const part of [markdown.slice(0, 2), markdown.slice(2, 4), markdown.slice(4)]) {
      // As an agent does: read the revision, write against it, and read again if the editor saved in between
      // (the write is then refused as stale, never applied over the editor's change).
      for (let attempt = 1; ; attempt++) {
        const read = execFileSync(cli, ["tool", "underleaf_read", "-"], { input: JSON.stringify({ action: "document_read", target }), cwd: path.dirname(app.path) }).toString()
        const revision = read.match(/"revision":\s*"([^"]+)"/)![1]
        try {
          execFileSync(cli, ["tool", "underleaf_apply", "-"], { input: JSON.stringify({ action: "operations", apiVersion: 1, target, expectedRevision: revision, operations: [{ name: "insertMarkdown", args: { markdown: part.join("\n") } }] }), cwd: path.dirname(app.path), stdio: "pipe" })
          break
        } catch (error) {
          const answer = String((error as { stdout?: Buffer }).stdout ?? "")
          if (attempt >= 5 || !/revision|stale|conflict/i.test(answer)) throw new Error(`the write failed: ${answer}`)
          await page.waitForTimeout(200)
        }
      }
      await page.waitForTimeout(250)
    }
    await expect(page.getByText("Ventricular Contraction").first()).toBeVisible({ timeout: 15_000 })
    expect(doc.content.length).toBeGreaterThan(10)
    await expectClean(page, "after the agent's writes")
    await zoomTo(page, 67)
    await expectClean(page, "after the agent's writes, at 67%")
  })

  test("a block that grows as the pages are laid out still moves the pages", async ({ app, page }) => {
    await app.open(Array.from({ length: 30 }, (_, index) => p(`Paragraph ${index + 1} with enough words to take up a line of the page.`)))
    expect(await page.locator("[data-page-sheet]").count()).toBe(1)
    await app.clickEndOf((await app.saved()).content[5]!.id)
    // The block the slash menu inserts grows in the same frame as the layout that measured it (as a diagram does when it
    // draws): the pages must still make room for it.
    await page.evaluate(() => {
      const editor = document.querySelector('[data-slate-editor="true"]')!
      const before = new Set(editor.children)
      const watch = new MutationObserver(() => {
        const fresh = [...editor.children].find((child) => !before.has(child) && child.querySelector('[data-slate-type="code_block"], .slate-code_block, pre'))
        if (!fresh) return
        watch.disconnect()
        void Promise.resolve().then(() => requestAnimationFrame(() => { ((fresh.querySelector("pre") ?? fresh) as HTMLElement).style.minHeight = "900px" }))
      })
      watch.observe(editor, { childList: true })
    })
    await page.keyboard.press("Enter")
    await app.slash("Code block")
    // The grown block no longer fits under the six paragraphs: it starts page 2, and what follows it goes on after it.
    // (It fills page 2 so nearly that paragraph 7 moves on to page 3 once the pages settle; counting 2 caught only a
    // moment on the way there.)
    await expect.poll(() => page.locator("[data-page-sheet]").count()).toBeGreaterThanOrEqual(2)
    await expectClean(page, "after a block grew")
    const pageOf = (selector: string) => page.locator(selector).first().evaluate((element) => {
      const top = element.getBoundingClientRect().top
      return [...document.querySelectorAll("[data-page-sheet]")].findIndex((sheet) => { const box = sheet.getBoundingClientRect(); return top >= box.top && top < box.bottom }) + 1
    })
    expect(await pageOf('[data-slate-editor="true"] pre')).toBe(2)
  })

  test("nothing floats over the text when the pointer rests on a block", async ({ app, page }) => {
    await app.open(heartDocument())
    await setPanel(page, false)
    const blocks = page.locator('[data-slate-editor="true"] > *')
    const count = await blocks.count()
    for (let index = 0; index < count; index++) {
      const block = blocks.nth(index)
      await block.scrollIntoViewIfNeeded()
      const box = await block.boundingBox()
      if (!box || box.height < 4) continue
      await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 20))
      await page.waitForTimeout(160)
      const covered = await page.evaluate(() => {
        const editor = document.querySelector('[data-slate-editor="true"]')!
        const floating = [...editor.querySelectorAll("[data-underleaf-ui]")].filter((element) => {
          const style = getComputedStyle(element)
          return style.opacity !== "0" && style.visibility !== "hidden" && (style.position === "absolute" || style.position === "fixed")
        }).map((element) => element.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0)
        const hits: string[] = []
        const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node as Text
          if (!text.data.trim() || text.parentElement?.closest("[data-underleaf-ui]")) continue
          const range = document.createRange()
          range.selectNodeContents(text)
          for (const line of range.getClientRects()) {
            if (floating.some((rect) => rect.left < line.right && rect.right > line.left && rect.top < line.bottom - 2 && rect.bottom > line.top + 2)) hits.push(text.data.trim().slice(0, 40))
          }
        }
        return hits
      })
      expect(covered, `controls cover text while resting on block ${index}`).toEqual([])
    }
  })

  test("a page zoomed wider than the room beside the side panel never goes under it and scrolls beside it", async ({ app, page }) => {
    await app.open(heartDocument())
    // As on a Mac: the panel paints nothing over the window's material (no tint, no blur), so the platform's own shows.
    await page.evaluate(() => document.documentElement.classList.add("window-material"))
    const panel = page.getByRole("complementary", { name: "Document panel" })
    await setPanel(page, false)
    await zoomTo(page, 200)
    await setPanel(page, true)
    await expect(panel).toBeInViewport()
    await page.waitForTimeout(500)
    const look = await panel.evaluate((el) => { const s = getComputedStyle(el); return { background: s.backgroundColor, filter: s.backdropFilter } })
    expect(look.background, "the panel shows the window's material as it is").toBe("rgba(0, 0, 0, 0)")
    expect(look.filter === "none" || look.filter === "", "and draws no blur of its own").toBe(true)
    const panelBox = (await panel.boundingBox())!
    const canvas = page.locator("[data-underleaf-editor-scroll]")
    const canvasBox = (await canvas.boundingBox())!
    expect(Math.round(canvasBox.x + canvasBox.width), "the canvas ends at the panel's edge").toBeLessThanOrEqual(Math.round(panelBox.x) + 1)
    const sheet = (await page.locator('[data-page-sheet="1"]').boundingBox())!
    expect(sheet.x + sheet.width, "the zoomed page is wider than the room").toBeGreaterThan(panelBox.x + 40)
    // Scrolled all the way, the page's far edge comes into view beside the panel.
    await canvas.evaluate((element) => { element.scrollLeft = element.scrollWidth })
    await page.waitForTimeout(200)
    const scrolled = (await page.locator('[data-page-sheet="1"]').boundingBox())!
    expect(scrolled.x + scrolled.width).toBeLessThanOrEqual(panelBox.x)
    await page.evaluate(() => document.documentElement.classList.remove("window-material"))
  })

  for (const side of ["right", "left"] as const) {
    test(`the title is centered over the page with the side panel on the ${side}, open or closed`, async ({ app, page }) => {
      await app.open(heartDocument())
      await page.evaluate((chosen) => localStorage.setItem("underleaf-sidebar-side", chosen), side)
      await page.reload()
      await app.editor.waitFor()
      await resetView(page)
      for (const open of [false, true]) {
        await setPanel(page, open)
        const title = (await page.locator('[data-tour="title"]').boundingBox())!
        const sheet = (await page.locator('[data-page-sheet="1"]').boundingBox())!
        expect(Math.abs(title.x + title.width / 2 - (sheet.x + sheet.width / 2)), `title over the page (${open ? "panel open" : "panel closed"})`).toBeLessThan(2)
        // A page that fits beside the panel does not scroll sideways.
        expect(await page.evaluate(() => { const canvas = document.querySelector("[data-underleaf-editor-scroll]")!; return canvas.scrollWidth - canvas.clientWidth })).toBeLessThanOrEqual(0)
        // The window's buttons are there either way.
        await expect(page.getByRole("button", { name: "Side panel" })).toBeInViewport()
        await expect(page.getByRole("button", { name: "Version history" })).toBeInViewport()
      }
    })
  }
})

test("a whole agent turn writes a long document that lies on its pages, and a retried step is not a failure", async ({ app, page }) => {
  test.setTimeout(120_000)
  await app.open([p("Start")])
  await setPanel(page, true)
  await page.getByRole("tab", { name: "Agent" }).click()
  const composer = page.getByRole("textbox", { name: /Ask|Message|agent/i }).last()
  await composer.click()
  await page.keyboard.type("Make a visual guide to the anatomy of the heart")
  await page.keyboard.press("Enter")
  await expect(page.getByText(/^Done/).first()).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/failed/)).toHaveCount(0)
  await expect(page.getByText("Ventricular Contraction").first()).toBeVisible()
  await expectClean(page, "after the agent's turn")
})

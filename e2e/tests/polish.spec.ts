/**
 * Small things people meet every day: code keeps its colors on the page and in the PDF, Find opens from a toolbar,
 * the command palette finds actions and words of the document, Print opens the system's dialog, and the home screen
 * finds, lists and imports documents. Also what the command line says when a command is wrong.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { inflateSync } from "node:zlib"
import type { ElectronApplication, Page } from "@playwright/test"
import { expect, h, p, test, withIds, type Node } from "../support/app"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const cli = path.join(root, "target/debug/underleaf")
const code: Node = { type: "code_block", lang: "javascript", children: ["const answer = 42 // the answer", 'function greet(name) { return "Hello " + name }'].map((text) => ({ type: "code_line", children: [{ text }] })) }

/** The text colors a PDF paints with, from its uncompressed content streams. */
function fillColors(pdf: Buffer): Set<string> {
  const colors = new Set<string>()
  const source = pdf.toString("latin1")
  for (let at = source.indexOf("stream"); at >= 0; at = source.indexOf("stream", at + 6)) {
    if (source.slice(at - 3, at) === "end") continue
    const start = at + (source[at + 6] === "\r" ? 8 : 7)
    let body: string
    try { body = inflateSync(pdf.subarray(start, source.indexOf("endstream", start))).toString("latin1") } catch { continue }
    if (!/\bBT\b/.test(body)) continue
    for (const match of body.matchAll(/([\d.]+ [\d.]+ [\d.]+) rg\b/g)) colors.add(match[1]!)
  }
  return colors
}

test("code is colored as soon as the document opens, and in the PDF", async ({ app, page }) => {
  await app.open([h(1, "Code"), code])
  await expect(page.locator("pre .hljs-keyword").first()).toBeVisible()
  await expect(page.locator("pre .hljs-string").first()).toBeVisible()
  const saved = await app.saved()
  const print = async (document: typeof saved) => {
    for (const file of readdirSync(app.pdfDir)) rmSync(path.join(app.pdfDir, file))
    await page.evaluate(async ({ document, documentPath }) => {
      const { pdf } = (window as unknown as { __UNDERLEAF_APP__: { pdf: { render(r: unknown): Promise<{ token: string }>; save(t: string): Promise<boolean> } } }).__UNDERLEAF_APP__
      await pdf.save((await pdf.render({ title: "Code", document, documentPath })).token)
    }, { document, documentPath: app.path })
    return fillColors(readFileSync(path.join(app.pdfDir, readdirSync(app.pdfDir)[0]!)))
  }
  const plain = { ...saved, content: saved.content.map((block) => block.type === "code_block" ? { ...block, lang: "plaintext" } : block) }
  expect((await print(saved)).size).toBeGreaterThan((await print(plain)).size + 2)
})

test("Find opens while a toolbar button has the focus", async ({ app, page }) => {
  await app.open([p("Find me here")])
  await page.getByRole("button", { name: "Sidebar" }).focus()
  await page.keyboard.press("Control+f")
  await expect(page.getByPlaceholder("Find", { exact: false }).first()).toBeFocused()
  await page.keyboard.press("Escape")
})

test("the command palette finds formatting, page elements and the document's words", async ({ app, page }) => {
  await app.open([p("Make this strong"), p("A sentence about lighthouses.")])
  const [first] = (await app.saved()).content
  await app.clickEndOf(first!.id)
  await page.keyboard.press("Shift+Home")
  const options = page.getByRole("dialog").getByRole("option")
  const search = async (text: string) => {
    await page.keyboard.press("Control+Shift+k")
    await expect(page.getByPlaceholder(/Search actions/)).toBeFocused()
    await page.keyboard.type(text)
  }
  await search("lighthouses")
  await expect(options.filter({ hasText: "A sentence about lighthouses" })).toBeVisible()
  await page.keyboard.press("Escape")
  await search("table")
  await expect(options.filter({ hasText: "Insert table" }).first()).toBeVisible()
  await page.keyboard.press("Escape")
  await search("bold")
  await expect(options.first()).toContainText("Bold")
  await page.keyboard.press("Enter")
  await expect(page.locator("strong", { hasText: "Make this strong" })).toBeVisible()
})

test("Print opens the system's print dialog with the document's pages", async ({ app, page, electron }) => {
  await app.open([p("On paper")])
  await electron.app.evaluate(({ app: shell }) => {
    shell.on("web-contents-created", (_event, contents) => {
      contents.print = (options, done) => {
        void contents.executeJavaScript("document.querySelectorAll('.ul-print-page, [data-page-sheet]').length > 0 && document.body.innerText").then((text) => {
          ;(globalThis as Record<string, unknown>).printed = { silent: options?.silent, text }
          done?.(false, "Print job canceled")
        })
      }
    })
  })
  await electron.app.evaluate(({ Menu }) => {
    const find = (items: Electron.MenuItem[]): Electron.MenuItem | undefined => items.flatMap((item) => item.label === "Print…" ? [item] : item.submenu ? [find(item.submenu.items)] : []).find(Boolean)
    find(Menu.getApplicationMenu()!.items)!.click()
  })
  await expect.poll(() => electron.app.evaluate(() => (globalThis as Record<string, unknown>).printed), { timeout: 20_000 }).toMatchObject({ silent: false, text: expect.stringContaining("On paper") })
  await expect(page.getByText("Preparing to print…")).toBeHidden()
})

/** The app's library folder, where the home screen's documents are. */
const libraryOf = async (app: ElectronApplication) => path.join(await app.evaluate(() => process.env.UNDERLEAF_USER_DATA!), "Documents")

async function home(page: Page): Promise<void> {
  await page.evaluate(() => localStorage.setItem("underleaf-welcome", JSON.stringify({ state: { done: true }, version: 0 })))
  await page.goto("underleaf://localhost/")
}

test("home finds words inside documents, lists every one and imports Markdown", async ({ page, electron }, testInfo) => {
  const library = await libraryOf(electron.app)
  mkdirSync(library, { recursive: true })
  const now = new Date().toISOString()
  for (let i = 1; i <= 15; i++) {
    writeFileSync(path.join(library, `Note ${i}.underleaf`), JSON.stringify({ version: 2, schemaRevision: 2, id: crypto.randomUUID(), title: `Note ${i}`, content: withIds([p(i === 1 ? "The heron waited by the river." : "Nothing here")]), variables: [], publishing: {}, createdAt: now, updatedAt: now }))
  }
  await home(page)
  await expect(page.getByRole("button", { name: /Show all \d+ documents/ })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath("home.png") })
  await page.getByRole("button", { name: "All Documents" }).click()
  await expect(page.getByRole("list", { name: "All Documents" }).getByRole("listitem")).toHaveCount(readdirSync(library).filter((name) => name.endsWith(".underleaf")).length)
  await page.getByLabel("Search documents").fill("heron")
  await expect(page.getByTestId("search-snippet")).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath("search.png") })

  await page.evaluate(() => {
    const files = new DataTransfer()
    files.items.add(new File(["# Field notes\n\nSeen **two** otters.\n"], "Field notes.md", { type: "text/markdown" }))
    document.querySelector("[aria-label=\"Search documents\"]")!.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: files }))
  })
  await expect.poll(() => readdirSync(library)).toContain("Field notes.underleaf")
  expect(readFileSync(path.join(library, "Field notes.underleaf"), "utf8")).toContain("otters")
})

test("the command line answers a wrong command in words", async ({}, testInfo) => {
  const run = (...args: string[]) => spawnSync(cli, args, { encoding: "utf8", cwd: testInfo.outputDir })
  mkdirSync(testInfo.outputDir, { recursive: true })
  const missing = run("check", "missing.underleaf")
  expect(missing.status).toBe(1)
  expect(missing.stdout).toBe("")
  expect(missing.stderr).not.toContain("{")
  expect(missing.stderr).toContain("missing.underleaf")
  expect(run("chekc", "a.underleaf").stderr).toContain("Did you mean check?")
  expect(run("export").stderr).toContain("underleaf export <file>")
  // Scripts keep one shape from `tool`.
  expect(JSON.parse(run("tool", "underleaf_read", '{"action":"document_check","target":{"kind":"local","path":"missing.underleaf"}}').stdout)).toMatchObject({ ok: false })
  expect(execFileSync(cli, ["help"], { encoding: "utf8" })).toContain("underleaf check <file>")
})

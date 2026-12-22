import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test, expect, p } from "../support/app"
import { layoutProblems, resetView, setPanel } from "../support/layout"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

test.afterEach(async ({ page }) => resetView(page))

/** Pictures made in the page (real PNGs), handed to the composer as a paste or a drop. */
async function givePictures(page: import("@playwright/test").Page, how: "paste" | "drop", names: string[]) {
  await page.evaluate(async ({ how, names }) => {
    const files: File[] = []
    for (const [index, name] of names.entries()) {
      const canvas = document.createElement("canvas")
      canvas.width = 480
      canvas.height = 320
      const context = canvas.getContext("2d")!
      context.fillStyle = ["#c0392b", "#2980b9", "#27ae60", "#8e44ad"][index % 4]!
      context.fillRect(0, 0, 480, 320)
      context.fillStyle = "#fff"
      context.fillRect(40, 40, 120 + index * 40, 80)
      const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), "image/png"))
      files.push(new File([blob], name, { type: "image/png" }))
    }
    const data = new DataTransfer()
    for (const file of files) data.items.add(file)
    if (how === "paste") {
      const box = document.querySelector<HTMLTextAreaElement>('textarea[aria-label^="Message"]')!
      box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
    } else {
      const form = document.querySelector<HTMLTextAreaElement>('textarea[aria-label^="Message"]')!.closest("form")!
      // As a real drop: enter, over, then drop.
      for (const type of ["dragenter", "dragover"]) form.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }))
      form.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }))
    }
  }, { how, names })
}

/**
 * Opens the composer's "+" system menu and picks `label`. A system menu can't be clicked from a test, so the
 * menu is answered in the app as the person would: the row's own click runs, then the menu closes.
 */
async function chooseFromAddMenu(app: import("@playwright/test").ElectronApplication, page: import("@playwright/test").Page, label: string) {
  await app.evaluate(({ Menu }, wanted) => {
    const original = Menu.prototype.popup
    Menu.prototype.popup = function (this: Electron.Menu, options?: Electron.PopupOptions) {
      Menu.prototype.popup = original
      const rows = this.items.map((item) => item.label)
      ;(globalThis as Record<string, unknown>).__menuRows = rows
      const item = this.items.find((candidate) => candidate.label === wanted)
      item?.click()
      options?.callback?.()
    }
  }, label)
  await page.getByRole("button", { name: "Add files or a folder" }).click()
  await expect.poll(() => app.evaluate(() => (globalThis as Record<string, unknown>).__menuRows)).toEqual(["Attach Files…", "Add Folder…"])
  await app.evaluate(() => { delete (globalThis as Record<string, unknown>).__menuRows })
}

test("pictures pasted and dropped in the Agent chat are placed on the pages, and a folder added to the document is read", async ({ app, page, electron }) => {
  test.setTimeout(120_000)
  await app.openPages([p("Start")], "Heart.underleaf")
  const folder = path.join(path.dirname(app.path), "Research")
  mkdirSync(path.join(folder, ".cache"), { recursive: true })
  writeFileSync(path.join(folder, "valves.md"), "The mitral valve has two leaflets.\n\nThe aortic valve has three.\n")
  writeFileSync(path.join(folder, ".cache", "hidden.md"), "Never read this.\n")
  cpSync(path.join(root, "crates/underleaf-mcp/tests/fixtures/stroke-volume.pdf"), path.join(folder, "stroke volume.pdf"))
  // A big archive beside them: the agent finds the two notes it needs without reading the rest.
  for (let year = 0; year < 6; year++) {
    mkdirSync(path.join(folder, "archive", `${2020 + year}`), { recursive: true })
    for (let note = 0; note < 100; note++) writeFileSync(path.join(folder, "archive", `${2020 + year}`, `entry ${note}.md`), `Ward round ${note}: nothing new.\n`)
  }

  await setPanel(page, true)
  await page.getByRole("tab", { name: "Chipi" }).click()

  // "Add a folder" opens the system's Open panel; here it answers with the folder.
  await electron.app.evaluate(({ dialog }, chosen) => {
    const original = dialog.showOpenDialog
    ;(globalThis as Record<string, unknown>).__restoreOpenDialog = () => { dialog.showOpenDialog = original }
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
  }, folder)
  try {
    await chooseFromAddMenu(electron.app, page, "Add Folder…")
  } finally {
    await electron.app.evaluate(() => (globalThis as Record<string, () => void>).__restoreOpenDialog?.())
  }
  await expect(page.getByRole("list", { name: "Source folders" })).toContainText("Research")

  await givePictures(page, "paste", ["image.png", "image.png"])
  await givePictures(page, "drop", ["Left ventricle.png"])
  const shelf = page.getByRole("list", { name: "Attached files" }).first()
  await expect(shelf.locator("img")).toHaveCount(3)
  const send = page.getByRole("button", { name: "Send" })
  await expect(send).toBeEnabled()

  // The files were kept beside the document as soon as they were added.
  const inbox = path.join(path.dirname(app.path), "Heart.assets", "attachments")
  expect(readdirSync(inbox).filter((name) => name.endsWith(".png"))).toHaveLength(3)

  const composer = page.getByRole("textbox", { name: /Message/ }).last()
  await composer.click()
  await page.keyboard.type("Arrange these pictures with my notes")
  await page.keyboard.press("Enter")
  await expect(page.getByText(/^Done/).first()).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/failed/)).toHaveCount(0)
  await expect(page.getByText("I placed 3 images and used 2 notes.")).toBeVisible()
  // The request shows what went with it; the shelf is empty again.
  await expect(page.getByRole("list", { name: "Attached files" }).locator("img")).toHaveCount(3)

  // On the pages: every picture, loaded from beside the document, and what the agent read in the folder.
  const pictures = app.editor.locator('img[src*="attachments"]')
  await expect(pictures).toHaveCount(3)
  await expect.poll(() => pictures.evaluateAll((images) => images.filter((image) => (image as HTMLImageElement).naturalWidth > 0).length)).toBe(3)
  await expect(app.editor).toContainText("The mitral valve has two leaflets.")
  await expect(app.editor).toContainText("Stroke volume rises")
  await expect(app.editor).not.toContainText("Never read this")
  for (let tries = 0; tries < 20 && (await layoutProblems(page)).length > 0; tries++) await page.waitForTimeout(150)
  expect(await layoutProblems(page)).toEqual([])

  // The folder stays with the document: it is saved with its chats and comes back when the document is opened again.
  const chats = path.join(path.dirname(app.path), ".Heart.underleaf.chats.json")
  await expect.poll(() => existsSync(chats) && JSON.parse(readFileSync(chats, "utf8")).sources).toEqual([folder])
  await page.reload()
  await expect(app.editor).toBeVisible()
  await setPanel(page, true)
  await page.getByRole("tab", { name: "Chipi" }).click()
  await expect(page.getByRole("list", { name: "Source folders" })).toContainText("Research")
  await page.getByRole("button", { name: "Stop using Research" }).click()
  await expect(page.getByRole("list", { name: "Source folders" })).toHaveCount(0)
  await expect.poll(() => JSON.parse(readFileSync(chats, "utf8")).sources).toBeUndefined()
})

test("long pasted text goes with the message as a file, and a file that can't be read is refused", async ({ app, page }) => {
  await app.open([p("Start")], "Notes.underleaf")
  await setPanel(page, true)
  await page.getByRole("tab", { name: "Chipi" }).click()
  const long = Array.from({ length: 400 }, (_, i) => `Line ${i} of the lab notes.`).join("\n")
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData("text/plain", text)
    document.querySelector('textarea[aria-label^="Message"]')!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  }, long)
  const shelf = page.getByRole("list", { name: "Attached files" })
  await expect(shelf).toContainText("Line 0 of the lab notes.txt")
  await expect(page.getByRole("textbox", { name: /Message/ })).toHaveValue("")
  const inbox = path.join(path.dirname(app.path), "Notes.assets", "attachments")
  await expect.poll(() => existsSync(inbox) && readdirSync(inbox).some((name) => name.endsWith(".txt"))).toBe(true)

  await page.evaluate(() => {
    const data = new DataTransfer()
    data.items.add(new File(["MZ"], "setup.exe", { type: "application/octet-stream" }))
    const form = document.querySelector('textarea[aria-label^="Message"]')!.closest("form")!
    for (const type of ["dragenter", "dragover"]) form.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }))
    form.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }))
  })
  const refused = shelf.getByRole("listitem").filter({ hasText: "setup.exe" })
  await expect(refused).toHaveAttribute("title", /can't be attached/)
  await refused.hover()
  await page.getByRole("button", { name: "Remove setup.exe" }).click()
  await page.getByRole("button", { name: "Remove Line 0 of the lab notes.txt" }).click({ force: true })
  await expect(shelf).toHaveCount(0)
})

test("a reply of a thousand messages arrives without freezing the window, and its earlier messages open on request", async ({ app, page }) => {
  await app.open([p("Start")], "Reply.underleaf")
  await setPanel(page, true)
  await page.getByRole("tab", { name: "Chipi" }).click()
  await page.getByRole("textbox", { name: /Message/ }).last().click()
  await page.keyboard.type("flood 1000")
  await page.keyboard.press("Enter")
  await expect(page.getByText(/^Done/).first()).toBeVisible({ timeout: 30_000 })
  const conversation = page.getByLabel("Conversation")
  await expect(conversation).toContainText("Message 999.")
  await expect(conversation).not.toContainText("Message 0.")
  await page.getByRole("button", { name: /Show earlier messages/ }).click()
  await expect(conversation).toContainText("Message 900.")
})

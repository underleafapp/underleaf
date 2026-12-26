import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { test, expect, p, textOf } from "../support/app"

// Edits lost or misplaced while an agent writes to the open document, and keys that went where the person
// didn't put the caret (GitHub issue 139).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const cli = process.env.UNDERLEAF_E2E_CLI ?? path.join(root, "target/debug/underleaf")
const mod = process.platform === "darwin" ? "Meta" : "Control"

/** A find-and-replace through the command line, as an agent's tool call makes it. */
function replaceText(file: string, find: string, replace: string) {
  const target = { kind: "local", path: file }
  const read = execFileSync(cli, ["tool", "underleaf_read", "-"], { input: JSON.stringify({ action: "document_read", target }), cwd: path.dirname(file) }).toString()
  const revision = read.match(/"revision":\s*"([^"]+)"/)![1]
  execFileSync(cli, ["tool", "underleaf_apply", "-"], {
    input: JSON.stringify({ action: "operations", apiVersion: 1, target, expectedRevision: revision, operations: [{ name: "replaceText", args: { find, replace } }] }),
    cwd: path.dirname(file),
    stdio: "pipe",
  })
}

test("typing carries on where the caret is while an agent changes other paragraphs", async ({ app, page }) => {
  await app.open({ title: "Notes", content: [p("Title paragraph"), p("Para A."), p("Para B.")] })
  const [, a] = (await app.saved()).content
  await app.clickEndOf(a.id)
  for (let chunk = 0; chunk < 9; chunk++) {
    await page.keyboard.type(` T${chunk}`)
    if (chunk % 3 === 2) {
      replaceText(app.path, chunk === 2 ? "Para B." : `Para B${chunk - 3}.`, `Para B${chunk}.`)
      await page.waitForTimeout(1200)
    }
  }
  await expect.poll(async () => (await app.saved()).content.map(textOf).join("|"), { timeout: 10_000 }).toBe("Title paragraph|Para A. T0 T1 T2 T3 T4 T5 T6 T7 T8|Para B8.")
  app.expectNoErrors()
})

test("an agent's fix and the person's typing in one paragraph are both kept", async ({ app, page }) => {
  await app.open([p("Para B.")])
  const [b] = (await app.saved()).content
  await app.clickEndOf(b.id)
  await page.keyboard.type(" APPSIDE")
  // The agent writes before the editor's save goes out.
  replaceText(app.path, "Para B.", "Para B CLISIDE.")
  await expect.poll(async () => (await app.saved()).content.map(textOf).join("|"), { timeout: 10_000 }).toBe("Para B CLISIDE. APPSIDE")
})

test("after a click on the document's name, Select All and typing leave the document alone", async ({ app, page }) => {
  await app.open({ title: "Keep me", content: [p("First."), p("Second.")] })
  const [first] = (await app.saved()).content
  await app.clickEndOf(first.id)
  await page.locator('[data-tour="title"]').click()
  await page.keyboard.press(`${mod}+a`)
  await page.keyboard.type("gone")
  await app.idle()
  expect((await app.saved()).content.map(textOf)).toEqual(["First.", "Second."])
})

test("Undo in the document's name field does not undo the document", async ({ app, page }) => {
  await app.open({ title: "Name", content: [p("One")] })
  const [one] = (await app.saved()).content
  await app.clickEndOf(one.id)
  await page.keyboard.type(" two")
  await app.idle()
  await page.locator('[data-tour="title"]').dblclick()
  const name = page.getByRole("textbox", { name: "Document name" })
  await expect(name).toBeFocused()
  await page.keyboard.press(`${mod}+z`)
  await page.keyboard.press(`${mod}+z`)
  await page.keyboard.press("Escape")
  await app.idle()
  expect((await app.saved()).content.map(textOf)[0]).toBe("One two")
})

test("a footnote clicked in the slash menu, in the middle of a line, takes every typed character", async ({ app, page }) => {
  await app.open([p("Body text here")])
  const [body] = (await app.saved()).content
  await app.clickEndOf(body.id)
  // Just before "text", after a space, where the slash menu opens.
  for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowLeft")
  await page.keyboard.type("/")
  await page.keyboard.type("footnote", { delay: 10 })
  await page.getByRole("option").first().click()
  await page.keyboard.type("Note text")
  await app.idle()
  const texts = (await app.saved()).content.map(textOf)
  expect(texts[0]).toBe("Body text here")
  expect(texts.join("|")).toContain("Note text")
})

test("a footnote from the slash menu takes every typed character", async ({ app, page }) => {
  await app.open([p("Body")])
  const [body] = (await app.saved()).content
  await app.clickEndOf(body.id)
  await page.keyboard.type(" ")
  await app.slash("footnote")
  await page.keyboard.type("Note text")
  await app.idle()
  const texts = (await app.saved()).content.map(textOf)
  expect(texts[0].trim()).toBe("Body")
  expect(texts.join("|")).toContain("Note text")
})

test("an agent's change to another paragraph leaves an open slash menu and its typing alone", async ({ app, page }) => {
  await app.open([p("Agent line"), p("Body")])
  const [, body] = (await app.saved()).content
  await app.clickEndOf(body.id)
  await page.keyboard.type(" /")
  await page.keyboard.type("foot", { delay: 10 })
  await expect(page.getByRole("option").first()).toBeVisible()
  replaceText(app.path, "Agent line", "Agent line, edited")
  await expect(page.getByText("Agent line, edited")).toBeVisible()
  // The menu is still open on what was typed, and picking from it still works.
  await expect(page.getByRole("option").first()).toBeVisible()
  await page.keyboard.type("note", { delay: 10 })
  await page.keyboard.press("Enter")
  await page.keyboard.type("Note text")
  await app.idle()
  const texts = (await app.saved()).content.map(textOf)
  expect(texts[0]).toBe("Agent line, edited")
  expect(texts[1].trim()).toBe("Body")
  expect(texts.join("|")).toContain("Note text")
})

test("closing a window whose edits can't be saved asks first", async ({ app, electron, page }) => {
  await app.open([p("Kept")])
  const good = readFileSync(app.path, "utf8")
  await electron.app.evaluate(({ dialog }) => {
    const g = globalThis as unknown as { asked: number; showSync: typeof dialog.showMessageBoxSync }
    g.asked = 0
    g.showSync = dialog.showMessageBoxSync
    dialog.showMessageBoxSync = (() => { g.asked++; return 0 }) as typeof dialog.showMessageBoxSync
  })
  writeFileSync(app.path, "{ not a document")
  await app.editor.getByText("Kept").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" typed")
  await expect(page.getByRole("button", { name: "Try Again" })).toBeVisible()
  await electron.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.close()))
  await expect.poll(() => electron.app.evaluate(() => (globalThis as unknown as { asked: number }).asked)).toBe(1)
  await expect(app.editor).toContainText("Kept typed")
  writeFileSync(app.path, good)
  await page.getByRole("button", { name: "Try Again" }).click()
  await expect.poll(() => readFileSync(app.path, "utf8")).toContain("Kept typed")
  await electron.app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = (globalThis as unknown as { showSync: typeof dialog.showMessageBoxSync }).showSync })
  app.errors.length = 0
})

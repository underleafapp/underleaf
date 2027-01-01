import { readFileSync, writeFileSync } from "node:fs"
import type { Page } from "@playwright/test"
import { test, expect, h, p } from "../support/app"
import { look } from "../support/look"

/** The home screen, as someone who has been through the welcome sees it. */
async function home(page: Page): Promise<void> {
  await page.evaluate(() => localStorage.setItem("underleaf-welcome", JSON.stringify({ state: { done: true }, version: 0 })))
  await page.goto("underleaf://localhost/")
  await expect(page.getByRole("navigation", { name: "Library" })).toBeVisible()
}

type Library = { create(title: string): Promise<{ path: string; url: string }>; list(trashed?: boolean): Promise<{ files: { path: string; title: string }[] }>; trash(path: string): Promise<unknown>; delete(path: string): Promise<unknown>; setDefaults(publishing: object): Promise<unknown> }
const library = <T,>(page: Page, run: (library: Library, arg: string) => Promise<T>, arg = ""): Promise<T> =>
  page.evaluate(([source, given]) => (0, eval)(`(${source})`)((window as unknown as { __UNDERLEAF_APP__: { library: unknown } }).__UNDERLEAF_APP__.library, given), [run.toString(), arg] as const) as Promise<T>
const fileOf = (url: string) => decodeURIComponent(url.replace(/^\/live\//, "")).replace(/^file:/, "")

/** A library of its own content: whatever other tests left there goes. */
async function emptied(page: Page): Promise<void> {
  await library(page, async (lib) => {
    for (const file of (await lib.list()).files) await lib.trash(file.path)
    for (const file of (await lib.list(true)).files) await lib.delete(file.path)
  })
}

async function add(page: Page, title: string, content: unknown[], publishing: object = {}): Promise<string> {
  const { url } = await library(page, (lib, name) => lib.create(name), title)
  const file = fileOf(url)
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), content, publishing }))
  return file
}

test("cards show opening content, with names that end where they differ", async ({ page, electron }) => {
  await home(page)
  await emptied(page)
  const grantTitle = "Grant application for the national research council 2027"
  const grant = await add(page, grantTitle, [h(1, "Grant application"), p("We ask for two years of support.")])
  await add(page, "Grant application for the national research council final", [h(1, "Grant application"), { type: "callout", variant: "tip", children: [p("Read this first.")] }], { style: { accent: "#be123c" } })
  await add(page, "Annual report", [p("The year in short.")], { coverPage: { enabled: true, title: "Annual report" }, coverFullBleed: true, coverBackground: "#143a5c" })
  let opened = 0
  const onWindow = () => { opened++ }
  electron.app.on("window", onWindow)
  try {
    await home(page)
    const grantCard = page.getByRole("button", { name: grantTitle, exact: true })
    await expect(grantCard.getByText("We ask for two years of support.", { exact: true })).toBeVisible()
    await expect(page.getByText("Read this first.", { exact: true })).toBeVisible()
    await expect(page.getByText("The year in short.", { exact: true })).toBeVisible()
    await expect(page.getByRole("heading", { name: /council 2027$/ })).toContainText("council 2027")
    await look(page, "17-home")
    writeFileSync(grant, JSON.stringify({ ...JSON.parse(readFileSync(grant, "utf8")), content: [p("The application has been revised.")] }))
    await page.evaluate(() => window.dispatchEvent(new Event("focus")))
    await expect(grantCard.getByText("The application has been revised.", { exact: true })).toBeVisible()
    expect(opened).toBe(0)
  } finally {
    electron.app.off("window", onWindow)
  }
})

test("New holds every way to start, and a double click opens", async ({ page }) => {
  await home(page)
  await expect(page.getByRole("button", { name: "Open", exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "New", exact: true }).click()
  await expect(page.getByRole("menuitem")).toHaveText(["Blank Document", "From Template…", "Draft with Chipi…", "Import…"])
  await look(page, "18-new")
  await page.getByRole("menuitem", { name: "Draft with Chipi…" }).click()
  await expect(page.getByRole("textbox", { name: "Draft with Chipi" })).toBeFocused()
  await page.keyboard.type("A one page summary of the tides")
  await look(page, "18-draft")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.getByRole("button", { name: "New", exact: true }).click()
  await page.getByRole("menuitem", { name: "From Template…" }).click()
  await expect(page.getByRole("button", { name: "Essay", exact: true }).getByText("Essay Title", { exact: true })).toBeVisible()
  await look(page, "18-templates")
})

test("trash waits for an open editor to save and stops if it cannot", async ({ electron, page }) => {
  await home(page)
  const doc = await library(page, lib => lib.create("Pending edits"))
  const open = async () => {
    const opening = electron.app.waitForEvent("window", { predicate: candidate => candidate.url().includes("/live/") })
    await page.evaluate(url => (window as any).__UNDERLEAF_APP__.openEditor(url), doc.url)
    const editor = await opening
    await editor.locator('[data-slate-editor="true"][aria-label="Document editor"]').click()
    return editor
  }
  const failed = await open()
  await failed.evaluate(() => {
    ;(window as any).__UNDERLEAF_APP__.editor.onFlush(async () => { throw new Error("save failed") })
  })
  await expect(library(page, (lib, path) => lib.trash(path), doc.path)).rejects.toBeTruthy()
  expect(failed.isClosed()).toBe(false)
  await failed.close()
  const editor = await open()
  await editor.keyboard.type("saved before closing")
  await library(page, (lib, path) => lib.trash(path), doc.path)
  await expect.poll(() => editor.isClosed()).toBe(true)
  expect(readFileSync(fileOf(doc.url), "utf8")).toContain("saved before closing")
})

test("the trash says when, deletes one or all, and asks once", async ({ electron, page }) => {
  await home(page)
  await emptied(page)
  for (const name of ["Invoice", "Letter", "Notes"]) await add(page, name, [p(name)])
  await library(page, async (lib) => { for (const file of (await lib.list()).files) await lib.trash(file.path) })
  await home(page)
  await page.getByRole("button", { name: "Trash", exact: true }).click()
  const rows = page.getByRole("list", { name: "Trash" }).getByRole("listitem")
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText("Deleted just now")
  await rows.filter({ hasText: "Letter" }).click()
  await look(page, "19-trash")
  await page.getByRole("button", { name: "Restore" }).click()
  await expect(rows).toHaveCount(2)
  // The system's alert is answered for the person.
  await electron.app.evaluate(({ dialog }) => {
    const asked = ((globalThis as unknown as { asked: string[] }).asked = [])
    dialog.showMessageBox = (async (...args: unknown[]) => { asked.push(JSON.stringify(args.at(-1))); return { response: 0, checkboxChecked: false } }) as typeof dialog.showMessageBox
  })
  await page.getByRole("button", { name: "Empty Trash…" }).click()
  await expect(page.getByText("The trash is empty")).toBeVisible()
  const asked = await electron.app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)
  expect(asked).toHaveLength(1)
  expect(asked[0]).toContain("Delete 2 documents for good?")
  expect((await library(page, (lib) => lib.list())).files.map((file) => file.title)).toEqual(["Letter"])
})

test("new documents start with the settings chosen for them", async ({ page }) => {
  await page.goto("underleaf://localhost/settings?section=documents")
  await page.getByRole("combobox", { name: "Paper size" }).click()
  await page.getByRole("option", { name: /US Letter/ }).click()
  await page.getByRole("button", { name: "Increase font size" }).click()
  await expect(page.getByText("12 pt")).toBeVisible()
  await look(page, "20-settings")
  await home(page)
  const { url } = await library(page, (lib) => lib.create("Letter size"))
  expect(JSON.parse(readFileSync(fileOf(url), "utf8")).publishing).toMatchObject({ paperSize: "us-letter", fontSize: 12 })
  await page.goto("underleaf://localhost/settings?section=documents")
  await page.getByRole("button", { name: "Reset" }).click()
  await expect(page.getByText("11 pt")).toBeVisible()
  await expect(page.getByRole("button", { name: "Reset" })).toHaveCount(0)
})

import { copyFileSync } from "node:fs"
import path from "node:path"
import type { Page } from "@playwright/test"
import { test, expect, p } from "../support/app"

test("File > New opens the launcher chooser over an existing launcher, and Open uses the native picker", async ({ app, electron, page }) => {
  await app.open([p("Native Open source")], "native-open-source.underleaf")
  await page.evaluate(() => localStorage.setItem("underleaf-welcome", JSON.stringify({ state: { done: true }, version: 0 })))

  const launcherOpening = electron.app.waitForEvent("window")
  await page.evaluate(() => (window as unknown as { __UNDERLEAF_APP__: { showHome(): Promise<void> } }).__UNDERLEAF_APP__.showHome())
  const launcher = await launcherOpening
  await expect(launcher.getByRole("navigation", { name: "Library" })).toBeVisible()

  const launcherVisible = () => electron.app.evaluate(({ BrowserWindow }) => {
    const home = BrowserWindow.getAllWindows().find((window) => !window.webContents.getURL().includes("/live/"))
    return home?.isVisible() ?? false
  })
  const focusEditor = async () => electron.app.evaluate(({ BrowserWindow }) => {
    const editor = BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes("/live/"))
    editor?.focus()
    return BrowserWindow.getFocusedWindow()?.webContents.getURL().includes("/live/") ?? false
  })
  await expect.poll(launcherVisible).toBe(true)
  await expect.poll(focusEditor).toBe(true)

  const clickFileItem = async (label: string) => electron.app.evaluate(({ BrowserWindow, Menu }, name) => {
    const fileMenu = Menu.getApplicationMenu()?.items.find((item) => item.label === "File")
    const menuItem = fileMenu?.submenu?.items.find((item) => item.label === name)
    if (!menuItem?.click) throw new Error(`File menu item not found: ${name}`)
    menuItem.click(menuItem, BrowserWindow.getFocusedWindow() ?? undefined, {} as never)
  }, label)

  await clickFileItem("New Document…")
  await expect(launcher.getByRole("menuitem", { name: "Blank Document" })).toBeVisible()
  await launcher.keyboard.press("Escape")
  await launcher.close()
  await expect.poll(focusEditor).toBe(true)

  const newLauncherOpening = electron.app.waitForEvent("window")
  await clickFileItem("New Document…")
  const newLauncher = await newLauncherOpening
  await expect(newLauncher.getByRole("menuitem", { name: "Blank Document" })).toBeVisible()
  // Wait for the new window's ready-to-show before returning focus so it does not reclaim focus afterward.
  await expect.poll(launcherVisible).toBe(true)
  await newLauncher.keyboard.press("Escape")
  await expect(newLauncher.getByRole("menuitem", { name: "Blank Document" })).toBeHidden()
  await expect.poll(focusEditor).toBe(true)

  const chosenFile = path.join(path.dirname(app.path), "opened-from-native-picker.underleaf")
  copyFileSync(app.path, chosenFile)
  await electron.app.evaluate(({ dialog }, selected) => {
    const original = dialog.showOpenDialog
    const state = globalThis as unknown as {
      __restoreOpenDialog?: () => void
      __openDialogCall?: { ownerUrl: string | null; title: string; extensions: string[] }
    }
    state.__restoreOpenDialog = () => { dialog.showOpenDialog = original }
    dialog.showOpenDialog = (async (...args: unknown[]) => {
      const options = args.at(-1) as { title: string; filters?: { extensions?: string[] }[] }
      const owner = args.length > 1 ? args[0] as { webContents?: { getURL(): string } } : undefined
      state.__openDialogCall = {
        ownerUrl: owner?.webContents?.getURL() ?? null,
        title: options.title,
        extensions: options.filters?.[0]?.extensions ?? [],
      }
      return { canceled: false, filePaths: [selected] }
    }) as typeof dialog.showOpenDialog
  }, chosenFile)

  let opened: Page | undefined
  try {
    const openedWindow = electron.app.waitForEvent("window")
    await clickFileItem("Open…")
    opened = await openedWindow
    await expect(opened.locator('[data-slate-editor="true"][aria-label="Document editor"]')).toBeVisible()
    const call = await electron.app.evaluate(() => (globalThis as unknown as {
      __openDialogCall?: { ownerUrl: string | null; title: string; extensions: string[] }
    }).__openDialogCall)
    expect(call?.ownerUrl).toContain("/live/")
    expect(call?.title).toBe("Open a document")
    expect(call?.extensions).toEqual(["uleaf", "underleaf", "md", "markdown", "docx"])
  } finally {
    await electron.app.evaluate(() => (globalThis as unknown as { __restoreOpenDialog?: () => void }).__restoreOpenDialog?.())
    if (opened && !opened.isClosed()) await opened.close()
  }
})

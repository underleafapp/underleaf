import { afterEach, describe, expect, it, vi } from "vitest"

import { confirmAction, hasNativeMenus, shortcutAccelerator, showNativeMenu } from "./native-ui"

afterEach(() => {
  delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  vi.restoreAllMocks()
})

function installApp(native: unknown) {
  (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = { version: 3, native }
}

describe("shortcutAccelerator", () => {
  it("turns the page's shortcut text into system accelerators", () => {
    expect(shortcutAccelerator("⌘D")).toBe("CmdOrCtrl+D")
    expect(shortcutAccelerator("⌥⇧↑")).toBe("Alt+Shift+Up")
    expect(shortcutAccelerator("⌘\\")).toBe("CmdOrCtrl+Backslash")
    expect(shortcutAccelerator("⇧⌘Z")).toBe("Shift+CmdOrCtrl+Z")
    expect(shortcutAccelerator("Ctrl+Y")).toBe("CmdOrCtrl+Y")
    expect(shortcutAccelerator(undefined)).toBeUndefined()
  })
})

describe("showNativeMenu", () => {
  it("does nothing outside the app", async () => {
    expect(hasNativeMenus()).toBe(false)
    expect(await showNativeMenu([{ label: "Copy" }])).toBe(false)
  })

  it("numbers the rows, opens the menu at the point and runs the chosen row", async () => {
    const menu = vi.fn().mockResolvedValue("2")
    installApp({ menu })
    const first = vi.fn()
    const picked = vi.fn()
    await showNativeMenu([
      { label: "Duplicate", run: first },
      { separator: true },
      { label: "Turn into", items: [{ label: "Text" }, { label: "Heading 1", checked: true, run: picked }] },
    ], { x: 10.4, y: 20.6 })
    expect(menu).toHaveBeenCalledWith([
      { label: "Duplicate", id: "0" },
      { separator: true },
      { label: "Turn into", items: [{ label: "Text", id: "1" }, { label: "Heading 1", checked: true, id: "2" }] },
    ], 10, 21)
    expect(picked).toHaveBeenCalledOnce()
    expect(first).not.toHaveBeenCalled()
  })

  it("runs nothing when the menu is dismissed", async () => {
    installApp({ menu: vi.fn().mockResolvedValue(null) })
    const run = vi.fn()
    await showNativeMenu([{ label: "Delete", run }])
    expect(run).not.toHaveBeenCalled()
  })
})

describe("confirmAction", () => {
  it("asks the system in the app", async () => {
    const confirm = vi.fn().mockResolvedValue(true)
    installApp({ confirm })
    expect(await confirmAction({ title: "Delete?", message: "Gone for good.", destructive: true })).toBe(true)
    expect(confirm).toHaveBeenCalledWith({ title: "Delete?", message: "Gone for good.", destructive: true })
  })

  it("falls back to the page's question elsewhere", async () => {
    const spy = vi.spyOn(window, "confirm").mockReturnValue(false)
    expect(await confirmAction({ title: "Delete?", message: "Gone for good." })).toBe(false)
    expect(spy).toHaveBeenCalledWith("Delete?\n\nGone for good.")
  })
})

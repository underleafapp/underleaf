import { describe, it, expect, vi } from "vitest"
import path from "node:path"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { mainTestHarness } from "./main-test-harness.ts"

const {
  mocks,
  setPlatform,
  setArgv,
  importMain,
  flush,
  win,
  getIpcHandler,
  getAuthListenerReadyHandler,
  fire,
  openRecentEntries,
  makePty,
  recentsFile,
  readyApp,
  getTmpRoot,
  getDocsDir,
} = mainTestHarness

describe("window lifecycle", () => {
  it("shows the window only after ready-to-show", async () => {
    await importMain()
    await flush()
    expect(win().show).not.toHaveBeenCalled()
    win().emit("ready-to-show")
    expect(win().show).toHaveBeenCalled()
  })

  it("queues files and menu actions until the renderer finishes loading", async () => {
    await readyApp()
    mocks.app.isReady.mockImplementation(() => true)
    const filePath = path.join(getDocsDir(), "incoming.underleaf")
    writeFileSync(filePath, "{}")
    fire("open-file", { preventDefault: vi.fn() }, filePath)
    fire("open-url", { preventDefault: vi.fn() }, "underleaf://new")
    await flush()
    expect(win().webContents.send).not.toHaveBeenCalled()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("open-file-request", path.resolve(filePath))
    expect(win().webContents.send).toHaveBeenCalledWith("menu-action", "new-draft")
  })

  it("rejects IPC once the window has closed", async () => {
    await readyApp()
    const handler = getIpcHandler()
    const staleSender = win().webContents
    win().emit("closed")
    await expect(handler({ sender: staleSender }, "get_documents_dir", undefined)).rejects.toThrow(
      "Rejected: unexpected IPC sender",
    )
  })

  it("pops the native context menu with spelling and edit actions", async () => {
    await readyApp()
    win().emit("context-menu", {}, {
      misspelledWord: "helo",
      dictionarySuggestions: ["hello", "helio"],
      editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true },
    })
    const built = mocks.Menu.buildFromTemplate.mock.results.at(-1)?.value as any
    expect(built.popup).toHaveBeenCalledWith({ window: win() })
    const labels = built.template.map((item: any) => item.label)
    expect(labels).toContain("hello")
    expect(labels).toContain("Add “helo” to Dictionary")
  })

  it("skips the context-menu popup when the template is empty", async () => {
    await readyApp()
    const callsBefore = mocks.Menu.buildFromTemplate.mock.calls.length
    win().emit("context-menu", {}, {
      editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false },
    })
    expect(mocks.Menu.buildFromTemplate.mock.calls.length).toBe(callsBefore)
  })

  it("corrects a misspelling from a suggestion", async () => {
    await readyApp()
    win().emit("context-menu", {}, {
      misspelledWord: "helo",
      dictionarySuggestions: ["hello"],
      editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false },
    })
    const built = mocks.Menu.buildFromTemplate.mock.results.at(-1)?.value as any
    const hello = built.template.find((item: any) => item.label === "hello")
    hello.click()
    expect(win().webContents.replaceMisspelling).toHaveBeenCalledWith("hello")
  })
})

describe("recents", () => {
  it("loads recents from disk and shows them in the menu", async () => {
    const entries = Array.from({ length: 8 }, (_, i) => `/tmp/doc-${i}.underleaf`)
    writeFileSync(recentsFile(), JSON.stringify([...entries, 42, null, "ok"]))
    await readyApp()
    const labels = openRecentEntries().filter(
      (e: any) => typeof e.label === "string" && e.label !== "Clear Recent Documents",
    )
    expect(labels).toHaveLength(5)
    expect(labels.map((e: any) => e.label)).toEqual([
      "doc-0.underleaf",
      "doc-1.underleaf",
      "doc-2.underleaf",
      "doc-3.underleaf",
      "doc-4.underleaf",
    ])
  })

  it("recovers from a corrupt recents file", async () => {
    writeFileSync(recentsFile(), "{not json")
    await readyApp()
    expect(openRecentEntries()).toEqual([])
  })

  it("recovers from a non-array recents file", async () => {
    writeFileSync(recentsFile(), JSON.stringify({ a: 1 }))
    await readyApp()
    expect(openRecentEntries()).toEqual([])
  })

  it("dedups and caps recents when files are opened", async () => {
    await readyApp()
    mocks.dialog.showOpenDialog.mockImplementation(async () => ({
      canceled: false,
      filePaths: ["/picked/a.underleaf"],
    }))
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "open_file_dialog", undefined)
    await flush()
    expect(mocks.app.addRecentDocument).toHaveBeenCalledWith(path.resolve("/picked/a.underleaf"))

    await handler({ sender: win().webContents }, "open_file_dialog", undefined)
    await flush()
    expect(mocks.app.addRecentDocument).toHaveBeenCalledTimes(1)
    expect(JSON.parse(readFileSync(recentsFile(), "utf8"))).toEqual([
      path.resolve("/picked/a.underleaf"),
    ])

    for (let i = 0; i < 10; i++) {
      mocks.dialog.showOpenDialog.mockImplementation(async () => ({
        canceled: false,
        filePaths: [`/picked/b${i}.underleaf`],
      }))
      await handler({ sender: win().webContents }, "open_file_dialog", undefined)
      await flush()
    }
    const stored = JSON.parse(readFileSync(recentsFile(), "utf8"))
    expect(stored).toHaveLength(10)
    expect(stored[0]).toBe(path.resolve("/picked/b9.underleaf"))
    expect(stored).not.toContain(path.resolve("/picked/a.underleaf"))
  })

  it("clears recents from the menu", async () => {
    writeFileSync(recentsFile(), JSON.stringify(["/picked/a.underleaf", "/picked/b.underleaf"]))
    await readyApp()
    const clear = openRecentEntries().find((e: any) => e.label === "Clear Recent Documents")
    clear.click()
    expect(mocks.app.clearRecentDocuments).toHaveBeenCalled()
    expect(readFileSync(recentsFile(), "utf8")).toBe("[]")
    expect(openRecentEntries()).toEqual([])
  })

  it("records saved files in recents", async () => {
    await readyApp()
    mocks.dialog.showSaveDialog.mockImplementation(async () => ({
      canceled: false,
      filePath: "/picked/saved.underleaf",
    }))
    const handler = getIpcHandler()
    await expect(
      handler({ sender: win().webContents }, "save_file_dialog", { defaultName: "Doc" }),
    ).resolves.toBe("/picked/saved.underleaf")
    expect(mocks.app.addRecentDocument).toHaveBeenCalledWith(path.resolve("/picked/saved.underleaf"))
  })

  it("returns null for cancelled save dialogs", async () => {
    await readyApp()
    const handler = getIpcHandler()
    await expect(handler({ sender: win().webContents }, "save_file_dialog", undefined)).resolves.toBeNull()
    expect(mocks.app.addRecentDocument).not.toHaveBeenCalled()
  })
})

describe("startup files, deep links, and second instances", () => {
  it("opens a cold-start file argument on non-mac platforms", async () => {
    setPlatform("linux")
    const filePath = path.join(getDocsDir(), "argv.underleaf")
    writeFileSync(filePath, "{}")
    setArgv(["electron", ".", filePath])
    await readyApp()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("open-file-request", path.resolve(filePath))
  })

  it("matches file arguments case-insensitively", async () => {
    setPlatform("linux")
    const filePath = path.join(getDocsDir(), "doc.UNDERLEAF")
    writeFileSync(filePath, "{}")
    setArgv(["electron", ".", filePath])
    await readyApp()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("open-file-request", path.resolve(filePath))
  })

  it("ignores startup argv on macOS", async () => {
    const filePath = path.join(getDocsDir(), "ignored.underleaf")
    writeFileSync(filePath, "{}")
    setArgv(["electron", ".", filePath])
    await readyApp()
    win().emit("did-finish-load")
    expect(win().webContents.send).not.toHaveBeenCalled()
  })

  it("second-instance forwards a file argument and focuses the window", async () => {
    await readyApp()
    const filePath = path.join(getDocsDir(), "second.underleaf")
    writeFileSync(filePath, "{}")
    fire("second-instance", {}, ["electron", filePath])
    await flush()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("open-file-request", path.resolve(filePath))
    expect(win().show).toHaveBeenCalled()
  })

  it("second-instance forwards deep links", async () => {
    await readyApp()
    fire("second-instance", {}, ["electron", "underleaf://new"])
    await flush()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("menu-action", "new-draft")
  })

  it("forwards a validated desktop auth callback to the renderer", async () => {
    await readyApp()
    mocks.app.isReady.mockImplementation(() => true)
    const code = "a".repeat(43)
    const state = "b".repeat(43)
    fire("open-url", { preventDefault: vi.fn() }, `underleaf://auth?code=${code}&state=${state}`)
    win().emit("did-finish-load")
    getAuthListenerReadyHandler()({ sender: win().webContents })
    expect(win().webContents.send).toHaveBeenCalledWith("auth-complete", { code, state })
  })

  it("holds callbacks until the renderer installs its auth listener", async () => {
    await readyApp()
    mocks.app.isReady.mockImplementation(() => true)
    const code = "a".repeat(43)
    const state = "b".repeat(43)
    fire("open-url", { preventDefault: vi.fn() }, `underleaf://auth?code=${code}&state=${state}`)
    win().emit("did-finish-load")
    expect(win().webContents.send).not.toHaveBeenCalledWith("auth-complete", expect.anything())

    getAuthListenerReadyHandler()({ sender: win().webContents })
    expect(win().webContents.send).toHaveBeenCalledWith("auth-complete", { code, state })
  })

  it("rejects deep links that point outside authorized directories", async () => {
    await readyApp()
    mocks.app.isReady.mockImplementation(() => true)
    const evil = path.join(getTmpRoot(), "evil.underleaf")
    writeFileSync(evil, "{}")
    fire("open-url", { preventDefault: vi.fn() }, `underleaf://open?path=${encodeURIComponent(evil)}`)
    await flush()
    win().emit("did-finish-load")
    expect(win().webContents.send).not.toHaveBeenCalled()
    expect(existsSync(recentsFile())).toBe(false)
  })

  it("accepts deep links to files inside the documents directory", async () => {
    await readyApp()
    mocks.app.isReady.mockImplementation(() => true)
    const underleafDir = path.join(getDocsDir(), "Underleaf")
    mkdirSync(underleafDir, { recursive: true })
    const doc = path.join(underleafDir, "deep.underleaf")
    writeFileSync(doc, "{}")
    fire("open-url", { preventDefault: vi.fn() }, `underleaf://open?path=${encodeURIComponent(doc)}`)
    await flush()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("open-file-request", path.resolve(doc))
  })

  it("rejects open-file events for missing files", async () => {
    await readyApp()
    mocks.app.isReady.mockImplementation(() => true)
    fire("open-file", { preventDefault: vi.fn() }, path.join(getDocsDir(), "nope.underleaf"))
    await flush()
    win().emit("did-finish-load")
    expect(win().webContents.send).not.toHaveBeenCalled()
  })

  it("rejects open-file events for non-underleaf files", async () => {
    await readyApp()
    mocks.app.isReady.mockImplementation(() => true)
    const pdf = path.join(getDocsDir(), "doc.pdf")
    writeFileSync(pdf, "{}")
    fire("open-file", { preventDefault: vi.fn() }, pdf)
    await flush()
    win().emit("did-finish-load")
    expect(win().webContents.send).not.toHaveBeenCalled()
  })

  it("queues open-file events that arrive before ready and opens them after", async () => {
    let resolveReady: () => void = () => {}
    mocks.app.whenReady.mockImplementation(() => new Promise<void>((r) => (resolveReady = r)))
    await importMain()
    const filePath = path.join(getDocsDir(), "early.underleaf")
    writeFileSync(filePath, "{}")
    fire("open-file", { preventDefault: vi.fn() }, filePath)
    resolveReady()
    await flush()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("open-file-request", path.resolve(filePath))
  })
})

describe("lifecycle", () => {
  it("keeps running on macOS when all windows close", async () => {
    await importMain()
    fire("window-all-closed")
    expect(mocks.app.quit).not.toHaveBeenCalled()
  })

  it("quits on other platforms when all windows close", async () => {
    setPlatform("linux")
    await importMain()
    fire("window-all-closed")
    expect(mocks.app.quit).toHaveBeenCalled()
  })

  it("stops the terminal and destroys the tray on will-quit", async () => {
    await readyApp()
    const pty = makePty()
    mocks.ptySpawn.mockReturnValue(pty)
    await getIpcHandler()({ sender: win().webContents }, "start_terminal", undefined)
    fire("will-quit")
    expect(pty.kill).toHaveBeenCalled()
    expect(mocks.Tray.instances[0].destroy).toHaveBeenCalled()
  })
})

import { describe, it, expect, vi } from "vitest"
import path from "node:path"
import { existsSync } from "node:fs"
import { mainTestHarness } from "./main-test-harness.ts"

const {
  mocks,
  setPlatform,
  importMain,
  getIpcHandler,
  win,
  readyApp,
  getDocsDir,
} = mainTestHarness

describe("module bootstrap", () => {
  it("reports a lazy node-pty failure when the terminal is first opened", async () => {
    mocks.ptyModule.spawn = undefined
    await readyApp()
    await expect(
      getIpcHandler()({ sender: win().webContents }, "start_terminal", undefined),
    ).rejects.toThrow("node-pty failed to load")
  })

  it("names the app before any wiring happens", async () => {
    await importMain()
    expect(mocks.app.setName).toHaveBeenCalledWith("Underleaf")
    expect(mocks.app.setName.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.app.whenReady.mock.invocationCallOrder[0],
    )
  })

  it("skips the single-instance lock on macOS", async () => {
    await importMain()
    expect(mocks.app.requestSingleInstanceLock).not.toHaveBeenCalled()
  })

  it("requests the single-instance lock on other platforms", async () => {
    setPlatform("linux")
    await importMain()
    expect(mocks.app.requestSingleInstanceLock).toHaveBeenCalled()
  })

  it("quits immediately when the lock is denied", async () => {
    setPlatform("linux")
    mocks.app.requestSingleInstanceLock.mockImplementation(() => false)
    await importMain()
    expect(mocks.app.quit).toHaveBeenCalled()
    expect(mocks.app.whenReady).not.toHaveBeenCalled()
    expect(mocks.ipcMain.handle).not.toHaveBeenCalled()
  })
})

describe("startup wiring", () => {
  it("configures the updater with the generic feed", async () => {
    await readyApp()
    expect(mocks.autoUpdater.autoDownload).toBe(false)
    expect(mocks.autoUpdater.autoInstallOnAppQuit).toBe(true)
    expect(mocks.autoUpdater.setFeedURL).toHaveBeenCalledWith({
      provider: "generic",
      url: "https://underleaf.xyz/updates/",
    })
  })

  it("patches CORS on the default session", async () => {
    await readyApp()
    expect(mocks.session.defaultSession.webRequest.onHeadersReceived).toHaveBeenCalled()
  })


  it("registers the IPC handler wired to the real command context", async () => {
    await readyApp()
    const handler = getIpcHandler()
    const sender = win().webContents
    await expect(handler({ sender }, "get_documents_dir", undefined)).resolves.toBe(
      path.join(getDocsDir(), "Underleaf"),
    )
    expect(existsSync(path.join(getDocsDir(), "Underleaf"))).toBe(true)
    await expect(handler({ sender: { evil: true } }, "get_documents_dir", undefined)).rejects.toThrow(
      "Rejected: unexpected IPC sender",
    )
  })

  it("builds the app menu and the tray with the app icon", async () => {
    await readyApp()
    expect(mocks.Menu.setApplicationMenu).toHaveBeenCalledTimes(1)
    expect(mocks.nativeImage.createFromPath).toHaveBeenCalledWith(
      path.join("/mock/app", "electron", "icons", "icon.png"),
    )
    expect(mocks.image.resize).toHaveBeenCalledWith({ width: 16, height: 16 })
    expect(mocks.image.setTemplateImage).toHaveBeenCalledWith(true)
    expect(mocks.Tray.instances).toHaveLength(1)
    expect(mocks.Tray.instances[0].setToolTip).toHaveBeenCalledWith("Underleaf")
    expect(mocks.Tray.instances[0].setContextMenu).toHaveBeenCalled()
  })

  it("warns and skips the tray when the icon is missing", async () => {
    mocks.image.isEmpty.mockImplementation(() => true)
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    await readyApp()
    expect(mocks.Tray.instances).toHaveLength(0)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("tray icon not found"))
    warn.mockRestore()
  })

  it("registers the deep-link protocol only when packaged", async () => {
    await readyApp()
    expect(mocks.app.setAsDefaultProtocolClient).not.toHaveBeenCalled()

    mocks.app.isPackaged = true
    vi.resetModules()
    mocks.BrowserWindow.instances.length = 0
    await readyApp()
    expect(mocks.app.setAsDefaultProtocolClient).toHaveBeenCalledWith("underleaf")
  })

  it("warns when protocol registration fails", async () => {
    mocks.app.isPackaged = true
    mocks.app.setAsDefaultProtocolClient.mockImplementation(() => false)
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    await readyApp()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("failed to register"))
    warn.mockRestore()
  })

  it("loads the packaged dist file when packaged", async () => {
    mocks.app.isPackaged = true
    await readyApp()
    expect(win().loadFile).toHaveBeenCalledWith(expect.stringContaining("dist/index.html"))
  })

  it("loads ELECTRON_RENDERER_URL in dev when set", async () => {
    process.env.ELECTRON_RENDERER_URL = "http://localhost:9999"
    await readyApp()
    expect(win().loadURL).toHaveBeenCalledWith("http://localhost:9999")
  })

  it("falls back to the default vite URL in dev", async () => {
    await readyApp()
    expect(win().loadURL).toHaveBeenCalledWith("http://127.0.0.1:5173")
  })

  it("creates a sandboxed, isolated window with the preload script", async () => {
    await readyApp()
    const opts = win().opts
    expect(opts.webPreferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    })
    expect((opts.webPreferences as any).preload).toMatch(/preload\.cjs$/)
    expect(opts.show).toBe(false)
  })

  it("keeps the window opaque on non-mac platforms", async () => {
    setPlatform("linux")
    await readyApp()
    expect(win().opts.vibrancy).toBeUndefined()
  })
})

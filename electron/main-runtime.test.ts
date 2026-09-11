import { describe, it, expect } from "vitest"
import { mainTestHarness } from "./main-test-harness.ts"

const {
  mocks,
  setPlatform,
  fire,
  win,
  getIpcHandler,
  makePty,
  readyApp,
} = mainTestHarness

describe("window and system ports", () => {
  it("drives the progress bar from set_export_progress", async () => {
    await readyApp()
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "set_export_progress", { active: true })
    expect(win().setProgressBar).toHaveBeenCalledWith(2, { mode: "indeterminate" })
    await handler({ sender: win().webContents }, "set_export_progress", { active: false })
    expect(win().setProgressBar).toHaveBeenCalledWith(-1)
  })

  it("updates the dock badge on macOS", async () => {
    await readyApp()
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "set_agent_badge", { count: 3 })
    expect(mocks.app.dock.setBadge).toHaveBeenCalledWith("3")
    await handler({ sender: win().webContents }, "set_agent_badge", { count: 0 })
    expect(mocks.app.dock.setBadge).toHaveBeenCalledWith("")
  })

  it("never touches the dock on non-mac platforms", async () => {
    setPlatform("linux")
    await readyApp()
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "set_agent_badge", { count: 3 })
    expect(mocks.app.dock.setBadge).not.toHaveBeenCalled()
  })

  it("syncs the native theme", async () => {
    await readyApp()
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "set_native_theme", { theme: "dark" })
    expect(mocks.nativeTheme.themeSource).toBe("dark")
    await expect(handler({ sender: win().webContents }, "set_native_theme", { theme: "midnight" })).rejects.toThrow(
      'Missing or invalid "theme" argument',
    )
  })

  it("syncs menu state to the native menu", async () => {
    await readyApp()
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "set_menu_state", { state: { "page-numbers": true } })
    expect(mocks.menuState.current?.getMenuItemById).toHaveBeenCalledWith("page-numbers")
  })

  it("falls back to the default accent color when the system value is unavailable", async () => {
    await readyApp()
    mocks.systemPreferences.getAccentColor.mockImplementation(() => {
      throw new Error("no accent")
    })
    const handler = getIpcHandler()
    await expect(handler({ sender: win().webContents }, "get_accent_color", undefined)).resolves.toBe("#0a84ff")
  })

  it("restores and focuses a minimized window on activate", async () => {
    await readyApp()
    win().isMinimized.mockReturnValue(true)
    fire("activate")
    expect(win().restore).toHaveBeenCalled()
    expect(win().show).toHaveBeenCalled()
    expect(win().focus).toHaveBeenCalled()
  })

  it("recreates the window on activate when it was closed", async () => {
    await readyApp()
    win().emit("closed")
    expect(mocks.BrowserWindow.instances).toHaveLength(1)
    fire("activate")
    expect(mocks.BrowserWindow.instances).toHaveLength(2)
    expect(win().loadURL).toHaveBeenCalled()
  })
})

describe("notifications", () => {
  it("suppresses notifications while the window is focused", async () => {
    await readyApp()
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "notify", { title: "T", body: "B" })
    expect(mocks.Notification.instances).toHaveLength(0)
  })

  it("shows a notification when the window is not focused", async () => {
    await readyApp()
    win().isFocused.mockReturnValue(false)
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "notify", { title: "Done", body: "Exported" })
    expect(mocks.Notification.instances).toHaveLength(1)
    expect(mocks.Notification.instances[0].opts).toEqual({ title: "Done", body: "Exported" })
    expect(mocks.Notification.instances[0].show).toHaveBeenCalled()
  })

  it("focuses the window when a notification is clicked", async () => {
    await readyApp()
    win().isFocused.mockReturnValue(false)
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "notify", { title: "T", body: "B" })
    mocks.Notification.instances[0].handlers["click"]()
    expect(win().show).toHaveBeenCalled()
    expect(win().focus).toHaveBeenCalled()
  })

  it("is a no-op when notifications are unsupported", async () => {
    await readyApp()
    win().isFocused.mockReturnValue(false)
    mocks.Notification.isSupported.mockImplementation(() => false)
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "notify", { title: "T", body: "B" })
    expect(mocks.Notification.instances).toHaveLength(0)
  })
})

describe("terminal integration", () => {
  it("spawns the user shell through the real pty port", async () => {
    await readyApp()
    const pty = makePty()
    mocks.ptySpawn.mockReturnValue(pty)
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "start_terminal", undefined)
    expect(mocks.ptySpawn).toHaveBeenCalledWith(
      process.env.SHELL || "/bin/zsh",
      [],
      expect.objectContaining({ name: "xterm-256color", cols: 80, rows: 24 }),
    )
    await handler({ sender: win().webContents }, "write_terminal", { data: "ls\n" })
    expect(pty.write).toHaveBeenCalledWith("ls\n")
  })

  it("rejects terminal writes when the shell is not running", async () => {
    await readyApp()
    const handler = getIpcHandler()
    await expect(handler({ sender: win().webContents }, "write_terminal", { data: "ls\n" })).rejects.toThrow(
      "Terminal is not running",
    )
  })
})

describe("updater integration", () => {
  it("reports updates through the real updater port", async () => {
    await readyApp()
    mocks.autoUpdater.checkForUpdates.mockResolvedValue({ updateInfo: { version: "1.2.3" } })
    const handler = getIpcHandler()
    await expect(handler({ sender: win().webContents }, "check_for_updates", undefined)).resolves.toEqual({
      available: true,
      version: "1.2.3",
    })
  })

  it("reports no update when checkForUpdates returns null", async () => {
    await readyApp()
    mocks.autoUpdater.checkForUpdates.mockResolvedValue(null)
    const handler = getIpcHandler()
    await expect(handler({ sender: win().webContents }, "check_for_updates", undefined)).resolves.toEqual({
      available: false,
      version: null,
    })
  })

  it("downloads and quits to install", async () => {
    await readyApp()
    const handler = getIpcHandler()
    await handler({ sender: win().webContents }, "install_update", undefined)
    expect(mocks.autoUpdater.downloadUpdate).toHaveBeenCalled()
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalled()
  })

  it("wraps updater failures", async () => {
    await readyApp()
    mocks.autoUpdater.checkForUpdates.mockRejectedValue(new Error("no feed"))
    const handler = getIpcHandler()
    await expect(handler({ sender: win().webContents }, "check_for_updates", undefined)).rejects.toThrow(
      "Failed to check for updates: no feed",
    )
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import path from "node:path"
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"

const mocks = vi.hoisted(() => {
  const paths = { userData: "", documents: "" }

  const appHandlers: Record<string, (...args: unknown[]) => void> = {}
  const app = {
    setName: vi.fn(),
    requestSingleInstanceLock: vi.fn(() => true),
    quit: vi.fn(),
    isReady: vi.fn(() => false),
    isPackaged: false,
    getPath: vi.fn((name: string) => (name === "userData" ? paths.userData : paths.documents)),
    getAppPath: vi.fn(() => "/mock/app"),
    addRecentDocument: vi.fn(),
    clearRecentDocuments: vi.fn(),
    setAsDefaultProtocolClient: vi.fn(() => true),
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      appHandlers[event] = handler
    }),
    whenReady: vi.fn(() => Promise.resolve()),
    dock: { setBadge: vi.fn() },
  }

  const windowEvents = new WeakMap<object, Record<string, (...args: unknown[]) => void>>()
  class BrowserWindow {
    static instances: BrowserWindow[] = []
    opts: Record<string, unknown>
    webContents: {
      send: ReturnType<typeof vi.fn>
      once: ReturnType<typeof vi.fn>
      on: ReturnType<typeof vi.fn>
      cut: ReturnType<typeof vi.fn>
      copy: ReturnType<typeof vi.fn>
      paste: ReturnType<typeof vi.fn>
      selectAll: ReturnType<typeof vi.fn>
      replaceMisspelling: ReturnType<typeof vi.fn>
      session: { addWordToSpellCheckerDictionary: ReturnType<typeof vi.fn> }
      setWindowOpenHandler: ReturnType<typeof vi.fn>
    }
    isMinimized = vi.fn(() => false)
    isFocused = vi.fn(() => true)
    show = vi.fn()
    restore = vi.fn()
    focus = vi.fn()
    setProgressBar = vi.fn()
    loadFile = vi.fn(() => Promise.resolve())
    loadURL = vi.fn(() => Promise.resolve())
    constructor(opts: Record<string, unknown>) {
      this.opts = opts
      BrowserWindow.instances.push(this)
      const events: Record<string, (...args: unknown[]) => void> = {}
      windowEvents.set(this, events)
      this.webContents = {
        send: vi.fn(),
        once: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
          events[event] = cb
        }),
        on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
          events[event] = cb
        }),
        cut: vi.fn(),
        copy: vi.fn(),
        paste: vi.fn(),
        selectAll: vi.fn(),
        replaceMisspelling: vi.fn(),
        setWindowOpenHandler: vi.fn(),
        session: { addWordToSpellCheckerDictionary: vi.fn(() => Promise.resolve()) },
      }
    }
    once(event: string, cb: (...args: unknown[]) => void) {
      windowEvents.get(this)![event] = cb
    }
    on(event: string, cb: (...args: unknown[]) => void) {
      windowEvents.get(this)![event] = cb
    }
    emit(event: string, ...args: unknown[]) {
      windowEvents.get(this)?.[event]?.(...args)
    }
  }

  const menuState: {
    current: null | { template: unknown[]; getMenuItemById: ReturnType<typeof vi.fn> }
  } = { current: null }
  const Menu = {
    setApplicationMenu: vi.fn((menu: unknown) => {
      menuState.current = menu as typeof menuState.current
    }),
    buildFromTemplate: vi.fn((template: unknown[]) => ({
      template,
      popup: vi.fn(),
      getMenuItemById: vi.fn(),
    })),
    getApplicationMenu: vi.fn(() => menuState.current),
  }

  class Tray {
    static instances: Tray[] = []
    setToolTip = vi.fn()
    setContextMenu = vi.fn()
    on = vi.fn()
    destroy = vi.fn()
    constructor() {
      Tray.instances.push(this)
    }
  }

  class Notification {
    static instances: Notification[] = []
    static isSupported = vi.fn(() => true)
    handlers: Record<string, () => void> = {}
    opts: { title: string; body: string }
    show = vi.fn()
    constructor(opts: { title: string; body: string }) {
      this.opts = opts
      Notification.instances.push(this)
    }
    on = vi.fn((event: string, cb: () => void) => {
      this.handlers[event] = cb
    })
  }

  const image = {
    isEmpty: vi.fn(() => false),
    resize: vi.fn(function (this: unknown) {
      return this
    }),
    setTemplateImage: vi.fn(),
  }

  const ptySpawn = vi.fn()
  const ptyModule: { spawn: unknown } = { spawn: ptySpawn }

  return {
    paths,
    app,
    appHandlers,
    BrowserWindow,
    Menu,
    menuState,
    Tray,
    Notification,
    image,
    ptySpawn,
    ptyModule,
    dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
    ipcMain: { handle: vi.fn() },
    nativeImage: { createFromPath: vi.fn(() => image) },
    nativeTheme: { themeSource: "system" as string },
    session: { defaultSession: { webRequest: { onHeadersReceived: vi.fn() } } },
    shell: { openExternal: vi.fn() },
    systemPreferences: { getAccentColor: vi.fn(() => "#0a84ff") },
    autoUpdater: {
      autoDownload: true,
      autoInstallOnAppQuit: false,
      setFeedURL: vi.fn(),
      checkForUpdates: vi.fn(),
      downloadUpdate: vi.fn(),
      quitAndInstall: vi.fn(),
    },
  }
})

vi.mock("electron", () => ({
  app: mocks.app,
  BrowserWindow: mocks.BrowserWindow,
  dialog: mocks.dialog,
  ipcMain: mocks.ipcMain,
  Menu: mocks.Menu,
  nativeImage: mocks.nativeImage,
  nativeTheme: mocks.nativeTheme,
  Notification: mocks.Notification,
  session: mocks.session,
  shell: mocks.shell,
  systemPreferences: mocks.systemPreferences,
  Tray: mocks.Tray,
}))

vi.mock("electron-updater", () => ({ autoUpdater: mocks.autoUpdater }))

vi.mock("node-pty", () => ({ default: mocks.ptyModule }))

const REAL_PLATFORM = process.platform
const REAL_ARGV = process.argv

let tmpRoot = ""
let userDataDir = ""
let docsDir = ""

function setPlatform(platform: NodeJS.Platform) {
  Object.defineProperty(process, "platform", { value: platform, configurable: true })
}

function setArgv(argv: string[]) {
  Object.defineProperty(process, "argv", { value: argv, configurable: true })
}

async function importMain() {
  return import("./main.ts")
}

async function flush() {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
}

function win(): InstanceType<typeof mocks.BrowserWindow> {
  return mocks.BrowserWindow.instances[mocks.BrowserWindow.instances.length - 1]
}

function getIpcHandler(): (event: { sender: unknown }, cmd: unknown, args: unknown) => Promise<unknown> {
  const call = mocks.ipcMain.handle.mock.calls.find(([channel]) => channel === "desktop:invoke")
  if (!call) throw new Error("IPC handler was never registered")
  return call[1] as (event: { sender: unknown }, cmd: unknown, args: unknown) => Promise<unknown>
}

function getAuthListenerReadyHandler(): (event: { sender: unknown }) => void {
  const call = mocks.ipcMain.handle.mock.calls.find(([channel]) => channel === "desktop:auth-listener-ready")
  if (!call) throw new Error("Auth listener-ready handler was never registered")
  return call[1] as (event: { sender: unknown }) => void
}

function fire(event: string, ...args: unknown[]) {
  const handler = mocks.appHandlers[event]
  if (!handler) throw new Error(`No handler registered for "${event}"`)
  handler(...args)
}

function latestTemplate(): any[] {
  const lastMenu = mocks.Menu.setApplicationMenu.mock.calls.at(-1)?.[0] as any
  return (lastMenu?.template ?? []) as any[]
}

function openRecentEntries(): any[] {
  const template = latestTemplate()
  const fileMenu = template.find((e: any) => e.label === "File")
  const openRecent = (fileMenu?.submenu ?? []).find((e: any) => e.label === "Open Recent")
  return (openRecent?.submenu ?? []) as any[]
}

function makePty() {
  return { onData: vi.fn(), onExit: vi.fn(), kill: vi.fn(), write: vi.fn(), resize: vi.fn() }
}

function recentsFile() {
  return path.join(userDataDir, "recents.json")
}

async function readyApp() {
  await importMain()
  await flush()
  win().emit("ready-to-show")
  await flush()
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  tmpRoot = mkdtempSync(path.join(tmpdir(), "main-test-"))
  userDataDir = path.join(tmpRoot, "userData")
  docsDir = path.join(tmpRoot, "documents")
  mkdirSync(userDataDir, { recursive: true })
  mkdirSync(docsDir, { recursive: true })
  mocks.paths.userData = userDataDir
  mocks.paths.documents = docsDir
  mocks.app.requestSingleInstanceLock.mockImplementation(() => true)
  mocks.app.isReady.mockImplementation(() => false)
  mocks.app.whenReady.mockImplementation(() => Promise.resolve())
  mocks.app.isPackaged = false
  mocks.image.isEmpty.mockImplementation(() => false)
  mocks.Notification.isSupported.mockImplementation(() => true)
  mocks.systemPreferences.getAccentColor.mockImplementation(() => "#0a84ff")
  mocks.ptyModule.spawn = mocks.ptySpawn
  mocks.menuState.current = null
  mocks.BrowserWindow.instances.length = 0
  mocks.Tray.instances.length = 0
  mocks.Notification.instances.length = 0
  mocks.nativeTheme.themeSource = "system"
  mocks.dialog.showOpenDialog.mockImplementation(async () => ({ canceled: true, filePaths: [] }))
  mocks.dialog.showSaveDialog.mockImplementation(async () => ({ canceled: true }))
  for (const key of Object.keys(mocks.appHandlers)) delete mocks.appHandlers[key]
  delete process.env.ELECTRON_RENDERER_URL
})

afterEach(() => {
  rmSync(tmpRoot, { recursive: true, force: true })
  setPlatform(REAL_PLATFORM)
  setArgv(REAL_ARGV)
  delete process.env.ELECTRON_RENDERER_URL
})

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
      path.join(docsDir, "Underleaf"),
    )
    expect(existsSync(path.join(docsDir, "Underleaf"))).toBe(true)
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
    const filePath = path.join(docsDir, "incoming.underleaf")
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

describe("startup files, deep links, and second instances", () => {
  it("opens a cold-start file argument on non-mac platforms", async () => {
    setPlatform("linux")
    const filePath = path.join(docsDir, "argv.underleaf")
    writeFileSync(filePath, "{}")
    setArgv(["electron", ".", filePath])
    await readyApp()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("open-file-request", path.resolve(filePath))
  })

  it("matches file arguments case-insensitively", async () => {
    setPlatform("linux")
    const filePath = path.join(docsDir, "doc.UNDERLEAF")
    writeFileSync(filePath, "{}")
    setArgv(["electron", ".", filePath])
    await readyApp()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("open-file-request", path.resolve(filePath))
  })

  it("ignores startup argv on macOS", async () => {
    const filePath = path.join(docsDir, "ignored.underleaf")
    writeFileSync(filePath, "{}")
    setArgv(["electron", ".", filePath])
    await readyApp()
    win().emit("did-finish-load")
    expect(win().webContents.send).not.toHaveBeenCalled()
  })

  it("second-instance forwards a file argument and focuses the window", async () => {
    await readyApp()
    const filePath = path.join(docsDir, "second.underleaf")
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
    const evil = path.join(tmpRoot, "evil.underleaf")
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
    const underleafDir = path.join(docsDir, "Underleaf")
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
    fire("open-file", { preventDefault: vi.fn() }, path.join(docsDir, "nope.underleaf"))
    await flush()
    win().emit("did-finish-load")
    expect(win().webContents.send).not.toHaveBeenCalled()
  })

  it("rejects open-file events for non-underleaf files", async () => {
    await readyApp()
    mocks.app.isReady.mockImplementation(() => true)
    const pdf = path.join(docsDir, "doc.pdf")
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
    const filePath = path.join(docsDir, "early.underleaf")
    writeFileSync(filePath, "{}")
    fire("open-file", { preventDefault: vi.fn() }, filePath)
    resolveReady()
    await flush()
    win().emit("did-finish-load")
    expect(win().webContents.send).toHaveBeenCalledWith("open-file-request", path.resolve(filePath))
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

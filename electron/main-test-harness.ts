import { afterEach, beforeEach, vi } from "vitest"
import path from "node:path"
import { mkdtempSync, rmSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"

const createMocks = vi.hoisted(() => {
  return () => {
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
  }
})

let mocks = createMocks()

vi.mock("electron", () => ({
  get app() { return mocks.app },
  get BrowserWindow() { return mocks.BrowserWindow },
  get dialog() { return mocks.dialog },
  get ipcMain() { return mocks.ipcMain },
  get Menu() { return mocks.Menu },
  get nativeImage() { return mocks.nativeImage },
  get nativeTheme() { return mocks.nativeTheme },
  get Notification() { return mocks.Notification },
  get session() { return mocks.session },
  get shell() { return mocks.shell },
  get systemPreferences() { return mocks.systemPreferences },
  get Tray() { return mocks.Tray },
}))

vi.mock("electron-updater", () => ({ get autoUpdater() { return mocks.autoUpdater } }))
vi.mock("node-pty", () => ({ get default() { return mocks.ptyModule } }))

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
  mocks = createMocks()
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

const mocksProxy = new Proxy({} as typeof mocks, {
  get: (_target, property: string | symbol) => Reflect.get(mocks, property),
  set: (_target, property: string | symbol, value: unknown) => Reflect.set(mocks, property, value),
})

export const mainTestHarness = Object.freeze({
  mocks: mocksProxy,
  setPlatform,
  setArgv,
  importMain,
  flush,
  win,
  getIpcHandler,
  getAuthListenerReadyHandler,
  fire,
  latestTemplate,
  openRecentEntries,
  makePty,
  recentsFile,
  readyApp,
  getTmpRoot: () => tmpRoot,
  getDocsDir: () => docsDir,
})

export type MainTestHarness = typeof mainTestHarness

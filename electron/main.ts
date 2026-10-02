import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  Notification,
  session,
  shell,
  systemPreferences,
} from "electron"
import { mkdirSync, promises as fsp, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { createCodeRunManager } from "./code-run.ts"
import {
  DEFAULT_ACCENT,
  normalizeAccentColor,
} from "./commands/appearance.ts"
import { PathAuthorizer, type CommandContext, type DialogPort, type FileSystemPort, type MenuPort, type NotifierPort, type OpenFilePort, type PtyPort, type RecentsPort, type SystemPort, type UpdaterPort, type WindowPort } from "./command-context.ts"
import { buildMenuTemplate } from "./menu.ts"
import { registerIpcHandlers } from "./ipc.ts"
import { patchApiCors } from "./cors-patch.ts"
import { createPtyPort, type PtyLike } from "./pty-session.ts"
import type { TrayLike } from "./tray.ts"
import { setupSystemTray as wireSystemTray } from "./tray-wiring.ts"
import { openFilePath } from "./open-file.ts"
import { DEEP_LINK_PROTOCOL } from "./url-scheme.ts"
import { buildContextMenuTemplate } from "./context-menu.ts"
import { externalHttpUrl, isTrustedRendererNavigation } from "./navigation.ts"
import { DESKTOP_AUTH_LISTENER_READY_CHANNEL } from "../src/lib/desktop-contract.ts"
import { createUpdaterPort, configureUpdater as configureNativeUpdater } from "./updater.ts"
import { createRecentsStore } from "./recents.ts"
import { createDeepLinkRouter } from "./deep-link-router.ts"
import { createCodeRunService } from "./code-run-service.ts"
import { createCapabilityFileService } from "./file-service.ts"
import { createBrowserWindowFactory, type DesktopWindow } from "./window-factory.ts"
import { createRendererEventPort } from "./renderer-events.ts"
import { replaceFilePreservingMode } from "./atomic-file.ts"
import { withFileLock } from "./file-lock.ts"
import { startMainLifecycle, type AppLifecyclePort } from "./main-lifecycle.ts"

// Name the app properly for the About panel / macOS menu (affects userData
// path: ~/Library/Application Support/Underleaf). Must run before ready.
app.setName("Underleaf")

const appStartTime = performance.now()

// ── State ───────────────────────────────────────────────────

const IS_MAC = process.platform === "darwin"

let mainWindow: BrowserWindow | null = null
let rendererReady = false
let tray: TrayLike | null = null
let commandContext: CommandContext | null = null
let currentMenuState: Record<string, boolean> = {}
let nativeChromeInitialized = false

const pendingOpenFiles: string[] = []
const pendingRendererFiles: string[] = []
const pendingMenuActions: string[] = []
let authListenerReady = false

const rendererEvents = createRendererEventPort(() => mainWindow?.webContents ?? null)

const fsPort: FileSystemPort = {
  withFileLock,
  readFileText: (filePath) => fsp.readFile(filePath, "utf8"),
  writeFileText: (filePath, data) => fsp.writeFile(filePath, data, "utf8"),
  replaceFile: (sourcePath, destinationPath) => replaceFilePreservingMode(fsp, sourcePath, destinationPath),
  writeFileTextExclusive: async (filePath, data) => {
    const handle = await fsp.open(filePath, "wx")
    try { await handle.writeFile(data, "utf8"); await handle.sync() } finally { await handle.close() }
    const directory = await fsp.open(path.dirname(filePath), "r")
    try { await directory.sync() } finally { await directory.close() }
  },
  listFileNames: async (dir) => {
    const entries = await fsp.readdir(dir, { withFileTypes: true })
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name)
  },
  unlink: (filePath) => fsp.unlink(filePath),
  rm: (filePath, options) => fsp.rm(filePath, options),
  mkdirSync: (dir) => mkdirSync(dir, { recursive: true }),
  stat: async (filePath) => {
    try {
      const stat = await fsp.stat(filePath)
      return { isFile: stat.isFile() }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
      throw error
    }
  },
}

function setupMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      buildMenuTemplate(sendMenuAction, {
        state: currentMenuState,
        recents: recentsPort.list(),
        onOpenRecent: (filePath) => {
          void processOpenPath(filePath, { trust: true })
        },
        onClearRecents: () => recentsPort.clear(),
      }),
    ),
  )
}

const recentsPort: RecentsPort = createRecentsStore(
  {
    read: () => {
      try { return readFileSync(path.join(app.getPath("userData"), "recents.json"), "utf8") }
      catch { return null }
    },
    write: (value) => {
      try { writeFileSync(path.join(app.getPath("userData"), "recents.json"), value) }
      catch { /* convenience state */ }
    },
    addRecentDocument: (filePath) => app.addRecentDocument(filePath),
    clearRecentDocuments: () => app.clearRecentDocuments(),
  },
  { resolve: path.resolve, onChange: () => setupMenu() },
)

const dialogPort: DialogPort = {
  hasWindow: () => mainWindow !== null,
  showOpenDialog: async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Open Underleaf Document",
      properties: ["openFile"],
      filters: [
        { name: "Underleaf Documents", extensions: ["underleaf"] },
        { name: "All Files", extensions: ["*"] },
      ],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = result.filePaths[0]
    recentsPort.push(picked)
    return picked
  },
  showSaveDialog: async (defaultPath) => {
    if (!mainWindow) return null
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Save Underleaf Document",
      defaultPath,
      filters: [{ name: "Underleaf Documents", extensions: ["underleaf"] }],
    })
    if (result.canceled || !result.filePath) return null
    recentsPort.push(result.filePath)
    return result.filePath
  },
}

const systemPort: SystemPort = {
  getPath: (name) => app.getPath(name),
  shell: process.env.SHELL || "/bin/zsh",
  openExternal: (url) => shell.openExternal(url),
  // macOS only; falls back to the default accent so the renderer never sees an error.
  getAccentColor: () => {
    try {
      return normalizeAccentColor(systemPreferences.getAccentColor())
    } catch {
      return DEFAULT_ACCENT
    }
  },
}

function createLazyPtyPort(): PtyPort {
  let port: PtyPort | null = null
  let startGeneration = 0
  return {
    isRunning: () => port?.isRunning() ?? false,
    start: async () => {
      const generation = ++startGeneration
      if (port) {
        await port.start()
        return
      }
      const { default: pty } = await import("node-pty")
      if (generation !== startGeneration) return
      if (!pty || typeof pty.spawn !== "function") throw new Error("node-pty failed to load")
      port = createPtyPort(
        (shell): PtyLike => pty.spawn(shell, [], {
          name: "xterm-256color",
          cols: 80,
          rows: 24,
          env: { ...process.env, TERM: "xterm-256color" },
        }) as PtyLike,
        systemPort.shell,
        (channel, payload) => rendererEvents.send(channel, payload),
      )
      port.start()
    },
    stop: () => {
      startGeneration += 1
      port?.stop()
    },
    write: (data) => port?.write(data),
    resize: (cols, rows) => port?.resize(cols, rows),
  }
}

const ptyPort = createLazyPtyPort()

const loadAutoUpdater = () => import("electron-updater").then(({ autoUpdater }) => autoUpdater)
const updaterPort: UpdaterPort = createUpdaterPort(loadAutoUpdater)

const menuPort: MenuPort = {
  setChecked: (id, checked) => {
    if (currentMenuState[id] === checked) return
    currentMenuState[id] = checked
    const item = Menu.getApplicationMenu()?.getMenuItemById(id)
    if (item) item.checked = checked
  },
}

const notifierPort: NotifierPort = {
  show: (title, body) => {
    if (!Notification.isSupported()) return
    // Don't interrupt a user who is actively looking at the app.
    if (mainWindow?.isFocused()) return
    const notification = new Notification({ title, body })
    notification.on("click", () => windowPort.showAndFocus())
    notification.show()
  },
}

const windowPort: WindowPort = {
  setExportProgress: (active) => {
    if (!mainWindow) return
    if (active) {
      mainWindow.setProgressBar(2, { mode: "indeterminate" })
    } else {
      mainWindow.setProgressBar(-1)
    }
  },
  setAgentBadge: (count) => {
    if (!IS_MAC) return
    app.dock?.setBadge(count > 0 ? String(count) : "")
  },
  showAndFocus: () => {
    if (!mainWindow) {
      createWindow()
      return
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  },
}

const openFilePort: OpenFilePort = {
  send: (filePath) => {
    if (!mainWindow) {
      createWindow()
    }
    if (!mainWindow || !rendererReady) {
      pendingRendererFiles.push(filePath)
      return
    }
    rendererEvents.send("open-file-request", filePath)
  },
}

function sendMenuAction(action: string): void {
  if (!mainWindow) {
    createWindow()
  }
  if (!mainWindow || !rendererReady) {
    pendingMenuActions.push(action)
    return
  }
  rendererEvents.send("menu-action", action)
}

async function processOpenPath(raw: unknown, opts: { trust: boolean }): Promise<void> {
  if (!commandContext) {
    if (typeof raw === "string") pendingOpenFiles.push(raw)
    return
  }
  await openFilePath(commandContext, raw, opts)
}

const deepLinkRouter = createDeepLinkRouter({
  isAppReady: () => app.isReady(),
  isRendererReady: () => rendererReady,
  isAuthListenerReady: () => authListenerReady,
  showAndFocus: () => windowPort.showAndFocus(),
  openPath: (filePath) => processOpenPath(filePath, { trust: false }),
  sendMenuAction,
  sendAuth: (callback) => rendererEvents.send("auth-complete", callback),
})

function findArgvTarget(argv: string[]): string | null {
  for (const arg of argv) {
    if (typeof arg !== "string" || arg === "") continue
    if (arg.startsWith(`${DEEP_LINK_PROTOCOL}://`)) return arg
    if (arg.toLowerCase().endsWith(".underleaf")) return arg
  }
  return null
}

function handleArgvTarget(target: string): void {
  if (target.startsWith(`${DEEP_LINK_PROTOCOL}://`)) {
    deepLinkRouter.accept(target)
  } else {
    void processOpenPath(target, { trust: true })
  }
}

function drainPendingOpenFiles(): void {
  for (const filePath of pendingOpenFiles.splice(0)) {
    void processOpenPath(filePath, { trust: true })
  }
  deepLinkRouter.drain()
}

function initializeNativeChrome(): void {
  if (nativeChromeInitialized) return
  nativeChromeInitialized = true
  setupMenu()
  tray = wireSystemTray(sendMenuAction, () => windowPort.showAndFocus(), IS_MAC)
}

const createWindow = createBrowserWindowFactory({
  create: (options) => new BrowserWindow(options as Electron.BrowserWindowConstructorOptions) as unknown as DesktopWindow,
  packaged: app.isPackaged,
  packagedRendererPath: path.join(__dirname, "..", "dist", "index.html"),
  rendererUrl: process.env.ELECTRON_RENDERER_URL ?? "http://127.0.0.1:5173",
  trustedRendererUrl: app.isPackaged
    ? pathToFileURL(path.join(__dirname, "..", "dist", "index.html")).href
    : (process.env.ELECTRON_RENDERER_URL ?? "http://127.0.0.1:5173"),
  preloadPath: path.join(__dirname, "preload.cjs"),
  isMac: IS_MAC,
  isTrustedNavigation: (url) => isTrustedRendererNavigation(
    url,
    app.isPackaged
      ? pathToFileURL(path.join(__dirname, "..", "dist", "index.html")).href
      : (process.env.ELECTRON_RENDERER_URL ?? "http://127.0.0.1:5173"),
  ),
  externalHttpUrl,
  openExternal: (url) => { void shell.openExternal(url) },
  onReadyToShow: () => {
    console.info(`[main] ready-to-show ${Math.round(performance.now() - appStartTime)}ms`)
    initializeNativeChrome()
    void configureNativeUpdater(loadAutoUpdater)
  },
  onStartLoading: (window) => {
    if (mainWindow === window) authListenerReady = false
  },
  onRendererReady: (window) => {
    mainWindow = window as unknown as BrowserWindow
    rendererReady = true
    console.info(`[main] editor-renderer-ready ${Math.round(performance.now() - appStartTime)}ms`)
    for (const filePath of pendingRendererFiles.splice(0)) rendererEvents.send("open-file-request", filePath)
    for (const action of pendingMenuActions.splice(0)) rendererEvents.send("menu-action", action)
    deepLinkRouter.drain()
  },
  onClosed: (window) => {
    if (mainWindow === window) mainWindow = null
    rendererReady = false
    authListenerReady = false
  },
  onCreated: (window) => {
    mainWindow = window as unknown as BrowserWindow
    rendererReady = false
    authListenerReady = false
    window.webContents.on("context-menu", (_event, params) => {
      const template = buildContextMenuTemplate(
        { misspelledWord: params.misspelledWord, dictionarySuggestions: params.dictionarySuggestions, editFlags: params.editFlags },
        {
          correct: (word) => { window.webContents.replaceMisspelling(word) },
          addToDictionary: (word) => { window.webContents.session.addWordToSpellCheckerDictionary(word) },
          cut: () => window.webContents.cut(),
          copy: () => window.webContents.copy(),
          paste: () => window.webContents.paste(),
          selectAll: () => window.webContents.selectAll(),
        },
      )
      if (template.length > 0 && mainWindow) Menu.buildFromTemplate(template).popup({ window: mainWindow })
    })
  },
})

const appLifecyclePort: AppLifecyclePort = {
  requestSingleInstanceLock: () => app.requestSingleInstanceLock(),
  quit: () => app.quit(),
  whenReady: () => app.whenReady(),
  setAsDefaultProtocolClient: (protocol) => app.setAsDefaultProtocolClient(protocol),
  onSecondInstance: (listener) => {
    app.on("second-instance", (_event, argv) => listener(argv))
  },
  onOpenFile: (listener) => {
    app.on("open-file", (event, filePath) => listener(event, filePath))
  },
  onOpenUrl: (listener) => {
    app.on("open-url", (event, url) => listener(event, url))
  },
  onWindowAllClosed: (listener) => {
    app.on("window-all-closed", listener)
  },
  onActivate: (listener) => {
    app.on("activate", listener)
  },
  onWillQuit: (listener) => {
    app.on("will-quit", listener)
  },
}

startMainLifecycle({
  app: appLifecyclePort,
  isMac: IS_MAC,
  isPackaged: app.isPackaged,
  protocol: DEEP_LINK_PROTOCOL,
  argv: () => process.argv,
  findArgvTarget,
  handleArgvTarget,
  openFile: (filePath) => {
    if (app.isReady()) void processOpenPath(filePath, { trust: true })
    else pendingOpenFiles.push(filePath)
  },
  openUrl: (url) => deepLinkRouter.accept(url),
  showAndFocus: () => windowPort.showAndFocus(),
  initializeReady: () => {
    patchApiCors(session.defaultSession.webRequest)

    commandContext = {
      fs: fsPort,
      dialogs: dialogPort,
      system: systemPort,
      pty: ptyPort,
      runs: createCodeRunManager(),
      codeRuns: createCodeRunService(),
      send: (channel, payload) => rendererEvents.send(channel, payload),
      updater: updaterPort,
      theme: {
        setThemeSource: (theme) => {
          nativeTheme.themeSource = theme
        },
      },
      menu: menuPort,
      notifier: notifierPort,
      window: windowPort,
      recents: recentsPort,
      openFile: openFilePort,
      authorizer: new PathAuthorizer(
        path.join(app.getPath("documents"), "Underleaf"),
        app.getPath("userData"),
      ),
      runsDir: path.join(app.getPath("documents"), "Underleaf", "Runs"),
      fileService: createCapabilityFileService({
        roots: [path.join(app.getPath("documents"), "Underleaf"), app.getPath("userData")],
        fs: fsPort,
      }),
    }
    registerIpcHandlers(ipcMain, commandContext, () => mainWindow?.webContents ?? null)
    ipcMain.handle(DESKTOP_AUTH_LISTENER_READY_CHANNEL, (event) => {
      if (!mainWindow || event.sender !== mainWindow.webContents) return
      authListenerReady = true
      deepLinkRouter.drain()
    })

  },
  createWindow,
  drainPendingOpenFiles,
  dispose: () => {
  commandContext?.codeRuns?.disposeAll()
  ptyPort.stop()
  tray?.destroy()
  },
  warn: (message) => console.warn(message),
})

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  session,
  shell,
  systemPreferences,
  Tray,
} from "electron"
import { mkdirSync, promises as fsp, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { createCodeRunManager } from "./code-run.ts"
import {
  PathAuthorizer,
  type CommandContext,
  type DialogPort,
  type FileSystemPort,
  type MenuPort,
  type NotifierPort,
  type OpenFilePort,
  type PtyPort,
  type RecentsPort,
  type SystemPort,
  type UpdaterPort,
  type WindowPort,
  DEFAULT_ACCENT,
  normalizeAccentColor,
} from "./commands.ts"
import { buildMenuTemplate } from "./menu.ts"
import { registerIpcHandlers } from "./ipc.ts"
import { patchApiCors } from "./cors-patch.ts"
import { createPtyPort, type PtyLike } from "./pty-session.ts"
import { setupTray as wireTray, type TrayLike } from "./tray.ts"
import { OPEN_FILE_CHANNEL, openFilePath } from "./open-file.ts"
import { DEEP_LINK_PROTOCOL, parseDeepLink } from "./url-scheme.ts"
import { buildContextMenuTemplate } from "./context-menu.ts"
import { externalHttpUrl, isTrustedRendererNavigation } from "./navigation.ts"
import { DESKTOP_AUTH_LISTENER_READY_CHANNEL } from "./ipc-contract.ts"

// Name the app properly for the About panel / macOS menu (affects userData
// path: ~/Library/Application Support/Underleaf). Must run before ready.
app.setName("Underleaf")

const FEED_URL = "https://underleaf.xyz/updates/"
const MAX_RECENTS = 10
const appStartTime = performance.now()

// ── State ───────────────────────────────────────────────────

const IS_MAC = process.platform === "darwin"

let mainWindow: BrowserWindow | null = null
let rendererReady = false
let tray: TrayLike | null = null
let commandContext: CommandContext | null = null
let currentMenuState: Record<string, boolean> = {}
let currentRecents: string[] = []
let nativeChromeInitialized = false

// "open-file" / "open-url" events that arrive before the app is ready cannot
// be validated yet; they are queued and processed once whenReady runs.
const pendingOpenFiles: string[] = []
const pendingDeepLinks: string[] = []
// Validated paths / menu actions waiting for a window (or its first load).
// On macOS the window may be closed while the app keeps running; these queues
// guarantee nothing is dropped when a file or action arrives at that point.
const pendingRendererFiles: string[] = []
const pendingMenuActions: string[] = []
const pendingAuthCallbacks: Array<{ code: string; state: string }> = []
const MAX_PENDING_AUTH_CALLBACKS = 4
let authListenerReady = false

// ── Recents ──────────────────────────────────────────────────

function recentsPath(): string {
  return path.join(app.getPath("userData"), "recents.json")
}

function loadRecents(): string[] {
  try {
    const raw = readFileSync(recentsPath(), "utf8")
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is string => typeof entry === "string")
  } catch {
    return []
  }
}

function saveRecents(recents: string[]): void {
  try {
    writeFileSync(recentsPath(), JSON.stringify(recents, null, 2))
  } catch {
    // best-effort persistence; recents are a convenience, not critical state
  }
}

// ── Ports ───────────────────────────────────────────────────

const fsPort: FileSystemPort = {
  readFileText: (filePath) => fsp.readFile(filePath, "utf8"),
  writeFileText: (filePath, data) => fsp.writeFile(filePath, data, "utf8"),
  writeFileTextExclusive: (filePath, data) => fsp.writeFile(filePath, data, { encoding: "utf8", flag: "wx" }),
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
    } catch {
      return null
    }
  },
}

function setupMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      buildMenuTemplate(sendMenuAction, {
        state: currentMenuState,
        recents: currentRecents,
        onOpenRecent: (filePath) => {
          void processOpenPath(filePath, { trust: true })
        },
        onClearRecents: () => recentsPort.clear(),
      }),
    ),
  )
}

const recentsPort: RecentsPort = {
  list: () => currentRecents,
  push: (filePath) => {
    const resolved = path.resolve(filePath)
    if (currentRecents[0] === resolved) return
    currentRecents = [resolved, ...currentRecents.filter((entry) => entry !== resolved)].slice(
      0,
      MAX_RECENTS,
    )
    saveRecents(currentRecents)
    app.addRecentDocument(resolved)
    setupMenu()
  },
  clear: () => {
    currentRecents = []
    saveRecents(currentRecents)
    app.clearRecentDocuments()
    setupMenu()
  },
}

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
        (channel, payload) => mainWindow?.webContents.send(channel, payload),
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

let updaterLoad: Promise<typeof import("electron-updater")["autoUpdater"]> | null = null
function getAutoUpdater() {
  if (!updaterLoad) updaterLoad = import("electron-updater").then(({ autoUpdater }) => autoUpdater)
  return updaterLoad
}

const updaterPort: UpdaterPort = {
  checkForUpdates: async () => {
    const autoUpdater = await getAutoUpdater()
    const result = await autoUpdater.checkForUpdates()
    if (!result) return null
    return { version: result.updateInfo?.version ?? null }
  },
  downloadAndInstall: async () => {
    const autoUpdater = await getAutoUpdater()
    await autoUpdater.downloadUpdate()
    autoUpdater.quitAndInstall()
  },
}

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
    mainWindow.webContents.send(OPEN_FILE_CHANNEL, filePath)
  },
}

// ── Open-file / deep-link plumbing ──────────────────────────

function sendMenuAction(action: string): void {
  if (!mainWindow) {
    createWindow()
  }
  if (!mainWindow || !rendererReady) {
    pendingMenuActions.push(action)
    return
  }
  mainWindow.webContents.send("menu-action", action)
}

async function processOpenPath(raw: unknown, opts: { trust: boolean }): Promise<void> {
  if (!commandContext) {
    if (typeof raw === "string") pendingOpenFiles.push(raw)
    return
  }
  await openFilePath(commandContext, raw, opts)
}

function handleDeepLink(raw: string): void {
  const link = parseDeepLink(raw)
  if (!link) return
  if (link.kind === "new") {
    windowPort.showAndFocus()
    sendMenuAction("new-draft")
    return
  }
  if (link.kind === "auth" && link.code && link.state) {
    windowPort.showAndFocus()
    if (!mainWindow || !authListenerReady) {
      if (pendingAuthCallbacks.length >= MAX_PENDING_AUTH_CALLBACKS) pendingAuthCallbacks.shift()
      pendingAuthCallbacks.push({ code: link.code, state: link.state })
    } else {
      mainWindow.webContents.send("auth-complete", { code: link.code, state: link.state })
    }
    return
  }
  void processOpenPath(link.path, { trust: false })
}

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
    handleDeepLink(target)
  } else {
    void processOpenPath(target, { trust: true })
  }
}

function handleStartupArgv(): void {
  if (IS_MAC) return
  const target = findArgvTarget(process.argv)
  if (target) handleArgvTarget(target)
}

function drainPendingOpenFiles(): void {
  for (const filePath of pendingOpenFiles.splice(0)) {
    void processOpenPath(filePath, { trust: true })
  }
  for (const url of pendingDeepLinks.splice(0)) {
    handleDeepLink(url)
  }
}

// ── Updater / cleanup ───────────────────────────────────────

async function configureUpdater(): Promise<void> {
  const autoUpdater = await getAutoUpdater()
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.setFeedURL({ provider: "generic", url: FEED_URL })
}

// ── Tray ────────────────────────────────────────────────────

function setupSystemTray(): void {
  const iconPath = path.join(app.getAppPath(), "electron", "icons", "icon.png")
  let icon = nativeImage.createFromPath(iconPath)
  if (icon.isEmpty()) {
    console.warn(`[main] tray icon not found at ${iconPath}`)
    return
  }
  icon = icon.resize({ width: 16, height: 16 })
  if (IS_MAC) icon.setTemplateImage(true)
  tray = wireTray({
    create: (trayIcon, tooltip) => {
      const nativeTray = new Tray(trayIcon as Electron.NativeImage)
      nativeTray.setToolTip(tooltip)
      return {
        setToolTip: (tip) => nativeTray.setToolTip(tip),
        setContextMenu: (template) => nativeTray.setContextMenu(Menu.buildFromTemplate(template)),
        on: (event, listener) => nativeTray.on(event, listener),
        destroy: () => nativeTray.destroy(),
      }
    },
    icon,
    send: sendMenuAction,
    showWindow: () => windowPort.showAndFocus(),
    quit: () => app.quit(),
  })
}

function initializeNativeChrome(): void {
  if (nativeChromeInitialized) return
  nativeChromeInitialized = true
  setupMenu()
  setupSystemTray()
}

// ── Window ──────────────────────────────────────────────────

function createWindow(): void {
  const packagedRendererPath = path.join(__dirname, "..", "dist", "index.html")
  const rendererUrl = process.env.ELECTRON_RENDERER_URL ?? "http://127.0.0.1:5173"
  const trustedRendererUrl = app.isPackaged ? pathToFileURL(packagedRendererPath).href : rendererUrl
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: "Underleaf",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 14 },
    // macOS: translucent window chrome (vibrancy) with the app theme synced
    // to nativeTheme via set_native_theme. Other platforms stay opaque.
    ...(IS_MAC
      ? { vibrancy: "sidebar" as const, visualEffectState: "followWindow" as const }
      : {}),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  })
  mainWindow = win
  rendererReady = false
  authListenerReady = false
  win.webContents.on("did-start-loading", () => {
    // A reload tears down preload listeners before React can install them
    // again. Keep callbacks queued until the new renderer acknowledges it.
    if (mainWindow === win) authListenerReady = false
  })

  // Never let an untrusted page replace the renderer that owns the native
  // preload bridge.  A top-level document link still opens in the user's
  // browser, preserving the expected external-link behaviour without giving
  // the external page access to desktop IPC.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isTrustedRendererNavigation(url, trustedRendererUrl)) {
      const external = externalHttpUrl(url)
      if (external) void shell.openExternal(external)
    }
    return { action: "deny" }
  })
  const blockUntrustedNavigation = (event: Electron.Event, url: string) => {
    if (isTrustedRendererNavigation(url, trustedRendererUrl)) return
    event.preventDefault()
    const external = externalHttpUrl(url)
    if (external) void shell.openExternal(external)
  }
  win.webContents.on("will-navigate", blockUntrustedNavigation)
  // A trusted same-origin endpoint may issue a 30x to an external provider
  // (OAuth is the common case). `will-navigate` only covers the initial URL,
  // so redirects require the same gate before they can replace the renderer.
  win.webContents.on("will-redirect", blockUntrustedNavigation)
  win.once("ready-to-show", () => {
    win.show()
    console.info(`[main] ready-to-show ${Math.round(performance.now() - appStartTime)}ms`)
    initializeNativeChrome()
    // Optional native services are intentionally initialized after the first
    // window is visible. They must not delay the editor's first paint.
    void configureUpdater()
  })
  win.webContents.once("did-finish-load", () => {
    rendererReady = true
    console.info(`[main] editor-renderer-ready ${Math.round(performance.now() - appStartTime)}ms`)
    for (const filePath of pendingRendererFiles.splice(0)) {
      mainWindow?.webContents.send(OPEN_FILE_CHANNEL, filePath)
    }
    for (const action of pendingMenuActions.splice(0)) {
      mainWindow?.webContents.send("menu-action", action)
    }
  })
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null
    rendererReady = false
    authListenerReady = false
  })

  // Native right-click menu for editable surfaces. The renderer suppresses
  // this via preventDefault where it has its own menus (block menus, etc.).
  win.webContents.on("context-menu", (_event, params) => {
    const template = buildContextMenuTemplate(
      {
        misspelledWord: params.misspelledWord,
        dictionarySuggestions: params.dictionarySuggestions,
        editFlags: params.editFlags,
      },
      {
        correct: (word) => win.webContents.replaceMisspelling(word),
        addToDictionary: (word) => {
          void win.webContents.session.addWordToSpellCheckerDictionary(word)
        },
        cut: () => win.webContents.cut(),
        copy: () => win.webContents.copy(),
        paste: () => win.webContents.paste(),
        selectAll: () => win.webContents.selectAll(),
      },
    )
    if (template.length === 0) return
    Menu.buildFromTemplate(template).popup({ window: win })
  })

  if (app.isPackaged) {
    void win.loadFile(packagedRendererPath)
  } else {
    void win.loadURL(rendererUrl)
  }
}

// ── Lifecycle ───────────────────────────────────────────────

// macOS delivers "open-file"/"open-url" events natively, so it needs no
// instance lock. On Windows/Linux a second instance hands its argv (file
// path or underleaf:// URL) to the first one via "second-instance".
const hasSingleInstanceLock = IS_MAC || app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on("second-instance", (_event, argv) => {
    windowPort.showAndFocus()
    const target = findArgvTarget(argv)
    if (target) handleArgvTarget(target)
  })

  app.on("open-file", (event, filePath) => {
    event.preventDefault()
    if (app.isReady()) {
      void processOpenPath(filePath, { trust: true })
    } else {
      pendingOpenFiles.push(filePath)
    }
  })

  app.on("open-url", (event, url) => {
    event.preventDefault()
    if (app.isReady()) {
      handleDeepLink(url)
    } else {
      pendingDeepLinks.push(url)
    }
  })

  app.whenReady().then(() => {
    patchApiCors(session.defaultSession.webRequest)

    currentRecents = loadRecents()

    commandContext = {
      fs: fsPort,
      dialogs: dialogPort,
      system: systemPort,
      pty: ptyPort,
      runs: createCodeRunManager(),
      send: (channel, payload) => mainWindow?.webContents.send(channel, payload),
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
    }
    registerIpcHandlers(ipcMain, commandContext, () => mainWindow?.webContents ?? null)
    ipcMain.handle(DESKTOP_AUTH_LISTENER_READY_CHANNEL, (event) => {
      if (!mainWindow || event.sender !== mainWindow.webContents) return
      authListenerReady = true
      for (const callback of pendingAuthCallbacks.splice(0)) {
        mainWindow.webContents.send("auth-complete", callback)
      }
    })

    // In dev the app binary is electron itself; registering would hijack
    // underleaf:// links for every dev checkout.
    if (app.isPackaged) {
      const registered = app.setAsDefaultProtocolClient(DEEP_LINK_PROTOCOL)
      if (!registered) {
        console.warn(`[main] failed to register ${DEEP_LINK_PROTOCOL}:// protocol`)
      }
    }

    createWindow()

    // Cold-start opens: files/documents launched with the app (Windows/Linux
    // argv) and any open-file/open-url events queued before ready.
    handleStartupArgv()
    drainPendingOpenFiles()
  })
}

app.on("window-all-closed", () => {
  // On macOS the app keeps running in the Dock/tray (standard behavior);
  // Cmd+Q or the tray "Quit" item exits. Other platforms quit on close.
  if (!IS_MAC) {
    app.quit()
  }
})

app.on("activate", () => {
  windowPort.showAndFocus()
})

app.on("will-quit", () => {
  ptyPort.stop()
  tray?.destroy()
})

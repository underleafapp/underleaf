import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, session, shell } from "electron"
import { mkdirSync, promises as fsp, rmSync } from "node:fs"
import path from "node:path"
import { autoUpdater } from "electron-updater"
import pty from "node-pty"
import {
  PathAuthorizer,
  type CommandContext,
  type DialogPort,
  type FileSystemPort,
  type PtyPort,
  type SystemPort,
  type UpdaterPort,
} from "./commands.ts"
import { buildMenuTemplate } from "./menu.ts"
import { registerIpcHandlers } from "./ipc.ts"
import { patchApiCors } from "./cors-patch.ts"
import { createPtyPort } from "./pty-session.ts"

if (typeof pty.spawn !== "function") {
  throw new Error("node-pty failed to load: pty.spawn is not a function")
}

// Name the app properly for the About panel / macOS menu (affects userData
// path: ~/Library/Application Support/Underleaf). Must run before ready.
app.setName("Underleaf")

const FEED_URL = "https://underleaf.xyz/updates/"

// ── State ───────────────────────────────────────────────────

const IS_MAC = process.platform === "darwin"

let mainWindow: BrowserWindow | null = null

// ── Ports ───────────────────────────────────────────────────

const fsPort: FileSystemPort = {
  readFileText: (filePath) => fsp.readFile(filePath, "utf8"),
  writeFileText: (filePath, data) => fsp.writeFile(filePath, data, "utf8"),
  listFileNames: async (dir) => {
    const entries = await fsp.readdir(dir, { withFileTypes: true })
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name)
  },
  unlink: (filePath) => fsp.unlink(filePath),
  rm: (filePath, options) => fsp.rm(filePath, options),
  mkdirSync: (dir) => mkdirSync(dir, { recursive: true }),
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
    return result.filePaths[0]
  },
  showSaveDialog: async (defaultPath) => {
    if (!mainWindow) return null
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Save Underleaf Document",
      defaultPath,
      filters: [{ name: "Underleaf Documents", extensions: ["underleaf"] }],
    })
    if (result.canceled || !result.filePath) return null
    return result.filePath
  },
}

const systemPort: SystemPort = {
  getPath: (name) => app.getPath(name),
  shell: process.env.SHELL || "/bin/zsh",
  openExternal: (url) => shell.openExternal(url),
}

const ptyPort: PtyPort = createPtyPort(
  (shell) =>
    pty.spawn(shell, [], {
      name: "xterm-256color",
      cols: 80,
      rows: 24,
      env: { ...process.env, TERM: "xterm-256color" },
    }),
  systemPort.shell,
  (channel, payload) => mainWindow?.webContents.send(channel, payload),
)

const updaterPort: UpdaterPort = {
  checkForUpdates: async () => {
    const result = await autoUpdater.checkForUpdates()
    if (!result) return null
    return { version: result.updateInfo?.version ?? null }
  },
  downloadAndInstall: async () => {
    await autoUpdater.downloadUpdate()
    autoUpdater.quitAndInstall()
  },
}

function configureUpdater(): void {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.setFeedURL({ provider: "generic", url: FEED_URL })
}

function cleanupStaleCodeBlocks(): void {
  try {
    rmSync(path.join(app.getPath("userData"), "code-blocks"), { recursive: true, force: true })
  } catch {
    // nothing to wipe
  }
}

// ── Menu ────────────────────────────────────────────────────

function setupMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(buildMenuTemplate((id) => mainWindow?.webContents.send("menu-action", id))),
  )
}

// ── Window ──────────────────────────────────────────────────

function createWindow(): void {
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
    },
  })
  mainWindow = win
  win.once("ready-to-show", () => win.show())
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null
  })

  if (app.isPackaged) {
    void win.loadFile(path.join(__dirname, "..", "dist", "index.html"))
  } else {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL ?? "http://127.0.0.1:5173")
  }
}

// ── Lifecycle ───────────────────────────────────────────────

app.whenReady().then(() => {
  configureUpdater()
  patchApiCors(session.defaultSession.webRequest)
  cleanupStaleCodeBlocks()
  setupMenu()

  const ctx: CommandContext = {
    fs: fsPort,
    dialogs: dialogPort,
    system: systemPort,
    pty: ptyPort,
    updater: updaterPort,
    theme: {
      setThemeSource: (theme) => {
        nativeTheme.themeSource = theme
      },
    },
    authorizer: new PathAuthorizer(path.join(app.getPath("documents"), "Underleaf"), app.getPath("userData")),
    codeBlocksDir: path.join(app.getPath("userData"), "code-blocks"),
  }
  registerIpcHandlers(ipcMain, ctx, () => mainWindow?.webContents ?? null)

  createWindow()
})

app.on("window-all-closed", () => {
  app.quit()
})

app.on("will-quit", () => {
  ptyPort.stop()
})

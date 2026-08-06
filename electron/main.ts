import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell, type MenuItemConstructorOptions } from "electron"
import { mkdirSync, rmSync } from "node:fs"
import { promises as fsp } from "node:fs"
import path from "node:path"
import { autoUpdater } from "electron-updater"
import pty, { type IPty } from "node-pty"
import { formatPtyLine, formatRunCommand, sanitizeFileName } from "./runner.ts"

if (typeof pty.spawn !== "function") {
  throw new Error("node-pty failed to load: pty.spawn is not a function")
}

// Name the app properly for the About panel / macOS menu (affects userData
// path: ~/Library/Application Support/Underleaf). Must run before ready.
app.setName("Underleaf")

const FEED_URL = "https://underleaf.xyz/updates/"

// The API only returns `Access-Control-Allow-Origin` (echoed) but never
// `Access-Control-Allow-Credentials`, so Chromium rejects credentialed
// cross-origin fetches (agent chat loads its history with `credentials:
// "include"`). Tauri's WKWebView tolerated this; Electron does not. Patch
// responses from the API host so the desktop app's origin is echoed together
// with credentials support. The web bundle is unaffected.
function patchApiCors(): void {
  const apiHosts = new Set(["underleaf.xyz", "127.0.0.1:8788", "localhost:8788"])
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (!apiHosts.has(details.url.split("/")[2] ?? "")) {
      callback({})
      return
    }
    const pageUrl = details.webContents?.getURL()
    if (!pageUrl) {
      callback({})
      return
    }
    let origin: string
    try {
      origin = new URL(pageUrl).origin
    } catch {
      callback({})
      return
    }
    const headers = { ...details.responseHeaders }
    headers["access-control-allow-origin"] = [origin]
    headers["access-control-allow-credentials"] = ["true"]
    callback({ responseHeaders: headers })
  })
}

const COMMANDS = new Set([
  "open_file_dialog",
  "save_file_dialog",
  "read_underleaf_file",
  "write_underleaf_file",
  "read_image_file_base64",
  "get_app_data_dir",
  "get_documents_dir",
  "list_directory",
  "delete_file",
  "start_terminal",
  "write_terminal",
  "resize_terminal",
  "stop_terminal",
  "run_code_block",
  "cleanup_code_block",
  "open_external",
  "check_for_updates",
  "install_update",
])

// ── State ───────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null
let ptyProcess: IPty | null = null

// Paths the user explicitly approved via a native dialog.
const authorizedPaths = new Set<string>()

// ── Path authorization ──────────────────────────────────────

function isInside(base: string, target: string): boolean {
  const b = path.resolve(base)
  const t = path.resolve(target)
  if (t === b) return true
  return t.startsWith(b + path.sep)
}

function isAuthorizedPath(target: string): boolean {
  const resolved = path.resolve(target)
  if (authorizedPaths.has(resolved)) return true
  const documentsDir = path.join(app.getPath("documents"), "Underleaf")
  const userData = app.getPath("userData")
  return isInside(documentsDir, resolved) || isInside(userData, resolved)
}

function requireAuthorizedPath(args: Record<string, unknown> | undefined, key: string): string {
  const raw = args?.[key]
  if (typeof raw !== "string" || raw === "") {
    throw new Error(`Missing or invalid "${key}" argument`)
  }
  if (!isAuthorizedPath(raw)) {
    throw new Error(`Access denied: path is not inside Documents/Underleaf or user data`)
  }
  return raw
}

// ── PTY session ─────────────────────────────────────────────

function startTerminal(): void {
  if (ptyProcess) {
    try {
      ptyProcess.kill()
    } catch {
      // already dead
    }
    ptyProcess = null
  }
  const shell = process.env.SHELL || "/bin/zsh"
  const proc = pty.spawn(shell, [], {
    name: "xterm-256color",
    cols: 80,
    rows: 24,
    env: { ...process.env, TERM: "xterm-256color" },
  })
  proc.onData((data: string) => {
    const encoded = Buffer.from(data, "utf8").toString("base64")
    mainWindow?.webContents.send("pty-output", encoded)
  })
  proc.onExit(() => {
    ptyProcess = null
    mainWindow?.webContents.send("pty-close")
  })
  ptyProcess = proc
}

function stopTerminal(): void {
  if (ptyProcess) {
    try {
      ptyProcess.kill()
    } catch {
      // already dead
    }
    ptyProcess = null
  }
}

// ── Command implementations ─────────────────────────────────

async function openFileDialog(): Promise<string | null> {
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
  authorizedPaths.add(path.resolve(picked))
  return picked
}

async function saveFileDialog(args: Record<string, unknown> | undefined): Promise<string | null> {
  const rawName = args?.defaultName
  const defaultName = typeof rawName === "string" && rawName !== "" ? rawName : "Untitled.underleaf"
  if (!mainWindow) return null
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "Save Underleaf Document",
    defaultPath: path.join(app.getPath("documents"), "Underleaf", defaultName),
    filters: [{ name: "Underleaf Documents", extensions: ["underleaf"] }],
  })
  if (result.canceled || !result.filePath) return null
  authorizedPaths.add(path.resolve(result.filePath))
  return result.filePath
}

async function readUnderleafFile(args: Record<string, unknown> | undefined): Promise<string> {
  const filePath = requireAuthorizedPath(args, "path")
  try {
    return await fsp.readFile(filePath, "utf8")
  } catch (err) {
    throw new Error(`Failed to read file: ${(err as Error).message}`)
  }
}

async function writeUnderleafFile(args: Record<string, unknown> | undefined): Promise<void> {
  const filePath = requireAuthorizedPath(args, "path")
  const data = args?.data
  if (typeof data !== "string") {
    throw new Error('Missing or invalid "data" argument')
  }
  try {
    await fsp.writeFile(filePath, data, "utf8")
  } catch (err) {
    throw new Error(`Failed to write file: ${(err as Error).message}`)
  }
}

async function readImageFileBase64(args: Record<string, unknown> | undefined): Promise<string> {
  const imagePath = requireAuthorizedPath(args, "path")
  try {
    const buf = await fsp.readFile(imagePath)
    return buf.toString("base64")
  } catch (err) {
    throw new Error(`Failed to read image: ${(err as Error).message}`)
  }
}

function getAppDataDir(): string {
  const dir = app.getPath("userData")
  mkdirSync(dir, { recursive: true })
  return dir
}

function getDocumentsDir(): string {
  const dir = path.join(app.getPath("documents"), "Underleaf")
  mkdirSync(dir, { recursive: true })
  return dir
}

async function listDirectory(args: Record<string, unknown> | undefined): Promise<string[]> {
  const dir = requireAuthorizedPath(args, "path")
  let entries
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const files: string[] = []
  for (const entry of entries) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith(".underleaf")) {
      files.push(path.join(dir, entry.name))
    }
  }
  return files
}

async function deleteFile(args: Record<string, unknown> | undefined): Promise<void> {
  const filePath = requireAuthorizedPath(args, "path")
  try {
    await fsp.unlink(filePath)
  } catch (err) {
    throw new Error(`Failed to delete file: ${(err as Error).message}`)
  }
}

async function openExternal(args: Record<string, unknown> | undefined): Promise<void> {
  const raw = args?.url
  if (typeof raw !== "string" || raw === "") {
    throw new Error('Missing or invalid "url" argument')
  }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(`Invalid URL: ${raw}`)
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Blocked non-http(s) URL: ${raw}`)
  }
  await shell.openExternal(parsed.toString())
}

function writeTerminal(args: Record<string, unknown> | undefined): void {
  const data = args?.data
  if (typeof data !== "string") {
    throw new Error('Missing or invalid "data" argument')
  }
  if (!ptyProcess) {
    throw new Error("Terminal is not running")
  }
  ptyProcess.write(data)
}

function resizeTerminal(args: Record<string, unknown> | undefined): void {
  const cols = Math.max(1, Math.floor(Number(args?.cols) || 80))
  const rows = Math.max(1, Math.floor(Number(args?.rows) || 24))
  if (!ptyProcess) {
    throw new Error("Terminal is not running")
  }
  ptyProcess.resize(cols, rows)
}

function runCodeBlock(
  args: Record<string, unknown> | undefined,
): { file_path: string; command: string } {
  const blockId = sanitizeFileName(
    typeof args?.blockId === "string" && args.blockId !== "" ? args.blockId : "block",
  )
  const code = args?.code
  const language = args?.language
  const argString = args?.args
  if (typeof code !== "string" || typeof language !== "string" || typeof argString !== "string") {
    throw new Error('Missing or invalid "code"/"language"/"args" arguments')
  }

  const blockDir = path.join(app.getPath("userData"), "code-blocks", blockId)
  const { filePath, command } = formatRunCommand(language, code, argString, blockDir)

  if (!ptyProcess) {
    startTerminal()
  }
  if (!ptyProcess) {
    throw new Error("Terminal was closed unexpectedly")
  }
  ptyProcess.write(formatPtyLine(command))
  return { file_path: filePath, command }
}

async function cleanupCodeBlock(args: Record<string, unknown> | undefined): Promise<void> {
  const blockId = sanitizeFileName(
    typeof args?.blockId === "string" && args.blockId !== "" ? args.blockId : "block",
  )
  const blockDir = path.join(app.getPath("userData"), "code-blocks", blockId)
  try {
    await fsp.rm(blockDir, { recursive: true, force: true })
  } catch (err) {
    throw new Error(`Failed to clean up code block: ${(err as Error).message}`)
  }
}

function configureUpdater(): void {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.setFeedURL({ provider: "generic", url: FEED_URL })
}

async function checkForUpdates(): Promise<{ available: boolean; version: string | null }> {
  try {
    const result = await autoUpdater.checkForUpdates()
    if (!result) {
      return { available: false, version: null }
    }
    return { available: true, version: result.updateInfo?.version ?? null }
  } catch (err) {
    throw new Error(`Failed to check for updates: ${(err as Error).message}`)
  }
}

async function installUpdate(): Promise<void> {
  try {
    await autoUpdater.downloadUpdate()
    autoUpdater.quitAndInstall()
  } catch (err) {
    throw new Error(`Failed to install update: ${(err as Error).message}`)
  }
}

// ── Dispatch ────────────────────────────────────────────────

async function dispatch(cmd: string, args: Record<string, unknown> | undefined): Promise<unknown> {
  switch (cmd) {
    case "open_file_dialog":
      return openFileDialog()
    case "save_file_dialog":
      return saveFileDialog(args)
    case "read_underleaf_file":
      return readUnderleafFile(args)
    case "write_underleaf_file":
      return writeUnderleafFile(args)
    case "read_image_file_base64":
      return readImageFileBase64(args)
    case "get_app_data_dir":
      return getAppDataDir()
    case "get_documents_dir":
      return getDocumentsDir()
    case "list_directory":
      return listDirectory(args)
    case "delete_file":
      return deleteFile(args)
    case "start_terminal":
      startTerminal()
      return undefined
    case "write_terminal":
      writeTerminal(args)
      return undefined
    case "resize_terminal":
      resizeTerminal(args)
      return undefined
    case "stop_terminal":
      stopTerminal()
      return undefined
    case "run_code_block":
      return runCodeBlock(args)
    case "cleanup_code_block":
      return cleanupCodeBlock(args)
    case "open_external":
      return openExternal(args)
    case "check_for_updates":
      return checkForUpdates()
    case "install_update":
      return installUpdate()
    default:
      throw new Error(`Unknown command: ${cmd}`)
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle("desktop:invoke", async (event, cmd: unknown, args: unknown) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error("Rejected: unexpected IPC sender")
    }
    if (typeof cmd !== "string" || !COMMANDS.has(cmd)) {
      throw new Error(`Unknown command: ${String(cmd)}`)
    }
    const recordArgs = args != null && typeof args === "object" ? (args as Record<string, unknown>) : undefined
    try {
      return await dispatch(cmd, recordArgs)
    } catch (err) {
      if (err instanceof Error) throw err
      throw new Error(String(err))
    }
  })
}

// ── Menu ────────────────────────────────────────────────────

function menuItem(id: string, label: string, accelerator?: string): MenuItemConstructorOptions {
  return {
    id,
    label,
    ...(accelerator ? { accelerator } : {}),
    click: () => {
      mainWindow?.webContents.send("menu-action", id)
    },
  }
}

function setupMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: "Underleaf",
      submenu: [
        { role: "about", label: "About Underleaf" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "File",
      submenu: [
        menuItem("new-draft", "New Draft", "CmdOrCtrl+Alt+N"),
        { type: "separator" },
        menuItem("open-file", "Open File…", "CmdOrCtrl+Alt+O"),
        { type: "separator" },
        menuItem("save", "Save", "CmdOrCtrl+S"),
        menuItem("save-as", "Save As…", "CmdOrCtrl+Shift+S"),
        { type: "separator" },
        menuItem("export-pdf", "Export PDF", "CmdOrCtrl+Return"),
        menuItem("download-pdf", "Download PDF", "CmdOrCtrl+Shift+Return"),
        { type: "separator" },
        { role: "close", label: "Close Window" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        menuItem("undo", "Undo", "CmdOrCtrl+Z"),
        menuItem("redo", "Redo", "CmdOrCtrl+Shift+Z"),
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
        { type: "separator" },
        menuItem("version-history", "Version History", "CmdOrCtrl+Alt+Y"),
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Theme",
          submenu: [
            menuItem("theme-light", "Light"),
            menuItem("theme-dark", "Dark"),
            menuItem("theme-system", "System"),
          ],
        },
        { type: "separator" },
        menuItem("show-blocks-toolbar", "Show Blocks Toolbar"),
        menuItem("show-source-tab", "Show Source Tab"),
      ],
    },
    {
      label: "Document",
      submenu: [
        menuItem("page-numbers", "Page Numbers"),
        menuItem("header", "Header"),
        menuItem("footer", "Footer"),
        menuItem("syntax-highlighting", "Syntax Highlighting"),
      ],
    },
    {
      label: "Insert",
      submenu: [
        menuItem("insert-cover", "Cover Page"),
        menuItem("insert-toc", "Table of Contents"),
        menuItem("insert-section", "Section"),
        menuItem("insert-appendix", "Appendix"),
        menuItem("insert-pagebreak", "Page Break"),
        menuItem("insert-hr", "Divider"),
        { type: "separator" },
        menuItem("insert-code", "Code Block"),
        menuItem("insert-image", "Image"),
        menuItem("insert-table", "Table"),
        menuItem("insert-math", "Math"),
        menuItem("insert-barchart", "Bar Chart"),
        menuItem("insert-problem", "Problem"),
        { type: "separator" },
        menuItem("insert-group", "Group"),
      ],
    },
    {
      label: "Help",
      submenu: [
        menuItem("help-center", "Help Center", "CmdOrCtrl+/"),
        { type: "separator" },
        menuItem("getting-started", "Getting Started"),
        menuItem("block-types", "Block Types Guide"),
        menuItem("keyboard-shortcuts", "Keyboard Shortcuts"),
        { type: "separator" },
        menuItem("check-for-updates", "Check for Updates…"),
        { type: "separator" },
        menuItem("about", "About Underleaf"),
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// ── App lifecycle ───────────────────────────────────────────

function cleanupStaleCodeBlocks(): void {
  try {
    rmSync(path.join(app.getPath("userData"), "code-blocks"), { recursive: true, force: true })
  } catch {
    // nothing to wipe
  }
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: "Underleaf",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 18 },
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

app.whenReady().then(() => {
  configureUpdater()
  patchApiCors()
  cleanupStaleCodeBlocks()
  setupMenu()
  registerIpcHandlers()
  createWindow()
})

app.on("window-all-closed", () => {
  app.quit()
})

app.on("will-quit", () => {
  stopTerminal()
})

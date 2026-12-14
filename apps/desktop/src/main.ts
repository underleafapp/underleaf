/**
 * The Underleaf desktop app: Chromium windows around the app's own pages (`underleaf://localhost`).
 * The Open browser is a small fixed launcher window; each document opens in its own editor window;
 * Settings has a window of its own. Documents, history and agents live in the engine (engine.ts);
 * PDFs are Chromium printing the editor's pages (print.ts).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, shell, systemPreferences, type BrowserWindowConstructorOptions, type WebContents } from "electron"
import { engine } from "./engine"
import { buildMenu, confirmDialog, popupMenu, textContextMenu, type MenuState } from "./menu"
import * as pdf from "./print"
import { BASE, documentUrl, handleScheme, registerScheme } from "./protocol"
import * as updater from "./updater"

const LAUNCHER_SIZE = { width: 880, height: 540 }
const SETTINGS_SIZE = { width: 560, height: 440 }
const EDITOR_SIZE = { width: 1280, height: 860 }
const EDITOR_MIN = { width: 720, height: 480 }
const DOCUMENT_EXTENSIONS = [".uleaf", ".underleaf"]
const mac = process.platform === "darwin"

// Linux installs are plain folders, where Chromium's setuid sandbox helper cannot be set up (and
// Ubuntu blocks the namespace sandbox for unpackaged apps). The windows only ever load the app's own pages.
if (process.platform === "linux") app.commandLine.appendSwitch("no-sandbox")
if (process.env.UNDERLEAF_USER_DATA) app.setPath("userData", path.resolve(process.env.UNDERLEAF_USER_DATA, "chromium"))
registerScheme()

let launcher: BrowserWindow | null = null
let settings: BrowserWindow | null = null
/** Editor windows by the document address they show. */
const editors = new Map<string, BrowserWindow>()
const menuState: MenuState = { updateReady: null, checking: false, recent: [] }
/** Files the app was asked to open before it was ready. */
const pending: string[] = []
let ready = false

const isDocumentFile = (file: string) => DOCUMENT_EXTENSIONS.includes(path.extname(file).toLowerCase())

/**
 * The platform's window material behind sidebars: macOS vibrancy, Windows 11 (22H2 and later) Mica.
 * Linux has no common one, so its windows stay solid.
 */
const material: "vibrancy" | "mica" | null =
  mac ? "vibrancy" : process.platform === "win32" && Number(os.release().split(".")[2] ?? 0) >= 22621 ? "mica" : null

/** The person's accent color (macOS and Windows) as RRGGBBAA, for highlights drawn as the system draws them. */
function accentColor(): string {
  try {
    return mac || process.platform === "win32" ? systemPreferences.getAccentColor() : ""
  } catch {
    return ""
  }
}

function background(): string {
  if (material) return "#00000000"
  return nativeTheme.shouldUseDarkColors ? "#151515" : "#f6f6f6"
}

/*
 * macOS: the under-window background material (NSVisualEffectMaterialUnderWindowBackground, blended
 * behind the window). It is one of the window-background materials that macOS tints from the desktop
 * picture around the window ("Allow wallpaper tinting in windows"), whatever other windows sit behind
 * it, as Finder and Notes are. The sidebar material instead blurs whatever is directly behind
 * the window, so over another window it turns flat gray. "followWindow" dims it in an inactive window,
 * as AppKit does.
 */
const materialOptions: BrowserWindowConstructorOptions =
  material === "vibrancy" ? { vibrancy: "under-window", visualEffectState: "followWindow" }
  : material === "mica" ? { backgroundMaterial: "mica" }
  : {}

// ---- windows ------------------------------------------------------------------

/** Sizes and places editor windows had, so each document reopens where it was. */
const boundsFile = () => path.join(app.getPath("userData"), "window-bounds.json")
let savedBounds: Record<string, Electron.Rectangle> = {}
try {
  savedBounds = JSON.parse(readFileSync(boundsFile(), "utf8"))
} catch {
  savedBounds = {}
}
function rememberBounds(key: string, window: BrowserWindow): void {
  if (window.isDestroyed() || window.isFullScreen() || window.isMaximized()) return
  savedBounds[key] = window.getBounds()
  try {
    mkdirSync(path.dirname(boundsFile()), { recursive: true })
    writeFileSync(boundsFile(), JSON.stringify(savedBounds))
  } catch {
    // not worth failing over
  }
}

function makeWindow(options: BrowserWindowConstructorOptions): BrowserWindow {
  const window = new BrowserWindow({
    title: "Underleaf",
    show: false,
    backgroundColor: background(),
    ...materialOptions,
    ...(mac ? { titleBarStyle: "hidden" as const, trafficLightPosition: { x: 18, y: 18 } } : { autoHideMenuBar: false }),
    webPreferences: {
      preload: path.join(app.getAppPath(), "build", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false,
      additionalArguments: [`--underleaf-material=${material ?? "none"}`, `--underleaf-accent=${accentColor()}`],
    },
    ...options,
  })
  const contents = window.webContents
  contents.on("preload-error", (_event, file, error) => console.error(`preload ${file}: ${error.stack ?? error.message}`))
  // Links to the app's own pages stay in this window; the rest open in the browser.
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(BASE)) void contents.loadURL(url)
    else openOutside(url)
    return { action: "deny" }
  })
  // A page's beforeunload guard would silently keep the window (and the app) from closing: Electron
  // shows no prompt. The editor writes pending edits on pagehide, so let the window go.
  contents.on("will-prevent-unload", (event) => event.preventDefault())
  contents.on("context-menu", (_event, params) => textContextMenu(window, params))
  contents.on("will-navigate", (event, url) => {
    if (url.startsWith(BASE)) return
    event.preventDefault()
    openOutside(url)
  })
  // The title is hidden on macOS but names the window in the Dock, taskbar and Window menu.
  window.on("page-title-updated", (event, title) => {
    event.preventDefault()
    const page = title.trim()
    const pathname = new URL(contents.getURL() || BASE).pathname
    window.setTitle(!page || page.startsWith("Underleaf") || pathname === "/" ? "Underleaf" : page.replace(/\s+[·|–-]\s+Underleaf$/, ""))
  })
  contents.on("did-finish-load", () => {
    void refreshRecent()
    contents.send("underleaf:emit", "update-status", updateStatus)
    if (menuState.updateReady) contents.send("underleaf:emit", "update-ready", menuState.updateReady)
  })
  window.once("ready-to-show", () => window.show())
  if (!mac && appIcon === "dark") applyAppIcon([window])
  return window
}

function openOutside(url: string): void {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url)
}

function showLauncher(): void {
  if (launcher && !launcher.isDestroyed()) {
    if (launcher.isMinimized()) launcher.restore()
    launcher.focus()
    return
  }
  launcher = makeWindow({ ...LAUNCHER_SIZE, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, center: true })
  launcher.on("closed", () => { launcher = null })
  void launcher.loadURL(`${BASE}/`)
}

function showSettings(section?: string): void {
  const known = section && ["general", "agents", "help", "about"].includes(section) ? section : undefined
  const address = `${BASE}/settings${known ? `?section=${known}` : ""}`
  if (settings && !settings.isDestroyed()) {
    if (known) void settings.loadURL(address)
    settings.show()
    settings.focus()
    return
  }
  settings = makeWindow({ ...SETTINGS_SIZE, title: "Settings", resizable: false, maximizable: false, fullscreenable: false, center: true })
  settings.on("closed", () => { settings = null })
  void settings.loadURL(address)
}

/** The same document address however it was spelled. */
function documentKey(url: string): string {
  try {
    return decodeURIComponent(new URL(url, BASE).pathname)
  } catch {
    return url
  }
}

function openEditor(url: string): void {
  const address = url.startsWith("/") ? `${BASE}${url}` : url
  if (!address.startsWith(BASE)) throw "Not a document of this app."
  const key = documentKey(address)
  let window = editors.get(key)
  if (!window || window.isDestroyed()) {
    const bounds = savedBounds[key]
    window = makeWindow({ ...EDITOR_SIZE, minWidth: EDITOR_MIN.width, minHeight: EDITOR_MIN.height, ...(bounds ?? { center: true }) })
    const opened = window
    editors.set(key, opened)
    opened.on("close", () => rememberBounds(key, opened))
    opened.on("closed", () => {
      if (editors.get(key) === opened) editors.delete(key)
    })
    opened.on("enter-full-screen", () => void opened.webContents.executeJavaScript("document.documentElement.classList.add('mac-fullscreen')").catch(() => {}))
    opened.on("leave-full-screen", () => void opened.webContents.executeJavaScript("document.documentElement.classList.remove('mac-fullscreen')").catch(() => {}))
    void opened.loadURL(address)
  }
  if (window.isMinimized()) window.restore()
  window.focus()
  if (launcher && !launcher.isDestroyed()) launcher.close()
}

function focusedWindow(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? [...editors.values()][0] ?? launcher
}

function run(script: string): void {
  void focusedWindow()?.webContents.executeJavaScript(script).catch(() => {})
}

function errorBox(title: string, message: unknown): void {
  void dialog.showMessageBox({ type: "error", message: title, detail: String(message) })
}

// ---- documents ----------------------------------------------------------------

async function openDocumentFile(file: string): Promise<void> {
  try {
    const { url } = await engine.call<{ url: string }>("library_import_file", { file })
    openEditor(url)
  } catch (error) {
    errorBox("Underleaf could not open this file", error)
  }
}

async function newDocument(): Promise<void> {
  try {
    const { url } = await engine.call<{ url: string }>("library_create", { title: "Untitled" })
    openEditor(url)
  } catch (error) {
    errorBox("Underleaf could not make a document", error)
  }
}

async function importDocument(): Promise<void> {
  const owner = focusedWindow()
  const options = { title: "Import a document", properties: ["openFile" as const], filters: [{ name: "Underleaf documents", extensions: ["uleaf", "underleaf"] }] }
  const chosen = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
  if (!chosen.canceled && chosen.filePaths[0]) await openDocumentFile(chosen.filePaths[0])
}

async function refreshRecent(): Promise<void> {
  const recent = await engine.call<Array<{ path: string; title: string }>>("library_recent", { limit: 10 }).catch(() => [])
  if (JSON.stringify(recent) === JSON.stringify(menuState.recent)) return
  menuState.recent = recent
  rebuildMenu()
}

function rebuildMenu(): void {
  Menu.setApplicationMenu(
    buildMenu(menuState, {
      newDocument: () => void newDocument(),
      importDocument: () => void importDocument(),
      showLauncher,
      showSettings: () => showSettings(),
      openRecent: (file) => void engine.call<{ url: string }>("library_open", { path: file }).then(({ url }) => openEditor(url), (error) => errorBox("Underleaf could not open this document", error)),
      openLink: openOutside,
      checkForUpdates: () => { showSettings("about"); void checkForUpdates() },
      restartToUpdate,
      run,
    }),
  )
}

// ---- updates ------------------------------------------------------------------

/*
 * Updates are quiet: the app looks every 6 hours and downloads a new version by itself. While one
 * waits, the windows show a small Update button (the page's `UpdateButton`) and the app menu offers
 * Restart to Update; Settings > About shows where things stand. No notifications, no alerts.
 */
let updateStatus: updater.UpdateStatus = { state: "idle", current: app.getVersion() }

function setUpdateStatus(next: Partial<updater.UpdateStatus>): void {
  updateStatus = { ...updateStatus, ...next, current: app.getVersion() }
  menuState.checking = updateStatus.state === "checking" || updateStatus.state === "downloading"
  menuState.updateReady = updateStatus.state === "ready" ? updateStatus.version ?? null : updater.updateReady()
  rebuildMenu()
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send("underleaf:emit", "update-status", updateStatus)
    if (menuState.updateReady) window.webContents.send("underleaf:emit", "update-ready", menuState.updateReady)
  }
}

async function checkForUpdates(): Promise<updater.UpdateStatus> {
  if (menuState.checking) return updateStatus
  if (updater.updateReady()) return updateStatus
  setUpdateStatus({ state: "checking", message: undefined })
  try {
    const result = await updater.checkForUpdate((version) => setUpdateStatus({ state: "downloading", version }))
    if (result.kind === "ready") setUpdateStatus({ state: "ready", version: result.version, checkedAt: Date.now() })
    else if (result.kind === "current") setUpdateStatus({ state: "current", version: undefined, checkedAt: Date.now() })
    else setUpdateStatus({ state: "unavailable", version: undefined, message: result.reason })
  } catch (error) {
    setUpdateStatus({ state: "error", version: undefined, message: error instanceof Error ? error.message : String(error) })
  }
  return updateStatus
}

let restarting = false
function restartToUpdate(): void {
  if (!updater.updateReady()) return
  restarting = true
  app.quit()
}

// ---- app icon -----------------------------------------------------------------

/*
 * The light icon is the app's own; the dark one (Settings > General) is drawn over it while the app
 * runs: the Dock icon on macOS, each window's icon on Windows and Linux. The choice is kept in
 * `app-prefs.json`.
 */
type AppIcon = "light" | "dark"
const prefsFile = () => path.join(app.getPath("userData"), "app-prefs.json")
function readPrefs(): { icon?: AppIcon } {
  try {
    return JSON.parse(readFileSync(prefsFile(), "utf8"))
  } catch {
    return {}
  }
}
let appIcon: AppIcon = readPrefs().icon === "dark" ? "dark" : "light"
const iconImage = () => nativeImage.createFromPath(path.join(app.getAppPath(), "build", appIcon === "dark" ? "icon-dark.png" : "icon.png"))

function applyAppIcon(windows: BrowserWindow[] = BrowserWindow.getAllWindows()): void {
  const image = iconImage()
  if (image.isEmpty()) return
  if (mac) {
    // The bundle's icon is the light one; only a change needs drawing.
    if (appIcon === "dark" || app.isReady()) app.dock?.setIcon(image)
  } else {
    for (const window of windows) if (!window.isDestroyed()) window.setIcon(image)
  }
}

function setAppIcon(icon: AppIcon): AppIcon {
  appIcon = icon === "dark" ? "dark" : "light"
  try {
    mkdirSync(path.dirname(prefsFile()), { recursive: true })
    writeFileSync(prefsFile(), JSON.stringify({ ...readPrefs(), icon: appIcon }))
  } catch {
    // kept for this run
  }
  applyAppIcon()
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send("underleaf:emit", "app-icon", appIcon)
  return appIcon
}

// ---- the page's calls ---------------------------------------------------------

const ENGINE_COMMANDS = new Set([
  "editor_save", "editor_save_delta", "editor_compare_version", "editor_versions", "editor_version", "editor_checkpoint",
  "editor_chats", "editor_save_chats", "markdown_parse_paste",
  "library_list", "library_preview", "library_templates", "library_create", "library_open", "library_rename", "library_duplicate",
  "library_trash", "library_restore", "library_delete",
  "agents_list", "agents_cancel", "agents_approve", "agents_setup_cancel", "inline_ai", "mcp_status", "mcp_connect",
])

/** The Agent chat's attach button: files chosen in the system's Open panel, saved beside the document like pasted ones. */
async function pickAttachments(window: BrowserWindow | null, documentPath: string): Promise<unknown[]> {
  const options = {
    title: "Attach files",
    buttonLabel: "Attach",
    properties: ["openFile" as const, "multiSelections" as const],
    filters: [
      { name: "Images, PDFs, documents and text", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "svg", "heic", "avif", "pdf", "docx", "txt", "md", "markdown", "csv", "tsv", "json", "yaml", "yml", "toml", "xml", "html", "htm", "tex", "bib", "rtf", "py", "js", "ts", "rs", "r", "log"] },
    ],
  }
  const chosen = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
  if (chosen.canceled) return []
  const attached: unknown[] = []
  for (const file of chosen.filePaths.slice(0, 50)) {
    attached.push(await engine.call("agents_attach", { path: documentPath, name: path.basename(file), contentType: "", bytes: readFileSync(file).toString("base64") }))
  }
  return attached
}

async function answer(sender: WebContents, cmd: string, args: Record<string, unknown>): Promise<unknown> {
  const window = BrowserWindow.fromWebContents(sender)
  const printing = pdf.printJobFor(sender.id)
  if (printing) {
    // The print window shows the document the editor sent, and never writes the file.
    if (cmd === "editor_open") return { document: printing.document, fileDigest: "" }
    if (cmd === "editor_save" || cmd === "editor_save_delta") return { fileDigest: "", merged: null, keptEditorBlocks: [], written: false }
    if (cmd === "editor_close" || cmd === "editor_chats") return null
  }
  switch (cmd) {
    case "editor_open": {
      const opened = await engine.call("editor_open", args)
      void refreshRecent()
      return opened
    }
    case "editor_close":
      // Another window may still have the file open.
      if ([...editors.values()].filter((w) => !w.isDestroyed() && documentKey(w.webContents.getURL()).includes(String(args.path))).length > 1) return null
      return engine.call("editor_close", args)
    case "editor_upload":
    case "agents_attach":
    case "library_import":
      return engine.call(cmd, { ...args, bytes: Buffer.from(args.bytes as Uint8Array).toString("base64") })
    case "library_export": {
      const packed = await engine.call<{ name: string; bytes: string }>("library_export", args)
      const options = { defaultPath: path.join(app.getPath("documents"), packed.name), filters: [{ name: "Underleaf document", extensions: ["uleaf"] }] }
      const chosen = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
      if (chosen.canceled || !chosen.filePath) return false
      writeFileSync(chosen.filePath, Buffer.from(packed.bytes, "base64"))
      return true
    }
    case "agents_run":
    case "agents_setup": {
      const id = args.__stream
      const { __stream: _, ...rest } = args
      const send = (channel: string, ...payload: unknown[]) => { if (!sender.isDestroyed()) sender.send(channel, id, ...payload) }
      // The reply to `invoke` and these messages travel on different channels and may arrive in either order, so the
      // stream ends with a message of its own, after its last event; the page waits for both (preload.ts).
      return engine.call(cmd, rest, (event) => send("underleaf:stream", event)).finally(() => send("underleaf:stream-end"))
    }
    case "agents_pick_files":
      return pickAttachments(window, String(args.path))
    case "agents_pick_folder": {
      const options = { title: "Add a folder", buttonLabel: "Add Folder", properties: ["openDirectory" as const, "createDirectory" as const] }
      const chosen = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
      return chosen.canceled ? null : (chosen.filePaths[0] ?? null)
    }
    case "pdf_render":
      return pdf.render(args.request as pdf.PrintRequest)
    case "pdf_save":
      return pdf.save(window, String(args.token))
    case "open_editor":
      return openEditor(String(args.url))
    case "open_settings":
      return showSettings(args.section as string | undefined)
    case "set_window_theme": {
      const theme = String(args.theme)
      nativeTheme.themeSource = theme === "light" || theme === "dark" ? theme : "system"
      for (const w of BrowserWindow.getAllWindows()) w.setBackgroundColor(background())
      return null
    }
    case "restart_to_update":
      return restartToUpdate()
    case "update_status":
      return updateStatus
    case "update_check":
      return checkForUpdates()
    case "app_icon":
      return appIcon
    case "set_app_icon":
      return setAppIcon(args.icon as AppIcon)
    case "close_window":
      return window?.close()
    case "native_menu":
      return window ? popupMenu(window, args.items as never, args.x as number | undefined, args.y as number | undefined) : null
    case "native_confirm":
      return window ? confirmDialog(window, args.request as never) : false
    default:
      if (ENGINE_COMMANDS.has(cmd)) return engine.call(cmd, args)
      throw `Unknown command "${cmd}".`
  }
}

ipcMain.handle("underleaf", async (event, cmd: string, args: Record<string, unknown>) => {
  try {
    return { ok: (await answer(event.sender, cmd, args ?? {})) ?? null }
  } catch (error) {
    return { err: typeof error === "string" ? error : error instanceof Error ? error.message : String(error) }
  }
})
ipcMain.on("underleaf:version", (event) => { event.returnValue = app.getVersion() })

engine.onEmit((name, payload) => {
  for (const window of BrowserWindow.getAllWindows()) if (!window.webContents.isDestroyed()) window.webContents.send("underleaf:emit", name, payload)
})

// ---- the app ------------------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.exit(0)
} else {
  app.on("second-instance", (_event, argv, cwd) => {
    for (const file of argv.slice(1).filter((a) => !a.startsWith("-") && isDocumentFile(a))) void openDocumentFile(path.resolve(cwd, file))
    const window = focusedWindow()
    if (window) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
  })
  // Finder and the Dock hand over files with this event (before and after launch).
  app.on("open-file", (event, file) => {
    event.preventDefault()
    if (ready) void openDocumentFile(file)
    else pending.push(file)
  })
  for (const file of process.argv.slice(1).filter((a) => !a.startsWith("-") && isDocumentFile(a) && existsSync(a))) pending.push(path.resolve(file))

  app.whenReady().then(() => {
    handleScheme()
    rebuildMenu()
    if (appIcon === "dark") applyAppIcon()
    nativeTheme.on("updated", () => { for (const w of BrowserWindow.getAllWindows()) w.setBackgroundColor(background()) })
    if (process.env.UNDERLEAF_OPEN) openEditor(documentUrl(path.resolve(process.env.UNDERLEAF_OPEN)))
    else showLauncher()
    ready = true
    for (const file of pending.splice(0)) void openDocumentFile(file)
    void engine.call("ping").catch(() => {})
    updater.cleanUp()
    if (!updater.unavailableReason()) {
      setTimeout(() => {
        void checkForUpdates()
        setInterval(() => void checkForUpdates(), updater.CHECK_EVERY_MS)
      }, updater.FIRST_CHECK_MS)
    }
  })

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length === 0) showLauncher()
  })
  app.on("window-all-closed", () => {
    if (!mac) app.quit()
  })
  app.on("before-quit", () => {
    updater.applyOnQuit(restarting)
  })
  app.on("will-quit", () => engine.stop())
}

/**
 * The Underleaf desktop app: Chromium windows around the app's own pages (`underleaf://localhost`).
 * The home screen is a window of its own; each document opens in its own editor window;
 * Settings has a window of its own. Documents, history and agents live in the engine (engine.ts);
 * PDFs are Chromium printing the editor's pages (print.ts).
 */
import { existsSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, screen, shell, type BrowserWindowConstructorOptions, type WebContents } from "electron"
import * as attention from "./attention"
import * as commandLine from "./command-line"
import { engine } from "./engine"
import { exportRequestFile, exportServerMode, prepareExport, runExport, runExportServer } from "./export"
import { APP_ID, registerFileTypes } from "./file-types"
import { buildMenu, confirmDialog, popupMenu, textContextMenu, type MenuState } from "./menu"
import * as pdf from "./print"
import * as pictures from "./pictures"
import { BASE, documentUrl, forgetLocalMarker, forgetOpenPaths, handleScheme, registerScheme, serveHeadless } from "./protocol"
import { noteOpened, updateJumpList } from "./recent"
import { documentPath, readSession, writeSession } from "./session"
import { systemColors, watchSystemColors, stopWatchingSystemColors } from "./system-colors"
import * as updater from "./updater"
import { onScreen, readJsonObject, rectangle, writeJsonObject } from "./json-file"

const LAUNCHER_SIZE = { width: 960, height: 640 }
const LAUNCHER_MIN = { width: 640, height: 420 }
/** Where the home window's size and place are kept, beside the documents'. */
const LAUNCHER_KEY = "home"
const SETTINGS_SIZE = { width: 600, height: 640 }
const EDITOR_SIZE = { width: 1280, height: 860 }
// Narrow enough for half of a 13-inch screen, so a document can sit beside another app in Split View.
const EDITOR_MIN = { width: 600, height: 420 }
const DOCUMENT_EXTENSIONS = [".uleaf", ".underleaf"]
const mac = process.platform === "darwin"
/**
 * Windows draws its own caption buttons over the page's header (Window Controls Overlay), so the
 * header is the title bar, as in the system's own apps, and hovering Maximize shows Snap Layouts.
 * `UNDERLEAF_TITLEBAR_OVERLAY=1` turns it on elsewhere (Linux), to look at the layout in tests.
 */
const overlayTitleBar = process.platform === "win32" || process.env.UNDERLEAF_TITLEBAR_OVERLAY === "1"
/** The header's height, which the caption buttons match. */
const TITLEBAR_HEIGHT = 52
/** The Open and Settings windows' top strip, above their search field and tabs. */
const SMALL_TITLEBAR_HEIGHT = 40

// Linux installs are plain folders, where Chromium's setuid sandbox helper cannot be set up (and
// Ubuntu blocks the namespace sandbox for unpackaged apps). The windows only ever load the app's own pages.
if (process.platform === "linux") {
  app.commandLine.appendSwitch("no-sandbox")
  // Open and Save panels are the desktop's own (GNOME, KDE) through the file chooser portal; Chromium
  // falls back to GTK's dialog where no portal is running.
  app.commandLine.appendSwitch("xdg-portal-required-version", "3")
}
// A local app makes no calls of its own to Google: no component updates (redirector.gvt1.com), no field trials,
// no background networking. Spelling dictionaries on Windows and Linux are still fetched once, when spelling is used.
app.commandLine.appendSwitch("disable-component-update")
app.commandLine.appendSwitch("disable-background-networking")
app.commandLine.appendSwitch("disable-field-trial-config")
// Printing a PDF never needs Google, and someone who said Do Not Track gets no dictionary download either:
// Chromium is told the address doesn't exist, so it is never contacted (switching spelling off came too late,
// after the download had started).
if (exportRequestFile || exportServerMode || process.env.DO_NOT_TRACK === "1" || process.env.UNDERLEAF_TELEMETRY === "0" || process.env.UNDERLEAF_TELEMETRY === "off") {
  app.commandLine.appendSwitch("host-resolver-rules", "MAP redirector.gvt1.com ~NOTFOUND, MAP *.gvt1.com ~NOTFOUND, MAP clients2.google.com ~NOTFOUND, MAP update.googleapis.com ~NOTFOUND")
}
// Windows ties notifications, the Jump List and the taskbar button to this id (also on the Start menu shortcut).
if (process.platform === "win32") app.setAppUserModelId(APP_ID)
if (exportRequestFile || exportServerMode) prepareExport()
else if (process.env.UNDERLEAF_USER_DATA) app.setPath("userData", path.resolve(process.env.UNDERLEAF_USER_DATA, "chromium"))
registerScheme()

let launcher: BrowserWindow | null = null
let settings: BrowserWindow | null = null
/** Editor windows by the document address they show. */
const editors = new Map<string, BrowserWindow>()
const menuState: MenuState = { updateReady: null, checking: false, recent: [], currentFile: null }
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

/** The caption buttons' glyph color for the light or dark theme; their background is the window's own. */
function titleBarOverlay(height = TITLEBAR_HEIGHT): Electron.TitleBarOverlayOptions {
  const dark = nativeTheme.shouldUseDarkColors
  return { color: material ? "#00000000" : background(), symbolColor: dark ? "#ffffff" : "#1a1a1a", height }
}

/** The caption buttons' height in each window: the editor's header, or the shorter top strip of the Open and Settings windows. */
const overlayHeights = new WeakMap<BrowserWindow, number>()

function frameOptions(overlayHeight: number): BrowserWindowConstructorOptions {
  if (mac) return { titleBarStyle: "hidden", trafficLightPosition: { x: 18, y: 18 } }
  if (overlayTitleBar) return { titleBarStyle: "hidden", titleBarOverlay: titleBarOverlay(overlayHeight) }
  return { autoHideMenuBar: false }
}

/** Follows the theme: the window's background and, on Windows, the caption buttons' glyphs. */
function restyleWindows(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.setBackgroundColor(background())
    if (overlayTitleBar) {
      try {
        window.setTitleBarOverlay(titleBarOverlay(overlayHeights.get(window)))
      } catch {
        // a window without the overlay
      }
    }
  }
}

// ---- windows ------------------------------------------------------------------

/** Sizes and places editor windows had, so each document reopens where it was. */
const boundsFile = () => path.join(app.getPath("userData"), "window-bounds.json")
const savedBounds: Record<string, Electron.Rectangle> = {}
for (const [key, value] of Object.entries(readJsonObject(boundsFile()))) {
  const bounds = rectangle(value)
  if (bounds) savedBounds[key] = bounds
}
function rememberBounds(key: string, window: BrowserWindow): void {
  if (window.isDestroyed() || window.isFullScreen() || window.isMaximized()) return
  savedBounds[key] = window.getBounds()
  writeJsonObject(boundsFile(), savedBounds)
}

/** Saved bounds that still land on a screen; a window whose screen is gone opens centred instead. */
function visibleBounds(key: string): Electron.Rectangle | undefined {
  const bounds = savedBounds[key]
  if (!bounds) return undefined
  return onScreen(bounds, screen.getAllDisplays().map((display) => display.workArea)) ? bounds : undefined
}

function makeWindow(options: BrowserWindowConstructorOptions, overlayHeight = TITLEBAR_HEIGHT): BrowserWindow {
  const window = new BrowserWindow({
    title: "Underleaf",
    show: false,
    backgroundColor: background(),
    ...materialOptions,
    ...frameOptions(overlayHeight),
    webPreferences: {
      preload: path.join(app.getAppPath(), "build", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false,
      additionalArguments: [
        `--underleaf-material=${material ?? "none"}`,
        `--underleaf-accent=${systemColors().accent ?? ""}`,
        `--underleaf-highlight=${systemColors().highlight ?? ""}`,
        `--underleaf-titlebar=${mac ? "mac" : overlayTitleBar ? "overlay" : "none"}`,
      ],
    },
    ...options,
  })
  overlayHeights.set(window, overlayHeight)
  const contents = window.webContents
  contents.on("preload-error", (_event, file, error) => console.error(`preload ${file}: ${error.stack ?? error.message}`))
  // Links to the app's own pages stay in this window; the rest open in the browser.
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(BASE)) void contents.loadURL(url)
    else openOutside(url)
    return { action: "deny" }
  })
  // Electron shows no prompt for a page's beforeunload guard, which the editor raises only for edits it
  // can't save (the others it writes on pagehide): ask, rather than losing them or keeping the window open.
  contents.on("will-prevent-unload", (event) => {
    if (trashing.has(window) || closeUnsaved(window)) return event.preventDefault()
    quitting = false
    restarting = false
  })
  contents.on("context-menu", (_event, params) => textContextMenu(window, params))
  if (overlayTitleBar) watchAltKey(window)
  window.on("focus", () => {
    attention.windowFocused(window)
    windowFocused(window)
  })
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
  })
  window.once("ready-to-show", () => window.show())
  if (!mac && appIcon === "dark") applyAppIcon([window])
  return window
}

function openOutside(url: string): void {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url)
}

function showLauncher(): void {
  openLauncher("/")
}

function openLauncher(address: string): void {
  if (launcher && !launcher.isDestroyed()) {
    if (launcher.isMinimized()) launcher.restore()
    launcher.focus()
    return
  }
  const opened = makeWindow({
    ...LAUNCHER_SIZE,
    minWidth: LAUNCHER_MIN.width,
    minHeight: LAUNCHER_MIN.height,
    fullscreenable: false,
    ...(visibleBounds(LAUNCHER_KEY) ?? { center: true }),
  }, SMALL_TITLEBAR_HEIGHT)
  launcher = opened
  opened.on("close", () => rememberBounds(LAUNCHER_KEY, opened))
  opened.on("closed", () => { launcher = null })
  void opened.loadURL(`${BASE}${address}`)
}

/** The tour starts in the document or home screen in front; from Settings, or with no window, it opens the home screen for it. */
function takeTour(): void {
  const front = BrowserWindow.getFocusedWindow()
  if (front && front !== settings) return run("window.dispatchEvent(new Event('underleaf:take-tour'))")
  if (launcher) void launcher.webContents.executeJavaScript("window.dispatchEvent(new Event('underleaf:take-tour'))").catch(() => {})
  openLauncher("/#tour")
}

function showSettings(section?: string): void {
  const known = section && ["general", "documents", "account", "agents", "help", "about"].includes(section) ? section : undefined
  const address = `${BASE}/settings${known ? `?section=${known}` : ""}`
  if (settings && !settings.isDestroyed()) {
    if (known) void settings.loadURL(address)
    settings.show()
    settings.focus()
    return
  }
  settings = makeWindow({ ...SETTINGS_SIZE, title: "Settings", resizable: false, maximizable: false, fullscreenable: false, center: true }, SMALL_TITLEBAR_HEIGHT)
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

/** Editor windows open now, in the order they opened, for bringing them back at the next start. */
function saveSession(): void {
  if (quitting) return
  writeSession([...editors.values()].filter((w) => !w.isDestroyed()).map((w) => ({ url: w.webContents.getURL() || "" })).filter((doc) => doc.url))
}

// A launch request belongs to one new editor. Never put prompts or paths in navigation history.
const pendingDrafts = new WeakMap<WebContents, unknown>()

/**
 * Opens a document's window, or brings it forward. `tabOf`: the window whose tab bar asked for it (macOS),
 * so it opens as a tab there.
 */
function openEditor(url: string, tabOf?: BrowserWindow, draft?: unknown): void {
  const address = url.startsWith("/") ? `${BASE}${url}` : url
  if (!address.startsWith(BASE)) throw "Not a document of this app."
  const key = documentKey(address)
  let window = editors.get(key)
  if (!window || window.isDestroyed()) {
    const bounds = visibleBounds(key)
    window = makeWindow({
      ...EDITOR_SIZE,
      minWidth: EDITOR_MIN.width,
      minHeight: EDITOR_MIN.height,
      fullscreenable: true,
      // Document windows are tabs of one another when the person wants tabs (Window > Merge All Windows,
      // or "Prefer tabs" in System Settings), with a tab bar that has a New Tab button.
      ...(mac ? { tabbingIdentifier: "underleaf-document" } : {}),
      ...(bounds ?? { center: true }),
    })
    const opened = window
    editors.set(key, opened)
    const file = documentPath(address)
    if (file) {
      windowFiles.set(opened.id, file)
      // The window stands for its file: Mission Control, the Window menu and the title bar's proxy icon.
      if (mac) opened.setRepresentedFilename(file)
      noteOpened(file)
    }
    if (tabOf && !tabOf.isDestroyed() && mac) tabOf.addTabbedWindow(opened)
    opened.on("new-window-for-tab", () => void newDocument(opened))
    opened.on("close", () => rememberBounds(key, opened))
    opened.on("closed", () => {
      if (editors.get(key) === opened) editors.delete(key)
      windowFiles.delete(opened.id)
      saveSession()
      // The page writes its last edits as it goes; the home screen's picture is taken after them.
      if (file && !quitting) setTimeout(() => { if (!quitting) pictures.documentPicture(file, () => !quitting).catch(() => undefined) }, 1000)
      if (BrowserWindow.getFocusedWindow() === null) activityFor(null)
    })
    opened.on("enter-full-screen", () => void opened.webContents.executeJavaScript("document.documentElement.classList.add('mac-fullscreen')").catch(() => {}))
    opened.on("leave-full-screen", () => void opened.webContents.executeJavaScript("document.documentElement.classList.remove('mac-fullscreen')").catch(() => {}))
    if (draft) pendingDrafts.set(opened.webContents, draft)
    void opened.loadURL(address)
    opened.webContents.once("did-finish-load", saveSession)
  }
  if (window.isMinimized()) window.restore()
  window.focus()
  if (launcher && !launcher.isDestroyed()) launcher.close()
}

/** The file each editor window shows, by window id. */
const windowFiles = new Map<number, string>()
let quitting = false

/**
 * Handoff: the document in front is the activity this Mac offers to the person's other Macs, which
 * open the same file when they can reach it (iCloud Drive, a shared folder).
 */
const HANDOFF_ACTIVITY = "xyz.underleaf.app.editing"
function activityFor(window: BrowserWindow | null): void {
  if (!mac) return
  const file = window ? windowFiles.get(window.id) : undefined
  try {
    if (file) app.setUserActivity(HANDOFF_ACTIVITY, { path: file, title: window!.getTitle() })
    else app.invalidateCurrentActivity()
  } catch {
    // Handoff off or not available
  }
}

/** The menu follows the window in front: File > Share shares its file. */
function windowFocused(window: BrowserWindow): void {
  activityFor(window)
  const file = windowFiles.get(window.id) ?? null
  if (file === menuState.currentFile) return
  menuState.currentFile = file
  rebuildMenu()
}

/**
 * Windows: with the caption buttons drawn over the page there is no menu bar, so pressing and releasing
 * Alt on its own opens the app's menu under the header's left corner, as Alt shows the menu bar elsewhere.
 * Shortcuts keep working: the menu's accelerators stay registered.
 */
function watchAltKey(window: BrowserWindow): void {
  let altAlone = false
  window.webContents.on("before-input-event", (_event, input) => {
    if (input.type === "keyDown") altAlone = input.key === "Alt" && !input.isAutoRepeat && !input.control && !input.shift && !input.meta
    else if (input.type === "keyUp" && input.key === "Alt" && altAlone) {
      altAlone = false
      showAppMenu(window)
    }
  })
}

function showAppMenu(window: BrowserWindow, x = 12, y = TITLEBAR_HEIGHT): void {
  Menu.getApplicationMenu()?.popup({ window, x: Math.round(x), y: Math.round(y) })
}

const MAX_RESTORED = 12

/** Opens the documents that were open when the app last quit; false when there were none. */
function restoreSession(): boolean {
  if (process.env.UNDERLEAF_NO_RESTORE === "1") return false
  // A long list reopens a few windows at a time, and only the most recent ones: each window is a whole page.
  const documents = readSession().slice(-MAX_RESTORED)
  documents.forEach((doc, index) => {
    setTimeout(() => {
      try {
        openEditor(doc.url)
      } catch {
        // a document that is gone stays closed
      }
    }, Math.floor(index / 3) * 400)
  })
  return documents.length > 0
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

/**
 * A document file from Finder, Explorer, the file manager, Spotlight, the Dock or the Jump List. A
 * `.underleaf` file opens where it is, so edits go to that file; a `.uleaf` package is unpacked into the library.
 */
async function openDocumentFile(file: string): Promise<void> {
  try {
    if (path.extname(file).toLowerCase() === ".underleaf" && existsSync(file)) {
      openEditor(documentUrl(path.resolve(file)))
      return
    }
    const { url } = await engine.call<{ url: string }>("library_import_file", { file })
    openEditor(url)
  } catch (error) {
    errorBox("Underleaf could not open this file", error)
  }
}

async function newDocument(tabOf?: BrowserWindow): Promise<void> {
  try {
    const { url } = await engine.call<{ url: string }>("library_create", { title: "Untitled" })
    openEditor(url, tabOf)
  } catch (error) {
    errorBox("Underleaf could not make a document", error)
  }
}

async function importDocument(): Promise<void> {
  const owner = focusedWindow()
  const options = { title: "Import a document", properties: ["openFile" as const], filters: [{ name: "Underleaf, Markdown and Word documents", extensions: ["uleaf", "underleaf", "md", "markdown", "docx"] }] }
  const chosen = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
  if (!chosen.canceled && chosen.filePaths[0]) await openDocumentFile(chosen.filePaths[0])
}

async function refreshRecent(): Promise<void> {
  const recent = await engine.call<Array<{ path: string; title: string; url?: string }>>("library_recent", { limit: 10 }).catch(() => [])
  updateJumpList(recent.flatMap((doc) => {
    const file = doc.url ? documentPath(doc.url) : null
    return file ? [{ path: file, title: doc.title }] : []
  }))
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
      takeTour,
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
let lastProgressSent = 0

function setUpdateStatus(next: Partial<updater.UpdateStatus>): void {
  const before = updateStatus.state
  updateStatus = { ...updateStatus, ...next, current: app.getVersion() }
  const busy = updateStatus.state === "checking" || updateStatus.state === "downloading" || updateStatus.state === "verifying"
  // The Dock icon (macOS) and taskbar button (Windows, some Linux docks) show the download as the system shows one.
  const fraction = updateStatus.state === "downloading" && updateStatus.progress?.total ? updateStatus.progress.received / updateStatus.progress.total : updateStatus.state === "verifying" ? 2 : -1
  for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.setProgressBar(fraction > 1 ? 2 : fraction, { mode: fraction > 1 ? "indeterminate" : "normal" })
  if (updateStatus.state !== before || !busy) {
    menuState.checking = busy
    menuState.updateLabel = updateStatus.state === "downloading" || updateStatus.state === "verifying" ? "Downloading Update…" : undefined
    menuState.updateReady = updateStatus.state === "ready" ? updateStatus.version ?? null : updater.updateReady()
    rebuildMenu()
  }
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send("underleaf:emit", "update-status", updateStatus)
  }
}

async function checkForUpdates(): Promise<updater.UpdateStatus> {
  if (menuState.checking) return updateStatus
  if (updater.updateReady()) return updateStatus
  setUpdateStatus({ state: "checking", message: undefined, progress: undefined })
  try {
    const result = await updater.checkForUpdate({
      download(version, notes, received, total) {
        // At most ten updates a second reach the windows.
        const now = Date.now()
        if (received !== 0 && received !== total && now - lastProgressSent < 100) return
        lastProgressSent = now
        setUpdateStatus({ state: "downloading", version, notes, progress: { received, total } })
      },
      verify(version) {
        setUpdateStatus({ state: "verifying", version })
      },
    })
    if (result.kind === "ready") setUpdateStatus({ state: "ready", version: result.version, notes: result.notes, progress: undefined, checkedAt: Date.now() })
    else if (result.kind === "current") setUpdateStatus({ state: "current", version: undefined, notes: undefined, progress: undefined, checkedAt: Date.now() })
    else setUpdateStatus({ state: "unavailable", version: undefined, message: result.reason })
  } catch (error) {
    setUpdateStatus({ state: "error", version: undefined, progress: undefined, message: error instanceof Error ? error.message : String(error) })
  }
  return updateStatus
}

/** After an update, the first window says so once; the version that ran last is kept in app-prefs.json. */
function noteVersionChange(): void {
  const prefs = readPrefs()
  const current = app.getVersion()
  if (prefs.lastVersion && updater.compareVersions(current, prefs.lastVersion) > 0) updateStatus = { ...updateStatus, updatedFrom: prefs.lastVersion }
  if (prefs.lastVersion !== current) writePrefs({ lastVersion: current })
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
function readPrefs(): { icon?: AppIcon; lastVersion?: string } {
  const prefs = readJsonObject(prefsFile())
  return {
    ...(prefs.icon === "dark" || prefs.icon === "light" ? { icon: prefs.icon } : {}),
    ...(typeof prefs.lastVersion === "string" ? { lastVersion: prefs.lastVersion } : {}),
  }
}
function writePrefs(change: { icon?: AppIcon; lastVersion?: string }): void {
  // Kept for this run when it can't be written.
  writeJsonObject(prefsFile(), { ...readJsonObject(prefsFile()), ...change })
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
  writePrefs({ icon: appIcon })
  applyAppIcon()
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send("underleaf:emit", "app-icon", appIcon)
  return appIcon
}

// ---- the page's calls ---------------------------------------------------------

const ENGINE_COMMANDS = new Set([
  "editor_save_delta", "editor_review", "editor_versions", "editor_version", "editor_checkpoint",
  "editor_chats", "editor_save_chats", "markdown_parse_paste", "markdown_export", "document_parse_bibtex", "document_compile_drawing_shapes",
  "library_list", "library_preview", "library_templates", "library_defaults", "library_set_defaults", "library_create", "library_open", "library_rename", "library_duplicate",
  "library_trash", "library_restore", "library_search", "library_import_file",
  "agents_list", "agents_cancel", "agents_approve", "agents_setup_cancel", "inline_ai", "inline_ai_cancel", "mcp_server",
  "account_status", "account_sign_out", "account_delete", "share_status", "share_publish", "share_unpublish", "share_list", "share_turn_off",
])

/** Chipi's attach button: files chosen in the system's Open panel, saved beside the document like pasted ones. */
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
    const bytes = await readFile(file)
    attached.push(await engine.call("agents_attach", { path: documentPath, name: path.basename(file), contentType: "", bytes: bytes.toString("base64") }))
  }
  return attached
}

/** Windows closed because their document is going to the trash: nothing to ask about. */
const trashing = new WeakSet<BrowserWindow>()

function closeUnsaved(window: BrowserWindow): boolean {
  return dialog.showMessageBoxSync(window, {
    type: "warning",
    message: "Your latest changes aren’t saved",
    detail: "Underleaf couldn’t write them to the file. Closing now loses them.",
    buttons: ["Cancel", "Close Without Saving"],
    defaultId: 0,
    cancelId: 0,
  }) === 1
}

/** Closes the document's window, if it has one, and waits for the last edits it writes as it goes. */
async function closeEditorOf(file: string): Promise<void> {
  const window = editors.get(documentKey(documentUrl(file)))
  if (!window || window.isDestroyed()) return
  const closed = new Promise<void>((resolve) => window.once("closed", () => resolve()))
  trashing.add(window)
  window.close()
  await closed
  // The save it sent on the way out reaches the app's process just after.
  await new Promise((resolve) => setTimeout(resolve, 250))
}

/** A download from the page, saved where the person chooses; false when they cancel. */
async function saveFile(owner: BrowserWindow | null, name: string, bytes: Buffer): Promise<boolean> {
  const stem = path.basename(name)
  // Tests save without a Save panel.
  if (process.env.UNDERLEAF_SAVE_DIR) {
    writeFileSync(path.join(process.env.UNDERLEAF_SAVE_DIR, stem), bytes)
    return true
  }
  const extension = path.extname(stem).slice(1)
  const options = { defaultPath: path.join(app.getPath("documents"), stem), ...(extension ? { filters: [{ name: extension.toUpperCase(), extensions: [extension] }] } : {}) }
  const chosen = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
  if (chosen.canceled || !chosen.filePath) return false
  writeFileSync(chosen.filePath, bytes)
  return true
}

/** Where a document of the library is on disk. */
async function libraryFile(relative: string): Promise<string | null> {
  return documentPath((await engine.call<{ url: string }>("library_open", { path: relative })).url)
}

async function answer(sender: WebContents, cmd: string, args: Record<string, unknown>): Promise<unknown> {
  const window = BrowserWindow.fromWebContents(sender)
  const printing = pdf.printJobFor(sender.id)
  if (printing) {
    // The print window shows the document the editor sent, and never writes the file.
    if (cmd === "editor_open") return { document: printing.document, fileDigest: "" }
    if (cmd === "editor_save_delta") return { fileDigest: "", merged: null, keptEditorBlocks: [], written: false }
    if (cmd === "editor_close" || cmd === "editor_chats") return null
  }
  switch (cmd) {
    case "editor_open": {
      const opened = await engine.call("editor_open", args)
      forgetOpenPaths()
      const file = String(args.path ?? "")
      if (window && file && path.isAbsolute(file)) {
        windowFiles.set(window.id, file)
        if (window.isFocused()) windowFocused(window)
      }
      void refreshRecent()
      return opened
    }
    case "editor_close": {
      // Another window may still have the file open. Compare exact keys so a shorter path doesn't match a longer sibling.
      const closing = documentKey(documentUrl(String(args.path)))
      if ([...editors.values()].filter((w) => !w.isDestroyed() && documentKey(w.webContents.getURL()) === closing).length > 1) return null
      const closed = await engine.call("editor_close", args)
      forgetOpenPaths()
      return closed
    }
    case "editor_upload":
    case "agents_attach":
    case "library_import":
      return engine.call(cmd, { ...args, bytes: Buffer.from(args.bytes as Uint8Array).toString("base64") })
    case "library_picture": {
      const file = await libraryFile(String(args.path))
      return file ? pictures.documentPicture(file, () => !sender.isDestroyed()) : null
    }
    case "library_template_picture": {
      const id = String(args.template)
      return pictures.templatePicture(id, await engine.call("library_template", { template: id }), () => !sender.isDestroyed())
    }
    case "library_trash": {
      const file = await libraryFile(String(args.path))
      // An open window would go on saving into a document that is in the trash.
      if (file) await closeEditorOf(file)
      return engine.call(cmd, args)
    }
    case "library_delete": {
      const file = await libraryFile(String(args.path))
      // Nor may it write the file back once it is gone.
      if (file) await closeEditorOf(file)
      const deleted = await engine.call(cmd, args)
      if (file) pictures.forgetPicture(file)
      return deleted
    }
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
      const running = engine.call(cmd, rest, (event) => send("underleaf:stream", event)).finally(() => send("underleaf:stream-end"))
      if (cmd === "agents_run") {
        // A window closed mid-run takes its agent with it: nothing may keep writing to a document with no Stop button.
        const { sessionId } = (rest.request ?? {}) as { sessionId?: string }
        const stop = () => void engine.call("agents_cancel", { sessionId }).catch(() => {})
        const forget = () => { sender.removeListener("destroyed", stop) }
        sender.once("destroyed", stop)
        running.then(forget, forget)
        // A turn that ends while the person is in another app gets a notification.
        running.then(() => attention.agentFinished(window, false), (error) => {
          if (!/cancel/i.test(String(error))) attention.agentFinished(window, true)
        })
      }
      return running
    }
    case "account_sign_in":
      // The engine waits on a loopback address for underleaf.xyz to send the sign-in back; the browser goes to Google.
      return engine.call("account_sign_in", {}, (event) => {
        const url = (event as { kind?: string; url?: string } | null)?.url
        if ((event as { kind?: string } | null)?.kind === "open" && typeof url === "string") openOutside(url)
      })
    case "agents_pick_files":
      return pickAttachments(window, String(args.path))
    case "agents_pick_folder": {
      const options = { title: "Add a folder", buttonLabel: "Add Folder", properties: ["openDirectory" as const, "createDirectory" as const] }
      const chosen = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
      return chosen.canceled ? null : (chosen.filePaths[0] ?? null)
    }
    case "pdf_render": {
      const rendered = await pdf.render(args.request as pdf.PrintRequest)
      // Pages kept for the Export dialog go with its window: a hidden one left behind would keep the app from quitting.
      if (window?.isDestroyed()) pdf.forget(rendered.token)
      else window?.once("closed", () => pdf.forget(rendered.token))
      return rendered
    }
    case "pdf_print":
      return pdf.print(args.request as pdf.PrintRequest)
    case "pdf_page":
      return pdf.page(String(args.token), Number(args.page))
    case "pdf_forget":
      return pdf.forget(String(args.token))
    case "pdf_save":
      return pdf.save(window, String(args.token))
    case "show_home":
      return showLauncher()
    case "save_file":
      return saveFile(window, String(args.name), Buffer.from(args.bytes as Uint8Array))
    case "open_editor":
      return openEditor(String(args.url), undefined, window === launcher ? args.draft : undefined)
    case "take_draft": {
      const draft = pendingDrafts.get(sender)
      pendingDrafts.delete(sender)
      return draft
    }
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
    case "analytics_choice":
      return engine.call<{ enabled: boolean; locked: boolean }>("telemetry_status").then(({ enabled, locked }) => ({ enabled, locked }))
    case "set_analytics_choice": {
      const { enabled, locked } = await engine.call<{ enabled: boolean; locked: boolean }>("telemetry_set", { enabled: args.enabled === true })
      forgetLocalMarker()
      // Every open window stops sending at once; turning it back on takes effect at the next start.
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send("underleaf:emit", "analytics-choice", { enabled })
      return { enabled, locked }
    }
    case "update_status":
      return updateStatus
    case "update_check":
      return checkForUpdates()
    case "update_seen":
      updateStatus = { ...updateStatus, updatedFrom: undefined }
      return null
    case "command_line_status":
      return commandLine.status()
    case "install_command_line":
      return commandLine.install()
    case "app_icon":
      return appIcon
    case "set_app_icon":
      return setAppIcon(args.icon as AppIcon)
    case "close_window":
      return window?.close()
    case "show_app_menu":
      return window ? showAppMenu(window, Number(args.x ?? 12), Number(args.y ?? TITLEBAR_HEIGHT)) : null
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
ipcMain.on("underleaf:system-colors", (event) => { event.returnValue = systemColors() })

/** The editor window showing the document an agent session (`file:<path>`) works on. */
function windowForSession(session: unknown): BrowserWindow | null {
  const file = String(session ?? "").replace(/^file:/, "")
  for (const [id, shown] of windowFiles) if (shown === file) return BrowserWindow.fromId(id)
  return null
}

engine.onEmit((name, payload) => {
  if (name === "agents-approval") attention.approvalAsked(payload as never, windowForSession((payload as { session?: unknown })?.session))
  if (name === "agents-approval-closed") attention.approvalClosed(payload as never)
  for (const window of BrowserWindow.getAllWindows()) if (!window.webContents.isDestroyed()) window.webContents.send("underleaf:emit", name, payload)
})

// ---- the app ------------------------------------------------------------------

const exportRequest = exportRequestFile
if (exportRequest || exportServerMode) {
  // The command line printing one document or keeping a warm worker (export.ts): no windows of its own, and it runs beside an open app.
  app.on("window-all-closed", () => {})
  app.whenReady().then(() => {
    serveHeadless()
    handleScheme()
    // New clients also pass a one-shot request so older apps stay headless.
    if (exportServerMode) void runExportServer()
    else if (exportRequest) void runExport(exportRequest)
  })
} else if (!app.requestSingleInstanceLock()) {
  app.exit(0)
} else {
  app.on("second-instance", (_event, argv, cwd) => {
    for (const file of argv.slice(1).filter((a) => !a.startsWith("-") && isDocumentFile(a))) void openDocumentFile(path.resolve(cwd, file))
    // The Jump List's and the Linux launcher's New Document.
    if (argv.includes("--new-document")) void newDocument()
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
  // Handoff from another Mac: open the same file when this Mac can reach it.
  app.on("continue-activity", (event, type, info) => {
    if (type !== HANDOFF_ACTIVITY) return
    event.preventDefault()
    const file = String((info as { path?: unknown })?.path ?? "")
    if (file && existsSync(file)) {
      if (ready) void openDocumentFile(file)
      else pending.push(file)
    }
  })

  app.whenReady().then(() => {
    handleScheme()
    rebuildMenu()
    if (appIcon === "dark") applyAppIcon()
    nativeTheme.on("updated", restyleWindows)
    watchSystemColors((colors) => {
      for (const window of BrowserWindow.getAllWindows()) if (!window.webContents.isDestroyed()) window.webContents.send("underleaf:emit", "system-colors", colors)
    })
    const asked = pending.length > 0 || process.argv.includes("--new-document")
    if (process.env.UNDERLEAF_OPEN) openEditor(documentUrl(path.resolve(process.env.UNDERLEAF_OPEN)))
    else if (!asked && !restoreSession()) showLauncher()
    if (process.argv.includes("--new-document")) void newDocument()
    ready = true
    for (const file of pending.splice(0)) void openDocumentFile(file)
    void registerFileTypes()
    commandLine.keepCurrent()
    void engine.call("ping").catch(() => {})
    updater.cleanUp()
    noteVersionChange()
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
    // Remember the documents open now, before their windows close one by one.
    saveSession()
    quitting = true
  })
  app.on("will-quit", () => {
    updater.applyOnQuit(restarting)
    stopWatchingSystemColors()
    engine.stop()
  })
}

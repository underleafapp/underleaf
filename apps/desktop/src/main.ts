import path from "node:path"
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, Notification, shell } from "electron"
import { documentArguments, DOCUMENT_EXTENSIONS, importDocument, isDocumentFile } from "./documents"
import { Engine, libraryDirectory } from "./engine"
import { buildMenu, type MenuState } from "./menu"
import { exportPdf } from "./print"
import { Updater } from "./updater"
import { loadWindowState, trackWindowState } from "./window-state"

// Underleaf's desktop app: one window around the editor that the engine (the
// installed underleaf CLI, see engine.ts) serves on 127.0.0.1. Documents live
// in the app's library (<userData>/Documents); people bring them in and take
// them out as .uleaf files. The editor stays in the window; every other link
// opens in the browser.

const mac = process.platform === "darwin"
const HEADER_HEIGHT = 52

app.setName("Underleaf")
// A separate library and settings, for trying a build without touching your own.
if (process.env.UNDERLEAF_USER_DATA) app.setPath("userData", path.resolve(process.env.UNDERLEAF_USER_DATA))
if (!app.requestSingleInstanceLock()) app.exit(0)

const engine = new Engine()
let window: BrowserWindow | undefined
let pendingFiles: string[] = documentArguments(process.argv)
let menuState: MenuState = {}

const updater = new Updater({
  engine: () => ({ location: engine.location, env: engine.env }),
  onChecking: (checking) => setMenu({ checking }),
  onReady: (version) => {
    setMenu({ updateReady: version, checking: false })
    window?.webContents.send("underleaf:update-ready", version)
    if (Notification.isSupported()) {
      const note = new Notification({ title: "Underleaf update ready", body: `Restart Underleaf to start using ${version}.` })
      note.on("click", restartToUpdate)
      note.show()
    }
  },
})

function setMenu(change: MenuState): void {
  menuState = { ...menuState, ...change }
  buildMenu({ newDocument, importDocument: chooseDocument, goHome, checkForUpdates, restartToUpdate }, menuState)
}

const background = () => nativeTheme.shouldUseDarkColors ? "#323232" : "#f8f8f8"

function statusPage(text: string): string {
  const escaped = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  const color = nativeTheme.shouldUseDarkColors ? "#999" : "#888"
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<html><body style="font:13px system-ui,-apple-system,sans-serif;color:${color};display:flex;height:100vh;margin:0;align-items:center;justify-content:center;background:${background()};-webkit-app-region:drag">${escaped}</body></html>`)}`
}

function isLocal(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url)
    return hostname === "127.0.0.1" || hostname === "localhost" || ["about:", "blob:", "data:", "devtools:"].includes(protocol)
  } catch { return false }
}

function openOutside(url: string): void {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url)
}

function createWindow(): BrowserWindow {
  const saved = loadWindowState()
  const view = new BrowserWindow({
    width: saved?.bounds.width ?? 1280,
    height: saved?.bounds.height ?? 860,
    ...(saved ? { x: saved.bounds.x, y: saved.bounds.y } : {}),
    minWidth: 720,
    minHeight: 480,
    title: "Underleaf",
    show: false,
    backgroundColor: background(),
    autoHideMenuBar: !mac,
    ...(mac ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 18, y: Math.round((HEADER_HEIGHT - 16) / 2) } } : {}),
    ...(process.platform === "linux" ? { icon: path.join(process.resourcesPath, "icon.png") } : {}),
    webPreferences: { preload: path.join(app.getAppPath(), "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  })
  if (saved?.maximized) view.maximize()
  trackWindowState(view)
  view.once("ready-to-show", () => view.show())

  const contents = view.webContents
  contents.setWindowOpenHandler(({ url }) => {
    if (engine.url && url.startsWith(engine.url)) void contents.loadURL(url)
    else openOutside(url)
    return { action: "deny" }
  })
  contents.on("will-navigate", (event, url) => {
    if (isLocal(url)) return
    event.preventDefault()
    openOutside(url)
  })
  // Hidden in the title bar, but used by the Window menu, the Dock and the taskbar.
  view.on("page-title-updated", (event, title) => {
    event.preventDefault()
    const page = title.trim()
    const onHome = !page || page.startsWith("Underleaf") || new URL(contents.getURL() || "about:blank").pathname === "/"
    view.setTitle(onHome ? "Underleaf" : page.replace(/\s+[·|–-]\s+Underleaf$/, ""))
  })
  const fullScreenClass = (on: boolean) => void contents.executeJavaScript(`document.documentElement.classList.toggle('mac-fullscreen', ${on})`).catch(() => undefined)
  view.on("enter-full-screen", () => fullScreenClass(true))
  view.on("leave-full-screen", () => fullScreenClass(false))
  contents.on("did-finish-load", () => { if (view.isFullScreen()) fullScreenClass(true) })
  contents.on("render-process-gone", (_event, details) => { if (details.reason !== "clean-exit") contents.reload() })

  // Downloads (Export .uleaf, PDF, Markdown…): Electron asks where to save; show the file when done.
  contents.session.on("will-download", (_event, item) => {
    item.once("done", (_done, state) => { if (state === "completed") shell.showItemInFolder(item.getSavePath()) })
  })
  return view
}

async function startEngine(): Promise<void> {
  const view = window!
  void view.loadURL(statusPage("Opening Underleaf…"))
  try {
    const url = await engine.start(libraryDirectory())
    await view.loadURL(url)
    const waiting = pendingFiles
    pendingFiles = []
    const last = waiting.at(-1)
    if (last) await openDocumentFile(last)
  } catch (error) {
    void view.loadURL(statusPage("Underleaf could not start."))
    await dialog.showMessageBox(view, { type: "error", message: "Underleaf could not start", detail: error instanceof Error ? error.message : String(error) })
  }
}

async function openDocumentFile(file: string): Promise<void> {
  const view = window
  if (!view) return
  if (!engine.url) { pendingFiles.push(file); return }
  try {
    await view.loadURL(await importDocument(engine.url, file))
  } catch (error) {
    await dialog.showMessageBox(view, { type: "warning", message: `${path.basename(file)} could not be imported`, detail: error instanceof Error ? error.message : String(error) })
  }
}

function goHome(): void { if (engine.url) void window?.loadURL(engine.url) }

function newDocument(): void {
  if (!window || !engine.url) return
  const contents = window.webContents
  contents.once("did-finish-load", () => {
    setTimeout(() => void contents.executeJavaScript("window.underleafHome && window.underleafHome.create()").catch(() => undefined), 300)
  })
  void window.loadURL(engine.url)
}

async function chooseDocument(): Promise<void> {
  if (!window) return
  const result = await dialog.showOpenDialog(window, {
    title: "Import",
    buttonLabel: "Import",
    message: "Choose a .uleaf document to add to Underleaf.",
    properties: ["openFile"],
    filters: [{ name: "Underleaf Document", extensions: DOCUMENT_EXTENSIONS }],
  })
  const file = result.filePaths[0]
  if (!result.canceled && file) await openDocumentFile(file)
}

async function checkForUpdates(): Promise<void> {
  try {
    const result = await updater.check()
    if (!window) return
    if (result.status === "current") await dialog.showMessageBox(window, { message: "Underleaf is up to date", detail: `You have ${result.version}, the latest version.` })
    if (result.status === "unavailable") await dialog.showMessageBox(window, { message: "Underleaf can't update itself here", detail: result.reason })
    if (result.status === "ready") {
      const choice = await dialog.showMessageBox(window, { message: `Underleaf ${result.version} is ready`, detail: "Restart now to start using it.", buttons: ["Restart", "Later"], defaultId: 0, cancelId: 1 })
      if (choice.response === 0) restartToUpdate()
    }
  } catch (error) {
    if (window) await dialog.showMessageBox(window, { type: "warning", message: "Underleaf could not check for updates", detail: error instanceof Error ? error.message : String(error) })
  }
}

let restarting = false
function restartToUpdate(): void {
  if (!updater.ready) return
  restarting = true
  // Windows swaps the app in once this process exits and relaunches it then.
  if (process.platform !== "win32") app.relaunch()
  app.quit()
}

app.on("open-file", (event, file) => {
  event.preventDefault()
  if (!isDocumentFile(file)) return
  if (app.isReady() && window) void openDocumentFile(file)
  else pendingFiles.push(file)
})

app.on("second-instance", (_event, argv) => {
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.focus()
  const file = documentArguments(argv).at(-1)
  if (file) void openDocumentFile(file)
})

ipcMain.handle("underleaf:print", async (event, message: { html?: unknown, title?: unknown, pagedBundle?: unknown }) => {
  if (!engine.url || typeof message?.html !== "string") return
  const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
  await exportPdf(engine.url, message.html, typeof message.title === "string" ? message.title : undefined, typeof message.pagedBundle === "string" ? message.pagedBundle : undefined, parent)
})
ipcMain.handle("underleaf:restart-to-update", () => restartToUpdate())

nativeTheme.on("updated", () => window?.setBackgroundColor(background()))

app.whenReady().then(() => {
  setMenu({})
  window = createWindow()
  window.on("closed", () => { window = undefined })
  void startEngine()
  updater.start()
})

app.on("window-all-closed", () => app.quit())
app.on("before-quit", () => updater.stop())
app.on("will-quit", () => {
  engine.stop()
  updater.applyOnQuit(restarting)
})

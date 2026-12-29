/**
 * What the page sees of the app: `window.__UNDERLEAF_APP__` (src/lib/desktop-app.ts reads it).
 * Every call goes to the main process (main.ts), which answers it or hands it to the engine.
 */
import { contextBridge, ipcRenderer, webUtils } from "electron"

type Listener = (payload: unknown) => void

/** Where a dropped or chosen file is on disk ("" for pasted data). */
const pathOf = (file: File): string => { try { return webUtils.getPathForFile(file) } catch { return "" } }

const invoke = <T = unknown>(cmd: string, args: Record<string, unknown> = {}): Promise<T> =>
  ipcRenderer.invoke("underleaf", cmd, args).then((answer: { ok?: unknown; err?: unknown }) => {
    if ("err" in answer) throw answer.err
    return answer.ok as T
  })

/** A command that streams events back; resolves when it ends. */
let nextStream = 1
const streams = new Map<number, Listener>()
const ended = new Map<number, () => void>()
ipcRenderer.on("underleaf:stream", (_event, id: number, payload: unknown) => streams.get(id)?.(payload))
ipcRenderer.on("underleaf:stream-end", (_event, id: number) => ended.get(id)?.())
const stream = (cmd: string, args: Record<string, unknown>, onEvent: Listener): Promise<unknown> => {
  const id = nextStream++
  streams.set(id, onEvent)
  // Every event has arrived once the stream's own end message has: the command's reply can overtake them.
  const end = new Promise<void>((resolve) => ended.set(id, resolve))
  const answer = invoke(cmd, { ...args, __stream: id })
  const settled = answer.then(() => end, () => Promise.race([end, new Promise<void>((resolve) => setTimeout(resolve, 2000))]))
  return settled.then(() => answer).finally(() => { streams.delete(id); ended.delete(id) })
}

/** Events every window hears (`editor-changed`, `agents-approval`, `update-status`, `app-icon`). */
const listeners = new Map<string, Set<Listener>>()
ipcRenderer.on("underleaf:emit", (_event, name: string, payload: unknown) => {
  if (name === "system-colors") systemColors = payload as SystemColors
  listeners.get(name)?.forEach((listener) => listener(payload))
})
const listen = (name: string, listener: Listener): (() => void) => {
  if (!listeners.has(name)) listeners.set(name, new Set())
  listeners.get(name)!.add(listener)
  return () => listeners.get(name)?.delete(listener)
}

const platform = process.platform
const flag = (name: string) => process.argv.find((arg) => arg.startsWith(`--underleaf-${name}=`))?.split("=")[1]
const color = (value: string | undefined) => (value && /^[0-9a-f]{6,8}$/i.test(value) ? value : null)
const titlebarKind = flag("titlebar")
/** The system's colors as the app knows them now; Linux reads its accent from the portal a moment after start. */
type SystemColors = { accent: string | null, highlight: string | null }
let systemColors = (ipcRenderer.sendSync("underleaf:system-colors") as SystemColors | null) ?? { accent: color(flag("accent")), highlight: color(flag("highlight")) }
const print = new URLSearchParams(location.search).get("print")

let flushEditor: (() => Promise<void>) | undefined
contextBridge.exposeInMainWorld("__UNDERLEAF_APP__", {
  version: 4,
  appVersion: ipcRenderer.sendSync("underleaf:version") as string,
  shell: "electron",
  platform,
  titlebar: titlebarKind === "mac" ? { height: 52, inset: 84 } : null,
  /**
   * Windows: the system's caption buttons drawn over the right end of the page's header (52 px tall).
   * The page keeps that corner clear (`navigator.windowControlsOverlay` says how wide it is).
   */
  titlebarOverlay: titlebarKind === "overlay" ? { height: 52 } : null,
  /** The window's material behind sidebars ("vibrancy" on macOS, "mica" on Windows 11), or null. */
  material: ((value) => (value === "vibrancy" || value === "mica" ? value : null))(flag("material")),
  /** The person's accent color as RRGGBBAA (macOS and Windows), or null. */
  accent: systemColors.accent,
  /** The person's text selection color as RRGGBB (macOS and Windows), or null. */
  highlight: systemColors.highlight,
  /** Called when the person changes their accent or highlight color in the system's settings. */
  onSystemColors: (listener: Listener) => {
    // A change that arrived before the page listened is passed on at once.
    listener(systemColors)
    return listen("system-colors", listener)
  },
  /** Opens the app's menu (Windows, where the header is the title bar and there is no menu bar). */
  showAppMenu: (x?: number, y?: number) => invoke("show_app_menu", { x, y }),
  /** Set in the hidden window that prints a document (src/lib/print-mode.ts). */
  print: print ? true : undefined,
  openEditor: (url: string, options?: { draft?: unknown }) => invoke("open_editor", { url, draft: options?.draft }),
  takeDraft: () => invoke("take_draft"),
  openSettings: (section?: string) => invoke("open_settings", { section }),
  setWindowTheme: (theme: string) => invoke("set_window_theme", { theme }),
  restartToUpdate: () => invoke("restart_to_update"),
  updates: {
    status: () => invoke("update_status"),
    check: () => invoke("update_check"),
    seen: () => invoke("update_seen"),
    onStatus: (listener: Listener) => listen("update-status", listener),
  },
  analytics: {
    get: () => invoke("analytics_choice"),
    set: (enabled: boolean) => invoke("set_analytics_choice", { enabled }),
    onChange: (listener: Listener) => listen("analytics-choice", listener),
  },
  appIcon: {
    get: () => invoke("app_icon"),
    set: (icon: string) => invoke("set_app_icon", { icon }),
    onChange: (listener: Listener) => listen("app-icon", listener),
  },
  commandLine: {
    status: () => invoke("command_line_status"),
    install: () => invoke("install_command_line"),
  },
  closeWindow: () => invoke("close_window"),
  showHome: () => invoke("show_home"),
  saveFile: (name: string, bytes: ArrayBuffer) => invoke("save_file", { name, bytes: new Uint8Array(bytes) }),
  pdf: {
    render: (request: unknown) => invoke("pdf_render", { request }),
    page: (token: string, page: number) => invoke("pdf_page", { token, page }),
    forget: (token: string) => invoke("pdf_forget", { token }),
    save: (token: string) => invoke("pdf_save", { token }),
    print: (request: unknown) => invoke("pdf_print", { request }),
  },
  editor: {
    onFlush: (flush: () => Promise<void>) => {
      flushEditor = flush
      return () => { if (flushEditor === flush) flushEditor = undefined }
    },
    flushBeforeClose: async () => {
      if (!flushEditor) throw new Error("Wait for the document to open before removing it.")
      await flushEditor()
    },
    open: (path: string) => invoke("editor_open", { path }),
    saveDelta: (path: string, delta: unknown, baseDigest: string) => invoke("editor_save_delta", { path, delta, baseDigest }),
    close: (path: string) => invoke("editor_close", { path }),
    review: (path: string, request: unknown) => invoke("editor_review", { path, request }),
    versions: (path: string, before?: string, limit?: number) => invoke("editor_versions", { path, before, limit }),
    version: (path: string, version: number) => invoke("editor_version", { path, version }),
    checkpoint: (path: string, label: string) => invoke("editor_checkpoint", { path, label }),
    chats: (path: string) => invoke("editor_chats", { path }),
    saveChats: (path: string, chats: unknown) => invoke("editor_save_chats", { path, chats }),
    upload: (path: string, key: string, contentType: string, bytes: ArrayBuffer) => invoke("editor_upload", { path, key, contentType, bytes: new Uint8Array(bytes) }),
    onChanged: (listener: Listener) => listen("editor-changed", listener),
  },
  /** Underleaf account and share links (crates/underleaf-engine/src/share.rs). */
  account: {
    status: () => invoke("account_status"),
    signIn: () => invoke("account_sign_in"),
    signOut: () => invoke("account_sign_out"),
    delete: () => invoke("account_delete"),
  },
  share: {
    status: (path: string) => invoke("share_status", { path }),
    publish: (path: string) => invoke("share_publish", { path }),
    unpublish: (path: string) => invoke("share_unpublish", { path }),
    list: () => invoke("share_list"),
    turnOff: (id: string) => invoke("share_turn_off", { id }),
  },
  library: {
    list: (trashed?: boolean) => invoke("library_list", { trashed }),
    preview: (path: string) => invoke("library_preview", { path }),
    templates: () => invoke("library_templates"),
    picture: (path: string) => invoke("library_picture", { path }),
    templatePicture: (template: string) => invoke("library_template_picture", { template }),
    defaults: () => invoke("library_defaults"),
    setDefaults: (publishing: unknown) => invoke("library_set_defaults", { publishing }),
    create: (title: string, template?: string) => invoke("library_create", { title, template }),
    open: (path: string) => invoke("library_open", { path }),
    rename: (path: string, title: string) => invoke("library_rename", { path, title }),
    duplicate: (path: string) => invoke("library_duplicate", { path }),
    trash: (path: string) => invoke("library_trash", { path }),
    restore: (path: string) => invoke("library_restore", { path }),
    delete: (path: string) => invoke("library_delete", { path }),
    search: (query: string) => invoke("library_search", { query }),
    // A file from disk is read where it is, so a Markdown file's pictures come with it; pasted data has no path.
    import: async (file: File) => {
      const path = pathOf(file)
      return path ? invoke("library_import_file", { file: path }) : invoke("library_import", { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
    },
    export: (path: string) => invoke("library_export", { path }),
  },
  agents: {
    list: () => invoke("agents_list"),
    run: (request: unknown, onEvent: Listener) => stream("agents_run", { request }, onEvent),
    cancel: (sessionId: string) => invoke("agents_cancel", { sessionId }),
    approve: (id: string, allow: boolean) => invoke("agents_approve", { id, allow }),
    onApproval: (listener: Listener) => {
      const stopOpen = listen("agents-approval", (payload) => listener({ type: "ask", ...(payload as object) }))
      const stopClosed = listen("agents-approval-closed", (payload) => listener({ type: "closed", ...(payload as object) }))
      return () => { stopOpen(); stopClosed() }
    },
    setup: (agent: string, login: boolean, onEvent: Listener) => stream("agents_setup", { agent, login }, onEvent),
    cancelSetup: (agent: string) => invoke("agents_setup_cancel", { agent }),
    inlineAi: (request: unknown) => invoke("inline_ai", { request }),
    inlineAiCancel: (id: string) => invoke("inline_ai_cancel", { id }),
    attach: (path: string, name: string, contentType: string, bytes: ArrayBuffer) => invoke("agents_attach", { path, name, contentType, bytes: new Uint8Array(bytes) }),
    pickFiles: (path: string) => invoke("agents_pick_files", { path }),
    pickFolder: () => invoke("agents_pick_folder"),
    /** Where a dropped file or folder is on disk ("" for pasted data). */
    pathOf,
  },
  mcp: {
    server: () => invoke("mcp_server"),
  },
  native: {
    menu: (items: unknown, x?: number, y?: number) => invoke("native_menu", { items, x, y }),
    confirm: (request: unknown) => invoke("native_confirm", { request }),
  },
  markdown: {
    parsePaste: (request: unknown) => invoke("markdown_parse_paste", { request }),
    serialize: (request: unknown) => invoke("markdown_export", { request }),
  },
  document: {
    parseBibtex: (request: unknown) => invoke("document_parse_bibtex", { request }),
    compileDrawingShapes: (request: unknown) => invoke("document_compile_drawing_shapes", { request }),
  },
})

// Empty space marked data-app-drag moves the window like a title bar; controls inside it opt out.
const DRAG_CSS = `
[data-app-drag] { -webkit-app-region: drag; }
[data-app-drag] :is(button, a, input, textarea, select, label, summary, [contenteditable=''], [contenteditable='true'], [role='button'], [role='menuitem'], [role='tab'], [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox'], [data-no-drag]) { -webkit-app-region: no-drag; }
`
window.addEventListener("DOMContentLoaded", () => {
  if (print) return
  const style = document.createElement("style")
  style.textContent = DRAG_CSS
  document.head.appendChild(style)
})

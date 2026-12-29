/**
 * The Underleaf desktop app (Electron, `apps/desktop`) marks the page with
 * `window.__UNDERLEAF_APP__` (its preload, `apps/desktop/src/preload.ts`). On macOS the window has no visible
 * title bar: the page gets `html.mac-app`, headers leave room for the traffic
 * lights with the `mac-app:` variant, and empty space marked `data-app-drag`
 * moves the window as a title bar would (`app-region` in `index.css`). Windows
 * and Linux keep the system title bar and get only `html.desktop-app`.
 */
import type { EditorSelection } from '@/editor/read-selection'

export type AccountStatus = { signedIn: true; email: string; name: string | null; server: string } | { signedIn: false; server: string }
/** A link in the person's account, with the file here it was made from when that is known. */
export interface SharedLink { id: string; url: string; title: string; updatedAt: string; path?: string }
export type ShareStatus = { shared: true; id: string; url: string } | { shared: false }

/** A document as the app reads it from its file. */
export interface EditorDocument {
  id: string
  createdAt: string
  title: string
  content: unknown[]
  publishing: Record<string, unknown>
  variables: Array<{ key: string; value: string }>
}

export interface EditorSaveResult {
  fileDigest: string
  /** The file's content with the editor's changes merged in, when the file had changed meanwhile. */
  merged: EditorDocument | null
  keptEditorBlocks: string[]
  written: boolean
}

export interface BlockPatch {
  index: number
  node: unknown
}

export interface DocumentDeltaRequest {
  reset?: boolean
  order?: string[]
  updated: BlockPatch[]
  title?: string
  publishing?: Record<string, unknown>
  variables?: unknown[]
  /** What this save is, in the version history (a restore); otherwise "Edited in the editor". */
  summary?: string
}

export interface RenderedPdf {
  /** Names the PDF the app keeps until `pdf.save`. */
  token: string
  pageCount: number
  byteLength: number
  /** The first page as a PNG data URL. */
  preview: string
}

/** Where `underleaf` is on this computer, and whether new terminals find it. */
export interface CommandLineStatus {
  path: string
  installed: boolean
  onPath: boolean
}

export interface BibtexParseRequest {
  source: string
  existing?: unknown[]
  replaceExisting?: boolean
}

export interface BibtexParseResult {
  entries: unknown[]
  diagnostics: Array<{ code: string; key: string | null; severity: "warning" | "error"; message: string }>
  merged?: { entries: unknown[]; added: string[]; replaced: string[]; skipped: string[] }
}

export interface MarkdownPasteRequest {
  markdown: string
  existingIds?: string[]
  citationKeys?: string[]
  hasBibliography?: boolean
}

export interface LaunchDraft {
  prompt: string
  attachments: AgentAttachment[]
}

/** A file attached to an Agent message, saved beside the document. */
export interface AgentAttachment {
  path: string
  name: string
  kind: "image" | "file"
  /** Relative to the document's folder, where the page shows the document's own images from. */
  url: string
}

export interface DesktopApp {
  version: number
  /** Set on the page `underleaf open` serves to a browser (`src/lib/served-app.ts`): no window of the app's own. */
  served?: boolean
  /** The app's release number, e.g. "0.4.0" (the app). */
  appVersion?: string
  /** Closes the window the page is in (the app). */
  closeWindow?(): Promise<void>
  /** Brings the home screen forward (the app). */
  showHome?(): Promise<void>
  /** Saves a download where the person chooses; false when they cancel (the app). */
  saveFile?(name: string, bytes: ArrayBuffer): Promise<boolean>
  platform?: string
  titlebar?: { height: number, inset: number } | null
  /** Windows: the system's caption buttons are drawn over the right end of the header. */
  titlebarOverlay?: { height: number } | null
  /** The person's text selection color as RRGGBB (macOS and Windows), or null. */
  highlight?: string | null
  /** Called when the person changes their accent or highlight color in the system's settings; returns the unsubscribe. */
  onSystemColors?(listener: (colors: { accent: string | null, highlight: string | null }) => void): () => void
  /** Opens the app's menu at a point in the window (Windows, which has no menu bar). */
  showAppMenu?(x?: number, y?: number): Promise<void>
  /** The window's platform material behind sidebars, when it has one. */
  material?: "vibrancy" | "mica" | null
  /** The person's accent color as RRGGBBAA (macOS and Windows), or null. */
  accent?: string | null
  /** Set in the hidden window that prints a document (src/lib/print-mode.ts). */
  print?: boolean
  /** PDFs: Chromium prints the editor's own pages in a hidden window. */
  pdf?: {
    render(request: { title: string; document: { title: string; content: unknown[]; publishing: unknown; variables: unknown[] }; documentPath: string; keepPages?: boolean; previewPage?: number }): Promise<RenderedPdf>
    /** One page as a PNG data URL, of a PDF rendered with `keepPages`. */
    page?(token: string, page: number): Promise<string>
    /** Drops a rendered PDF nobody will save. */
    forget?(token: string): Promise<void>
    /** Saves a rendered PDF with a Save panel; false when cancelled. */
    save(token: string): Promise<boolean>
    /** Opens the system's print dialog with the document's pages; false when cancelled. */
    print?(request: { title: string; document: { title: string; content: unknown[]; publishing: unknown; variables: unknown[] }; documentPath: string }): Promise<boolean>
  }
  /** The open document: the app reads, saves and watches the file (the app). */
  editor?: {
    open(path: string): Promise<{ document: EditorDocument; fileDigest: string }>
    saveDelta(path: string, delta: DocumentDeltaRequest, baseDigest: string): Promise<EditorSaveResult>
    onFlush?(flush: () => Promise<void>): () => void
    close(path: string): Promise<void>
    /** Publishes the highlight to the MCP server that opened this page. Available in the served editor. */
    setContext?(path: string, visibleBlocks: string[] | null): Promise<void>
    setSelection?(path: string, selection: EditorSelection | null): Promise<void>
    /** The file's version history, newest first: a page older than `before`. */
    review?(path: string, request: Record<string, unknown>): Promise<unknown>
    versions(path: string, before?: string, limit?: number): Promise<unknown>
    version(path: string, version: number): Promise<unknown>
    checkpoint(path: string, label: string): Promise<void>
    /** The Agent panel's saved conversations for the file (null when there are none). */
    chats(path: string): Promise<unknown | null>
    saveChats(path: string, chats: unknown): Promise<void>
    /** Stores an image beside the document (`<name>.assets/`); returns its relative url. */
    upload(path: string, key: string, contentType: string, bytes: ArrayBuffer): Promise<{ url: string, contentType: string, key: string }>
    /** Called when the file changes outside the editor; returns the unsubscribe. */
    onChanged(listener: (change: { path: string; document: EditorDocument; fileDigest: string }) => void): () => void
  }
  /** The person's Underleaf account, used for share links (the app). */
  account?: {
    status(): Promise<AccountStatus>
    /** Opens Google's sign-in in the browser and resolves once it has finished (up to five minutes). */
    signIn(): Promise<AccountStatus>
    signOut(): Promise<AccountStatus>
    /** Deletes the account and turns every link off. */
    delete?(): Promise<AccountStatus>
  }
  /** Share links on underleaf.xyz for a document file (the app). */
  share?: {
    status(path: string): Promise<ShareStatus>
    /** Shares the file, or publishes its newer state behind the link it already has. */
    publish(path: string): Promise<ShareStatus & { updated?: boolean }>
    unpublish(path: string): Promise<ShareStatus>
    /** Every link the signed-in person has, newest first. */
    list?(): Promise<{ shares: SharedLink[] }>
    turnOff?(id: string): Promise<{ id: string; shared: false }>
  }
  /** The library of documents: the app reads and writes the folder itself (the app). */
  library?: {
    list(trashed?: boolean): Promise<import("@/features/local/local-home-client").LocalDocumentList>
    preview(path: string): Promise<{ blocks: import("@/features/local/local-home-client").LocalPreviewBlock[] }>
    templates(): Promise<{ templates: import("@/features/local/local-home-client").LocalTemplate[] }>
    /** The first page as it prints, as a data URL; null when there is no picture of it. */
    picture?(path: string): Promise<string | null>
    templatePicture?(template: string): Promise<string | null>
    /** The publishing settings new blank documents start with. */
    defaults?(): Promise<{ publishing: Record<string, unknown> }>
    /** Replaces them (only settings about the look are kept) and resolves what was kept. */
    setDefaults?(publishing: Record<string, unknown>): Promise<{ publishing: Record<string, unknown> }>
    create(title: string, template?: string): Promise<{ path: string; url: string }>
    open(path: string): Promise<{ url: string }>
    rename(path: string, title: string): Promise<{ title: string; path?: string }>
    duplicate(path: string): Promise<{ path: string }>
    trash(path: string): Promise<{ trashed: boolean }>
    restore(path: string): Promise<{ restored: boolean }>
    delete(path: string): Promise<{ deleted: boolean }>
    /** Adds a copy of a document file (.uleaf, .underleaf, Markdown or Word). */
    import(file: File): Promise<{ path: string; url: string }>
    /** Documents with these words in their title or text. */
    search?(query: string): Promise<{ matches: { path: string; snippet?: string }[] }>
    /** Saves the document as .uleaf where the person chooses; false when they cancel. */
    export(path: string): Promise<boolean>
  }
  /** The Agent panel and inline AI: the app runs Claude, Codex, Antigravity or OpenCode itself (the app). */
  agents?: {
    list(): Promise<{ enabled: boolean, agents: import("@underleaf/contracts/agent/local-agent").LocalAgentInfo[] }>
    /** Streams a run's events; resolves when it ends. `sessionId` is the open file's `file:<path>` id. */
    run(request: Omit<import("@underleaf/contracts/agent/local-agent").LocalAgentRunRequest, "sessionId"> & { sessionId: string, /** Whether the assistant may run commands: the person approves each one ("ask", the default) or not ("turbo"). */ commands?: "ask" | "turbo" }, onEvent: (event: import("@underleaf/contracts/agent/local-agent").LocalAgentEvent) => void): Promise<void>
    cancel(sessionId: string): Promise<void>
    /** Answers a command the assistant asked to run. */
    approve?(id: string, allow: boolean): Promise<void>
    /** Called when the assistant asks to run a command (`ask`) and when that question closes (`closed`); returns the unsubscribe. */
    onApproval?(listener: (event: { type: "ask"; id: string; session: string; command: string; cwd?: string } | { type: "closed"; id: string }) => void): () => void
    setup(agent: string, login: boolean, onEvent: (event: import("@underleaf/contracts/agent/local-agent").LocalAgentSetupEvent) => void): Promise<void>
    cancelSetup(agent: string): Promise<void>
    /** Rejects with a JSON string `{ status, error }`. */
    inlineAi(request: { text?: string, action: string, prompt?: string, context?: string, agent?: string, id?: string }): Promise<{ result: string, data?: Record<string, unknown> }>
    /** Stops the inline AI question started with this `id` (its agent's process). */
    inlineAiCancel?(id: string): Promise<void>
    /** Saves a file attached to an Agent message in `<name>.assets/attachments/` beside the document `path`. */
    attach?(path: string, name: string, contentType: string, bytes: ArrayBuffer): Promise<AgentAttachment>
    /** The system's Open panel for files to attach; the files it saved (none when cancelled). */
    pickFiles?(path: string): Promise<AgentAttachment[]>
    /** The system's Open panel for a folder; its path, or null when cancelled. */
    pickFolder?(): Promise<string | null>
    /** Where a dropped file or folder is on disk ("" for pasted data). */
    pathOf?(file: File): string
  }
  /** The `underleaf` command line, which is the app's own `underleaf-mcp` put on the PATH (the app). */
  commandLine?: {
    status(): Promise<CommandLineStatus>
    install(): Promise<CommandLineStatus>
  }
  /** The app's MCP server (`underleaf-mcp` beside the app, for the library), named in the setup prompt (the app). */
  mcp?: {
    server(): Promise<{ command: string; args: string[] }>
  }
  /** The shared Underleaf Markdown codec, off the UI thread (the app). */
  markdown?: {
    parsePaste?(request: MarkdownPasteRequest): Promise<{ nodes: unknown[]; bibtexImports: string[] } | null>
    serialize?(request: { content: unknown[]; publishing: unknown }): Promise<string | null>
  }
  /** Shared Rust document helpers (BibTeX parsing/merging, drawing shape compilation). */
  document?: {
    parseBibtex?(request: BibtexParseRequest): Promise<BibtexParseResult>
    compileDrawingShapes?(request: { shapes: unknown[] }): Promise<Array<Record<string, unknown>>>
  }
  /** System menus and alerts drawn by the operating system instead of the page (`src/lib/native-ui.ts`). */
  native?: {
    /** Shows a menu at `x`, `y` (CSS pixels in the window) or at the pointer; the chosen row's id, or null when dismissed. */
    menu(items: import("@/lib/native-ui").NativeMenuItem[], x?: number, y?: number): Promise<string | null>
    /** A yes or no question in a system alert; true for the confirming button. */
    confirm(request: { title: string; message: string; confirm?: string; destructive?: boolean }): Promise<boolean>
  }
  /** Opens a document (its absolute address) in its own editor window, or brings that window forward, and closes the Open browser (the app). */
  openEditor?(url: string, options?: { draft?: LaunchDraft }): Promise<void>
  takeDraft?(): Promise<LaunchDraft | null>
  /** Opens Settings in a window of its own, or brings it forward (the app). */
  openSettings?(section?: "general" | "documents" | "account" | "agents" | "help" | "about"): Promise<void>
  /** Sets the windows' theme ("light", "dark" or "system"). */
  setWindowTheme?(theme: "light" | "dark" | "system"): Promise<void>
  restartToUpdate?(): Promise<void>
  /** Updates (apps/desktop/src/updater.ts): where they stand, a check now, and changes as they happen. */
  updates?: {
    status(): Promise<AppUpdateStatus>
    check(): Promise<AppUpdateStatus>
    /** The "updated" note was shown: forget the version the app came from. */
    seen?(): Promise<void>
    onStatus(listener: (status: AppUpdateStatus) => void): () => void
  }
  /** The anonymous usage-analytics choice (Settings > General); `locked` when DO_NOT_TRACK, UNDERLEAF_TELEMETRY or CI decides it. */
  analytics?: {
    get(): Promise<{ enabled: boolean; locked: boolean }>
    set(enabled: boolean): Promise<{ enabled: boolean; locked: boolean }>
    /** Called in every window when the choice changes; returns the unsubscribe. */
    onChange?(listener: (choice: { enabled: boolean }) => void): () => void
  }
  /** The app's icon: the light one it ships with or the dark one (Settings > General). */
  appIcon?: {
    get(): Promise<"light" | "dark">
    set(icon: "light" | "dark"): Promise<"light" | "dark">
    onChange(listener: (icon: "light" | "dark") => void): () => void
  }
}

export interface AppUpdateStatus {
  state: "idle" | "checking" | "downloading" | "verifying" | "ready" | "current" | "unavailable" | "error"
  current: string
  progress?: { received: number; total: number }
  notes?: string[]
  updatedFrom?: string
  version?: string
  message?: string
  checkedAt?: number
}

export function desktopApp(): DesktopApp | undefined {
  if (typeof window === "undefined") return undefined
  const marker = (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  return typeof marker === "object" && marker !== null ? marker as DesktopApp : undefined
}

export function installDesktopAppChrome(): void {
  const app = desktopApp()
  // A page served by `underleaf open` is a web page in someone's browser: it keeps the website's look.
  if (!app || app.served) return
  document.documentElement.classList.add("desktop-app")
  if (app.print) {
    document.documentElement.classList.add("ul-print")
    return
  }
  if (app.titlebar) document.documentElement.classList.add("mac-app")
  if (app.material) document.documentElement.classList.add("window-material")
  // The platform, for controls drawn as the system draws them (menus, highlights).
  if (app.platform === "darwin") document.documentElement.classList.add("os-mac")
  if (app.platform === "win32") document.documentElement.classList.add("os-win")
  if (app.titlebarOverlay) installTitlebarOverlay()
  applySystemColors({ accent: app.accent ?? null, highlight: app.highlight ?? null })
  app.onSystemColors?.(applySystemColors)
}

/**
 * The person's accent and selection colors as `--os-accent` and `--os-highlight` on `<html>`, kept
 * up to date while the app runs (the accent setting's System choice and native menus read them).
 */
export function applySystemColors(colors: { accent: string | null, highlight: string | null }): void {
  const style = document.documentElement.style
  for (const [name, value] of [["--os-accent", colors.accent], ["--os-highlight", colors.highlight]] as const) {
    if (value && /^[0-9a-f]{6}/i.test(value)) style.setProperty(name, `#${value.slice(0, 6)}`)
    else style.removeProperty(name)
  }
  document.documentElement.classList.toggle("has-os-highlight", Boolean(colors.highlight))
}

/**
 * Windows draws Minimize, Maximize and Close over the header's right end: `html.win-app` and
 * `--titlebar-inset-right` (the buttons' width) keep the page's own controls clear of them.
 */
function installTitlebarOverlay(): void {
  const root = document.documentElement
  root.classList.add("win-app")
  const overlay = (navigator as Navigator & { windowControlsOverlay?: { getTitlebarAreaRect(): DOMRect, addEventListener(type: "geometrychange", listener: () => void): void } }).windowControlsOverlay
  const measure = () => {
    const area = overlay?.getTitlebarAreaRect()
    // The area left for the page ends where the buttons start; 138 px is their width at 100% scale.
    const inset = area && area.width > 0 ? Math.max(0, window.innerWidth - (area.x + area.width)) : 138
    root.style.setProperty("--titlebar-inset-right", `${Math.round(inset)}px`)
  }
  measure()
  overlay?.addEventListener("geometrychange", measure)
  window.addEventListener("resize", measure)
}

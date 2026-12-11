/**
 * The Underleaf desktop app (Tauri, `apps/tauri`) marks the page with
 * `window.__UNDERLEAF_APP__` (its page bridge). On macOS the window has no visible
 * title bar: the page gets `html.mac-app`, headers leave room for the traffic
 * lights with the `mac-app:` variant, and empty space marked `data-app-drag`
 * moves the window as a title bar would (`app-region` in `index.css`). Windows
 * and Linux keep the system title bar and get only `html.desktop-app`.
 */
/** A document as the app reads it from its file. */
/** The edited paragraph's page drawn before the full layout, or word that the full layout drew it the same. */
export type FastPageEvent =
  | { page: number; band: { top: number; height: number; svg: string }; carets: Array<[string, unknown[]]> }
  | { page: number; hash: string }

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
  documentPath?: string
  order?: string[]
  updated: BlockPatch[]
  title?: string
  publishing?: Record<string, unknown>
  variables?: unknown[]
}

export interface VersionChanges {
  edited: number
  broughtBack: number
  removed: number
}

export interface MarkdownPasteRequest {
  markdown: string
  existingIds?: string[]
  citationKeys?: string[]
  hasBibliography?: boolean
}

export interface DesktopApp {
  version: number
  /** The app's release number, e.g. "0.4.0" (the Tauri app). */
  appVersion?: string
  /** Closes the window the page is in (the Tauri app). */
  closeWindow?(): Promise<void>
  platform?: string
  titlebar?: { height: number, inset: number } | null
  /** Lays the document out with the app's Typst engine and saves the PDF with a Save panel; false when cancelled (the Tauri app). */
  printDocument?(request: import("@/editor/export/print/typst-request").TypstPrintRequest): Promise<boolean>
  /** The PDF's size in bytes at each compression level, lightest first (the Tauri app). */
  pdfSizes?(request: import("@/editor/export/print/typst-request").TypstPrintRequest): Promise<number[]>
  /** The app's in-process Typst layout engine (the Tauri app). */
  typst?: {
    setImage(key: string, bytes: Uint8Array): Promise<void>
    setFigures(assets: { figures: Record<string, string>; removedFigures: string[] }): Promise<void>
    layout(document: string): Promise<string>
    /**
     * Lays the document out after an edit. When one paragraph changed and its lines kept their shape,
     * `onFast` first gets the band of its page that changed (`{page, band, carets}`), then, once the full layout draws that page
     * the same, `{page, hash}`.
     */
    layoutDelta?(delta: DocumentDeltaRequest, onFast?: (event: FastPageEvent) => void): Promise<string>
    pdf(document: string, documentPath?: string): Promise<ArrayBuffer>
    png(document: string, page: number, ppi: number, documentPath?: string): Promise<ArrayBuffer>
    pageCount(): Promise<number>
    /** The SVG the engine drew for a figure block, or null before the first layout. */
    figure?(id: string): Promise<string | null>
    /** One page (1-based) of the last layout: its hash, a newline, then the page as SVG. */
    pageSvg?(page: number): Promise<ArrayBuffer>
  }
  /** The open document: the app reads, saves and watches the file (the Tauri app). */
  editor?: {
    open(path: string): Promise<{ document: EditorDocument; fileDigest: string }>
    save(path: string, state: { content: unknown; title: string; publishing: unknown; variables: unknown }, baseDigest: string): Promise<EditorSaveResult>
    saveDelta?(path: string, delta: DocumentDeltaRequest, baseDigest: string): Promise<EditorSaveResult>
    close(path: string): Promise<void>
    /** The file's version history, newest first: a page older than `before`. */
    versions(path: string, before?: string, limit?: number): Promise<unknown>
    version(path: string, version: number): Promise<unknown>
    compareVersion?(path: string, version: number, currentContent?: unknown[]): Promise<VersionChanges>
    checkpoint(path: string, label: string): Promise<void>
    /** The Agent panel's saved conversations for the file (null when there are none). */
    chats(path: string): Promise<unknown | null>
    saveChats(path: string, chats: unknown): Promise<void>
    /** Stores an image beside the document (`<name>.assets/`); returns its relative url. */
    upload(path: string, key: string, contentType: string, bytes: ArrayBuffer): Promise<{ url: string, contentType: string, key: string }>
    /** Called when the file changes outside the editor; returns the unsubscribe. */
    onChanged(listener: (change: { path: string; document: EditorDocument; fileDigest: string }) => void): () => void
  }
  /** The library of documents: the app reads and writes the folder itself (the Tauri app). */
  library?: {
    list(trashed?: boolean): Promise<import("@/features/local/local-home-client").LocalDocumentList>
    preview(path: string): Promise<{ blocks: import("@/features/local/local-home-client").LocalPreviewBlock[] }>
    templates(): Promise<{ templates: import("@/features/local/local-home-client").LocalTemplate[] }>
    create(title: string, template?: string): Promise<{ path: string; url: string }>
    open(path: string): Promise<{ url: string }>
    rename(path: string, title: string): Promise<{ title: string; path?: string }>
    duplicate(path: string): Promise<{ path: string }>
    trash(path: string): Promise<{ trashed: boolean }>
    restore(path: string): Promise<{ restored: boolean }>
    delete(path: string): Promise<{ deleted: boolean }>
    import(bytes: Uint8Array): Promise<{ path: string; url: string }>
    /** Saves the document as .uleaf where the person chooses; false when they cancel. */
    export(path: string): Promise<boolean>
  }
  /** The Agent panel and inline AI: the app runs Claude, Codex, Antigravity or OpenCode itself (the Tauri app). */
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
    inlineAi(request: { text?: string, action: string, prompt?: string, context?: string, agent?: string }): Promise<{ result: string, data?: Record<string, unknown> }>
  }
  /** Registers the app's engine as an MCP server with Claude or Codex, so they can read and edit documents in the library (the Tauri app). */
  mcp?: {
    status(agent: "claude" | "codex"): Promise<{ configured: boolean; scope?: string; warning?: string }>
    connect(agent: "claude" | "codex", enable: boolean): Promise<{ configured: boolean }>
  }
  /** Parses Underleaf Markdown clipboard text off the UI thread (the Tauri app). */
  markdown?: {
    parsePaste?(request: MarkdownPasteRequest): Promise<{ nodes: unknown[]; bibtexImports: string[] } | null>
  }
  /** System menus and alerts drawn by the operating system instead of the page (the Tauri app; `src/lib/native-ui.ts`). */
  native?: {
    /** Shows a menu at `x`, `y` (CSS pixels in the window) or at the pointer; the chosen row's id, or null when dismissed. */
    menu(items: import("@/lib/native-ui").NativeMenuItem[], x?: number, y?: number): Promise<string | null>
    /** A yes or no question in a system alert; true for the confirming button. */
    confirm(request: { title: string; message: string; confirm?: string; destructive?: boolean }): Promise<boolean>
  }
  /** Older shells sized their one window with this; windows now have their own sizes and it does nothing. */
  setWindowMode?(mode: "launcher" | "editor"): Promise<void>
  /** Opens a document (its absolute address) in its own editor window, or brings that window forward, and closes the Open browser (the Tauri app). */
  openEditor?(url: string): Promise<void>
  /** Opens Settings in a window of its own, or brings it forward (the Tauri app). */
  openSettings?(section?: "general" | "agents" | "help" | "about"): Promise<void>
  /** Sets the window's material ("translucent" or "opaque", macOS) and its theme ("light", "dark" or "system"), at once (the Tauri app). */
  setWindowLook?(material: "translucent" | "opaque", theme: "light" | "dark" | "system"): Promise<void>
  restartToUpdate?(): Promise<void>
  onUpdateReady?(listener: (version: string) => void): () => void
}

export function desktopApp(): DesktopApp | undefined {
  if (typeof window === "undefined") return undefined
  const marker = (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  return typeof marker === "object" && marker !== null ? marker as DesktopApp : undefined
}

export function installDesktopAppChrome(): void {
  const app = desktopApp()
  if (!app) return
  document.documentElement.classList.add("desktop-app")
  if (app.titlebar) document.documentElement.classList.add("mac-app")
}

/**
 * The Underleaf desktop app (Electron, `apps/desktop`) marks the page with
 * `window.__UNDERLEAF_APP__` (its preload). On macOS the window has no visible
 * title bar: the page gets `html.mac-app`, headers leave room for the traffic
 * lights with the `mac-app:` variant, and empty space marked `data-app-drag`
 * moves the window as a title bar would (`app-region` in `index.css`). Windows
 * and Linux keep the system title bar and get only `html.desktop-app`.
 */
export interface DesktopApp {
  version: number
  platform?: string
  titlebar?: { height: number, inset: number } | null
  /** Saves print HTML as a PDF (a Save panel, no print panel), first laying it out in pages with `pagedBundle` (Paged.js) when given. Resolves without saving when the panel is cancelled. */
  print?(html: string, title?: string, pagedBundle?: string): Promise<void>
  /** Lays the document out with the app's Typst engine and saves the PDF with a Save panel; false when cancelled (the Tauri app). */
  printDocument?(request: import("@/editor/export/print/typst-request").TypstPrintRequest): Promise<boolean>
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

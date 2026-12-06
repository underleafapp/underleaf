import { desktopApp } from "@/lib/desktop-app"

/**
 * In the desktop app a document is opened by its file path, and the page's session id is that path
 * behind a prefix. The app reads, saves and watches the file itself (`apps/tauri/src-tauri/src/editor.rs`).
 */
const PREFIX = "file:"

export function desktopSessionId(path: string): string {
  return `${PREFIX}${path}`
}

export function isDesktopSession(sessionId: string): boolean {
  return sessionId.startsWith(PREFIX) && desktopApp()?.editor !== undefined
}

export function desktopSessionPath(sessionId: string): string {
  return sessionId.slice(PREFIX.length)
}

/** The file digest the page last saved or opened, per session: the base an outside change is merged against. */
export const baseDigests = new Map<string, string>()

/** The file each open document id is stored in, for the features that know a document only by its id (version history). */
export const desktopPaths = new Map<string, string>()

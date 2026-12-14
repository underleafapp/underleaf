/**
 * Documents open when the app quits come back when it starts again, each in its own window where it
 * was (window-bounds.json), in the order they were opened. The list lives in `open-documents.json` in
 * the app's data folder.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { app } from "electron"

export interface OpenDocument {
  /** The editor address, `/live/<encoded file:path>`. */
  url: string
}

const file = () => path.join(app.getPath("userData"), "open-documents.json")

/** The file path behind an editor address, or null when it names no file. */
export function documentPath(url: string): string | null {
  try {
    const route = decodeURIComponent(new URL(url, "underleaf://localhost").pathname)
    if (!route.startsWith("/live/")) return null
    const id = decodeURIComponent(route.slice("/live/".length))
    return id.startsWith("file:") ? id.slice("file:".length) : null
  } catch {
    return null
  }
}

export function readSession(): OpenDocument[] {
  try {
    const saved = JSON.parse(readFileSync(file(), "utf8")) as { documents?: OpenDocument[] }
    return (saved.documents ?? []).filter((doc) => {
      const at = typeof doc?.url === "string" ? documentPath(doc.url) : null
      return at !== null && existsSync(at)
    })
  } catch {
    return []
  }
}

export function writeSession(documents: OpenDocument[]): void {
  try {
    mkdirSync(path.dirname(file()), { recursive: true })
    writeFileSync(file(), JSON.stringify({ documents }))
  } catch {
    // not worth failing over
  }
}

import { readFile } from "node:fs/promises"
import path from "node:path"

// Documents come in as .uleaf files (Finder, the Dock icon, a file manager,
// File > Import) and are copied into the app's library by the engine.

export const DOCUMENT_EXTENSIONS = ["uleaf", "underleaf"]

export function isDocumentFile(file: string): boolean {
  return DOCUMENT_EXTENSIONS.includes(path.extname(file).slice(1).toLowerCase())
}

/** The document files in a command line (Windows and Linux pass opened files as arguments). */
export function documentArguments(argv: readonly string[]): string[] {
  return argv.slice(1).filter((value) => !value.startsWith("-") && isDocumentFile(value))
}

/** Adds a copy of a .uleaf file to the library; returns the editor URL to open. */
export async function importDocument(engineUrl: string, file: string): Promise<string> {
  const data = await readFile(file).catch(() => { throw new Error(`${path.basename(file)} could not be read.`) })
  const response = await fetch(new URL("api/local/import", engineUrl), {
    method: "POST",
    body: data,
    // The engine only accepts writes from its own pages; the app speaks for them.
    headers: { "Content-Type": "application/octet-stream", Origin: engineUrl.replace(/\/$/, "") },
  })
  const body = await response.json().catch(() => ({})) as { url?: unknown, error?: unknown }
  if (response.status === 201 && typeof body.url === "string") return new URL(body.url, engineUrl).href
  throw new Error(typeof body.error === "string" ? body.error : "Underleaf could not read this file.")
}

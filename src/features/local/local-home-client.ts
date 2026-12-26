import { desktopApp } from "@/lib/desktop-app"

export interface LocalDocument {
  path: string
  title: string
  modifiedAt: string
  size: number
  open: boolean
  /** When it was moved to the trash; in the trash's list. */
  trashedAt?: string
  /** The id of its public link, when it has been shared. */
  shareId?: string
}

export interface LocalDocumentList {
  folder: string
  files: LocalDocument[]
  truncated: boolean
}

export interface LocalPreviewBlock {
  kind: "heading" | "body" | "code" | "table" | "media" | "divider"
  text?: string
}

/** The app's library; only the desktop app has one. */
function library() {
  const library = desktopApp()?.library
  if (!library) throw new Error("Your documents are in the Underleaf app.")
  return library
}

/** The first blocks of a document as plain text, for its card. */
export async function loadLocalPreview(path: string): Promise<LocalPreviewBlock[]> {
  return (await library().preview(path)).blocks
}

/** The library's documents, or its trash. */
export async function listLocalDocuments(options: { trashed?: boolean } = {}): Promise<LocalDocumentList> {
  return library().list(options.trashed)
}

/** Creates a blank document (in a style, else the person's default) and opens it; resolves its editor path. */
export const createLocalDocument = async (title: string, template?: string): Promise<{ path: string; url: string }> => library().create(title, template)

/**
 * A template the Open screen offers. `source` says whether it ships with the app ("bundled") or comes
 * from the template marketplace on the website ("marketplace", `public/templates/catalog.json`).
 */
export interface LocalTemplate { id: string; name: string; description: string; category?: string; source?: "bundled" | "marketplace"; blocks: LocalPreviewBlock[] }

/** Templates by category, in the order each category first appears (the starters first). */
export function groupTemplates(templates: LocalTemplate[]): Array<[string, LocalTemplate[]]> {
  const groups = new Map<string, LocalTemplate[]>()
  for (const template of templates) {
    const category = template.category ?? "Starters"
    groups.set(category, [...(groups.get(category) ?? []), template])
  }
  return [...groups]
}

/** The starter templates the Open screen offers, each with the first blocks of what it makes. */
export async function listLocalTemplates(): Promise<LocalTemplate[]> {
  return (await library().templates()).templates
}
export const openLocalDocument = async (path: string): Promise<{ url: string }> => library().open(path)
export const renameLocalDocument = async (path: string, title: string): Promise<{ title: string }> => library().rename(path, title)
export const duplicateLocalDocument = async (path: string): Promise<{ path: string }> => library().duplicate(path)
export const trashLocalDocument = async (path: string): Promise<{ trashed: boolean }> => library().trash(path)
export const restoreLocalDocument = async (path: string): Promise<{ restored: boolean }> => library().restore(path)
export const deleteLocalDocument = async (path: string): Promise<{ deleted: boolean }> => library().delete(path)

/** The files Import takes: Underleaf's own, Markdown and Word. */
export const IMPORTABLE = [".uleaf", ".underleaf", ".md", ".markdown", ".docx"]

export function isImportable(name: string): boolean {
  return IMPORTABLE.some((extension) => name.toLowerCase().endsWith(extension))
}

/** Adds a copy of a document file to the library. */
export async function importLocalDocument(file: File): Promise<{ path: string; url: string }> {
  return library().import(file)
}

/** Which documents have these words in their text or title, by path, with the words around the first match. */
export async function searchLocalDocuments(query: string): Promise<Map<string, string | undefined>> {
  const found = await desktopApp()?.library?.search?.(query)
  return new Map(found?.matches.map((match) => [match.path, match.snippet]) ?? [])
}

/**
 * Saves a document as `.uleaf` through the app's Save panel: by library path, or by the open editor's
 * session. Resolves false when the person cancels.
 */
export async function exportLocalDocument(target: { path: string } | { session: string }): Promise<boolean> {
  const session = "session" in target ? decodeURIComponent(target.session) : undefined
  const path = session?.startsWith("file:") ? session.slice("file:".length) : "path" in target ? target.path : undefined
  return path ? library().export(path) : false
}

/** The desktop app and the page `underleaf open` serves both mark the window. */
export function inDesktopApp(): boolean {
  return desktopApp() !== undefined
}

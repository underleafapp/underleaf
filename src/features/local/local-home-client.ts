import { apiRequest } from "@/lib/api-client"
import { desktopApp } from "@/lib/desktop-app"

export interface LocalDocument {
  path: string
  title: string
  modifiedAt: string
  size: number
  open: boolean
  /** When it was moved to the trash; in the trash's list. */
  trashedAt?: string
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

/** The first blocks of a document as plain text, for its card. */
export async function loadLocalPreview(path: string, signal?: AbortSignal): Promise<LocalPreviewBlock[]> {
  const library = desktopApp()?.library
  if (library) return (await library.preview(path)).blocks
  const result = await apiRequest<{ blocks: LocalPreviewBlock[] }>(`/api/local/preview?path=${encodeURIComponent(path)}`, { relative: true, ...(signal ? { signal } : {}) })
  return result.blocks
}

const postJson = <T,>(path: string, body: unknown): Promise<T> =>
  apiRequest(path, { relative: true, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })

/** The library's documents, or its trash. */
export function listLocalDocuments(options: { trashed?: boolean; signal?: AbortSignal } = {}): Promise<LocalDocumentList> {
  const library = desktopApp()?.library
  if (library) return library.list(options.trashed)
  return apiRequest(`/api/local/files${options.trashed ? "?trashed=1" : ""}`, { relative: true, ...(options.signal ? { signal: options.signal } : {}) })
}

/** Creates a blank document (in a style, else the person's default) and opens it; resolves its editor path. */
export const createLocalDocument = (title: string, template?: string): Promise<{ path: string; url: string }> => {
  const library = desktopApp()?.library
  return library ? library.create(title, template) : postJson("/api/local/files", { title, ...(template ? { template } : {}) })
}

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
export async function listLocalTemplates(signal?: AbortSignal): Promise<LocalTemplate[]> {
  const library = desktopApp()?.library
  if (library) return (await library.templates()).templates
  const result = await apiRequest<{ templates: LocalTemplate[] }>("/api/local/templates", { relative: true, ...(signal ? { signal } : {}) })
  return result.templates
}
export const openLocalDocument = (path: string): Promise<{ url: string }> => desktopApp()?.library?.open(path) ?? postJson("/api/local/open", { path })
export const renameLocalDocument = (path: string, title: string): Promise<{ title: string }> => desktopApp()?.library?.rename(path, title) ?? postJson("/api/local/rename", { path, title })
export const duplicateLocalDocument = (path: string): Promise<{ path: string }> => desktopApp()?.library?.duplicate(path) ?? postJson("/api/local/duplicate", { path })
export const trashLocalDocument = (path: string): Promise<{ trashed: boolean }> => desktopApp()?.library?.trash(path) ?? postJson("/api/local/trash", { path })
export const restoreLocalDocument = (path: string): Promise<{ restored: boolean }> => desktopApp()?.library?.restore(path) ?? postJson("/api/local/restore", { path })
export const deleteLocalDocument = (path: string): Promise<{ deleted: boolean }> => desktopApp()?.library?.delete(path) ?? postJson("/api/local/delete", { path })

/** The files Import takes: Underleaf's own, Markdown and Word. */
export const IMPORTABLE = [".uleaf", ".underleaf", ".md", ".markdown", ".docx"]

export function isImportable(name: string): boolean {
  return IMPORTABLE.some((extension) => name.toLowerCase().endsWith(extension))
}

/** Adds a copy of a document file to the library. */
export async function importLocalDocument(file: File): Promise<{ path: string; url: string }> {
  const library = desktopApp()?.library
  if (library) return library.import(file)
  return apiRequest("/api/local/import", { relative: true, method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file })
}

/** Which documents have these words in their text or title, by path, with the words around the first match. */
export async function searchLocalDocuments(query: string): Promise<Map<string, string | undefined>> {
  const found = await desktopApp()?.library?.search?.(query)
  return new Map(found?.matches.map((match) => [match.path, match.snippet]) ?? [])
}

/** Where to download a document as `.uleaf`, by library path or by the open editor's session. */
export function exportUrl(target: { path: string } | { session: string }): string {
  return "path" in target ? `/api/local/export?path=${encodeURIComponent(target.path)}` : `/api/local/export?session=${encodeURIComponent(target.session)}`
}

/**
 * Saves a document as `.uleaf`: by library path, or by the open editor's session. In the app this opens
 * a Save panel; in a browser it downloads. Resolves false when the person cancels.
 */
export async function exportLocalDocument(target: { path: string } | { session: string }): Promise<boolean> {
  const library = desktopApp()?.library
  if (library) {
    const session = "session" in target ? decodeURIComponent(target.session) : undefined
    const path = session?.startsWith("file:") ? session.slice("file:".length) : "path" in target ? target.path : undefined
    if (path) return library.export(path)
  }
  downloadFrom(exportUrl(target))
  return true
}

/** Starts a download of `url` (in the desktop app this opens a Save dialog). */
export function downloadFrom(url: string): void {
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = ""
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
}

/** The desktop app marks its window; the browser tab served by `underleaf open` has no mark. */
export function inDesktopApp(): boolean {
  return desktopApp() !== undefined
}

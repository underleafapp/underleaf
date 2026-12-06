import { apiRequest } from "@/lib/api-client"
import { desktopApp } from "@/lib/desktop-app"

export interface LocalDocument {
  path: string
  title: string
  modifiedAt: string
  size: number
  open: boolean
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
  const result = await apiRequest<{ blocks: LocalPreviewBlock[] }>(`/api/local/preview?path=${encodeURIComponent(path)}`, { relative: true, ...(signal ? { signal } : {}) })
  return result.blocks
}

const postJson = <T,>(path: string, body: unknown): Promise<T> =>
  apiRequest(path, { relative: true, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })

/** The library's documents, or its trash. */
export function listLocalDocuments(options: { trashed?: boolean; signal?: AbortSignal } = {}): Promise<LocalDocumentList> {
  return apiRequest(`/api/local/files${options.trashed ? "?trashed=1" : ""}`, { relative: true, ...(options.signal ? { signal: options.signal } : {}) })
}

/** Creates a blank document (in a style, else the person's default) and opens it; resolves its editor path. */
export const createLocalDocument = (title: string, template?: string) => postJson<{ path: string; url: string }>("/api/local/files", { title, ...(template ? { template } : {}) })

export interface LocalTemplate { id: string; name: string; description: string; blocks: LocalPreviewBlock[] }

/** The starter templates the Open screen offers, each with the first blocks of what it makes. */
export async function listLocalTemplates(signal?: AbortSignal): Promise<LocalTemplate[]> {
  const result = await apiRequest<{ templates: LocalTemplate[] }>("/api/local/templates", { relative: true, ...(signal ? { signal } : {}) })
  return result.templates
}
export const openLocalDocument = (path: string) => postJson<{ url: string }>("/api/local/open", { path })
export const renameLocalDocument = (path: string, title: string) => postJson<{ title: string }>("/api/local/rename", { path, title })
export const duplicateLocalDocument = (path: string) => postJson<{ path: string }>("/api/local/duplicate", { path })
export const trashLocalDocument = (path: string) => postJson<{ trashed: boolean }>("/api/local/trash", { path })
export const restoreLocalDocument = (path: string) => postJson<{ restored: boolean }>("/api/local/restore", { path })
export const deleteLocalDocument = (path: string) => postJson<{ deleted: boolean }>("/api/local/delete", { path })

/** Adds a copy of a `.uleaf` file to the library and opens it. */
export function importLocalDocument(file: Blob): Promise<{ path: string; url: string }> {
  return apiRequest("/api/local/import", { relative: true, method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file })
}

/** Where to download a document as `.uleaf`, by library path or by the open editor's session. */
export function exportUrl(target: { path: string } | { session: string }): string {
  return "path" in target ? `/api/local/export?path=${encodeURIComponent(target.path)}` : `/api/local/export?session=${encodeURIComponent(target.session)}`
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

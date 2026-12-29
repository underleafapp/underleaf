/**
 * The app serves its own pages from the `underleaf://localhost` scheme: the built pages (`dist/`)
 * inside the app, plus the images stored beside open documents (`<name>.assets/`), which the page
 * refers to by relative path (`/live/<name>.assets/<file>`). There is no web server and no port.
 */
import { realpathSync } from "node:fs"
import { readFile, realpath, stat } from "node:fs/promises"
import path from "node:path"
import { app, protocol } from "electron"
import { engine } from "./engine"

export const SCHEME = "underleaf"
export const BASE = `${SCHEME}://localhost`

/** Must run before the app is ready. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
  ])
}

/** The built pages: `UNDERLEAF_PAGES`, else `dist/` inside the app, else the repository's `dist/` when run from source. */
export function pagesDir(): string {
  if (process.env.UNDERLEAF_PAGES) return process.env.UNDERLEAF_PAGES
  const inside = path.join(app.getAppPath(), "dist")
  if (app.isPackaged) return inside
  return path.resolve(app.getAppPath(), "../../dist")
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".webmanifest": "application/manifest+json",
}

function typeOf(file: string): string {
  return TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream"
}

function respond(status: number, type: string, body: BodyInit | null, extra: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { "content-type": type, "cache-control": "no-cache", "x-content-type-options": "nosniff", ...extra } })
}

const notFound = () => respond(404, "text/plain; charset=utf-8", "Not found")

/** Folders of documents being printed, which may not be open in any editor (print.ts). */
const printFolders = new Map<string, number>()

/** Lets the pages read the images beside `file` while it prints; call the returned function when done. */
export function servePrintFolder(file: string): () => void {
  const folder = path.dirname(file)
  printFolders.set(folder, (printFolders.get(folder) ?? 0) + 1)
  return () => {
    const left = (printFolders.get(folder) ?? 1) - 1
    if (left > 0) printFolders.set(folder, left)
    else printFolders.delete(folder)
  }
}

let cachedOpenPaths: { at: number; paths: string[] } | undefined
let pendingOpenPaths: Promise<string[]> | undefined

export function forgetOpenPaths(): void {
  cachedOpenPaths = undefined
  pendingOpenPaths = undefined
}

/** The folders of the documents open right now (asked of the engine, which watches them) and those printing. */
async function openFolders(): Promise<string[]> {
  let paths: string[] = []
  if (!headless) {
    const now = Date.now()
    if (cachedOpenPaths && now - cachedOpenPaths.at < 250) {
      paths = cachedOpenPaths.paths
    } else {
      if (!pendingOpenPaths) {
        const request = engine.call<string[]>("editor_open_paths").then(
          (result) => {
            if (pendingOpenPaths === request) {
              cachedOpenPaths = { at: Date.now(), paths: result }
              pendingOpenPaths = undefined
            }
            return result
          },
          () => {
            if (pendingOpenPaths === request) pendingOpenPaths = undefined
            return [] as string[]
          },
        )
        pendingOpenPaths = request
      }
      paths = await pendingOpenPaths
    }
  }
  return [...new Set([...paths.map((p) => path.dirname(p)), ...printFolders.keys()])].sort()
}

/** The app is printing from the command line (export.ts): no engine, and the pages report nothing. */
let headless = false
export function serveHeadless(): void {
  headless = true
  marker = Promise.resolve(markerScript({ apiVersion: 1 }))
}

/** What a document's page may load from beside it: pictures, and nothing else (not the document, its chats or other files). */
const MEDIA = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".svg", ".tif", ".tiff", ".heic", ".heif", ".ico"])
/** Larger files are not images a page should hold. */
export const MAX_ASSET_BYTES = 64 * 1024 * 1024

/**
 * A picture beside an open document. Only plain files of a picture type are served, never through a link
 * that leads out of the document's folder, and never a pipe or a device that would never end.
 */
export async function assetFile(folder: string, relative: string): Promise<string | undefined> {
  const parts = relative.split("/")
  if (parts.some((part) => !part || part === "." || part === ".." || part.includes("\0")) || relative.includes("\\")) return undefined
  if (!MEDIA.has(path.extname(relative).toLowerCase())) return undefined
  try {
    const root = await realpath(folder)
    const file = await realpath(path.join(folder, ...parts))
    if (!file.startsWith(root + path.sep)) return undefined
    const info = await stat(file)
    if (!info.isFile() || info.size > MAX_ASSET_BYTES) return undefined
    return file
  } catch {
    return undefined
  }
}

function ifNoneMatchMatches(header: string | null, etag: string): boolean {
  if (!header) return false
  const target = etag.replace(/^W\//, "")
  return header
    .split(",")
    .map((part) => part.trim())
    .some((part) => part === "*" || part.replace(/^W\//, "") === target)
}

async function documentAsset(request: Request, relative: string): Promise<Response> {
  const ifNoneMatch = request.headers.get("if-none-match")
  for (const folder of await openFolders()) {
    const file = await assetFile(folder, relative)
    if (!file) continue
    try {
      const info = await stat(file, { bigint: true })
      const etag = `"${info.ino}-${info.mtimeNs}-${info.size}"`
      if (ifNoneMatchMatches(ifNoneMatch, etag)) {
        return new Response(null, { status: 304, headers: { etag, "cache-control": "no-cache" } })
      }
      return respond(200, typeOf(file), new Uint8Array(await readFile(file)), { etag })
    } catch {
      // gone meanwhile
    }
  }
  return notFound()
}

let marker: Promise<string> | null = null

/** Pages opened after the analytics choice changes read it again. */
export function forgetLocalMarker(): void {
  if (!headless) marker = null
}

/** The marker the pages read to run as the app, with the analytics choice when it allows them. */
function localMarker(): Promise<string> {
  marker ??= engine
    .call<{ enabled: boolean; installId?: string }>("telemetry_status")
    .catch(() => ({ enabled: false, installId: undefined }))
    .then((status) => markerScript(status.enabled ? { apiVersion: 1, telemetry: { installId: status.installId, version: app.getVersion() } } : { apiVersion: 1 }))
  return marker
}

function markerScript(value: unknown): string {
  // JSON in a script element: "<" must never close it.
  return `<script>window.__UNDERLEAF_LOCAL__=${JSON.stringify(value).replace(/</g, "\\u003c")}</script>`
}

let shell: Promise<string> | null = null

async function pageShell(): Promise<Response> {
  // app.html is the bare page; index.html also carries the website's head and text for crawlers (scripts/build-site.tsx).
  shell ??= readFile(path.join(pagesDir(), "app.html"), "utf8").catch(() => readFile(path.join(pagesDir(), "index.html"), "utf8"))
  let html: string
  try {
    html = await shell
  } catch {
    shell = null
    return respond(404, "text/plain; charset=utf-8", "The editor is not part of this build.")
  }
  const script = await localMarker()
  html = html.includes("<head>") ? html.replace("<head>", `<head>${script}`) : `${script}${html}`
  return respond(200, "text/html; charset=utf-8", html)
}

export function handleScheme(): void {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url)
    const segments = url.pathname.replace(/^\/+/, "").split("/").map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
    // A file beside the document (`/live/pic.png`) or in a folder there (`/live/<name>.assets/x.png`); the editor's own
    // address is `/live/file:<path>`.
    if (segments[0] === "live") {
      const asset = segments.length > 2 || (segments.length === 2 && !!segments[1] && !segments[1].startsWith("file:"))
      return asset ? documentAsset(request, segments.slice(1).join("/")) : pageShell()
    }
    const wanted = segments.join("/")
    if (wanted) {
      const root = path.resolve(pagesDir())
      const file = path.resolve(root, ...wanted.split("/"))
      if (file.startsWith(root + path.sep)) {
        try {
          const body = new Uint8Array(await readFile(file))
          // Built files carry a hash of their content in the name, so they may be kept.
          const cache: Record<string, string> = wanted.startsWith("assets/") ? { "cache-control": "public, max-age=31536000, immutable" } : {}
          return respond(200, typeOf(file), body, cache)
        } catch {
          // not a file
        }
      }
      // A file that isn't there, or an address meant for a server (`/api/…`), is not a page.
      if (segments[segments.length - 1]?.includes(".") || segments[0] === "api") return notFound()
    }
    // Every other address is a page of the single-page app.
    return pageShell()
  })
}

/**
 * The page of a document that is open by its file path. The path is the file's real one, so a link to an open
 * file (or another spelling of its name) brings its window forward: two windows on one file each kept only their
 * own edits to a paragraph, the last to save winning.
 */
export function documentUrl(file: string): string {
  let real = file
  try {
    real = realpathSync.native(file)
  } catch {
    // Not there (yet): kept as given.
  }
  return `${BASE}/live/${encodeURIComponent(`file:${real}`)}`
}

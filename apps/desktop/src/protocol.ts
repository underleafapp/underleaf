/**
 * The app serves its own pages from the `underleaf://localhost` scheme: the built pages (`dist/`)
 * inside the app, plus the images stored beside open documents (`<name>.assets/`), which the page
 * refers to by relative path (`/live/<name>.assets/<file>`). There is no web server and no port.
 */
import { readFile } from "node:fs/promises"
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

/** The folders of the documents open right now (asked of the engine, which watches them) and those printing. */
async function openFolders(): Promise<string[]> {
  const paths = headless ? [] : await engine.call<string[]>("editor_open_paths").catch(() => [] as string[])
  return [...new Set([...paths.map((p) => path.dirname(p)), ...printFolders.keys()])].sort()
}

/** The app is printing from the command line (export.ts): no engine, and the pages report nothing. */
let headless = false
export function serveHeadless(): void {
  headless = true
  marker = Promise.resolve(markerScript({ apiVersion: 1 }))
}

async function documentAsset(relative: string): Promise<Response> {
  const parts = relative.split("/")
  if (parts.some((part) => !part || part === "." || part === "..") || relative.includes("\\")) return notFound()
  for (const folder of await openFolders()) {
    const file = path.join(folder, ...parts)
    try {
      return respond(200, typeOf(file), new Uint8Array(await readFile(file)))
    } catch {
      // not in this folder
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
      return asset ? documentAsset(segments.slice(1).join("/")) : pageShell()
    }
    const wanted = segments.join("/")
    if (wanted) {
      const root = pagesDir()
      const file = path.join(root, ...wanted.split("/"))
      if (file.startsWith(root)) {
        try {
          const body = new Uint8Array(await readFile(file))
          // Built files carry a hash of their content in the name, so they may be kept.
          const cache: Record<string, string> = wanted.startsWith("assets/") ? { "cache-control": "public, max-age=31536000, immutable" } : {}
          return respond(200, typeOf(file), body, cache)
        } catch {
          // not a file
        }
      }
      if (segments[segments.length - 1]?.includes(".")) return notFound()
    }
    // Every other address is a page of the single-page app.
    return pageShell()
  })
}

/** The page of a document that is open by its file path. */
export function documentUrl(file: string): string {
  return `${BASE}/live/${encodeURIComponent(`file:${file}`)}`
}

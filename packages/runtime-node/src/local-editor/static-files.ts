import path from "node:path"
import { readFile, stat } from "node:fs/promises"
import type { ServerResponse } from "node:http"
import { gunzipSync } from "node:zlib"

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
}

/** The marker the editor reads to run without an account. Keep in sync with `src/lib/product-mode.ts`. */
export const LOCAL_MODE_SCRIPT = `<script>window.__UNDERLEAF_LOCAL__={"apiVersion":1}</script>`

/** Anonymous usage analytics the CLI allows for this editor: an install id and the CLI version. */
export interface EditorTelemetry {
  installId: string
  version: string
}

function localModeScript(telemetry?: EditorTelemetry): string {
  if (!telemetry) return LOCAL_MODE_SCRIPT
  // JSON in a script element: escape "<" so a value can never close the element.
  const marker = JSON.stringify({ apiVersion: 1, telemetry: { installId: telemetry.installId, version: telemetry.version } }).replace(/</g, "\\u003c")
  return `<script>window.__UNDERLEAF_LOCAL__=${marker}</script>`
}

/** Find the first directory holding a built editor (an `index.html`). */
export async function findEditorDirectory(candidates: readonly string[]): Promise<string | undefined> {
  for (const candidate of candidates) {
    try {
      if ((await stat(path.join(candidate, "index.html"))).isFile()) return path.resolve(candidate)
    } catch { /* try the next candidate */ }
  }
  return undefined
}

/** Resolve a URL path inside `directory`, refusing anything that escapes it. */
function within(directory: string, urlPath: string): string | undefined {
  let decoded: string
  try { decoded = decodeURIComponent(urlPath) } catch { return undefined }
  if (decoded.includes("\0")) return undefined
  const resolved = path.resolve(directory, `.${path.posix.normalize(`/${decoded}`)}`)
  return resolved === directory || resolved.startsWith(`${directory}${path.sep}`) ? resolved : undefined
}

/**
 * Serve a regular file from one of `directories`; returns false when none has it.
 *
 * A file may be stored gzip-compressed beside its name (`app.js.gz`), as the
 * standalone executable embeds its editor assets that way. It is sent as is
 * with `Content-Encoding: gzip` when the client accepts gzip, else inflated.
 */
export async function serveStatic(response: ServerResponse, directories: readonly string[], urlPath: string, method: string, acceptEncoding?: string): Promise<boolean> {
  for (const directory of directories) {
    const file = within(path.resolve(directory), urlPath)
    if (!file) continue
    const found = await regularFile(file) ?? await regularFile(`${file}.gz`)
    if (!found) continue
    try {
      const compressed = found.path !== file
      const sendCompressed = compressed && acceptsGzip(acceptEncoding)
      const body = method === "HEAD" && !(compressed && !sendCompressed) ? undefined : await readFile(found.path)
      const bytes = compressed && !sendCompressed && body ? gunzipSync(body) : body
      const hashed = /\/assets\//.test(urlPath)
      response.writeHead(200, {
        "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": bytes?.byteLength ?? found.size,
        "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
        "X-Content-Type-Options": "nosniff",
        ...(compressed ? { Vary: "Accept-Encoding" } : {}),
        ...(sendCompressed ? { "Content-Encoding": "gzip" } : {}),
      })
      response.end(method === "HEAD" ? undefined : bytes)
      return true
    } catch { /* not in this directory */ }
  }
  return false
}

async function regularFile(file: string): Promise<{ path: string, size: number } | undefined> {
  try {
    const info = await stat(file)
    return info.isFile() ? { path: file, size: info.size } : undefined
  } catch {
    return undefined
  }
}

function acceptsGzip(header: string | undefined): boolean {
  return (header ?? "").split(",").some((part) => {
    const [coding, ...parameters] = part.trim().toLowerCase().split(";")
    if (coding !== "gzip" && coding !== "*") return false
    const quality = parameters.map(parameter => parameter.trim()).find(parameter => parameter.startsWith("q="))
    return quality === undefined || Number(quality.slice(2)) > 0
  })
}

/** The SPA shell with the local-mode marker injected before any script runs. */
export async function editorShell(directory: string, telemetry?: EditorTelemetry): Promise<string> {
  const html = await readFile(path.join(directory, "index.html"), "utf8")
  const script = localModeScript(telemetry)
  return html.includes("<head>") ? html.replace("<head>", () => `<head>${script}`) : `${script}${html}`
}

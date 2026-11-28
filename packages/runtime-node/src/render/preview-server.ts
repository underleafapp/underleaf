import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { basename } from "node:path"
import type { PreviewEvent, PreviewState } from "./preview-writer"
import { LIVE_PREVIEW_HTML } from "./preview-page"

/** The default port, so a browser tab left open reconnects after a restart. */
export const DEFAULT_LIVE_PREVIEW_PORT = 4729
const PREVIEW_PPI = 144
const MAX_PREVIEW_PAGES = 300

export interface PreviewSource {
  subscribe(listener: (event: PreviewEvent) => void): () => void
  state(documentPath: string): PreviewState | undefined
}

export interface PreviewPage {
  number: number
  hash: string
  width: number
  height: number
}

/** What the browser receives on every change. */
export interface PreviewSnapshot {
  id: string
  name: string
  revision: number
  status: "waiting" | "rendering" | "ready" | "failed"
  error?: string
  updatedAt?: string
  pages: readonly PreviewPage[]
  /** Pages whose image changed in the latest revision. */
  changed: readonly number[]
  hasPdf: boolean
}

type Rasterize = (pdf: Uint8Array, ppi: number, signal: AbortSignal) => Promise<{ pages: readonly { pageNumber: number; bytes: Uint8Array; width: number; height: number }[]; pageCount: number }>

export interface LivePreviewOptions {
  previews: PreviewSource
  rasterize?: Rasterize
  readPdf?: (path: string) => Promise<Uint8Array>
}

export interface LivePreviewServerOptions extends LivePreviewOptions {
  /** Serve this handler instead of creating one; its owner closes it. */
  handler?: LivePreviewHandler
  /** Try this port first and fall back to a free one (default 4729). 0 picks a free port. */
  port?: number
  /** Fail instead of falling back when the requested port is taken. */
  strictPort?: boolean
}

/**
 * The preview without a server of its own, so another localhost server (the
 * editor server for `underleaf open`) can mount it under a prefix.
 */
export interface LivePreviewHandler {
  /** Start showing a document; returns its path relative to the mount point, e.g. `d/abc123/`. */
  track(documentPath: string): string
  pathFor(documentPath: string): string | undefined
  /** Answer a request whose path, relative to the mount point, is `pathname`. Returns false when it isn't a preview route. */
  handle(request: IncomingMessage, response: ServerResponse, pathname: string): boolean
  close(): void
}

export interface LivePreviewServer {
  /** Base URL, e.g. http://127.0.0.1:4729/ */
  url: string
  /** Start showing a document and return its preview URL. */
  track(documentPath: string): string
  urlFor(documentPath: string): string | undefined
  close(): Promise<void>
}

interface TrackedDocument {
  id: string
  path: string
  snapshot: PreviewSnapshot
  images: Map<number, Uint8Array>
  pdf?: Uint8Array
  /** Events are handled one at a time, in order; a newer successful render skips an older one still queued. */
  queue: Promise<void>
  latestRendered: number
  controller?: AbortController
  clients: Set<ServerResponse>
}

export function previewIdFor(documentPath: string): string {
  return createHash("sha256").update(documentPath).digest("hex").slice(0, 12)
}

async function defaultRasterize(pdf: Uint8Array, ppi: number, signal: AbortSignal) {
  const { rasterizePdfPages } = await import("./rasterize-pdf")
  return rasterizePdfPages(pdf, undefined, ppi, { signal })
}

/**
 * A small localhost page that shows a document's rendered pages and swaps in
 * the ones that changed after every render. It reads nothing from disk except
 * the preview PDFs of documents it was asked to track, and only answers
 * requests addressed to localhost.
 */
export function createLivePreviewHandler(options: LivePreviewOptions): LivePreviewHandler {
  const rasterize = options.rasterize ?? defaultRasterize
  const readPdf = options.readPdf ?? ((path: string) => readFile(path).then((buffer) => new Uint8Array(buffer)))
  const documents = new Map<string, TrackedDocument>()
  const byPath = new Map<string, TrackedDocument>()

  const unsubscribe = options.previews.subscribe((event) => {
    const document = byPath.get(event.documentPath)
    if (document) enqueue(document, event)
  })

  function enqueue(document: TrackedDocument, event: PreviewEvent): void {
    const sequence = event.phase === "rendered" ? ++document.latestRendered : document.latestRendered
    if (event.phase !== "rendering") document.controller?.abort()
    document.queue = document.queue.then(() => onEvent(document, event, sequence)).catch(() => undefined)
  }

  function broadcast(document: TrackedDocument): void {
    const payload = `event: state\ndata: ${JSON.stringify(document.snapshot)}\n\n`
    for (const client of document.clients) client.write(payload)
  }

  function update(document: TrackedDocument, patch: Partial<PreviewSnapshot>): void {
    document.snapshot = { ...document.snapshot, ...patch, revision: document.snapshot.revision + 1 }
    broadcast(document)
  }

  async function onEvent(document: TrackedDocument, event: PreviewEvent, sequence: number): Promise<void> {
    if (event.phase === "rendering") {
      update(document, { status: "rendering", changed: [] })
      return
    }
    if (event.phase === "failed") {
      update(document, { status: "failed", error: event.state.error ?? "The render failed.", changed: [] })
      return
    }
    if (sequence !== document.latestRendered) return
    const controller = new AbortController()
    document.controller = controller
    try {
      const pdf = await readPdf(event.state.path)
      if (controller.signal.aborted) return
      const rasterized = await rasterize(pdf, PREVIEW_PPI, controller.signal)
      if (controller.signal.aborted) return
      if (rasterized.pageCount > MAX_PREVIEW_PAGES) throw new Error(`The document has ${rasterized.pageCount} pages; the live preview shows at most ${MAX_PREVIEW_PAGES}. Open the PDF instead.`)
      const previous = new Map(document.snapshot.pages.map((page) => [page.number, page.hash]))
      const images = new Map<number, Uint8Array>()
      const pages: PreviewPage[] = rasterized.pages.map((page) => {
        const hash = createHash("sha256").update(page.bytes).digest("hex").slice(0, 16)
        images.set(page.pageNumber, page.bytes)
        return { number: page.pageNumber, hash, width: page.width, height: page.height }
      })
      document.images = images
      document.pdf = pdf
      const changed = pages.filter((page) => previous.get(page.number) !== page.hash).map((page) => page.number)
      const { error: _error, ...withoutError } = document.snapshot
      document.snapshot = withoutError
      update(document, { status: "ready", pages, changed, hasPdf: true, ...(event.state.updatedAt ? { updatedAt: event.state.updatedAt } : {}) })
    } catch (error) {
      if (controller.signal.aborted) return
      if (document.pdf === undefined) {
        try { document.pdf = await readPdf(event.state.path) } catch { /* no PDF to offer */ }
      }
      update(document, { status: "failed", error: error instanceof Error ? error.message : String(error), changed: [], hasPdf: document.pdf !== undefined })
    }
  }

  function track(documentPath: string): string {
    let document = byPath.get(documentPath)
    if (!document) {
      const id = previewIdFor(documentPath)
      document = {
        id,
        path: documentPath,
        snapshot: { id, name: basename(documentPath).replace(/\.underleaf$/i, ""), revision: 0, status: "waiting", pages: [], changed: [], hasPdf: false },
        images: new Map(),
        queue: Promise.resolve(),
        latestRendered: 0,
        clients: new Set(),
      }
      documents.set(id, document)
      byPath.set(documentPath, document)
      const known = options.previews.state(documentPath)
      if (known?.updatedAt) enqueue(document, { documentPath, phase: "rendered", state: known })
    }
    return `d/${document.id}/`
  }

  function handle(request: IncomingMessage, response: ServerResponse, pathname: string): boolean {
    const parts = pathname.split("/").filter(Boolean)
    if (parts.length === 0) {
      const list = [...documents.values()]
      if (list.length === 1) {
        response.writeHead(302, { location: `d/${list[0]!.id}/` })
        response.end()
        return true
      }
      send(response, 200, "text/html; charset=utf-8", indexPage(list))
      return true
    }
    if (parts[0] !== "d" || !parts[1]) return false
    if (request.method !== "GET" && request.method !== "HEAD") {
      send(response, 405, "text/plain; charset=utf-8", "Method not allowed")
      return true
    }
    serveDocument(request, response, parts[1], parts.slice(2), pathname.endsWith("/"), new URL(request.url ?? "/", "http://localhost").searchParams)
    return true
  }

  function serveDocument(request: IncomingMessage, response: ServerResponse, id: string, rest: readonly string[], trailingSlash: boolean, query: URLSearchParams): void {
    const document = documents.get(id)
    if (!document) return send(response, 404, "text/plain; charset=utf-8", "This document is not being previewed. Write to it or run the preview again.")
    if (rest.length === 0 && !trailingSlash) {
      response.writeHead(302, { location: `${id}/` })
      response.end()
      return
    }
    if (rest.length === 0) return send(response, 200, "text/html; charset=utf-8", LIVE_PREVIEW_HTML, { "cache-control": "no-store" })
    if (rest[0] === "state" && rest.length === 1) return send(response, 200, "application/json", JSON.stringify(document.snapshot), { "cache-control": "no-store" })
    if (rest[0] === "events" && rest.length === 1) {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" })
      response.write(`retry: 1000\nevent: state\ndata: ${JSON.stringify(document.snapshot)}\n\n`)
      document.clients.add(response)
      const heartbeat = setInterval(() => response.write(": ping\n\n"), 20_000)
      request.once("close", () => {
        clearInterval(heartbeat)
        document.clients.delete(response)
      })
      return
    }
    if (rest[0] === "document.pdf" && rest.length === 1) {
      if (!document.pdf) return send(response, 404, "text/plain; charset=utf-8", "No PDF yet.")
      return send(response, 200, "application/pdf", document.pdf, { "cache-control": "no-store", "content-disposition": `inline; filename="${encodeURIComponent(document.snapshot.name)}.pdf"` })
    }
    const pageMatch = rest.length === 2 && rest[0] === "page" ? /^(\d{1,4})\.png$/.exec(rest[1]!) : null
    if (pageMatch) {
      const bytes = document.images.get(Number(pageMatch[1]))
      if (!bytes) return send(response, 404, "text/plain; charset=utf-8", "No such page.")
      // URLs carry the page hash, so a cached image is never stale.
      return send(response, 200, "image/png", bytes, { "cache-control": query.has("h") ? "public, max-age=31536000, immutable" : "no-store" })
    }
    send(response, 404, "text/plain; charset=utf-8", "Not found")
  }

  return {
    track,
    handle,
    pathFor: (documentPath) => {
      const document = byPath.get(documentPath)
      return document ? `d/${document.id}/` : undefined
    },
    close() {
      unsubscribe()
      for (const document of documents.values()) {
        document.controller?.abort()
        for (const client of document.clients) client.end()
        document.clients.clear()
      }
    },
  }
}

export const LIVE_PREVIEW_MOUNT_PREFIX = "/preview"

/**
 * A route for the local editor server (`LocalEditorMount`): serves the preview
 * under `/preview/` on the editor's own port, after the editor's Host check.
 */
export function mountLivePreview(handler: () => LivePreviewHandler | undefined) {
  return (request: IncomingMessage, response: ServerResponse, url: URL): boolean => {
    const preview = handler()
    if (!preview || !url.pathname.startsWith(`${LIVE_PREVIEW_MOUNT_PREFIX}/`)) return false
    return preview.handle(request, response, url.pathname.slice(LIVE_PREVIEW_MOUNT_PREFIX.length))
  }
}

/** Serve the preview on its own localhost port (CLI `preview --watch` and the MCP server). */
export async function startLivePreviewServer(options: LivePreviewServerOptions): Promise<LivePreviewServer> {
  const preview = options.handler ?? createLivePreviewHandler(options)
  const ownsHandler = options.handler === undefined
  const server = createServer((request, response) => {
    try {
      if (!isLocalHost(request.headers.host)) return send(response, 403, "text/plain; charset=utf-8", "The live preview only answers on localhost.")
      const pathname = new URL(request.url ?? "/", "http://localhost").pathname
      if (!preview.handle(request, response, pathname)) send(response, 404, "text/plain; charset=utf-8", "Not found")
    } catch {
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "Internal error")
      else response.end()
    }
  })
  const port = await listen(server, options.port ?? DEFAULT_LIVE_PREVIEW_PORT, options.strictPort === true)
  const base = `http://127.0.0.1:${port}/`
  return {
    url: base,
    track: (documentPath) => base + preview.track(documentPath),
    urlFor: (documentPath) => {
      const path = preview.pathFor(documentPath)
      return path === undefined ? undefined : base + path
    },
    close() {
      if (ownsHandler) preview.close()
      return new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections?.()
      })
    },
  }
}

function listen(server: Server, port: number, strict: boolean): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE" && port !== 0 && !strict) {
        server.listen(0, "127.0.0.1")
        return
      }
      server.off("error", onError)
      reject(error)
    }
    server.on("error", onError)
    server.once("listening", () => {
      server.off("error", onError)
      resolve((server.address() as AddressInfo).port)
    })
    server.listen(port, "127.0.0.1")
  })
}

/** Refuse other Host headers so a web page can't reach the preview through DNS rebinding. */
function isLocalHost(host: string | undefined): boolean {
  if (!host) return false
  const name = host.replace(/:\d+$/, "").toLowerCase()
  return name === "127.0.0.1" || name === "localhost" || name === "[::1]"
}

function send(response: ServerResponse, status: number, type: string, body: string | Uint8Array, headers: Record<string, string> = {}): void {
  response.writeHead(status, {
    "content-type": type,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    ...headers,
  })
  response.end(body)
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)
}

function indexPage(documents: readonly TrackedDocument[]): string {
  const items = documents.length === 0
    ? "<p>Nothing to preview yet. The first write to a local document shows up here.</p>"
    : `<ul>${documents.map((document) => `<li><a href="/d/${document.id}">${escapeHtml(document.snapshot.name)}</a> <span>${escapeHtml(document.path)}</span></li>`).join("")}</ul>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Underleaf preview</title>
<style>:root{color-scheme:light dark;--bg:#f4f3ef;--fg:#1c1b19;--muted:#77736b}@media (prefers-color-scheme:dark){:root{--bg:#191917;--fg:#ecebe6;--muted:#9a968d}}
body{margin:0;padding:48px 16px;background:var(--bg);color:var(--fg);font:15px/1.5 ui-sans-serif,system-ui,sans-serif}main{max-width:640px;margin:0 auto}h1{font-size:18px;font-weight:600}ul{padding:0;list-style:none}li{padding:10px 0;border-bottom:1px solid color-mix(in srgb,var(--fg) 12%,transparent)}a{color:inherit;font-weight:500}span{display:block;color:var(--muted);font-size:13px;word-break:break-all}</style></head>
<body><main><h1>Underleaf live preview</h1>${items}</main></body></html>`
}

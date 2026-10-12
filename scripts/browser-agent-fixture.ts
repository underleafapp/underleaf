import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { randomBytes, randomUUID } from "node:crypto"
import { readFile, realpath, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { app } from "../functions/api/[[route]].ts"
import { hashSecret } from "../functions/api/auth/agent-service.ts"
import { createSqliteD1 } from "../functions/test-support/sqlite-d1.ts"
import { documentRevision } from "@underleaf/document-core/digest"

const PORT = Number(process.env.UNDERLEAF_ACCEPTANCE_PORT ?? "5199")
if (!Number.isSafeInteger(PORT) || PORT < 1024 || PORT > 65535) throw new Error("Choose a valid unprivileged browser acceptance port.")
const HOST = "127.0.0.1"
const MAX_REQUEST_BYTES = 2_100_000
const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const DIST_DIRECTORY = await realpath(path.join(REPOSITORY_ROOT, "dist"))
const CONFIG_FILE = path.join("/tmp", `underleaf-browser-agent-${process.pid}.json`)
const MIGRATIONS = [
  "schema.sql",
  "migrations/048_unified_agent_cloud.sql",
  "migrations/049_agent_template_history_guards.sql",
  "migrations/050_idempotent_docx_export_permits.sql",
  "migrations/051_cloud_lifecycle_claims.sql",
] as const

interface SeededDocument {
  version: 2
  schemaRevision: 2
  id: string
  title: string
  content: Array<{ id: string; type: "p"; children: Array<{ text: string }> }>
  publishing: Record<string, never>
  variables: never[]
  createdAt: string
  updatedAt: string
}

function createMemoryBucket(): { bucket: R2Bucket; objects: Map<string, string> } {
  const objects = new Map<string, string>()
  const bucket = {
    async get(key: string) {
      const value = objects.get(key)
      if (value === undefined) return null
      return {
        key,
        size: Buffer.byteLength(value),
        etag: "browser-acceptance",
        httpEtag: '"browser-acceptance"',
        uploaded: new Date(0),
        httpMetadata: { contentType: "application/json" },
        async text() { return value },
        async json<T = unknown>() { return JSON.parse(value) as T },
        async arrayBuffer() {
          const bytes = new TextEncoder().encode(value)
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
        },
      }
    },
    async put(key: string, value: string | ArrayBuffer | ArrayBufferView) {
      const bytes = typeof value === "string"
        ? new TextEncoder().encode(value)
        : value instanceof ArrayBuffer
          ? new Uint8Array(value)
          : new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      objects.set(key, new TextDecoder().decode(bytes))
      return { key, size: bytes.byteLength, etag: "browser-acceptance", version: "1" }
    },
    async delete(keyOrKeys: string | string[]) {
      for (const key of typeof keyOrKeys === "string" ? [keyOrKeys] : keyOrKeys) objects.delete(key)
    },
    async list(options?: { prefix?: string; cursor?: string; limit?: number }) {
      const matching = [...objects.keys()]
        .filter(key => !options?.prefix || key.startsWith(options.prefix))
        .sort()
      const start = options?.cursor ? Math.max(0, Number(options.cursor) || 0) : 0
      const page = matching.slice(start, start + (options?.limit ?? 1000))
      const truncated = start + page.length < matching.length
      return {
        objects: page.map(key => ({ key, uploaded: new Date(0), size: Buffer.byteLength(objects.get(key) ?? "") })),
        truncated,
        ...(truncated ? { cursor: String(start + page.length) } : {}),
      }
    },
  }
  return { bucket: bucket as unknown as R2Bucket, objects }
}

function createMemoryKv(): KVNamespace {
  const values = new Map<string, string>()
  return {
    async get(key: string, type?: "text" | "json") {
      const value = values.get(key)
      if (value === undefined) return null
      return type === "json" ? JSON.parse(value) : value
    },
    async put(key: string, value: string) { values.set(key, value) },
    async delete(key: string) { values.delete(key) },
    async list() { return { keys: [], list_complete: true, cursor: "" } },
  } as unknown as KVNamespace
}

function responseHeaders(response: Response, output: ServerResponse): void {
  response.headers.forEach((value, name) => output.setHeader(name, value))
}

async function readBody(request: IncomingMessage): Promise<Uint8Array> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.byteLength
    if (size > MAX_REQUEST_BYTES) throw new Error("Request body is too large")
    chunks.push(bytes)
  }
  return new Uint8Array(Buffer.concat(chunks))
}

function contentType(file: string): string {
  switch (path.extname(file).toLowerCase()) {
    case ".css": return "text/css; charset=utf-8"
    case ".html": return "text/html; charset=utf-8"
    case ".js": return "text/javascript; charset=utf-8"
    case ".mjs": return "text/javascript; charset=utf-8"
    case ".json": return "application/json; charset=utf-8"
    case ".svg": return "image/svg+xml"
    case ".png": return "image/png"
    case ".jpg":
    case ".jpeg": return "image/jpeg"
    case ".webp": return "image/webp"
    case ".woff": return "font/woff"
    case ".woff2": return "font/woff2"
    case ".ttf": return "font/ttf"
    case ".otf": return "font/otf"
    case ".wasm": return "application/wasm"
    case ".pdf": return "application/pdf"
    default: return "application/octet-stream"
  }
}

function inside(directory: string, candidate: string): boolean {
  const relative = path.relative(directory, candidate)
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
}

async function serveStatic(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end()
    return
  }
  const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "")
  const requested = path.resolve(DIST_DIRECTORY, relative || "index.html")
  if (!inside(DIST_DIRECTORY, requested)) {
    response.writeHead(404).end("Not found")
    return
  }
  let file = requested
  let metadata: Awaited<ReturnType<typeof stat>> | undefined
  try { metadata = await stat(file) } catch { /* SPA fallback below */ }
  if (!metadata?.isFile()) {
    if (path.extname(relative)) {
      response.writeHead(404).end("Not found")
      return
    }
    file = path.join(DIST_DIRECTORY, "index.html")
    metadata = await stat(file)
  }
  const bytes = await readFile(file)
  response.writeHead(200, {
    "Content-Type": contentType(file),
    "Content-Length": String(bytes.byteLength),
    "Cache-Control": file.endsWith("index.html") ? "no-cache" : "public, max-age=31536000, immutable",
  })
  response.end(request.method === "HEAD" ? undefined : bytes)
}

const database = createSqliteD1(MIGRATIONS.map(file => path.join(REPOSITORY_ROOT, file)))
const { bucket, objects } = createMemoryBucket()
const userId = `browser-acceptance-${randomUUID()}`
const sessionId = randomUUID()
const grantId = randomUUID()
const documentId = `browser-acceptance-${randomUUID()}`
const now = Date.now()
const token = `uat_${randomBytes(32).toString("base64url")}`
const controlToken = randomBytes(32).toString("base64url")
const objectKey = `drafts/${userId}/${documentId}/draft.json`
const document: SeededDocument = {
  version: 2,
  schemaRevision: 2,
  id: documentId,
  title: "Website agent refresh acceptance",
  content: [{ id: `paragraph-${randomUUID()}`, type: "p", children: [{ text: "This is the clean baseline. Keep it open while an external operation updates the cloud document." }] }],
  publishing: {},
  variables: [],
  createdAt: new Date(now).toISOString(),
  updatedAt: new Date(now).toISOString(),
}

database.sql.prepare(`INSERT INTO users (id, email, name, plan, created_at, updated_at, whitelisted)
  VALUES (?, ?, ?, 'free', ?, ?, 0)`)
  .run(userId, `${userId}@example.test`, "Browser acceptance user", now, now)
database.sql.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
  .run(sessionId, userId, now, now + 24 * 60 * 60 * 1000)
database.sql.prepare("INSERT INTO agent_grants (id, user_id, name, scopes_json, created_at) VALUES (?, ?, ?, ?, ?)")
  .run(grantId, userId, "Browser acceptance fixture", JSON.stringify(["documents:read", "documents:write", "documents:delete"]), now)
database.sql.prepare(`INSERT INTO agent_access_tokens (token_hash, grant_id, user_id, created_at, expires_at)
  VALUES (?, ?, ?, ?, ?)`)
  .run(await hashSecret(token), grantId, userId, now, now + 24 * 60 * 60 * 1000)
database.sql.prepare(`INSERT INTO drafts
  (id, user_id, title, updated_at, created_at, version, node_count, document_version, object_key)
  VALUES (?, ?, ?, ?, ?, 1, ?, 2, ?)`)
  .run(documentId, userId, document.title, now, now, document.content.length, objectKey)
objects.set(objectKey, JSON.stringify(document))

const env = {
  APP_ENV: "browser-acceptance",
  FRONTEND_URL: `http://${HOST}:${PORT}`,
  AGENT_TOKEN_PEPPER: "browser acceptance fixture secret only - never use in production",
  DB: database.db,
  DATA_BUCKET: bucket,
  AGENT_SESSIONS: createMemoryKv(),
}

const origin = `http://${HOST}:${PORT}`
const browserUrl = `${origin}/__test/login`
const baselineRevision = await documentRevision(document)
const config = {
  purpose: "Local browser acceptance fixture. Token and user are disposable test data.",
  origin,
  browserUrl,
  apiBaseUrl: origin,
  bearerToken: token,
  controlToken,
  userId,
  grantId,
  target: { kind: "cloud", profile: "personal", documentId },
  baseline: { revision: baselineRevision, serverVersion: 1 },
  endpoints: {
    read: `${origin}/api/agent/documents/${encodeURIComponent(documentId)}`,
    changeFeed: `${origin}/api/changes`,
  },
}
await writeFile(CONFIG_FILE, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600, flag: "wx" })

let browserWritesHeld = false
let pendingBrowserWrites = 0
const releaseBrowserWrites: Array<() => void> = []
const recentClientErrors: Array<{
  capturedAt: string
  source: "log" | "log-error"
  level: "error" | "warn"
  message: string
  context?: string
  stack?: string
  page?: string
}> = []
const MAX_CLIENT_DIAGNOSTICS = 40
const MAX_DIAGNOSTIC_FIELD_LENGTH = 2_000

function redactDiagnosticText(value: unknown, maximum = MAX_DIAGNOSTIC_FIELD_LENGTH): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined
  return value.slice(0, maximum)
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\buat_[A-Za-z0-9_-]{16,}\b/g, "[redacted token]")
    .replace(/((?:access|refresh|device|authorization|api)[_-]?token|secret|password|code)\s*[:=]\s*[^\s,;"']+/gi, "$1=[redacted]")
    .replace(/(https?:\/\/[^\s?#]+)\?[^\s#]*/gi, "$1?[query omitted]")
}

function safePageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  try {
    const url = new URL(value)
    return `${url.origin}${url.pathname}`.slice(0, 1_000)
  } catch {
    return undefined
  }
}

function captureClientDiagnostic(input: {
  source: "log" | "log-error"
  level: "error" | "warn"
  message: unknown
  context?: unknown
  stack?: unknown
  page?: unknown
}): void {
  const message = redactDiagnosticText(input.message, 1_000)
  if (!message) return
  const context = input.context === undefined ? undefined : redactDiagnosticText(JSON.stringify(input.context), 2_000)
  recentClientErrors.push({
    capturedAt: new Date().toISOString(),
    source: input.source,
    level: input.level,
    message,
    ...(context ? { context } : {}),
    ...(redactDiagnosticText(input.stack) ? { stack: redactDiagnosticText(input.stack) } : {}),
    ...(safePageUrl(input.page) ? { page: safePageUrl(input.page) } : {}),
  })
  if (recentClientErrors.length > MAX_CLIENT_DIAGNOSTICS) recentClientErrors.splice(0, recentClientErrors.length - MAX_CLIENT_DIAGNOSTICS)
}

function captureClientDiagnostics(pathname: string, bytes: Uint8Array): void {
  if (pathname !== "/api/log" && pathname !== "/api/log-error") return
  let value: unknown
  try { value = JSON.parse(new TextDecoder().decode(bytes)) } catch { return }
  if (!value || typeof value !== "object" || Array.isArray(value)) return
  const body = value as Record<string, unknown>
  if (pathname === "/api/log-error") {
    captureClientDiagnostic({
      source: "log-error",
      level: "error",
      message: body.message,
      stack: body.stack,
      context: body.componentStack,
      page: body.url,
    })
    return
  }
  if (!Array.isArray(body.events)) return
  for (const event of body.events) {
    if (!event || typeof event !== "object" || Array.isArray(event)) continue
    const entry = event as Record<string, unknown>
    if (entry.level !== "error" && entry.level !== "warn") continue
    captureClientDiagnostic({
      source: "log",
      level: entry.level,
      message: entry.message,
      context: entry.context,
      page: entry.url,
    })
  }
}

function waitForBrowserWriteRelease(): Promise<void> {
  return new Promise(resolve => releaseBrowserWrites.push(resolve))
}

function setBrowserWritesHeld(held: boolean): void {
  browserWritesHeld = held
  if (!held) {
    for (const release of releaseBrowserWrites.splice(0)) release()
  }
}

function isCookieDraftWrite(request: IncomingMessage, url: URL): boolean {
  return url.pathname.startsWith("/api/drafts/")
    && (request.method === "PUT" || request.method === "POST")
    && (request.headers.cookie ?? "").split(";").some(value => value.trim().startsWith("__session="))
}

function writeJson(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(Buffer.byteLength(body)),
    "Cache-Control": "no-store",
  })
  response.end(body)
}

const server = createServer(async (request, response) => {
  try {
    const host = request.headers.host ?? `${HOST}:${PORT}`
    const url = new URL(request.url ?? "/", `http://${host}`)
    if (url.pathname === "/__test/login") {
      response.writeHead(302, {
        Location: `/new?draft=${encodeURIComponent(documentId)}`,
        "Set-Cookie": `__session=${sessionId}; Path=/; HttpOnly; SameSite=Lax`,
        "Cache-Control": "no-store",
      }).end()
      return
    }
    if (url.pathname.startsWith("/__test/control/")) {
      if (request.headers["x-test-control"] !== controlToken) {
        writeJson(response, 404, { error: "Not found" })
        return
      }
      if (request.method === "GET" && url.pathname === "/__test/control/state") {
        writeJson(response, 200, { browserWritesHeld, pendingBrowserWrites, recentClientErrors })
        return
      }
      if (request.method === "GET" && url.pathname === "/__test/control/client-errors") {
        writeJson(response, 200, { recentClientErrors })
        return
      }
      if (request.method === "POST" && url.pathname === "/__test/control/clear-client-errors") {
        recentClientErrors.length = 0
        writeJson(response, 200, { cleared: true })
        return
      }
      if (request.method === "POST" && url.pathname === "/__test/control/hold-browser-writes") {
        setBrowserWritesHeld(true)
        writeJson(response, 200, { browserWritesHeld, pendingBrowserWrites })
        return
      }
      if (request.method === "POST" && url.pathname === "/__test/control/release-browser-writes") {
        setBrowserWritesHeld(false)
        writeJson(response, 200, { browserWritesHeld, pendingBrowserWrites })
        return
      }
      writeJson(response, 404, { error: "Not found" })
      return
    }
    if (url.pathname === "/__test/config") {
      writeJson(response, 200, { ...config, bearerToken: "stored-in-local-config-file", controlToken: "stored-in-local-config-file" })
      return
    }
    if (url.pathname.startsWith("/api/")) {
      const method = request.method ?? "GET"
      const body = method === "GET" || method === "HEAD" ? undefined : await readBody(request)
      if (body) captureClientDiagnostics(url.pathname, body)
      if (browserWritesHeld && isCookieDraftWrite(request, url)) {
        pendingBrowserWrites += 1
        try {
          await waitForBrowserWriteRelease()
        } finally {
          pendingBrowserWrites -= 1
        }
      }
      const headers = new Headers()
      for (const [name, value] of Object.entries(request.headers)) {
        if (value === undefined) continue
        if (Array.isArray(value)) for (const item of value) headers.append(name, item)
        else headers.set(name, value)
      }
      const webRequest = new Request(url, { method, headers, ...(body ? { body } : {}) })
      const result = await app.fetch(webRequest, env)
      response.statusCode = result.status
      responseHeaders(result, response)
      response.end(method === "HEAD" ? undefined : Buffer.from(await result.arrayBuffer()))
      return
    }
    await serveStatic(request, response, url)
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed"
    response.writeHead(message === "Request body is too large" ? 413 : 500, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" })
    response.end(message)
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Browser acceptance URL: ${browserUrl}`)
  console.log(`Test-only bearer/config file: ${CONFIG_FILE}`)
  console.log(`Seeded document: ${documentId} (server version 1, revision ${baselineRevision})`)
})

async function shutdown(): Promise<void> {
  setBrowserWritesHeld(false)
  await new Promise<void>(resolve => server.close(() => resolve()))
  database.close()
  await rm(CONFIG_FILE, { force: true })
  process.exit(0)
}
process.once("SIGINT", () => { void shutdown() })
process.once("SIGTERM", () => { void shutdown() })
server.once("error", async error => {
  console.error(`The browser acceptance server could not listen on ${HOST}:${PORT}: ${error.message}`)
  database.close()
  await rm(CONFIG_FILE, { force: true })
  process.exitCode = 1
})

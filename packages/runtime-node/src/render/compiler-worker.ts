import { chmod, rm } from "node:fs/promises"
import { connect, createServer, type Socket } from "node:net"
import path from "node:path"
import { createTypstCompiler, type TypstCompiler } from "@myriaddreamin/typst.ts/compiler"
import { disableDefaultFontAssets, loadFonts } from "@myriaddreamin/typst.ts/options.init"
import { countPdfPages, documentDatePrelude, readFontDirectory, readTypstEngine } from "./typst-engine"
import { DEFAULT_SERVER_IDLE_MS, encodeMessage, MessageDecoder, TYPST_SERVER_ENV, TYPST_SERVER_IDLE_ENV } from "./typst-server-protocol"

interface WorkerAsset {
  path: string
  bytes: Uint8Array
}

interface WorkerRequest {
  workspace: string
  mainFilePath: string
  fontDirectory: string
  /** Typst's default fonts, which the WebAssembly compiler does not embed. */
  defaultFontDirectory: string
  /** The compiler's WebAssembly (or its `.gz` copy). */
  engineFile: string
  source: string
  assets: readonly WorkerAsset[]
  pdfTags?: boolean
  creationTimestamp?: number
  /** Typst selector for layout probes to return with the PDF. */
  probeSelector?: string
}

interface TypstDiagnostic {
  severity: "error" | "warning" | "info"
  message: string
  package?: string
  path?: string
  range?: string
}

type WorkerResponse =
  | { ok: true; pageCount: number; diagnostics: TypstDiagnostic[]; bytes: Uint8Array; probes?: unknown[] }
  | { ok: false; diagnostics: TypstDiagnostic[]; error?: string }
type WorkerMessage = WorkerResponse | { type: "compile-started" }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isRequest(value: unknown): value is WorkerRequest {
  if (!isRecord(value)) return false
  if (!Object.keys(value).every((key) => ["workspace", "mainFilePath", "fontDirectory", "defaultFontDirectory", "engineFile", "source", "assets", "pdfTags", "creationTimestamp", "probeSelector"].includes(key))) return false
  if (!["workspace", "mainFilePath", "fontDirectory", "defaultFontDirectory", "engineFile", "source"].every((key) => typeof value[key] === "string")) return false
  if (!Array.isArray(value.assets) || !value.assets.every((asset) => isRecord(asset)
    && typeof asset.path === "string"
    && asset.bytes instanceof Uint8Array)) return false
  if (value.pdfTags !== undefined && typeof value.pdfTags !== "boolean") return false
  if (value.probeSelector !== undefined && (typeof value.probeSelector !== "string" || !/^<[a-z0-9-]{1,64}>$/.test(value.probeSelector))) return false
  if (value.creationTimestamp !== undefined && (!Number.isSafeInteger(value.creationTimestamp) || (value.creationTimestamp as number) < 0)) return false
  return true
}

function normalizeSeverity(value: unknown): TypstDiagnostic["severity"] {
  if (value === 1 || value === "error") return "error"
  if (value === 2 || value === "warning") return "warning"
  return "info"
}

function normalizeDiagnostic(value: unknown): TypstDiagnostic {
  const record = isRecord(value) ? value : undefined
  const range = isRecord(record?.range) ? record.range : undefined
  return {
    severity: normalizeSeverity(record?.severity),
    message: typeof record?.message === "string" ? record.message : "Typst compilation produced an unclassified diagnostic.",
    ...(typeof record?.package === "string" ? { package: record.package } : {}),
    ...(typeof record?.path === "string" ? { path: record.path } : {}),
    ...(range ? { range: JSON.stringify(range) } : {}),
  }
}

const MAX_PROBES = 10_000

/** Probe values are plain records; drop anything that does not serialize cleanly. */
function plainProbes(values: unknown): unknown[] {
  return Array.isArray(values) ? values.slice(0, MAX_PROBES).filter(isRecord) : []
}

/** A compiler with the font catalog and Typst's default fonts loaded. */
async function createCompiler(request: WorkerRequest): Promise<TypstCompiler> {
  const [wasm, catalog, defaults] = await Promise.all([
    readTypstEngine(request.engineFile),
    readFontDirectory(request.fontDirectory),
    readFontDirectory(request.defaultFontDirectory),
  ])
  const compiler = createTypstCompiler()
  await compiler.init({ getModule: () => wasm, beforeBuild: [disableDefaultFontAssets(), loadFonts([...catalog, ...defaults])] })
  return compiler
}

/** The loaded compiler, reused while requests name the same engine and fonts. */
let warm: { key: string, compiler: Promise<TypstCompiler> } | undefined

function compilerFor(request: WorkerRequest): Promise<TypstCompiler> {
  const key = [request.engineFile, request.fontDirectory, request.defaultFontDirectory].join("\0")
  if (warm?.key !== key) {
    const compiler = createCompiler(request)
    warm = { key, compiler }
    compiler.catch(() => { if (warm?.compiler === compiler) warm = undefined })
  }
  return warm.compiler
}

async function compile(request: WorkerRequest, onCompileStart: () => void): Promise<WorkerResponse> {
  if (request.pdfTags === false) {
    return { ok: false, diagnostics: [], error: "Untagged PDFs are not supported: the Typst engine always writes PDF tags." }
  }
  const compiler = await compilerFor(request)
  // Drop the previous document's files; Typst keeps its memoized layout.
  await compiler.reset()
  compiler.resetShadow()
  // The WebAssembly compiler's file system is rooted at the workspace.
  const virtual = (file: string) => `/${path.relative(request.workspace, file).split(path.sep).join("/")}`
  const mainFilePath = virtual(request.mainFilePath)
  const prelude = request.creationTimestamp === undefined ? "" : documentDatePrelude(request.creationTimestamp)
  compiler.addSource(mainFilePath, prelude + request.source)
  for (const asset of request.assets) compiler.mapShadow(virtual(asset.path), asset.bytes)

  onCompileStart()
  return compiler.runWithWorld({ mainFilePath }, async (world) => {
    const compiled = await world.compile({ diagnostics: "full" })
    const diagnostics = (compiled.diagnostics ?? []).map(normalizeDiagnostic)
    if (compiled.hasError || diagnostics.some((diagnostic) => diagnostic.severity === "error")) return { ok: false, diagnostics }
    const pdf = (await world.pdf({ diagnostics: "none" })).result
    if (!pdf || pdf.byteLength === 0) return { ok: false, diagnostics, error: "The Typst compiler produced no PDF." }
    const probes = request.probeSelector
      ? await world.query({ selector: request.probeSelector, field: "value" }).then(plainProbes, () => [])
      : undefined
    const pageCount = countPdfPages(pdf)
    if (pageCount < 1) return { ok: false, diagnostics, error: "The Typst compiler produced a PDF without pages." }
    return {
      ok: true,
      pageCount,
      diagnostics,
      bytes: Uint8Array.from(pdf),
      ...(probes ? { probes } : {}),
    }
  })
}

const failure = (error: unknown): WorkerResponse => ({ ok: false, diagnostics: [], error: error instanceof Error ? error.message : String(error) })

/** One request over IPC from the parent, then exit: the cold, short-lived mode. */
function serveOnce(): void {
  const send = (response: WorkerMessage, disconnect = true): void => {
    const sendIpc = process.send
    if (typeof sendIpc !== "function") {
      process.exit(1)
      return
    }
    sendIpc.call(process, response, (error) => {
      if (error) process.exitCode = 1
      if (disconnect) process.disconnect?.()
    })
  }
  process.once("message", (value: unknown) => {
    if (!isRequest(value)) {
      send({ ok: false, diagnostics: [], error: "The compiler subprocess received an invalid request." })
      return
    }
    void compile(value, () => send({ type: "compile-started" }, false)).then(send).catch((error: unknown) => send(failure(error)))
  })
}

/** Restart after this many documents so Typst's caches cannot grow without bound. */
const MAX_COMPILES = 500

/**
 * The warm mode: listen on a local socket and compile one document per
 * connection, in arrival order, keeping the WebAssembly compiler and its fonts
 * loaded between them. Exits after an idle period. A client that times out
 * kills this process, because a running compile cannot be interrupted.
 */
async function serveWarm(socketPath: string): Promise<void> {
  const idleMs = Number(process.env[TYPST_SERVER_IDLE_ENV]) > 0 ? Number(process.env[TYPST_SERVER_IDLE_ENV]) : DEFAULT_SERVER_IDLE_MS
  delete process.env[TYPST_SERVER_IDLE_ENV]
  let queue = Promise.resolve()
  let compiles = 0
  let idle: ReturnType<typeof setTimeout> | undefined
  const server = createServer()
  const stop = (): void => {
    server.close()
    void (process.platform === "win32" ? Promise.resolve() : rm(socketPath, { force: true })).finally(() => process.exit(0))
  }
  const armIdle = (): void => {
    clearTimeout(idle)
    idle = setTimeout(stop, idleMs)
  }

  server.on("connection", (socket: Socket) => {
    socket.write(encodeMessage({ type: "hello", pid: process.pid }))
    const decoder = new MessageDecoder()
    let received = false
    socket.on("error", () => socket.destroy())
    socket.on("data", (chunk: Buffer) => {
      let messages: unknown[]
      try { messages = decoder.push(chunk) } catch { socket.destroy(); return }
      if (received || messages.length === 0) return
      received = true
      const request = messages[0]
      queue = queue.then(async () => {
        if (socket.destroyed) return
        clearTimeout(idle)
        const response = isRequest(request)
          ? await compile(request, () => { if (!socket.destroyed) socket.write(encodeMessage({ type: "compile-started" })) }).catch(failure)
          : { ok: false as const, diagnostics: [], error: "The Typst compile server received an invalid request." }
        if (!socket.destroyed) socket.end(encodeMessage(response))
        compiles += 1
        if (compiles >= MAX_COMPILES) stop()
        else armIdle()
      })
    })
  })

  // The socket file is created private to this user.
  if (process.platform !== "win32") process.umask(0o077)
  const listen = () => new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(socketPath, () => { server.off("error", reject); resolve() })
  })
  try {
    await listen()
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EADDRINUSE") || process.platform === "win32") throw error
    // A live server already answers here; otherwise the socket file is stale.
    const live = await new Promise<boolean>((resolve) => {
      const probe = connect(socketPath, () => { probe.destroy(); resolve(true) })
      probe.once("error", () => resolve(false))
    })
    if (live) process.exit(0)
    await rm(socketPath, { force: true })
    await listen()
  }
  if (process.platform !== "win32") await chmod(socketPath, 0o600)
  armIdle()
}

const socketPath = process.env[TYPST_SERVER_ENV]
delete process.env[TYPST_SERVER_ENV]
if (socketPath) void serveWarm(socketPath).catch(() => process.exit(1))
else serveOnce()

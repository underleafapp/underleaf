import { NodeCompiler, type NodeError } from "@myriaddreamin/typst-ts-node-compiler"

interface WorkerAsset {
  path: string
  bytes: Uint8Array
}

interface WorkerRequest {
  workspace: string
  mainFilePath: string
  fontDirectory: string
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
  if (!Object.keys(value).every((key) => ["workspace", "mainFilePath", "fontDirectory", "source", "assets", "pdfTags", "creationTimestamp", "probeSelector"].includes(key))) return false
  if (!["workspace", "mainFilePath", "fontDirectory", "source"].every((key) => typeof value[key] === "string")) return false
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

function diagnosticsFor(compiler: ReturnType<typeof NodeCompiler.create>, error: NodeError | null): TypstDiagnostic[] {
  return error ? compiler.fetchDiagnostics(error).map(normalizeDiagnostic) : []
}

const MAX_PROBES = 10_000

/** Probe values are plain records; drop anything that does not serialize cleanly. */
function queryProbes(compiler: ReturnType<typeof NodeCompiler.create>, document: NonNullable<ReturnType<ReturnType<typeof NodeCompiler.create>["compile"]>["result"]>, selector: string): unknown[] {
  try {
    const values: unknown = compiler.query(document, { selector, field: "value" })
    return Array.isArray(values) ? values.slice(0, MAX_PROBES).filter(isRecord) : []
  } catch {
    return []
  }
}

async function compile(request: WorkerRequest, onCompileStart: () => void): Promise<WorkerResponse> {
  const compiler = NodeCompiler.create({
    workspace: request.workspace,
    fontArgs: [{ fontPaths: [request.fontDirectory] }],
  })
  try {
    compiler.addSource(request.mainFilePath, request.source)
    for (const asset of request.assets) compiler.mapShadow(asset.path, Buffer.from(asset.bytes))

    onCompileStart()
    const result = compiler.compile({ mainFilePath: request.mainFilePath })
    const diagnostics = diagnosticsFor(compiler, result.takeDiagnostics())
    if (result.hasError() || !result.result) return { ok: false, diagnostics }

    const pdf = compiler.pdf(result.result, {
      ...(request.pdfTags === undefined ? {} : { pdfTags: request.pdfTags }),
      ...(request.creationTimestamp === undefined ? {} : { creationTimestamp: request.creationTimestamp }),
    })
    const probes = request.probeSelector ? queryProbes(compiler, result.result, request.probeSelector) : undefined
    return {
      ok: true,
      pageCount: result.result.numOfPages,
      diagnostics,
      bytes: Uint8Array.from(pdf),
      ...(probes ? { probes } : {}),
    }
  } finally {
    compiler.evictCache(0)
  }
}

function send(response: WorkerMessage, disconnect = true): void {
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
  void compile(value, () => send({ type: "compile-started" }, false)).then(send).catch((error: unknown) => send({
    ok: false,
    diagnostics: [],
    error: error instanceof Error ? error.message : String(error),
  }))
})

import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { $typst } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"

const require = createRequire(import.meta.url)
const WASM_PATH = require.resolve("@myriaddreamin/typst-ts-web-compiler/wasm")

let server: Server | null = null
let wasmUrl: string | null = null
let initialized = false

async function startServer(): Promise<string> {
  if (wasmUrl) return wasmUrl
  const wasmBytes = readFileSync(WASM_PATH)
  server = createServer((req, res) => {
    if (req.url?.endsWith("typst_ts_web_compiler_bg.wasm")) {
      res.writeHead(200, {
        "content-type": "application/wasm",
        "content-length": String(wasmBytes.byteLength),
      })
      res.end(wasmBytes)
    } else {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", () => resolve()))
  const address = server.address()
  if (address && typeof address === "object") {
    wasmUrl = `http://127.0.0.1:${address.port}/typst_ts_web_compiler_bg.wasm`
  }
  return wasmUrl!
}

export function stopWasmServer(): void {
  if (server) {
    server.close()
    server = null
  }
  wasmUrl = null
  initialized = false
}

export interface RealTypstDiagnostic {
  severity: string
  message: string
  range?: string
  package?: string
  path?: string
}

export interface RealCompileOutcome {
  pdf?: Uint8Array
  diagnostics: RealTypstDiagnostic[]
  hasError: boolean
}

const errorDiagnostics = (diagnostics: RealTypstDiagnostic[]) => diagnostics.filter((d) => d.severity === "error")

export async function compileWithRealTypst(
  source: string,
  images?: Array<{ path: string; data: Uint8Array }>,
): Promise<RealCompileOutcome> {
  const url = await startServer()
  if (!initialized) {
    $typst.setCompilerInitOptions({ getModule: () => url })
    await $typst.getCompiler()
    initialized = true
  }

  const compiler = await $typst.getCompiler()
  await compiler.reset()

  const destFile = `/tmp/golden-${Math.random().toString(36).slice(2)}.typ`
  await compiler.addSource(destFile, source)

  if (images) {
    for (const img of images) {
      await compiler.mapShadow(img.path, img.data)
    }
  }

  const result = (await compiler.compile({
    mainFilePath: destFile,
    format: CompileFormatEnum.pdf,
    diagnostics: "full",
  })) as any

  const diagnostics = (result?.diagnostics ?? []) as RealTypstDiagnostic[]
  return {
    pdf: result?.result as Uint8Array | undefined,
    diagnostics,
    hasError: !!result?.hasError || errorDiagnostics(diagnostics).length > 0,
  }
}

export const TINY_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
)

export function pdfHasMagic(pdf: Uint8Array | undefined): boolean {
  if (!pdf || pdf.byteLength < 5) return false
  return Array.from(pdf.slice(0, 5)).join(",") === "%PDF-".split("").map((c) => c.charCodeAt(0)).join(",")
}

import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { $typst, TypstSnippet } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"
import { catalogFontUrls } from "@/lib/fonts"

const require = createRequire(import.meta.url)
const WASM_PATH = require.resolve("@myriaddreamin/typst-ts-web-compiler/wasm")
const FONTS_DIR = resolve(import.meta.dirname, "../../public/fonts")

const LM_FILES = [
  "lmroman10-regular.otf",
  "lmroman10-bold.otf",
  "lmroman10-italic.otf",
  "lmroman10-bolditalic.otf",
  "lmromancaps10-regular.otf",
  "lmromanslant10-regular.otf",
  "lmromandemi10-regular.otf",
  "lmromandunh10-regular.otf",
  "latinmodern-math.otf",
]

let initialized = false

export function stopWasmServer(): void {
  // Retain compiler initialization in worker process to prevent re-initializing $typst singleton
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
  if (!initialized) {
    const wasmBytes = readFileSync(WASM_PATH)
    const fontBytes: Uint8Array[] = []
    for (const file of LM_FILES) {
      fontBytes.push(new Uint8Array(readFileSync(resolve(FONTS_DIR, file))))
    }
    for (const url of catalogFontUrls()) {
      const rel = url.replace(/^\/fonts\//, "")
      fontBytes.push(new Uint8Array(readFileSync(resolve(FONTS_DIR, rel))))
    }
    $typst.setCompilerInitOptions({ getModule: () => wasmBytes })
    $typst.use(
      TypstSnippet.disableDefaultFontAssets(),
      TypstSnippet.preloadFonts(fontBytes),
    )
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

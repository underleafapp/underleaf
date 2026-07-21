import { $typst, TypstSnippet } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"
import { convertLatexToTypstMath } from "./templates/markdown"

const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm"

const LM_FONTS = [
  "/fonts/lmroman10-regular.otf",
  "/fonts/lmroman10-bold.otf",
  "/fonts/lmroman10-italic.otf",
  "/fonts/lmroman10-bolditalic.otf",
  "/fonts/lmromancaps10-regular.otf",
  "/fonts/lmromanslant10-regular.otf",
  "/fonts/lmromandemi10-regular.otf",
  "/fonts/lmromandunh10-regular.otf",
]

let ready: Promise<void> | null = null
let initializing: Promise<void> | null = null

function init(): Promise<void> {
  if (ready) return ready
  if (initializing) return initializing
  initializing = (async () => {
    try {
      $typst.setCompilerInitOptions({
        getModule: () => WASM_URL,
      })
      $typst.use(TypstSnippet.preloadFonts(LM_FONTS))
      await $typst.getCompiler()
      ready = Promise.resolve()
    } catch (e) {
      initializing = null
      throw e
    }
  })()
  return initializing
}

const isIdle = (cb: () => void) =>
  "requestIdleCallback" in window
    ? requestIdleCallback(cb, { timeout: 2000 })
    : setTimeout(cb, 1000)

const isInteraction = (cb: () => void) => {
  const handler = () => {
    cb()
    document.removeEventListener("pointerover", handler)
    document.removeEventListener("touchstart", handler)
  }
  document.addEventListener("pointerover", handler, { once: true })
  document.addEventListener("touchstart", handler, { once: true })
}

export function warmTypst(): void {
  if (ready) return
  isIdle(() => init())
  isInteraction(() => init())
}

export class CompileError extends Error {
  constructor(message: string, public readonly details?: string) {
    super(message)
    this.name = "CompileError"
  }
}

const COMPILE_TIMEOUT = 30_000

export async function compileToPdf(
  typstSource: string,
  images?: Array<{ id: string; file: File }>,
  signal?: AbortSignal
): Promise<Uint8Array> {
  await init()
  if (signal?.aborted) {
    throw new DOMException("Compilation aborted", "AbortError")
  }

  const compiler = await $typst.getCompiler()
  await compiler.reset()

  const destFile = `/tmp/${crypto.randomUUID()}.typ`
  await compiler.addSource(destFile, typstSource)

  if (images) {
    for (const img of images) {
      const buf = await img.file.arrayBuffer()
      const ext = img.file.name.split(".").pop() || "png"
      await compiler.mapShadow(`/images/${img.id}.${ext}`, new Uint8Array(buf))
    }
  }

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new CompileError("Compilation timed out after 30 seconds")), COMPILE_TIMEOUT)
  })

  const abortPromise = new Promise<never>((_, reject) => {
    signal?.addEventListener("abort", () => {
      reject(new DOMException("Compilation aborted", "AbortError"))
    })
  })

  try {
    const result = await Promise.race([
      compiler.compile({
        mainFilePath: destFile,
        format: CompileFormatEnum.pdf,
        diagnostics: "full",
      }),
      timeoutPromise,
      abortPromise,
    ]) as any

    const diagnostics = result?.diagnostics as Array<{ severity: string; message: string; range?: string; package?: string }> | undefined
    const errors = diagnostics?.filter((d: any) => d.severity === "error") ?? []

    if (errors.length > 0) {
      const errorDetails = errors.map((d: any) => {
        const loc = d.range ? ` (${d.range})` : ""
        const pkg = d.package && d.package !== "none" ? `[${d.package}] ` : ""
        return `${pkg}${d.message}${loc}`
      }).join("\n")
      throw new CompileError("Typst compilation failed", errorDetails)
    }

    if (!result || !result.result || (result.result as Uint8Array).length === 0) {
      throw new CompileError("Compilation produced no output")
    }
    return result.result as Uint8Array
  } catch (e: any) {
    if (e instanceof DOMException && e.name === "AbortError") {
      throw e
    }
    console.error("[compileToPdf] error:", e)
    if (e instanceof CompileError) throw e
    if (e?.message) throw new CompileError(e.message, e.stack)
    throw new CompileError(String(e), String(e))
  }
}

export async function compileEquationPreview(equation: string, isBlock: boolean): Promise<Uint8Array> {
  if (!equation.trim()) throw new Error("Empty equation")
  const converted = convertLatexToTypstMath(equation)
  const source = `#set page(width: 400pt, height: 120pt, margin: 12pt)\n${isBlock ? `$ ${converted} $` : `$${converted}$`}`
  return compileToPdf(source)
}

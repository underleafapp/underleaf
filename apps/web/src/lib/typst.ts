import { $typst, TypstSnippet } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"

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
    $typst.setCompilerInitOptions({
      getModule: () => WASM_URL,
    })
    $typst.use(TypstSnippet.preloadFonts(LM_FONTS))
    await $typst.getCompiler()
    ready = Promise.resolve()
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

export async function compileToPdf(
  typstSource: string,
  images?: Array<{ id: string; file: File }>
): Promise<Uint8Array> {
  await init()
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

  const result = await compiler.compile({
    mainFilePath: destFile,
    format: CompileFormatEnum.pdf,
    diagnostics: "none" as any,
  })
  return result.result as Uint8Array
}

import { $typst } from "@myriaddreamin/typst.ts/contrib/snippet"

const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm"

let ready: Promise<void> | null = null

function init(): Promise<void> {
  if (ready) return ready
  $typst.setCompilerInitOptions({
    getModule: () => WASM_URL,
  })
  ready = $typst.getCompiler() as Promise<unknown> as Promise<void>
  return ready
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

export async function compileToPdf(typstSource: string): Promise<Uint8Array> {
  await init()
  const result = await $typst.pdf({ mainContent: typstSource })
  return result as Uint8Array
}

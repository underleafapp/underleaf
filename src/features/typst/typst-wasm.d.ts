/**
 * The Typst engine built to WebAssembly (`crates/underleaf-typst-wasm`, built by
 * `bun run build:typst-wasm`). Vite resolves this module to the wasm-bindgen
 * output, or to a stub that throws when it has not been built
 * (`typstWasmPlugin` in vite.config.ts).
 */
declare module "underleaf-typst-wasm" {
  export default function init(input?: { module_or_path: string | URL }): Promise<unknown>
  export class Engine {
    constructor()
    addFont(data: Uint8Array): void
    setImage(url: string, bytes: Uint8Array): void
    setFigure(id: string, figure: string): void
    removeFigure(id: string): void
    /** JSON: the page map plus diagnostics. */
    layout(document: string): string
    pdf(): Uint8Array
    pagePng(page: number, ppi: number): Uint8Array
    free(): void
  }
  /** The `.wasm` file's URL. */
  export const wasmUrl: string
}

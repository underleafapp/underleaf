import { isLocalMode } from "./product-mode"

// The compiler WASM (~28 MB uncompressed, ~9 MB brotli). The primary CDN plus
// fallbacks serve the same versioned artifact; if one is down or slow the next
// is tried. On desktop/local development the same URLs are used, so first
// compile always needs the network once per version — afterwards the bytes are
// served from Cache Storage.
const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm"
/** Primary CDN plus fallbacks, in the order they are tried. Exported for tests. */
export const WASM_URLS = [
  WASM_URL,
  "https://fastly.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm",
  "https://unpkg.com/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm",
]

/**
 * The local editor serves the engine from the CLI installation, so the PDF
 * preview works offline. The CDNs stay as a fallback.
 */
export const LOCAL_ENGINE_URL = "/engine/typst_ts_web_compiler_bg.wasm"
export const LOCAL_TYPST_ASSETS_URL = "/typst-assets/"
export function engineUrls(): string[] {
  return isLocalMode() ? [LOCAL_ENGINE_URL, ...WASM_URLS] : WASM_URLS
}

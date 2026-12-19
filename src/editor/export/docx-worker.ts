import { Buffer as BrowserBuffer } from "buffer/"
import { DOCX_EXPORT_STYLES, htmlToDocxBlob, type DocumentOptions } from "@platejs/docx-io"

export interface DocxRequest {
  body: string
  options: DocumentOptions
}

export type DocxResponse = { blob: Blob } | { error: string }

export async function packageDocx({ body, options }: DocxRequest): Promise<Blob> {
  // The converter uses Buffer for embedded pictures. Keep its polyfill in the worker.
  if (typeof globalThis.Buffer === "undefined") {
    Object.defineProperty(globalThis, "Buffer", { value: BrowserBuffer, configurable: true })
  }
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${DOCX_EXPORT_STYLES}</style></head><body>${body}</body></html>`
  return htmlToDocxBlob(html, options)
}

if (import.meta.env.MODE !== "test") {
  self.onmessage = async (event: MessageEvent<DocxRequest>) => {
    try {
      self.postMessage({ blob: await packageDocx(event.data) } satisfies DocxResponse)
    } catch (error) {
      self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies DocxResponse)
    }
  }
}

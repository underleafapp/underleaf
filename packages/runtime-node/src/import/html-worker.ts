import { basename } from "node:path"
import { parentPort, workerData } from "node:worker_threads"
import { Window } from "happy-dom"
import { createHtmlCodec } from "@underleaf/document-export/html"
import { HEADLESS_STATIC_EDITOR_KIT } from "@underleaf/document-export/headless-editor-kit"
import type { ImportWorkerResult } from "./worker-protocol"
import { installImportDomGlobals } from "./dom-globals"

interface HtmlWorkerPayload {
  bytes: Uint8Array
  fileName: string
}

const parent = parentPort
if (!parent) throw new Error("HTML import worker requires a parent port.")
const workerPort = parent

function titleFromFileName(fileName: string): string {
  return basename(fileName).replace(/\.(?:html?)$/i, "").trim().slice(0, 500) || "Imported document"
}

async function main(payload: HtmlWorkerPayload): Promise<void> {
  const window = new Window({ url: "http://underleaf.local/" })
  const restoreGlobals = installImportDomGlobals(window)
  try {
    let html: string
    try {
      html = new TextDecoder("utf-8", { fatal: true }).decode(payload.bytes).replace(/^\uFEFF/, "")
    } catch (error) {
      throw new Error("The HTML source is not valid UTF-8.", { cause: error })
    }
    const content = createHtmlCodec({ plugins: HEADLESS_STATIC_EDITOR_KIT }).htmlToPlateValue(html)
    const value: ImportWorkerResult = {
      title: titleFromFileName(payload.fileName),
      items: [],
      content: Array.isArray(content) ? content : [],
      diagnostics: [],
      pageCount: 1,
    }
    workerPort.postMessage({ type: "success", value })
  } finally {
    restoreGlobals()
    await window.happyDOM.abort().catch(() => undefined)
  }
}

void main(workerData as HtmlWorkerPayload)
  .catch((error: unknown) => {
    workerPort.postMessage({
      type: "failure",
      code: "INVALID_INPUT",
      message: `Could not parse the HTML document: ${error instanceof Error ? error.message : String(error)}`,
    })
  })
  .finally(() => workerPort.close())

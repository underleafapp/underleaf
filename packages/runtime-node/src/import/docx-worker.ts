import { Buffer } from "node:buffer"
import { parentPort, workerData } from "node:worker_threads"
import { Window } from "happy-dom"
import type { ImportWorkerResult } from "./worker-protocol"
import { installImportDomGlobals } from "./dom-globals"

interface DocxWorkerPayload {
  bytes: Uint8Array
  fileName: string
}

const parent = parentPort
if (!parent) throw new Error("DOCX worker requires a parent port.")
const workerPort = parent

/** DOCX goes through Mammoth and the shared HTML codec, like an HTML file (see docx-html-import). */
async function main(payload: DocxWorkerPayload): Promise<void> {
  const window = new Window({ url: "http://underleaf.local/" })
  // KaTeX (used to validate converted equations) warns about quirks mode without a doctype.
  Object.defineProperty(window.document, "compatMode", { value: "CSS1Compat" })
  const restoreGlobals = installImportDomGlobals(window)
  try {
    const { docxToPlateContent } = await import("@underleaf/document-export/docx-html-import")
    workerPort.postMessage({ type: "progress", completed: 0.1, total: 1, message: "DOCX converting" })
    const result = await docxToPlateContent(payload.bytes, payload.fileName, {
      createMammothInput: (bytes) => ({ buffer: Buffer.from(bytes) }),
    })
    const value: ImportWorkerResult = {
      title: result.title,
      items: [],
      content: result.content as unknown[],
      diagnostics: result.diagnostics,
      pageCount: 1,
    }
    workerPort.postMessage({ type: "success", value })
  } finally {
    restoreGlobals()
    await window.happyDOM.abort().catch(() => undefined)
  }
}

void main(workerData as DocxWorkerPayload)
  .catch((error: unknown) => {
    workerPort.postMessage({
      type: "failure",
      code: "INVALID_INPUT",
      message: `Could not read the DOCX document: ${error instanceof Error ? error.message : String(error)}`,
    })
  })
  .finally(() => workerPort.close())

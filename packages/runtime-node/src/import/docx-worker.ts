import { Buffer, File } from "node:buffer"
import { parentPort, workerData } from "node:worker_threads"
import { Window } from "happy-dom"
import type { ImportItem } from "@underleaf/document-export/import-model"
import type { ImportWorkerItem, ImportWorkerResult } from "./worker-protocol"
import { MAX_IMPORT_ASSET_BYTES, MAX_IMPORT_ASSET_COUNT, MAX_IMPORT_TOTAL_ASSET_BYTES } from "./asset-limits"
import { installImportDomGlobals } from "./dom-globals"

interface DocxWorkerPayload {
  bytes: Uint8Array
  fileName: string
}

const parent = parentPort
if (!parent) throw new Error("DOCX worker requires a parent port.")
const workerPort = parent

async function serializeItems(items: readonly ImportItem[], diagnostics: ImportWorkerResult["diagnostics"]): Promise<ImportWorkerItem[]> {
  const output: ImportWorkerItem[] = []
  let imageCount = 0
  let totalImageBytes = 0
  for (const item of items) {
    if (item.kind !== "image") {
      output.push({ item })
      continue
    }
    const { file: importedFile, preview: _preview, ...plainItem } = item
    if (!(importedFile instanceof File)) {
      output.push({ item: plainItem })
      continue
    }
    if (importedFile.size > MAX_IMPORT_ASSET_BYTES) {
      diagnostics.push({ code: "docx-image-too-large", severity: "warning", message: "An embedded image exceeded the 25 MiB limit and was skipped." })
      continue
    }
    if (imageCount >= MAX_IMPORT_ASSET_COUNT || totalImageBytes + importedFile.size > MAX_IMPORT_TOTAL_ASSET_BYTES) {
      diagnostics.push({ code: "docx-image-limit", severity: "warning", message: "Remaining embedded images exceeded the import asset limits and were skipped." })
      continue
    }
    imageCount += 1
    totalImageBytes += importedFile.size
    output.push({
      item: plainItem as ImportWorkerItem["item"],
      image: {
        fileName: importedFile.name,
        mimeType: importedFile.type || "image/png",
        bytes: new Uint8Array(await importedFile.arrayBuffer()),
      },
    })
    if (typeof item.preview === "string" && item.preview.startsWith("blob:")) URL.revokeObjectURL(item.preview)
  }
  return output
}

async function main(payload: DocxWorkerPayload): Promise<void> {
  const window = new Window({ url: "http://underleaf.local/" })
  const restoreGlobals = installImportDomGlobals(window)
  try {
    const { extractDocx } = await import("@underleaf/document-export/docx-import")
    const fileBytes = new ArrayBuffer(payload.bytes.byteLength)
    new Uint8Array(fileBytes).set(payload.bytes)
    const source = new File([fileBytes], payload.fileName, {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    })
    const diagnostics: ImportWorkerResult["diagnostics"] = []
    const result = await extractDocx(source as unknown as globalThis.File, {
      createMammothInput: (bytes) => ({ buffer: Buffer.from(bytes) }),
      onProgress: (stage, progress) => {
        workerPort.postMessage({
          type: "progress",
          completed: progress,
          total: 1,
          message: `DOCX ${stage}`,
        })
      },
    })
    diagnostics.push(...(result.warnings ?? []).map((warning) => {
      const severity: ImportWorkerResult["diagnostics"][number]["severity"] =
        warning.severity === "info" || warning.severity === "warning" || warning.severity === "error"
          ? warning.severity
          : "warning"
      return { code: warning.code, severity, message: warning.message }
    }))
    const value: ImportWorkerResult = {
      title: result.title,
      items: await serializeItems(result.items, diagnostics),
      diagnostics,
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

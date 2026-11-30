import { basename, extname } from "node:path"
import { parentPort, workerData } from "node:worker_threads"
import { RuntimeError } from "../errors"
import { MAX_IMPORT_ASSET_BYTES } from "./asset-limits"
import { normalizeImportImage } from "./image-codecs"
import type { ImportWorkerResult } from "./worker-protocol"

interface ImageWorkerPayload {
  bytes: Uint8Array
  fileName: string
  mimeType: string
  heicOutput?: "png" | "jpeg"
}

const parent = parentPort
if (!parent) throw new Error("Image import worker requires a parent port.")
const workerPort = parent

function failureCode(error: unknown): RuntimeError["code"] {
  return error instanceof RuntimeError ? error.code : "INVALID_INPUT"
}

async function main(payload: ImageWorkerPayload): Promise<void> {
  const image = await normalizeImportImage(Uint8Array.from(payload.bytes), payload.mimeType, { heicOutput: payload.heicOutput })
  if (image.bytes.byteLength > MAX_IMPORT_ASSET_BYTES) {
    throw new RuntimeError("INVALID_INPUT", "The normalized image exceeds the 25 MiB import asset limit.")
  }
  const stem = basename(payload.fileName, extname(payload.fileName)).slice(0, 500) || "Imported image"
  const diagnostics = image.width < image.sourceWidth || image.height < image.sourceHeight
    ? [{ code: "image-downscaled", severity: "info" as const, message: "The source image was reduced to fit the 20 megapixel import limit." }]
    : []
  const value: ImportWorkerResult = {
    title: stem,
    items: [{
      item: {
        kind: "image",
        page: 1,
        confidence: "high",
        x: 0,
        y: 0,
        width: image.width,
        height: image.height,
        caption: stem,
      },
      image: {
        fileName: `${stem.replace(/[\\/\0]/g, "_")}.${image.mimeType === "image/jpeg" ? "jpg" : "png"}`,
        mimeType: image.mimeType,
        bytes: image.bytes,
        width: image.width,
        height: image.height,
      },
    }],
    diagnostics,
    pageCount: 1,
  }
  workerPort.postMessage({ type: "success", value })
}

void main(workerData as ImageWorkerPayload)
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    workerPort.postMessage({
      type: "failure",
      code: failureCode(error),
      message: `Could not decode the image: ${message}`.slice(0, 2_000),
    })
  })
  .finally(() => workerPort.close())

import { randomUUID, createHash } from "node:crypto"
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

const MAX_ARTIFACT_BYTES = 8 * 1024 * 1024
const MAX_ARTIFACT_COUNT = 50
const MAX_ARTIFACT_TOTAL_BYTES = 64 * 1024 * 1024

export function createArtifactResultStore() {
  return { directory: null, count: 0, totalBytes: 0, queue: Promise.resolve(), closed: false }
}

export async function storeArtifactResult(value, store) {
  const artifact = decodeArtifact(value)
  if (!artifact) return value
  const operation = store.queue.then(async () => {
    if (store.closed) throw Object.assign(new Error("The MCP artifact store is closed."), { code: "ARTIFACT_STORE_CLOSED" })
    if (store.count >= MAX_ARTIFACT_COUNT || store.totalBytes + artifact.byteLength > MAX_ARTIFACT_TOTAL_BYTES) {
      throw Object.assign(new Error("This MCP process has reached its retained artifact limit. Start a new bridge process to save more exports."), { code: "ARTIFACT_STORAGE_LIMIT" })
    }
    const directory = await getDirectory(store)
    const extension = path.extname(value.filename).toLowerCase()
    const safeExtension = /^\.[a-z0-9]{1,12}$/.test(extension) ? extension : ""
    const artifactPath = path.join(directory, randomUUID() + safeExtension)
    try {
      await writeFile(artifactPath, artifact.bytes, { flag: "wx", mode: 0o600 })
    } catch (error) {
      await rm(artifactPath, { force: true }).catch(() => undefined)
      throw error
    }
    store.count += 1
    store.totalBytes += artifact.byteLength
    const { bytesBase64: _bytesBase64, ...metadata } = value
    return {
      ...metadata,
      artifactPath,
      byteLength: artifact.byteLength,
      sha256: createHash("sha256").update(artifact.bytes).digest("hex"),
    }
  })
  store.queue = operation.then(() => undefined, () => undefined)
  return operation
}

export async function disposeArtifactResultStore(store) {
  store.closed = true
  await store.queue
  if (store.directory) await rm(store.directory, { recursive: true, force: true })
  store.directory = null
  store.count = 0
  store.totalBytes = 0
}

async function getDirectory(store) {
  if (store.directory) return store.directory
  const directory = await mkdtemp(path.join(tmpdir(), "underleaf-agent-artifacts-"))
  try {
    await chmod(directory, 0o700)
    store.directory = directory
    return directory
  } catch (error) {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

function decodeArtifact(value) {
  if (value === null || typeof value !== "object" || value.success !== true || typeof value.bytesBase64 !== "string") return null
  const encoded = value.bytesBase64
  if (encoded.length > 4 * Math.ceil(MAX_ARTIFACT_BYTES / 3)
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw Object.assign(new Error("The exported artifact contains invalid or oversized base64 data."), { code: "ARTIFACT_LIMIT_EXCEEDED" })
  }
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0
  const byteLength = Math.floor(encoded.length * 3 / 4) - padding
  if (byteLength > MAX_ARTIFACT_BYTES || value.byteLength !== byteLength) {
    throw Object.assign(new Error("The exported artifact exceeds 8 MiB or its byte length is inconsistent."), { code: "ARTIFACT_LIMIT_EXCEEDED" })
  }
  if (typeof value.filename !== "string" || value.filename.length < 1 || value.filename.length > 240
    || /[\\/\u0000-\u001f\u007f]/.test(value.filename)) {
    throw Object.assign(new Error("The exported artifact has an unsafe filename."), { code: "INVALID_ARTIFACT" })
  }
  if (typeof value.mimeType !== "string" || value.mimeType.length < 1 || value.mimeType.length > 200
    || /[\r\n]/.test(value.mimeType)) {
    throw Object.assign(new Error("The exported artifact has an invalid MIME type."), { code: "INVALID_ARTIFACT" })
  }
  return { bytes: Buffer.from(encoded, "base64"), byteLength }
}

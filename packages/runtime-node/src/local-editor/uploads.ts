import path from "node:path"
import type { IncomingMessage, ServerResponse } from "node:http"
import { writeAtomicFile } from "../files/io"
import { resolveProjectPath } from "../files/paths"
import { serveStatic } from "./static-files"
import type { LocalFileRoom } from "./file-room"

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg",
  "image/avif": "avif", "image/bmp": "bmp", "image/tiff": "tiff", "image/heic": "heic", "image/heif": "heif",
}

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" })
  response.end(JSON.stringify(value))
}

async function body(request: IncomingMessage): Promise<Buffer | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).byteLength
    if (size > MAX_UPLOAD_BYTES) return undefined
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

/** `<name>.assets/` beside the document holds images added in the local editor. */
export function assetDirectoryName(documentPath: string): string {
  return `${path.basename(documentPath).replace(/\.underleaf$/i, "")}.assets`
}

/**
 * Images added in the local editor are written beside the document and
 * referenced by relative path, which the CLI renderer already resolves.
 * Nothing is uploaded anywhere.
 */
export async function handleLocalUpload(request: IncomingMessage, response: ServerResponse, key: string, rooms: Iterable<LocalFileRoom>, root: string): Promise<void> {
  const open = [...rooms]
  const draftId = request.headers["x-draft-id"]
  const live = await Promise.all(open.map(async (room) => ({ room, id: (await room.room.currentDocument()).id })))
  const room = live.find((entry) => entry.id === draftId)?.room ?? (open.length === 1 ? open[0] : undefined)
  if (!room) { json(response, 400, { error: "Open the document with `underleaf open` before adding images." }); return }
  const contentType = String(request.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase()
  const extension = EXTENSIONS[contentType]
  if (!extension) { json(response, 415, { error: "Only image files can be added to a local document." }); return }
  const bytes = await body(request)
  if (!bytes || bytes.byteLength === 0) { json(response, 413, { error: "Images must be between 1 byte and 25 MiB." }); return }
  const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || crypto.randomUUID()
  const relative = `${assetDirectoryName(room.path)}/${safeKey}.${extension}`
  const destination = await resolveProjectPath(root, path.join(path.dirname(room.path), relative), true)
  await writeAtomicFile(destination, bytes, { overwrite: true })
  json(response, 200, { url: relative, contentType, key: safeKey })
}

/**
 * Relative image URLs in the editor resolve against `/live/<session>`, so
 * `/live/<name>.assets/<file>` is looked up beside each open document.
 */
export async function serveLocalAsset(response: ServerResponse, rest: string, rooms: Iterable<LocalFileRoom>, method: string): Promise<boolean> {
  const directories = [...new Set([...rooms].map((room) => path.dirname(room.path)))]
  return serveStatic(response, directories, `/${rest}`, method)
}

import path from "node:path"
import { watch, type FSWatcher } from "node:fs"
import * as Y from "yjs"
import WebSocket from "ws"
import { z } from "zod"
import { RoomConnection, type RoomSocket } from "@underleaf/live-room/client"
import type { RoomStatus } from "@underleaf/live-room/protocol"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import type { AuthService } from "../auth/service"
import { LocalDocumentRepository } from "../documents/local-repository"
import { fileDigest, readBoundedFile, writeAtomicFile } from "../files/io"
import { recordLocalVersion } from "../history/local-store"
import { resolveProjectPath } from "../files/paths"
import { RuntimeError, hasErrorCode } from "../errors"

const SESSION_SCHEMA = z.object({ sessionId: z.string().uuid(), url: z.string().url() })
const WATCH_DEBOUNCE_MS = 200

export interface FileSessionHandle {
  sessionId: string
  url: string
  path: string
  /** Resolves when the session ends (closed or ended from elsewhere). */
  closed: Promise<void>
  close(): Promise<void>
}

export interface FileSessionEvents {
  onStatus?: (status: RoomStatus) => void
  onError?: (message: string) => void
}

const encode = (document: unknown) => new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`)

/**
 * Open a local file in the web editor for one session. The file stays the
 * stored copy: room snapshots are written to it, and outside changes to it
 * (agents, git, other editors) are sent into the room.
 */
export async function openFileSession(options: {
  root: string
  auth: AuthService
  profile: string
  target: Extract<DocumentTarget, { kind: "local" }>
  signal?: AbortSignal
} & FileSessionEvents): Promise<FileSessionHandle> {
  const file = await resolveProjectPath(options.root, options.target.path)
  const local = await new LocalDocumentRepository(options.root).read({ kind: "local", path: file }, undefined, options.signal)
  if (local.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The local document does not exist.")

  const session = await options.auth.request(options.profile, "/api/live/sessions", SESSION_SCHEMA, {
    method: "POST",
    body: { document: local.snapshot.document },
    ...(options.signal ? { signal: options.signal } : {}),
  })
  const { profile, accessToken } = await options.auth.access(options.profile, options.signal)
  const socketUrl = new URL(`/api/live/sessions/${session.sessionId}/connect?peer=bridge`, profile.apiUrl)
  socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:"

  let lastWritten = local.snapshot.fileDigest ?? fileDigest(encode(local.snapshot.document))
  let writing: Promise<void> = Promise.resolve()
  let finish!: () => void
  const closed = new Promise<void>((resolve) => { finish = resolve })
  let ended = false

  const ydoc = new Y.Doc()
  const connection = new RoomConnection({
    ydoc,
    connect: () => new WebSocket(socketUrl, { headers: { Authorization: `Bearer ${accessToken}` } }) as unknown as RoomSocket,
    onStatus: options.onStatus,
    onSnapshot: (raw) => {
      const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(raw)
      if (!parsed.success) { options.onError?.("The room sent an invalid snapshot; the file was not changed."); return }
      const bytes = encode(parsed.data)
      writing = writing.then(async () => {
        lastWritten = fileDigest(bytes)
        let before: Uint8Array | undefined
        try { before = await readBoundedFile(file) } catch { before = undefined }
        await writeAtomicFile(file, bytes, { overwrite: true })
        // Editor saves fold into one version per editing session.
        await recordLocalVersion(file, {
          bytes,
          ...(before ? { previous: { bytes: before, fileDigest: fileDigest(before) } } : {}),
          author: { type: "person", name: "Editor" },
          summary: "Edited in the editor",
          coalesce: true,
        }).catch(() => undefined)
      }).catch((error: unknown) => options.onError?.(`The file could not be written: ${error instanceof Error ? error.message : String(error)}`))
    },
    onConnectionChange: (state) => { if (state === "disconnected" && ended) finish() },
  })

  // Watch the directory: atomic writes replace the file, which a file watch would lose.
  let timer: ReturnType<typeof setTimeout> | undefined
  const readOutsideChange = async () => {
    await writing
    let bytes: Uint8Array
    try { bytes = await readBoundedFile(file) }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return; throw error }
    const digest = fileDigest(bytes)
    if (digest === lastWritten) return
    lastWritten = digest
    try { connection.sendExternal(JSON.parse(new TextDecoder().decode(bytes))) }
    catch { options.onError?.("The file on disk is not valid JSON; it was not sent to the editor.") }
  }
  const watcher: FSWatcher = watch(path.dirname(file), (_event, name) => {
    if (name && name.toString() !== path.basename(file)) return
    clearTimeout(timer)
    timer = setTimeout(() => { void readOutsideChange().catch((error: unknown) => options.onError?.(String(error))) }, WATCH_DEBOUNCE_MS)
  })

  const close = async () => {
    if (ended) return closed
    ended = true
    clearTimeout(timer)
    watcher.close()
    await writing
    await options.auth.request(options.profile, `/api/live/sessions/${session.sessionId}`, z.unknown(), { method: "DELETE" })
      .catch((error: unknown) => options.onError?.(`The session could not be ended on the server; it expires when no one is connected. ${error instanceof Error ? error.message : String(error)}`))
    connection.destroy()
    ydoc.destroy()
    finish()
    return closed
  }
  options.signal?.addEventListener("abort", () => { void close() }, { once: true })
  return { sessionId: session.sessionId, url: session.url, path: file, closed, close }
}

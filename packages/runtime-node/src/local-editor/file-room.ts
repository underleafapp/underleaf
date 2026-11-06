import path from "node:path"
import { watch, type FSWatcher } from "node:fs"
import * as decoding from "lib0/decoding"
import { LiveRoom } from "@underleaf/live-room/room"
import { MESSAGE, decodeJson } from "@underleaf/live-room/protocol"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { LocalDocumentRepository } from "../documents/local-repository"
import { fileDigest, readBoundedFile, writeAtomicFile } from "../files/io"
import { resolveProjectPath } from "../files/paths"
import { recordLocalVersion } from "../history/local-store"
import { RuntimeError, hasErrorCode } from "../errors"

const WATCH_DEBOUNCE_MS = 200
const BRIDGE_ID = "local-file-bridge"

const encode = (document: unknown) => new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`)

export interface LocalFileRoom {
  sessionId: string
  path: string
  room: LiveRoom
  /** Write the editor's pending changes to the file now. */
  flush(): Promise<void>
  /** Resolves once the room has stopped and its last snapshot is on disk. */
  closed: Promise<void>
  close(): Promise<void>
}

/**
 * Host a live room for one local file inside this process. The file stays the
 * stored copy: the room's validated snapshots are written to it, and outside
 * changes to it (agents, git, other editors) are merged into the room. No
 * account or network is involved.
 */
export async function openLocalFileRoom(options: {
  root: string
  target: Extract<DocumentTarget, { kind: "local" }>
  onError?: (message: string) => void
  /** Delay before a snapshot is written after the last edit. */
  snapshotDelayMs?: number
}): Promise<LocalFileRoom> {
  const file = await resolveProjectPath(options.root, options.target.path)
  const local = await new LocalDocumentRepository(options.root).read({ kind: "local", path: file })
  if (local.kind !== "found") throw new RuntimeError("TARGET_NOT_FOUND", "The local document does not exist.")

  const room = await LiveRoom.create({
    document: local.snapshot.document,
    version: 0,
    persistence: "bridge",
    ...(options.snapshotDelayMs !== undefined ? { snapshotDelayMs: options.snapshotDelayMs } : {}),
  })
  let lastWritten = local.snapshot.fileDigest ?? fileDigest(encode(local.snapshot.document))
  let writing: Promise<void> = Promise.resolve()
  const report = (message: string) => options.onError?.(message)

  // The bridge is an in-process peer: the room sends it every update, and it
  // acts only on validated snapshots.
  room.join({
    id: BRIDGE_ID,
    kind: "bridge",
    userId: "local",
    send: (message) => {
      const decoder = decoding.createDecoder(message)
      if (decoding.readVarUint(decoder) !== MESSAGE.snapshot) return
      const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(decodeJson<unknown>(decoder))
      if (!parsed.success) { report("The editor produced an invalid snapshot; the file was not changed."); return }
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
      }).catch((error: unknown) => report(`The file could not be written: ${error instanceof Error ? error.message : String(error)}`))
    },
  })

  const readOutsideChange = async () => {
    await writing
    let bytes: Uint8Array
    try { bytes = await readBoundedFile(file) }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return; throw error }
    const digest = fileDigest(bytes)
    if (digest === lastWritten) return
    lastWritten = digest
    let parsed: unknown
    try { parsed = JSON.parse(new TextDecoder().decode(bytes)) }
    catch { report("The file on disk is not valid JSON; it was not sent to the editor."); return }
    await room.applyExternal(parsed)
  }

  // Watch the directory: atomic writes replace the file, which a file watch would lose.
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher: FSWatcher = watch(path.dirname(file), (_event, name) => {
    if (name && name.toString() !== path.basename(file)) return
    clearTimeout(timer)
    timer = setTimeout(() => { void readOutsideChange().catch((error: unknown) => report(String(error))) }, WATCH_DEBOUNCE_MS)
  })

  let finish!: () => void
  const closed = new Promise<void>((resolve) => { finish = resolve })
  let ending: Promise<void> | undefined
  const close = () => ending ??= (async () => {
    clearTimeout(timer)
    watcher.close()
    // Write what the editor has before the bridge leaves the room.
    await room.flush().catch(() => undefined)
    await writing
    await room.leave(BRIDGE_ID).catch(() => undefined)
    room.ydoc.destroy()
    finish()
  })()

  const flush = async () => { await room.flush(); await writing }
  return { sessionId: crypto.randomUUID(), path: file, room, flush, closed, close }
}

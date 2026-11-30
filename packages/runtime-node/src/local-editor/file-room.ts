import path from "node:path"
import { watch, type FSWatcher } from "node:fs"
import { stat } from "node:fs/promises"
import * as decoding from "lib0/decoding"
import { LiveRoom } from "@underleaf/live-room/room"
import { MESSAGE, decodeJson } from "@underleaf/live-room/protocol"
import { createDocumentYDoc, readDocument } from "@underleaf/live-room/document"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { canonicalJson } from "@underleaf/document-core/digest"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { LocalDocumentRepository } from "../documents/local-repository"
import { fileDigest, readBoundedFile, writeAtomicFile } from "../files/io"
import { resolveProjectPath } from "../files/paths"
import { recordLocalVersion } from "../history/local-store"
import { RuntimeError, hasErrorCode } from "../errors"

const WATCH_DEBOUNCE_MS = 200
/**
 * Directory watchers miss events on some platforms (the macOS build has
 * dropped atomic renames), so the file's mtime and size are also checked on
 * this interval. A stat is cheap; the file is only read when it changed.
 */
const POLL_INTERVAL_MS = 1000
const BRIDGE_ID = "local-file-bridge"

const encode = (document: unknown) => new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`)
/** Content identity without the save timestamp, so merging a file in never writes the same content back. */
const contentKey = (document: unknown) => {
  if (typeof document !== "object" || document === null) return canonicalJson(document)
  return canonicalJson({ ...(document as Record<string, unknown>), updatedAt: "" })
}
/**
 * The key of a document as the room will hold it. The Yjs form drops some
 * redundant leaves (an empty text before an inline reference), so a file
 * written by an agent and the room's snapshot of it differ only in those.
 */
const roomContentKey = (document: UnderleafDocument) => {
  const ydoc = createDocumentYDoc(document)
  try { return contentKey(readDocument(ydoc, document, document, document.updatedAt)) } finally { ydoc.destroy() }
}

export interface LocalFileRoom {
  sessionId: string
  path: string
  room: LiveRoom
  /** Write the editor's pending changes to the file now. */
  flush(): Promise<void>
  /**
   * Merge the file into the room now. Writers in this process call it after
   * writing, so the editor shows the change without waiting for the watcher.
   */
  sync(): Promise<{ keptEditorBlocks: string[] }>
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
  // What the file holds, minus updatedAt. A room snapshot equal to it is not written:
  // rewriting the file only to bump updatedAt would make the agent's fileDigest stale.
  let lastContent = roomContentKey(local.snapshot.document)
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
      const key = contentKey(parsed.data)
      if (key === lastContent) return
      lastContent = key
      const bytes = encode(parsed.data)
      writing = writing.then(async () => {
        const writtenBefore = lastWritten
        lastWritten = fileDigest(bytes)
        let before: Uint8Array | undefined
        try { before = await readBoundedFile(file) } catch { before = undefined }
        // The file still holds what was there: the watcher must not read it as an outside change.
        try { await writeAtomicFile(file, bytes, { overwrite: true }) } catch (error) { lastWritten = writtenBefore; throw error }
        // Editor saves fold into one version per editing session.
        await recordLocalVersion(file, {
          bytes,
          ...(before ? { previous: { bytes: before, fileDigest: fileDigest(before) } } : {}),
          author: { type: "person", name: "Editor" },
          summary: "Edited in the editor",
          coalesce: true,
        }).catch(() => undefined)
      }).catch((error: unknown) => {
        const message = `The file could not be written: ${error instanceof Error ? error.message : String(error)}`
        report(message)
        room.reportSaveError(message)
        // Write the next snapshot even if its content is the same.
        lastContent = ""
      })
    },
  })

  const readOutsideChange = async (): Promise<string[]> => {
    await writing
    let bytes: Uint8Array
    try { bytes = await readBoundedFile(file) }
    catch (error) { if (hasErrorCode(error, "ENOENT")) return []; throw error }
    const digest = fileDigest(bytes)
    if (digest === lastWritten) return []
    lastWritten = digest
    let parsed: unknown
    try { parsed = JSON.parse(new TextDecoder().decode(bytes)) }
    catch { report("The file on disk is not valid JSON; it was not sent to the editor."); return [] }
    const valid = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(parsed)
    if (valid.success) lastContent = roomContentKey(valid.data)
    const outcome = await room.applyExternal(parsed)
    // Send the merged document to the editor now rather than after the snapshot delay.
    await room.flush().catch(() => undefined)
    return "conflicts" in outcome ? outcome.conflicts : []
  }
  let syncing: Promise<string[]> = Promise.resolve([])
  const sync = async () => {
    syncing = syncing.catch(() => []).then(readOutsideChange)
    try { return { keptEditorBlocks: await syncing } } catch (error) { report(String(error)); return { keptEditorBlocks: [] } }
  }

  // Watch the directory: atomic writes replace the file, which a file watch would lose.
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher: FSWatcher = watch(path.dirname(file), (_event, name) => {
    if (name && name.toString() !== path.basename(file)) return
    clearTimeout(timer)
    timer = setTimeout(() => { void sync() }, WATCH_DEBOUNCE_MS)
  })
  let lastStat = ""
  const poll = setInterval(() => {
    void stat(file).then((info) => {
      const key = `${info.mtimeMs}:${info.size}`
      if (lastStat && key !== lastStat) void sync()
      lastStat = key
    }, () => undefined)
  }, POLL_INTERVAL_MS)
  poll.unref?.()

  let finish!: () => void
  const closed = new Promise<void>((resolve) => { finish = resolve })
  let ending: Promise<void> | undefined
  const close = () => ending ??= (async () => {
    clearTimeout(timer)
    clearInterval(poll)
    watcher.close()
    // Write what the editor has before the bridge leaves the room.
    await room.flush().catch(() => undefined)
    await writing
    await room.leave(BRIDGE_ID).catch(() => undefined)
    room.ydoc.destroy()
    finish()
  })()

  const flush = async () => { await room.flush(); await writing }
  return { sessionId: crypto.randomUUID(), path: file, room, flush, sync, closed, close }
}

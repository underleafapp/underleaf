import { useEffect } from "react"
import * as Y from "yjs"
import type { PlateEditor } from "platejs/react"
import { CursorEditor, YjsEditor, withCursors, withYHistory, withYjs } from "@slate-yjs/core"
import { RoomConnection, type RoomSocket } from "@underleaf/live-room/client"
import { contentRoot, metadataMap } from "@underleaf/live-room/document"
import type { RoomStatus } from "@underleaf/live-room/protocol"
import { canonicalJson } from "@underleaf/document-core/digest"
import { useDocumentStore } from "@/editor/document/store"
import { logger } from "@/lib/client-logger"
import { withSafeHistory } from "@/features/live/safe-history"
import type { CursorData } from "@/features/live/remote-cursors"
import { isDesktopSession } from "@/features/desktop-editor/desktop-session"

/** Live editing is on unless explicitly disabled; tests never open sockets. */
export function liveEditingEnabled(): boolean {
  return import.meta.env.MODE !== "test" && import.meta.env.VITE_LIVE_EDITING !== "false"
}

const PRESENCE_COLORS = ["#2563eb", "#db2777", "#16a34a", "#d97706", "#7c3aed", "#0891b2"]

/** A stable colour per participant, so the same person looks the same in every tab. */
export function presenceColor(userId: string): string {
  return PRESENCE_COLORS[Math.abs([...userId].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) | 0, 0)) % PRESENCE_COLORS.length]!
}
const boundEditors = new WeakSet<object>()

function socketUrl(path: string): string {
  const url = new URL(path, window.location.href)
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:"
  return url.toString()
}

function applyStatus(status: RoomStatus): void {
  const store = useDocumentStore.getState()
  store.setCloudVersion(status.version)
  store.setLive({ message: status.message ?? null, disk: status.disk ?? null })
  switch (status.save) {
    case "saved": store.markSaved(); break
    case "saving": store.setSaveStatus("saving"); break
    case "unsaved": store.setSaveStatus("idle"); break
    default: store.setSaveStatus("error")
  }
}

/**
 * Mirror title, publishing and variables between the store and the room.
 * Changes made on this page go on the editor's undo stack beside its text
 * edits, so removing the cover page or its logo, the title block or a style
 * change comes back with Cmd+Z like any block.
 */
export function bindMetadata(ydoc: Y.Doc, undoManager?: Y.UndoManager): () => void {
  const meta = metadataMap(ydoc)
  const local = { origin: "local-metadata" }
  undoManager?.addToScope(meta)
  undoManager?.addTrackedOrigin(local)
  const fromRoom = () => {
    const state = useDocumentStore.getState()
    const patch: Record<string, unknown> = {}
    if (typeof meta.get("title") === "string" && meta.get("title") !== state.title) patch.title = meta.get("title")
    if (meta.has("publishing") && canonicalJson(meta.get("publishing")) !== canonicalJson(state.publishing)) patch.publishing = meta.get("publishing")
    if (meta.has("variables") && canonicalJson(meta.get("variables")) !== canonicalJson(state.variables)) patch.variables = meta.get("variables")
    if (Object.keys(patch).length > 0) useDocumentStore.setState(patch)
  }
  const observer = (_event: Y.YMapEvent<unknown>, transaction: Y.Transaction) => { if (transaction.origin !== local) fromRoom() }
  meta.observe(observer)
  fromRoom()
  const unsubscribe = useDocumentStore.subscribe((state, previous) => {
    if (state.title === previous.title && state.publishing === previous.publishing && state.variables === previous.variables) return
    ydoc.transact(() => {
      if (state.title !== meta.get("title")) meta.set("title", state.title)
      if (canonicalJson(state.publishing) !== canonicalJson(meta.get("publishing"))) meta.set("publishing", state.publishing)
      if (canonicalJson(state.variables) !== canonicalJson(meta.get("variables"))) meta.set("variables", state.variables)
    }, local)
  })
  return () => { meta.unobserve(observer); unsubscribe() }
}

/**
 * Join the open file's room. Once the first sync completes, Plate is bound to
 * the room's Y.Doc and the room owns persistence: it writes the file.
 */
export function useLiveRoom(editor: PlateEditor): void {
  const documentId = useDocumentStore((state) => state.id)
  const loaded = useDocumentStore((state) => state.isLoaded)
  const failed = useDocumentStore((state) => state.errorReason !== null)
  const sessionId = useDocumentStore((state) => state.live.sessionId)

  useEffect(() => {
    if (!liveEditingEnabled() || !loaded || failed || !documentId || !sessionId || isDesktopSession(sessionId)) return
    const path = `/api/live/sessions/${encodeURIComponent(sessionId)}/connect`
    const ydoc = new Y.Doc()
    const store = useDocumentStore.getState()
    let bound = false
    let unbindMetadata: (() => void) | undefined
    store.setLiveMode("connecting")
    // Each tab on this computer joins as "You"; agents join as themselves.
    const cursorData: CursorData = { name: "You", color: presenceColor("local") }

    const connection = new RoomConnection({
      ydoc,
      connect: () => new WebSocket(socketUrl(path)) as unknown as RoomSocket,
      onSynced: () => {
        if (boundEditors.has(editor)) {
          logger.warn("[live] editor is already bound to a room")
          return
        }
        boundEditors.add(editor)
        withCursors(withSafeHistory(withYHistory(withYjs(editor as never, contentRoot(ydoc), { autoConnect: false }))), connection.awareness, { data: cursorData })
        YjsEditor.connect(editor as never)
        // Publish where this person already is; later moves are sent on change.
        CursorEditor.sendCursorPosition(editor as never)
        unbindMetadata = bindMetadata(ydoc, (editor as unknown as { undoManager?: Y.UndoManager }).undoManager)
        bound = true
        useDocumentStore.getState().setLiveMode("live")
        useDocumentStore.getState().markSaved()
      },
      onStatus: (status) => { if (bound) applyStatus(status) },
      onConnectionChange: (state) => {
        if (state === "connected" && bound) useDocumentStore.getState().setLive({ message: null })
        if (state !== "disconnected") return
        if (!bound) {
          // The room is unavailable: the session has ended.
          connection.destroy()
          useDocumentStore.getState().setLiveMode("off")
          return
        }
        useDocumentStore.getState().setLive({ message: "disconnected" })
        useDocumentStore.getState().setSaveStatus("error")
      },
    })
    connection.awareness.setLocalStateField("user", { kind: "person", ...cursorData })

    return () => {
      unbindMetadata?.()
      if (bound) YjsEditor.disconnect(editor as never)
      connection.destroy()
      ydoc.destroy()
      if (useDocumentStore.getState().id === documentId) useDocumentStore.getState().setLiveMode("off")
    }
  }, [documentId, editor, failed, loaded, sessionId])
}

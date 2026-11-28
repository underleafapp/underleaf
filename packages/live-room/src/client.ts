import * as Y from "yjs"
import * as encoding from "lib0/encoding"
import * as decoding from "lib0/decoding"
import * as syncProtocol from "y-protocols/sync"
import * as awarenessProtocol from "y-protocols/awareness"
import { MESSAGE, decodeJson, encodeJson, type RoomStatus } from "./protocol"

/** The subset of the WebSocket API the connection needs. */
export interface RoomSocket {
  binaryType?: string
  readonly readyState: number
  send(data: Uint8Array): void
  close(): void
  onopen: ((event: unknown) => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((event: unknown) => void) | null
  onerror: ((event: unknown) => void) | null
}

export interface RoomConnectionOptions {
  ydoc: Y.Doc
  connect: () => RoomSocket
  awareness?: awarenessProtocol.Awareness
  onStatus?: (status: RoomStatus) => void
  onSnapshot?: (document: unknown) => void
  onConnectionChange?: (state: "connecting" | "connected" | "disconnected") => void
  /** Called once the first full sync with the room completes. */
  onSynced?: () => void
  reconnect?: boolean
}

const OPEN = 1

async function bytes(data: unknown): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (typeof Blob !== "undefined" && data instanceof Blob) return new Uint8Array(await data.arrayBuffer())
  throw new Error("Unexpected room message type")
}

/**
 * One client's connection to a room: Yjs sync, presence, room status and,
 * for file bridges, snapshots. Reconnects with backoff until destroyed.
 */
export class RoomConnection {
  readonly awareness: awarenessProtocol.Awareness
  private socket: RoomSocket | null = null
  private destroyed = false
  private synced = false
  private attempts = 0
  private retry: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly options: RoomConnectionOptions) {
    this.awareness = options.awareness ?? new awarenessProtocol.Awareness(options.ydoc)
    options.ydoc.on("update", this.handleDocumentUpdate)
    this.awareness.on("update", this.handleAwarenessUpdate)
    this.open()
  }

  get isSynced(): boolean { return this.synced }

  /** File bridges report outside changes to the file. */
  sendExternal(document: unknown): void {
    this.send(encodeJson(MESSAGE.external, document))
  }

  destroy(): void {
    this.destroyed = true
    clearTimeout(this.retry)
    this.options.ydoc.off("update", this.handleDocumentUpdate)
    this.awareness.off("update", this.handleAwarenessUpdate)
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.options.ydoc.clientID], "local")
    this.socket?.close()
    this.socket = null
  }

  private open(): void {
    if (this.destroyed) return
    this.options.onConnectionChange?.("connecting")
    const socket = this.options.connect()
    socket.binaryType = "arraybuffer"
    this.socket = socket
    socket.onopen = () => {
      this.attempts = 0
      this.options.onConnectionChange?.("connected")
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, MESSAGE.sync)
      syncProtocol.writeSyncStep1(encoder, this.options.ydoc)
      socket.send(encoding.toUint8Array(encoder))
      if (this.awareness.getLocalState() !== null) {
        const awareness = encoding.createEncoder()
        encoding.writeVarUint(awareness, MESSAGE.awareness)
        encoding.writeVarUint8Array(awareness, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.options.ydoc.clientID]))
        socket.send(encoding.toUint8Array(awareness))
      }
    }
    socket.onmessage = (event) => { void bytes(event.data).then((data) => this.receive(data)).catch(() => undefined) }
    socket.onerror = () => undefined
    socket.onclose = () => {
      if (this.socket !== socket) return
      this.socket = null
      this.options.onConnectionChange?.("disconnected")
      if (this.destroyed || this.options.reconnect === false) return
      const delay = Math.min(10_000, 250 * 2 ** this.attempts++)
      this.retry = setTimeout(() => this.open(), delay)
    }
  }

  private receive(data: Uint8Array): void {
    const decoder = decoding.createDecoder(data)
    switch (decoding.readVarUint(decoder)) {
      case MESSAGE.sync: {
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, MESSAGE.sync)
        const kind = syncProtocol.readSyncMessage(decoder, encoder, this.options.ydoc, this)
        if (encoding.length(encoder) > 1) this.send(encoding.toUint8Array(encoder))
        if (kind === syncProtocol.messageYjsSyncStep2 && !this.synced) {
          this.synced = true
          this.options.onSynced?.()
        }
        break
      }
      case MESSAGE.awareness:
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this)
        break
      case MESSAGE.status:
        this.options.onStatus?.(decodeJson<RoomStatus>(decoder))
        break
      case MESSAGE.snapshot:
        this.options.onSnapshot?.(decodeJson<unknown>(decoder))
        break
    }
  }

  private send(message: Uint8Array): void {
    if (this.socket?.readyState === OPEN) this.socket.send(message)
  }

  private readonly handleDocumentUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, MESSAGE.sync)
    syncProtocol.writeUpdate(encoder, update)
    this.send(encoding.toUint8Array(encoder))
  }

  private readonly handleAwarenessUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin === this) return
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, MESSAGE.awareness)
    encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed]))
    this.send(encoding.toUint8Array(encoder))
  }
}

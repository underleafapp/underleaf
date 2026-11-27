import * as encoding from "lib0/encoding"
import * as decoding from "lib0/decoding"

/**
 * Wire format. Sync and awareness use the y-websocket framing so standard
 * y-protocols code reads them; the JSON kinds carry room-specific state.
 */
export const MESSAGE = {
  sync: 0,
  awareness: 1,
  /** room → client: RoomStatus */
  status: 2,
  /** room → file bridge: a validated V2 snapshot to write to disk */
  snapshot: 3,
  /** file bridge → room: the file changed on disk */
  external: 4,
} as const

export type SaveState = "saved" | "saving" | "unsaved" | "invalid" | "error" | "offline"

export interface RoomStatus {
  save: SaveState
  version: number
  revision: string
  message?: string
  /** Block whose live content failed validation. */
  blockId?: string
  /** Local-file sessions: whether a file bridge is connected. */
  disk?: "connected" | "disconnected"
  /** Ids of blocks an outside change could not merge. */
  conflicts?: string[]
}

export function encodeJson(kind: number, value: unknown): Uint8Array {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, kind)
  encoding.writeVarString(encoder, JSON.stringify(value))
  return encoding.toUint8Array(encoder)
}

export function decodeJson<T>(decoder: decoding.Decoder): T {
  return JSON.parse(decoding.readVarString(decoder)) as T
}

import { createHash } from "node:crypto"
import { tmpdir, userInfo } from "node:os"
import path from "node:path"
import { deserialize, serialize } from "node:v8"

/**
 * Wire format between `underleaf` processes and the warm Typst compile
 * server: each message is a 4-byte big-endian length and a V8-serialized value.
 */

/** Environment variable that starts the compiler worker as a server on this socket path. */
export const TYPST_SERVER_ENV = "UNDERLEAF_TYPST_SERVER"
/** Set to "1" to compile every document in its own short-lived process instead. */
export const TYPST_SERVER_DISABLE_ENV = "UNDERLEAF_TYPST_SERVER_DISABLED"
/** Idle time after which the server exits, in milliseconds. */
export const TYPST_SERVER_IDLE_ENV = "UNDERLEAF_TYPST_SERVER_IDLE_MS"
export const DEFAULT_SERVER_IDLE_MS = 5 * 60_000
const MAX_MESSAGE_BYTES = 512 * 1024 * 1024

export function encodeMessage(value: unknown): Buffer {
  const body = serialize(value)
  const header = Buffer.alloc(4)
  header.writeUInt32BE(body.byteLength)
  return Buffer.concat([header, body])
}

/** Splits a byte stream back into messages. */
export class MessageDecoder {
  private buffered = Buffer.alloc(0)

  push(chunk: Buffer): unknown[] {
    this.buffered = this.buffered.byteLength === 0 ? chunk : Buffer.concat([this.buffered, chunk])
    const messages: unknown[] = []
    while (this.buffered.byteLength >= 4) {
      const length = this.buffered.readUInt32BE(0)
      if (length > MAX_MESSAGE_BYTES) throw new Error("The Typst compile server sent an oversized message.")
      if (this.buffered.byteLength < 4 + length) break
      messages.push(deserialize(this.buffered.subarray(4, 4 + length)))
      this.buffered = this.buffered.subarray(4 + length)
    }
    return messages
  }
}

/**
 * The socket a server for this configuration listens on. The key covers the
 * engine, fonts and worker build, so a different build never reuses a server
 * that loaded other files; the user id keeps users apart on shared machines.
 */
export function typstServerSocket(configuration: readonly string[]): string {
  const key = createHash("sha256").update(configuration.join("\0")).digest("hex").slice(0, 16)
  if (process.platform === "win32") return `\\\\.\\pipe\\underleaf-typst-${userInfo().username}-${key}`
  return path.join(tmpdir(), `underleaf-typst-${process.getuid?.() ?? userInfo().username}-${key}.sock`)
}

/** The subset of `ws` the local editor server uses (the package ships no types). */
declare module "ws" {
  import type { IncomingMessage } from "node:http"
  import type { Duplex } from "node:stream"

  export type RawData = Buffer | ArrayBuffer | Buffer[]

  export class WebSocket {
    static readonly OPEN: 1
    readonly OPEN: 1
    readonly readyState: number
    constructor(url: string | URL, options?: { headers?: Record<string, string> })
    send(data: Uint8Array | string): void
    close(code?: number, reason?: string): void
    on(event: "message", listener: (data: RawData, isBinary: boolean) => void): this
    on(event: "open" | "close", listener: () => void): this
    on(event: "error", listener: (error: Error) => void): this
  }

  export class WebSocketServer {
    constructor(options: { noServer: true; maxPayload?: number })
    handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer, callback: (socket: WebSocket) => void): void
    close(): void
  }

  export default WebSocket
}
